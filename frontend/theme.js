(() => {
  const root = document.documentElement;
  try {
    if (localStorage.getItem('vaeryx-theme') === 'light') root.dataset.theme = 'light';
  } catch {}

  document.addEventListener('DOMContentLoaded', () => {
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
