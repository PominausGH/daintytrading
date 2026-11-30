// Pure helpers for the uptime-watch worker (unit tested in Node). The priority rules copy
// api/lib/support-alerts.js so a push looks the same whichever monitor sends it:
//   Care + Scale, 7am-10pm Sydney -> 2 (emergency, repeats until acknowledged)
//   other Care, business hours    -> 1
//   everything else               -> 0 (never wakes anyone)

const TZ = 'Australia/Sydney';

export function sydneyClock(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { hour: parseInt(parts.hour, 10), weekday: parts.weekday };
}

const inWakeHours = (now) => { const { hour } = sydneyClock(now); return hour >= 7 && hour < 22; };
const inBusinessHours = (now) => {
  const { hour, weekday } = sydneyClock(now);
  return !['Sat', 'Sun'].includes(weekday) && hour >= 9 && hour < 17;
};

export function priorityFor(client, now = new Date()) {
  if (!client || !client.care) return 0;
  if (String(client.plan).toLowerCase() === 'scale' && inWakeHours(now)) return 2;
  if (inBusinessHours(now)) return 1;
  return 0;
}

export function sitesFrom(clients) {
  return (clients || []).filter((c) => c.care || c.courtesy).flatMap((c) =>
    (c.sites || []).map((s) => (typeof s === 'string' ? { url: s, expect: null, client: c } : { url: s.url, expect: s.expect || null, client: c }))
  ).filter((s) => s.url);
}

// The TelaLoom server itself. When it's down, URGENT emails can't push either, so it takes the
// highest priority of any client it would let down.
export function serverClient(clients) {
  const scale = (clients || []).some((c) => c.care && String(c.plan).toLowerCase() === 'scale');
  return { name: 'TelaLoom server (API, URGENT email, local monitor)', plan: scale ? 'scale' : 'care', care: true };
}

export function judge(res, body, expect) {
  // 429 = the site answered but its rate limiter turned us away (cvmatcher allows 50
  // page loads/hour per IP and we check 60). It's up; treating it as down made
  // alerts flap all day.
  if (res.status === 429) return { up: true, status: 429, rateLimited: true };
  if (res.status >= 400) return { up: false, detail: `HTTP ${res.status}` };
  if (expect && !String(body).toLowerCase().includes(String(expect).toLowerCase())) {
    return { up: false, detail: `page loads (HTTP ${res.status}) but "${expect}" is missing` };
  }
  return { up: true, status: res.status };
}

// Compare this run's results with stored state. Returns the new state and what changed.
// results: [{ url, name, client, up, detail }]
export function diff(prev, results, nowMs) {
  const next = {};
  const wentDown = [];
  const cameBack = [];
  for (const r of results) {
    const was = prev[r.url];
    if (r.up) {
      if (was && was.down) cameBack.push({ ...r, mins: Math.max(1, Math.round((nowMs - was.since) / 60000)) });
      continue; // up sites aren't stored
    }
    next[r.url] = was && was.down ? was : { down: true, since: nowMs };
    if (!(was && was.down)) wentDown.push(r);
  }
  return { next, wentDown, cameBack };
}

// One push per run, so a server outage taking several sites down is one alert, not five.
// Pushover only notifies for Care sites (and the TelaLoom server itself); non-Care courtesy sites
// are emailed directly by the API via buildClientEmailEvents().
export function buildPushes(wentDown, cameBack, now = new Date()) {
  const careDown = (wentDown || []).filter((r) => r.client && r.client.care);
  const careBack = (cameBack || []).filter((r) => r.client && r.client.care);
  const pushes = [];
  if (careDown.length) {
    const priority = Math.max(...careDown.map((r) => priorityFor(r.client, now)));
    pushes.push({
      title: careDown.length === 1 ? `DOWN: ${careDown[0].name}` : `DOWN: ${careDown.length} sites`,
      message: careDown.map((r) => `${r.name}: ${r.url} (${r.detail})`).join('\n') + '\n\nChecked 3 times over 40s from Cloudflare.',
      priority,
      url: careDown[0].url,
    });
  }
  if (careBack.length) {
    pushes.push({
      title: careBack.length === 1 ? `Back up: ${careBack[0].name}` : `Back up: ${careBack.length} sites`,
      message: careBack.map((r) => `${r.name}: back after ${r.mins} min`).join('\n'),
      priority: 0,
    });
  }
  return pushes;
}

// Events for self-managed (non-Care) clients who get a best-effort automated email when their site
// goes down or comes back up. The worker never sees client email addresses; it posts these URLs
// back to /api/monitor/client-alerts and the API sends the email.
export function buildClientEmailEvents(wentDown, cameBack) {
  const events = [];
  for (const r of wentDown || []) {
    if (r.client && !r.client.care && r.client.courtesy) {
      events.push({ type: 'down', url: r.url, detail: r.detail });
    }
  }
  for (const r of cameBack || []) {
    if (r.client && !r.client.care && r.client.courtesy) {
      events.push({ type: 'up', url: r.url, mins: r.mins });
    }
  }
  return events;
}
