(() => {
  'use strict';

  // Address the contact form sends to. The form has no backend: submitting
  // opens the visitor's email app with the message pre-filled to this address.
  const CONTACT_EMAIL = 'info@parallaxfundai.com';

  /* ---- Colour theme ----
     The script in <head> has already set data-theme. A choice made with the
     toggle is remembered; until one is made the page follows the device. */
  const root = document.documentElement;
  const themeToggle = document.getElementById('theme-toggle');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const deviceDark = window.matchMedia('(prefers-color-scheme: dark)');

  const savedTheme = () => {
    try {
      const value = localStorage.getItem('theme');
      return value === 'light' || value === 'dark' ? value : null;
    } catch (err) {
      return null;
    }
  };
  const applyTheme = (theme) => {
    root.setAttribute('data-theme', theme);
    if (themeMeta) themeMeta.setAttribute('content', theme === 'dark' ? '#131217' : '#fbfafc');
    if (themeToggle) themeToggle.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  };
  applyTheme(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem('theme', next); } catch (err) { /* private mode: the choice lasts for this page only */ }
    });
  }
  if (deviceDark.addEventListener) {
    deviceDark.addEventListener('change', (event) => {
      if (!savedTheme()) applyTheme(event.matches ? 'dark' : 'light');
    });
  }

  /* ---- Header: once the page is scrolled, fold the wordmark away and rule a line under the bar ---- */
  const SCROLL_THRESHOLD = 48;
  const onScroll = () => {
    document.body.classList.toggle('is-scrolled', window.scrollY > SCROLL_THRESHOLD);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---- Headings turn from the ink colour to violet as they come on screen ----
     The script in <head> sets "ink-anim" (which starts them in ink) when motion
     is allowed; the stylesheet does the rest once a heading has "is-seen". */
  if (root.classList.contains('ink-anim')) {
    const seen = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-seen');
        seen.unobserve(entry.target);
      });
    }, { threshold: 0.6 });
    document.querySelectorAll('h1, h2, h3').forEach((heading) => seen.observe(heading));
    window.__inkReady = true;
  }

  /* ---- Contact form ---- */
  const form = document.getElementById('contact-form');
  if (form) {
    const status = document.getElementById('form-status');
    const direct = document.getElementById('contact-direct');
    const directLink = document.getElementById('contact-direct-link');

    if (CONTACT_EMAIL && direct && directLink) {
      directLink.textContent = CONTACT_EMAIL;
      directLink.href = 'mailto:' + CONTACT_EMAIL;
      direct.hidden = false;
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const name = String(data.get('name') || '').trim();
      const email = String(data.get('email') || '').trim();
      const org = String(data.get('organization') || '').trim();
      const message = String(data.get('message') || '').trim();

      const subject = 'Parallax Fund inquiry — ' + name + (org ? ' (' + org + ')' : '');
      const body = message + '\n\n' + name + (org ? '\n' + org : '') + '\n' + email;

      window.location.href = 'mailto:' + CONTACT_EMAIL +
        '?subject=' + encodeURIComponent(subject) +
        '&body=' + encodeURIComponent(body);

      if (status) status.textContent = 'Opening your email app to send this message…';
    });
  }
})();
