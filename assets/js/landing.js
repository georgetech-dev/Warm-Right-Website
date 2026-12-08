(function () {
  'use strict';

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
})();
