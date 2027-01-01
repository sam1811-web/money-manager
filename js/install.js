/* Installing on a phone or computer. Does nothing when index.html is opened as a file. */
(function () {
  'use strict';
  const online = location.protocol.startsWith('http');
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const listeners = [];
  let prompt = null;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    prompt = event;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => { prompt = null; listeners.forEach((fn) => fn()); });

  if (online && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  window.Install = {
    /** Whether to show install help at all. */
    get offer() { return online && !installed; },
    get ready() { return Boolean(prompt); },
    async run() {
      const event = prompt;
      prompt = null; // it can be used once
      event.prompt();
      await event.userChoice;
      listeners.forEach((fn) => fn());
    },
    isApple: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    onChange: (fn) => listeners.push(fn),
    /** Asks the browser not to clear the saved data when space runs low. */
    protect: () => { navigator.storage?.persist?.().catch(() => {}); },
  };
})();
