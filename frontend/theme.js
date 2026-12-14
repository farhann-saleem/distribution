(() => {
  const root = document.documentElement;
  try {
    if (localStorage.getItem('vaeryx-theme') === 'light') root.dataset.theme = 'light';
  } catch {}

  document.addEventListener('DOMContentLoaded', () => {
    // Follow the incoming navbar mascot without running a second animation clock.
    const mascots = document.querySelector('.nav-mascots');
    const icon = document.querySelector('link[rel="icon"]');
    if (mascots && icon) {
      const original = icon.href;
      const motion = matchMedia('(prefers-reduced-motion: reduce)');
      function syncIcon(event) {
        if (event.animationName === 'nav-mascot' && !motion.matches) {
          icon.href = event.target.src;
        }
      }
      mascots.addEventListener('animationstart', syncIcon);
      mascots.addEventListener('animationiteration', syncIcon);
      motion.addEventListener('change', () => { icon.href = original; });
    }

    const button = document.querySelector('.theme-toggle');
    function label() {
      button.title = root.dataset.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
      button.setAttribute('aria-label', button.title);
    }
    label();
    button.addEventListener('click', () => {
      root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
      label();
      try { localStorage.setItem('vaeryx-theme', root.dataset.theme); } catch {}
    });
  });
})();
