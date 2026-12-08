(function () {
  'use strict';

  // The shared loader uses website-root URLs. Keep fallback navigation and logos
  // usable when this particular page is opened directly from the Windows folder.
  if (window.location.protocol === 'file:') {
    document.addEventListener('includesLoaded', () => {
      const folder = new URL('.', window.location.href);
      document.querySelectorAll('#header a[href], #header img[src], #footer a[href], #footer img[src]').forEach(element => {
        const attribute = element.tagName === 'A' ? 'href' : 'src';
        const value = element.getAttribute(attribute);
        if (value?.startsWith('/')) element.setAttribute(attribute, new URL(value.replace(/^\/+/, ''), folder).href);
      });
    });
  }

  const source = (new URLSearchParams(window.location.search).get('source') || '').trim().toLowerCase();
  const campaigns = window.WarmRightLanding || {};
  // Unknown sources (including inherited object keys) keep the generic welcome.
  if (!Object.prototype.hasOwnProperty.call(campaigns, source)) return;
  const campaign = campaigns[source];

  if (campaign.redirect) {
    // Only the explicit configuration can redirect; never use a query-string URL.
    // Ignore invalid/off-site/self redirects and retain a useful welcome page.
    try {
      const target = new URL(campaign.redirect, window.location.href);
      if (target.origin === window.location.origin && target.pathname !== window.location.pathname) {
        window.location.replace(target.href);
        return;
      }
    } catch (_) { /* Show the campaign page if a destination is mistyped. */ }
  }

  const fields = {
    'qr-eyebrow': 'eyebrow',
    'qr-title': 'title',
    'qr-subtitle': 'subtitle',
    'qr-message-heading': 'heading',
    'qr-message': 'message',
    'qr-message-secondary': 'secondary',
    'qr-closing': 'closing',
    'qr-art-caption': 'caption'
  };
  Object.entries(fields).forEach(([id, key]) => {
    if (typeof campaign[key] === 'string') document.getElementById(id).textContent = campaign[key];
  });
  if (campaign.pageTitle) document.title = campaign.pageTitle;
  document.querySelector('.qr-christmas-art').toggleAttribute('hidden', !campaign.festive);
  document.querySelector('.qr-home-art').toggleAttribute('hidden', !!campaign.festive);
  document.body.classList.toggle('qr-festive', !!campaign.festive);
  document.querySelector('.qr-festive-decor').hidden = !campaign.festive;
  if (campaign.festive) initSnow();

  function initSnow() {
    const layer = document.getElementById('qr-snow');
    const toggle = document.querySelector('.qr-snow-toggle');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const count = window.matchMedia('(max-width: 650px)').matches ? 30 : 48;
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const flake = document.createElement('span');
      flake.className = 'qr-snowflake';
      if ((i + 1) % 5 === 0) flake.textContent = '❄';
      flake.style.setProperty('--snow-left', `${(i * 37.3) % 100}%`);
      flake.style.setProperty('--snow-size', `${3 + i % 5}px`);
      flake.style.setProperty('--snow-opacity', `${0.3 + (i % 5) * 0.1}`);
      flake.style.setProperty('--snow-speed', `${17 + i % 13}s`);
      flake.style.setProperty('--snow-delay', `${-((i * 7) % 29)}s`);
      flake.style.setProperty('--snow-drift', `${-35 + (i * 11) % 90}px`);
      fragment.appendChild(flake);
    }
    layer.appendChild(fragment);
    let paused = false;
    function syncMotion() {
      layer.hidden = motion.matches;
      toggle.hidden = motion.matches;
      document.body.classList.toggle('qr-snow-paused', paused || motion.matches);
      toggle.setAttribute('aria-pressed', String(!paused && !motion.matches));
      toggle.textContent = paused ? 'Let it snow' : 'Pause snow';
    }
    toggle.addEventListener('click', () => { paused = !paused; syncMotion(); });
    motion.addEventListener('change', syncMotion);
    function sizeSnow() {
      const footer = document.getElementById('footer');
      const main = document.querySelector('.qr-main');
      const height = Math.max(window.innerHeight, footer.offsetTop + footer.offsetHeight, main.offsetTop + main.offsetHeight);
      layer.style.setProperty('--snow-height', `${height}px`);
    }
    const observer = new ResizeObserver(sizeSnow);
    observer.observe(document.body);
    observer.observe(document.querySelector('.qr-main'));
    observer.observe(document.getElementById('footer'));
    window.addEventListener('resize', sizeSnow);
    document.addEventListener('visibilitychange', () => {
      document.body.classList.toggle('qr-page-hidden', document.hidden);
    });
    sizeSnow();
    syncMotion();
  }
})();
