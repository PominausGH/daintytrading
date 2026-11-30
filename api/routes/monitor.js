'use strict';
// For the Cloudflare uptime-watch worker only (bearer MONITOR_SECRET):
//   GET  /api/monitor/sites          monitored Care + self-managed courtesy-email sites from data/support-clients.json
//   POST /api/monitor/heartbeat      "I ran"; also tells the worker this server is up
//   POST /api/monitor/client-alerts  deliver automated courtesy downtime/recovery emails for non-Care sites
const express = require('express');
const { secretMatches } = require('./inbound-reply');
const support = require('../lib/support-alerts');
const outside = require('../lib/outside-monitor');
const { sendCourtesyEmail } = require('../lib/uptime-monitor');
const { sendEmail } = require('../lib/email');

function buildRouter({
  secret = process.env.MONITOR_SECRET || '',
  loadClients = () => support.loadClients(),
  sendEmailImpl = sendEmail,
} = {}) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (!secret) return res.status(503).json({ error: 'not_configured' });
    if (!secretMatches(req.headers.authorization, secret)) return res.status(401).json({ error: 'unauthorized' });
    next();
  });
  // Only what the worker needs: no client emails.
  router.get('/sites', (_req, res) => {
    const clients = loadClients()
      .filter((c) => support.isMonitoredClient(c))
      .map((c) => ({
        name: c.name,
        plan: c.plan || (c.care ? 'care' : 'none'),
        care: Boolean(c.care),
        courtesy: support.hasCourtesyEmail(c),
        sites: c.sites || [],
      }));
    res.json({ clients });
  });
  router.post('/heartbeat', (_req, res) => {
    outside.markSeen();
    res.json({ ok: true });
  });
  router.post('/client-alerts', async (req, res) => {
    const events = Array.isArray(req.body && req.body.events) ? req.body.events : [];
    const monitored = support.monitoredSites(loadClients()).filter((s) => support.hasCourtesyEmail(s.client));
    let emailed = 0;
    for (const ev of events) {
      if (!ev || !ev.url || (ev.type !== 'down' && ev.type !== 'up')) continue;
      const match = monitored.find((s) => s.url === ev.url);
      if (!match) continue;
      const results = await sendCourtesyEmail(match.client, ev, sendEmailImpl);
      emailed += results.filter((r) => r && r.success).length;
    }
    res.json({ ok: true, emailed });
  });
  return router;
}

const isMonitorPath = (p) => /^\/api\/monitor(\/|$)/.test(p);

module.exports = { buildRouter, isMonitorPath };
