(() => {
  const CARD_URL = 'https://telaloom.com/card';
  const toast = document.getElementById('card-toast');
  let toastTimer = null;

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 2400);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // fall through to textarea fallback
      }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const value = btn.getAttribute('data-copy');
      const label = btn.getAttribute('data-copy-label') || 'Copied';
      if (!value) return;
      const ok = await copyText(value);
      if (ok) {
        btn.classList.add('is-copied');
        showToast(label);
        setTimeout(() => btn.classList.remove('is-copied'), 1500);
      }
    });
  });

  document.querySelectorAll('[data-share-card]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const shareData = {
        title: 'Andrew Dainty — TelaLoom',
        text: 'Andrew Dainty, Founder at TelaLoom (0497 800 062) — Websites, Local SEO & GEO, and automation software.',
        url: CARD_URL,
      };
      if (navigator.share) {
        try {
          await navigator.share(shareData);
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      const ok = await copyText(CARD_URL);
      showToast(ok ? 'Card link copied' : CARD_URL);
    });
  });

  const qrModal = document.getElementById('qr-modal');
  const qrOpenBtns = document.querySelectorAll('[data-open-qr]');
  const qrCloseBtn = document.getElementById('qr-close');
  let lastTrigger = null;

  function openQr(trigger) {
    if (!qrModal) return;
    lastTrigger = trigger || null;
    qrModal.hidden = false;
    requestAnimationFrame(() => qrModal.classList.add('is-open'));
    document.body.style.overflow = 'hidden';
    if (qrCloseBtn) qrCloseBtn.focus();
  }

  function closeQr() {
    if (!qrModal || qrModal.hidden) return;
    qrModal.classList.remove('is-open');
    document.body.style.overflow = '';
    setTimeout(() => {
      qrModal.hidden = true;
      if (lastTrigger && typeof lastTrigger.focus === 'function') {
        lastTrigger.focus();
      }
    }, 160);
  }

  qrOpenBtns.forEach((btn) => {
    btn.addEventListener('click', () => openQr(btn));
  });

  if (qrCloseBtn) {
    qrCloseBtn.addEventListener('click', closeQr);
  }

  if (qrModal) {
    qrModal.addEventListener('click', (e) => {
      if (e.target === qrModal) closeQr();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeQr();
  });
})();
