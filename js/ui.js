/* Building blocks for the screens: elements, dates, messages, dialogs and charts. */
(function () {
  'use strict';
  const SVG = new Set(['svg', 'g', 'path', 'line', 'text', 'rect', 'circle', 'polyline']);

  /** Builds an element. Text is always inserted as text, never as HTML. */
  function h(tag, props, ...children) {
    const el = SVG.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === false || value == null) continue;
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
      else if (key === 'value') el.value = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
    return el;
  }

  const ICONS = {
    entries: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    stats: 'M12 3a9 9 0 1 0 9 9h-9zM16 3.5A9 9 0 0 1 20.5 8H16z',
    plan: 'M6 21V4h12l-3 4 3 4H6',
    accounts: 'M4 8h16v12H4zM4 8l12-4v4M15 14h1',
    settings: 'M5 12h.01M12 12h.01M19 12h.01',
    filter: 'M4 5h16l-6 7v6l-4 2v-8z',
    star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
    plus: 'M12 5v14M5 12h14',
    prev: 'M15 5l-7 7 7 7',
    next: 'M9 5l7 7-7 7',
    close: 'M6 6l12 12M18 6L6 18',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  };
  const icon = (name) => h('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: ICONS[name] }));
  const color = (n) => `var(--c${n})`;
  const tile = (emoji, n) => h('span', { class: 'tile', style: { '--tile': color(n) }, 'aria-hidden': 'true' }, emoji);

  // ---------- dates ----------
  const dateFmt = (opts) => {
    const f = new Intl.DateTimeFormat('en', { ...opts, timeZone: 'UTC' });
    return (iso) => f.format(new Date(`${iso}T00:00:00Z`));
  };
  const longMonth = dateFmt({ month: 'long', year: 'numeric' });
  const fmt = {
    month: (m) => longMonth(`${m}-01`),
    shortMonth: ((f) => (m) => f(`${m}-01`))(dateFmt({ month: 'short' })),
    weekday: dateFmt({ weekday: 'short' }),
    short: dateFmt({ day: 'numeric', month: 'short' }),
    day: dateFmt({ weekday: 'long', day: 'numeric', month: 'long' }),
    full: dateFmt({ day: 'numeric', month: 'short', year: 'numeric' }),
  };

  // ---------- messages ----------
  const toastBox = document.getElementById('toast');
  let toastTimer;
  function toast(message, undo) {
    clearTimeout(toastTimer);
    toastBox.replaceChildren(h('div', { class: 'toast' }, h('span', null, message),
      undo && h('button', { type: 'button', onclick: () => attempt(undo, 'Undone.') }, 'Undo')));
    toastTimer = setTimeout(() => toastBox.replaceChildren(), undo ? 8000 : 4000);
  }

  /** Saves a change and confirms it. `message` may be a function, read after saving. Returns false if it failed. */
  function attempt(save, message, canUndo) {
    try {
      const undo = save();
      const text = typeof message === 'function' ? message() : message;
      if (text) toast(text, canUndo && undo);
      return true;
    } catch (error) {
      toast(error.message);
      return false;
    }
  }

  /** Saves a file. On phones it opens the share sheet, so you choose where the file goes.
   *  Resolves to false if the person closed the share sheet. */
  async function download(name, text, type) {
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare) {
      const files = [new File([text], name, { type })];
      if (navigator.canShare({ files })) {
        try {
          await navigator.share({ files });
          return true;
        } catch (error) {
          if (error.name === 'AbortError') return false;
          // Sharing isn't possible right now, so save it the normal way.
        }
      }
    }
    const url = URL.createObjectURL(new Blob([text], { type }));
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  }

  // ---------- forms ----------
  let fieldCount = 0;
  function field(label, control, hint) {
    const id = `f${++fieldCount}`;
    control.id = id;
    const help = h('p', { class: 'hint', id: `${id}-hint` }, hint || '');
    control.setAttribute('aria-describedby', help.id);
    const el = h('div', { class: 'field' }, h('label', { for: id }, label), control, help);
    el.control = control;
    el.hint = (text, isError) => { help.textContent = text || hint || ''; help.classList.toggle('error', Boolean(isError)); };
    el.error = (message) => {
      control.setAttribute('aria-invalid', String(Boolean(message)));
      el.hint(message, Boolean(message));
      if (message) control.focus();
      return !message;
    };
    return el;
  }

  const select = (options, value, props) => {
    const el = h('select', props, options.map(([v, label]) => h('option', { value: v }, label)));
    el.value = value;
    if (el.selectedIndex < 0) el.selectedIndex = 0;
    return el;
  };

  /** A row of choices where one is always picked. */
  let segmentCount = 0;
  function segmented(label, options, value, onpick) {
    const name = `seg${++segmentCount}`;
    return h('fieldset', { class: 'segmented' }, h('legend', { class: 'sr' }, label),
      options.map(([v, text]) => h('label', null,
        h('input', { type: 'radio', name, value: v, checked: v === value, 'data-keep': `${label}-${v}`, onchange: () => onpick(v) }), h('span', null, text))));
  }

  /** `onsave` returns true to close. `also` is a second way to save. `panel` sits under the scrolling part. */
  function dialog(title, body, { save = 'Save', onsave, also, remove, danger, cls, panel } = {}) {
    const close = () => { dlg.close(); dlg.remove(); };
    const dlg = h('dialog', { 'aria-label': title, class: cls },
      h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (!onsave || onsave()) close(); } },
        h('div', { class: 'dialog-head' }, h('h2', null, title),
          h('button', { type: 'button', class: 'round', 'aria-label': 'Close', onclick: close }, icon('close'))),
        h('div', { class: 'dialog-body' }, body), panel,
        h('div', { class: 'actions' },
          remove && h('button', { type: 'button', class: 'danger-text', onclick: () => { if (remove.run()) close(); } }, remove.label),
          h('span', { class: 'grow' }),
          also && h('button', { type: 'button', onclick: () => { if (onsave()) { close(); also.run(); } } }, also.label),
          h('button', { type: 'submit', class: danger ? 'danger' : 'primary' }, save))));
    dlg.addEventListener('close', () => dlg.remove());
    dlg.close_ = close;
    document.body.append(dlg);
    dlg.showModal();
    return dlg;
  }

  // ---------- charts ----------
  /** Round-number axis ticks covering min to max. */
  function ticks(min, max) {
    const raw = ((max - min) || Math.abs(max) || 100) / 3;
    const pow = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((n) => n * pow).find((n) => n >= raw);
    const from = Math.floor(min / step);
    const to = Math.max(from + 1, Math.ceil(max / step));
    return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step);
  }

  const table = (head, rows) => h('details', null, h('summary', null, 'Show as table'),
    h('table', null, h('thead', null, h('tr', null, head.map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, rows.map(([first, ...rest]) => h('tr', null, h('th', { scope: 'row' }, first), rest.map((v) => h('td', null, v)))))));

  /** Shared frame for month charts: axis, month labels and a hover band for each month. */
  function monthChart(label, months, scale, compact, tipFor, marks, overlay) {
    const W = 360, H = 200, left = 50, base = H - 26;
    const band = (W - left) / months.length;
    const y = (v) => base - ((v - scale[0]) / (scale.at(-1) - scale[0])) * (base - 12);
    const mid = (i) => left + band * (i + 0.5);
    return h('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': label },
      scale.map((v) => h('g', null, h('line', { class: v === 0 ? 'axis' : 'grid', x1: left, x2: W, y1: y(v), y2: y(v) }),
        h('text', { x: left - 7, y: y(v) + 4, 'text-anchor': 'end' }, compact(v)))),
      months.map((m, i) => h('g', { class: 'slot', tabindex: 0, role: 'img', 'aria-label': tipFor(m).replace(/\n/g, ', '), 'data-tip': tipFor(m) },
        h('rect', { x: left + band * i, y: 0, width: band, height: H, rx: 6 }), marks(m, mid(i), y),
        (months.length <= 6 || (months.length - 1 - i) % 2 === 0) && h('text', { x: mid(i), y: H - 7, 'text-anchor': 'middle' }, fmt.shortMonth(m.month)))),
      overlay?.(mid, y));
  }

  function incomeSpentChart(months, money) {
    const scale = ticks(0, Math.max(...months.flatMap((m) => [m.income, m.spent])));
    const column = (x, v, y, cls) => {
      const height = y(0) - y(v);
      if (height <= 0) return null;
      const r = Math.min(4, height);
      return h('path', { class: cls, d: `M${x},${y(0)}v${-(height - r)}q0,${-r} ${r},${-r}h${16 - 2 * r}q${r},0 ${r},${r}v${height - r}z` });
    };
    return [
      h('p', { class: 'legend' }, h('span', { class: 'key s1' }, 'Income'), h('span', { class: 'key s2' }, 'Spent')),
      monthChart('Income and spending by month', months, scale, (v) => money(v, { compact: true }),
        (m) => `${fmt.month(m.month)}\nIncome ${money(m.income)}\nSpent ${money(m.spent)}`,
        (m, x, y) => [column(x - 17, m.income, y, 's1'), column(x + 1, m.spent, y, 's2')]),
      table(['Month', 'Income', 'Spent'], months.map((m) => [fmt.month(m.month), money(m.income), money(m.spent)])),
    ];
  }

  function balanceChart(months, money) {
    const values = months.map((m) => m.total);
    const scale = ticks(Math.min(...values), Math.max(...values));
    return [
      monthChart('Total balance by month', months, scale, (v) => money(v, { compact: true }),
        (m) => `${fmt.month(m.month)}\n${money(m.total)}`, () => null,
        (mid, y) => h('g', { class: 'over' },
          h('polyline', { class: 'trend', points: months.map((m, i) => `${mid(i)},${y(m.total)}`).join(' ') }),
          h('circle', { class: 'trend-end', cx: mid(months.length - 1), cy: y(values.at(-1)), r: 5 }))),
      table(['Month', 'Total'], months.map((m) => [fmt.month(m.month), money(m.total)])),
    ];
  }

  /** Shares of a whole. Small parts are grouped so every slice stays readable. */
  function donut(items, total, centre, money) {
    const big = items.filter((c, i) => i < 7 && c.total / total >= 0.03);
    const rest = items.slice(big.length);
    const slices = rest.length > 1
      ? [...big, { name: `${rest.length} smaller categories`, icon: '', color: 0, total: rest.reduce((n, c) => n + c.total, 0) }] : items;
    const R = 92, r = 60, C = 110;
    const gap = slices.length > 1 ? 1.1 : 0;
    const at = (angle, radius) => `${C + radius * Math.sin(angle)},${C - radius * Math.cos(angle)}`;
    let from = 0;
    return h('svg', { class: 'donut', viewBox: '0 0 220 220', role: 'group', 'aria-label': 'Share of each category' },
      slices.map((c) => {
        const to = from + (c.total / total) * 2 * Math.PI;
        // The gap is the same width at both edges, so its angle differs.
        const [a, b] = [from + gap / R, Math.max(from + gap / R + 0.001, Math.min(to - gap / R, from + 6.2831))];
        const [a2, b2] = [from + gap / r, Math.max(from + gap / r + 0.001, Math.min(to - gap / r, from + 6.2831))];
        const large = to - from > Math.PI ? 1 : 0;
        const middle = (from + to) / 2;
        const [x, y] = at(middle, (R + r) / 2).split(',').map(Number);
        from = to;
        const share = Math.round((c.total / total) * 100);
        return h('g', { class: 'slice', tabindex: 0, role: 'img', 'aria-label': `${c.name}, ${money(c.total)}, ${share}%`, 'data-tip': `${c.name}\n${money(c.total)}, ${share}%` },
          h('path', { style: { fill: color(c.color) }, d: `M${at(a, R)}A${R},${R} 0 ${large} 1 ${at(b, R)}L${at(b2, r)}A${r},${r} 0 ${large} 0 ${at(a2, r)}Z` }),
          share >= 7 && h('text', { x, y: y + 6, 'text-anchor': 'middle', class: 'slice-icon' }, c.icon));
      }),
      h('text', { x: C, y: C - 8, 'text-anchor': 'middle' }, centre),
      h('text', { x: C, y: C + 14, 'text-anchor': 'middle', class: 'donut-total' }, money(total, { compact: total >= 1e9 })));
  }

  // One tooltip for every mark with data-tip, by pointer or keyboard.
  const main = document.getElementById('main');
  const tip = document.getElementById('tip');
  function showTip(event) {
    const target = event.target.closest?.('[data-tip]');
    if (!target) { tip.hidden = true; return; }
    tip.replaceChildren(...target.dataset.tip.split('\n').map((line) => h('div', null, line)));
    tip.hidden = false;
    const box = target.getBoundingClientRect();
    const x = event.clientX ?? box.left + box.width / 2;
    const y = event.clientY ?? box.top;
    tip.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${Math.max(8, y - tip.offsetHeight - 12)}px`;
  }
  const hideTip = () => { tip.hidden = true; };
  main.addEventListener('pointermove', showTip);
  main.addEventListener('focusin', showTip);
  main.addEventListener('pointerleave', hideTip);
  main.addEventListener('focusout', hideTip);

  window.UI = { h, icon, tile, color, fmt, toast, attempt, download, field, select, segmented, dialog, incomeSpentChart, balanceChart, donut, hideTip };
})();
