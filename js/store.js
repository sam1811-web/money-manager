/* Keeps the data in this browser (localStorage). Nothing is sent anywhere. */
(function () {
  'use strict';
  const KEY = 'money-manager';
  const listeners = [];
  let state;
  let problem = '';
  let missing = false; // nothing readable was saved, so an automatic copy may be needed

  function load() {
    let text = null;
    try {
      text = localStorage.getItem(KEY);
      missing = !text;
      state = text ? Core.validateState(JSON.parse(text)) : Core.defaultState();
    } catch (error) {
      state = Core.defaultState();
      missing = true;
      if (text) {
        // Keep the unreadable data so it is never overwritten.
        try { localStorage.setItem(`${KEY}-unreadable-${Date.now()}`, text); } catch { /* storage full */ }
        problem = `Your saved data couldn't be read, so the app started empty. A copy was kept in this browser. Restore a backup in Settings if you have one. (${error.message})`;
      } else {
        problem = 'This browser is blocking storage, so entries will be lost when you close the page.';
      }
    }
  }

  const notify = () => listeners.forEach((fn) => fn());

  /** Applies a change and saves it. If saving fails, the change is rolled back. */
  function commit(change) {
    const before = JSON.stringify(state);
    change(state);
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      state = JSON.parse(before);
      notify();
      throw new Error("That couldn't be saved. This browser's storage is full or blocked.");
    }
    missing = false;
    notify();
    return () => commit((s) => Object.assign(s, JSON.parse(before))); // undo
  }

  // Another tab changed the data.
  window.addEventListener('storage', (event) => {
    if (event.key === KEY || event.key === null) { load(); notify(); }
  });

  // The main colour, kept like the theme below. Dark blue is the default.
  const COLORS = { navy: '#0e1c52', blue: '#2447e5', green: '#0a7355', purple: '#6a35c9', berry: '#b4235f', charcoal: '#2b3040' };
  function applyColor(name) {
    document.documentElement.dataset.color = Object.hasOwn(COLORS, name || '') ? name : 'navy';
    document.querySelector('meta[name=theme-color]').content = COLORS[document.documentElement.dataset.color];
  }
  applyColor();
  try { applyColor(localStorage.getItem(`${KEY}-main-color`)); } catch { /* storage blocked */ }
  function setColor(name) {
    applyColor(name);
    try { localStorage.setItem(`${KEY}-main-color`, name); } catch { /* lasts until the page closes */ }
  }

  // Light or dark is a choice for this device, so it is kept apart from the data.
  const applyTheme = (theme) => { if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme; };
  try { applyTheme(localStorage.getItem(`${KEY}-theme`)); } catch { /* storage blocked */ }
  function setTheme(theme) {
    applyTheme(theme);
    try { localStorage.setItem(`${KEY}-theme`, theme); } catch { /* lasts until the page closes */ }
  }

  load();
  window.Store = {
    get state() { return state; },
    get problem() { return problem; },
    get missing() { return missing; },
    clearProblem: () => { problem = ''; },
    COLORS,
    setColor,
    commit,
    setTheme,
    onChange: (fn) => listeners.push(fn),
  };
})();
