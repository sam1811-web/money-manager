/* The forms for adding and editing things. */
(function () {
  'use strict';
  const C = Core;
  const { h, icon, tile, fmt, toast, attempt, field, select, segmented, dialog } = UI;
  const S = () => Store.state;
  const today = () => C.toISO(new Date());
  const money = (n, opts) => C.formatMoney(n, S().currency, opts);
  const nameOf = (list, id) => list.find((i) => i.id === id)?.name ?? '';

  const FREQ_LABEL = { weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };
  const TYPE_LABEL = { expense: 'Expense', income: 'Income', transfer: 'Transfer' };
  const EMOJI = ['🛒', '🍜', '🍱', '☕', '🍺', '🍰', '🚃', '🚗', '⛽', '🚲', '✈️', '🏨', '🏠', '💡', '💧', '📱', '🌐', '🛍️', '👕', '👟', '💄', '💇', '💊', '🏥', '🦷', '🏋️', '⚽', '🎬', '🎮', '🎵', '📚', '🎓', '👶', '🐶', '🐱', '🎁', '💐', '🎉', '🔧', '🧹', '🪑', '💻', '🧾', '🏛️', '🛡️', '🙏', '💼', '💰', '📈', '🏦', '📦', '🏷️'];

  const amountInput = (value) => h('input', { type: 'text', inputmode: C.decimalsFor(S().currency) ? 'decimal' : 'numeric', autocomplete: 'off', value });
  const amountError = () => (C.decimalsFor(S().currency) ? 'Enter an amount, such as 12.50.' : 'Enter a whole amount, such as 1200.');

  /** Number pad for typing an amount or a sum. `ok` runs when the amount is finished. */
  function keypad(input, ok) {
    const press = (key) => {
      if (key === '⌫') input.value = input.value.slice(0, -1);
      else if (key === '=') {
        const value = C.evaluate(input.value, S().currency);
        if (value !== null) input.value = C.amountForInput(value, S().currency);
      } else input.value += key;
      input.dispatchEvent(new Event('input'));
    };
    const keys = ['+', '-', '×', '÷', '7', '8', '9', '=', '4', '5', '6', C.decimalsFor(S().currency) ? '.' : '000', '1', '2', '3', '⌫', '00', '0'];
    const names = { '⌫': 'Delete last digit', '÷': 'Divide', '×': 'Multiply', '-': 'Minus', '+': 'Plus', '=': 'Work out' };
    return h('div', { class: 'keypad' }, keys.map((k) => h('button', { type: 'button', class: /^[\d.]/.test(k) ? '' : 'op', 'aria-label': names[k], onclick: () => press(k) }, k)),
      h('button', { type: 'button', class: 'primary ok', onclick: ok }, 'OK'));
  }

  function photoField(entry) {
    const el = h('div', { class: 'photo' });
    el.photo = entry?.photo || '';
    const picker = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
      const file = picker.files[0];
      picker.value = '';
      if (!file) return;
      try {
        const { id, data } = await Photos.add(file);
        el.photo = id;
        show(data);
      } catch { toast("That photo couldn't be added. Try a JPEG or PNG picture."); }
    } });
    function show(data) {
      el.replaceChildren(picker, ...(el.photo ? [
        data ? h('a', { href: data, download: 'receipt.jpg', title: 'Download photo' }, h('img', { src: data, alt: 'Receipt' })) : h('span', { class: 'hint' }, 'The photo is not in this browser.'),
        h('button', { type: 'button', class: 'quiet', onclick: () => { el.photo = ''; show(); } }, 'Remove photo'),
      ] : [h('button', { type: 'button', onclick: () => picker.click() }, '📷 Add receipt photo')]));
    }
    show();
    if (el.photo) Photos.get(el.photo).then((data) => show(Photos.isPhoto(data) && data), () => {});
    return el;
  }

  const friendNames = () => {
    const names = new Map();
    for (const t of S().tx.slice().reverse()) for (const p of t.split || []) if (!names.has(C.nameKey(p.name))) names.set(C.nameKey(p.name), p.name);
    return names;
  };

  /** "Split with friends": who was there and what each one owes. `getTotal` reads the amount box. */
  function splitField(existing, getTotal, ontoggle) {
    const currency = S().currency;
    const known = friendNames();
    // `amount` is null for an equal share, or a set amount.
    let people = (existing?.split || []).map((p) => ({ ...p }));
    const equal = C.splitShares(existing ? existing.amount + C.friendsPart(existing) : 0, people.map((p) => (p.paidOn ? p.amount : null)), currency).amounts;
    if (people.every((p, i) => p.amount === equal[i])) people.forEach((p) => { if (!p.paidOn) p.amount = null; });

    const toggle = h('input', { type: 'checkbox', checked: people.length > 0, onchange: () => { body.hidden = !toggle.checked; ontoggle(); if (toggle.checked) name.focus(); } });
    const name = h('input', { type: 'text', maxlength: 40, autocomplete: 'off', placeholder: 'Name, or several: Asha, Ravi', 'aria-label': "Friend's name",
      onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(name.value); } } });
    const recent = h('div', { class: 'chips' });
    const rows = h('ul', { class: 'split-rows' });
    const mine = h('span', { class: 'num' });
    const error = h('p', { class: 'hint error', role: 'alert' });
    const body = h('div', { class: 'split-body', hidden: !people.length },
      h('div', { class: 'split-add' }, name, h('button', { type: 'button', onclick: () => { add(name.value); name.focus(); } }, 'Add')),
      recent, rows, h('p', { class: 'between split-mine' }, h('span', null, 'My share (my expense)'), mine), error);

    function add(text) {
      for (const part of text.split(/[,、，]/)) {
        const clean = part.trim();
        if (clean && !people.some((p) => C.nameKey(p.name) === C.nameKey(clean))) people.push({ name: known.get(C.nameKey(clean)) || clean, amount: null });
      }
      name.value = '';
      draw();
    }

    function refresh() {
      const { amounts, mine: own } = C.splitShares(getTotal() || 0, people.map((p) => p.amount), currency);
      people.forEach((p, i) => { if (p.amount === null && p.input) p.input.value = amounts[i] ? C.amountForInput(amounts[i], currency) : ''; });
      mine.textContent = own < 0 ? '–' : money(own);
      error.textContent = own < 0 && getTotal() ? "Your friends' shares add up to more than the total." : '';
    }

    function draw() {
      rows.replaceChildren(...people.map((p) => {
        p.input = amountInput(p.amount === null ? '' : C.amountForInput(p.amount, currency));
        p.input.setAttribute('aria-label', `${p.name}'s share`);
        p.input.disabled = Boolean(p.paidOn);
        p.input.addEventListener('input', () => {
          p.bad = false;
          p.amount = p.input.value.trim() ? C.parseAmount(p.input.value, currency) : null;
          if (p.input.value.trim() && p.amount === null) { p.bad = true; p.amount = 0; }
          p.input.setAttribute('aria-invalid', String(p.bad));
          refresh();
        });
        return h('li', null, h('span', { class: 'what' }, h('span', { class: 'title' }, p.name), p.paidOn && h('span', { class: 'sub' }, `Paid back ${fmt.short(p.paidOn)}`)), p.input,
          p.paidOn
            ? h('button', { type: 'button', class: 'quiet', 'aria-label': `Mark ${p.name} as not paid`, onclick: () => { delete p.paidOn; delete p.paidTo; draw(); } }, 'Undo')
            : h('button', { type: 'button', class: 'round quiet', 'aria-label': `Remove ${p.name}`, onclick: () => { people = people.filter((o) => o !== p); draw(); } }, icon('close')));
      }));
      const others = [...known.values()].filter((n) => !people.some((p) => C.nameKey(p.name) === C.nameKey(n))).slice(0, 8);
      recent.replaceChildren(...others.map((n) => h('button', { type: 'button', class: 'chip name', onclick: () => add(n) }, `+ ${n}`)));
      recent.hidden = !others.length;
      refresh();
    }
    draw();

    const el = h('div', { class: 'split-box' }, h('label', { class: 'check' }, toggle, h('span', { class: 'what wrap-text' }, h('span', { class: 'title' }, 'Split with friends'), h('span', { class: 'sub' }, 'You paid for everyone. Only your share counts as your expense.'))), body);
    el.refresh = refresh;
    el.active = () => toggle.checked;
    /** Returns { mine, split }, or null after showing what is wrong. */
    el.read = (total) => {
      if (name.value.trim()) add(name.value);
      const { amounts, mine: own } = C.splitShares(total, people.map((p) => p.amount), currency);
      const bad = people.find((p, i) => p.bad || amounts[i] <= 0);
      const problem = !people.length ? 'Add at least one friend, or turn off the split.'
        : own < 0 ? "Your friends' shares add up to more than the total."
          : bad ? `Enter an amount for ${bad.name}.` : '';
      error.textContent = problem;
      if (problem) { (bad?.input || name).focus(); return null; }
      return { mine: own, split: people.map((p, i) => ({ name: p.name, amount: amounts[i], ...(p.paidOn ? { paidOn: p.paidOn, paidTo: p.paidTo } : {}) })) };
    };
    return el;
  }

  /** One friend's unpaid bills: mark them paid back, or take the cost yourself. */
  function settleDialog(person) {
    let ids = person.bills.map((b) => b.id);
    const sum = () => person.bills.filter((b) => ids.includes(b.id)).reduce((n, b) => n + b.amount, 0);
    const total = h('p', { class: 'settle-total num' }, money(person.amount));
    const error = h('p', { class: 'hint error', role: 'alert' });
    const bills = h('ul', { class: 'rows' }, person.bills.map((b) => {
      const t = S().tx.find((x) => x.id === b.id);
      return h('li', null, h('label', { class: 'check bill' },
        h('input', { type: 'checkbox', checked: true, onchange: (e) => { ids = e.target.checked ? [...ids, b.id] : ids.filter((id) => id !== b.id); total.textContent = money(sum()); error.textContent = ''; } }),
        h('span', { class: 'what' }, h('span', { class: 'title' }, t.note || nameOf(S().categories, t.categoryId)), h('span', { class: 'sub' }, fmt.full(b.date))),
        h('span', { class: 'num' }, money(b.amount))));
    }));
    const account = field('Money went to', select(S().accounts.map((a) => [a.id, `${C.ACCOUNT_KINDS[a.kind][0]} ${a.name}`]), S().tx.find((t) => t.id === person.bills[0].id).accountId));
    const date = field('Paid back on', h('input', { type: 'date', max: today(), value: today() }));
    const chosen = () => { error.textContent = ids.length ? '' : 'Choose at least one bill.'; return ids.length > 0; };
    dialog(`${person.name} owes you`, [total, bills, error, h('div', { class: 'pair' }, account, date)], {
      save: 'Mark as paid back',
      onsave() {
        if (!chosen()) return false;
        const day = date.control.value;
        const latest = person.bills.filter((b) => ids.includes(b.id)).map((b) => b.date).sort().at(-1);
        if (!date.error(!C.isDate(day) ? 'Enter a date.' : day > today() ? "The date can't be in the future." : day < latest ? "The date can't be before the bill." : '')) return false;
        const amount = sum();
        return attempt(() => Store.commit((s) => C.settle(s, person.name, ids, account.control.value, day)), `${person.name} paid back ${money(amount)}.`, true);
      },
      remove: {
        label: "Won't be paid back",
        run() {
          if (!chosen()) return false;
          const amount = sum();
          return attempt(() => Store.commit((s) => C.coverShare(s, person.name, ids)), `${money(amount)} is now counted as your own spending.`, true);
        },
      },
    });
  }

  /** Adds or edits an entry. `mode` can also be "rule" (repeating) or "favorite". */
  function entryDialog({ existing, mode = 'entry', date: startDate, type: startType } = {}) {
    const s = S();
    const isRule = mode === 'rule';
    const isFavorite = mode === 'favorite';
    const isEntry = mode === 'entry';
    const last = s.tx.reduce((a, b) => (!a || b.created > a.created ? b : a), null);
    let type = existing?.type || startType || 'expense';
    const picked = { expense: '', income: '', [type]: existing?.categoryId || '' };

    const phone = matchMedia('(max-width: 700px), (pointer: coarse)').matches;
    const line = (...args) => { const el = field(...args); el.classList.add('line'); return el; };
    const pick = (name) => line({ category: 'Category', account: 'Account', toAccount: 'To' }[name], h('button', { type: 'button', class: 'pick', onclick: () => open(name) }));

    const amount = line('Amount', amountInput(existing ? C.amountForInput(existing.amount + C.friendsPart(existing), s.currency) : ''));
    amount.classList.add('amount');
    if (phone) amount.control.setAttribute('inputmode', 'none'); // use our keypad, not the phone's
    amount.control.addEventListener('input', () => {
      amount.control.setAttribute('aria-invalid', 'false');
      const value = /[+\-−×÷*/＋－]/.test(amount.control.value) ? C.evaluate(amount.control.value, s.currency) : null;
      amount.hint(value === null ? '' : `= ${money(value)}`);
      split?.refresh();
    });
    amount.control.addEventListener('focus', () => { if (phone) open('amount'); });
    amount.control.addEventListener('click', () => { if (phone) open('amount'); });
    amount.control.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !existing) { e.preventDefault(); amountDone(); } });

    const category = pick('category');
    const account = pick('account');
    const toAccount = pick('toAccount');
    const accounts = { account: existing?.accountId || (s.accounts.find((a) => a.id === last?.accountId) || s.accounts[0]).id };
    accounts.toAccount = existing?.toAccountId || s.accounts.find((a) => a.id !== accounts.account)?.id || accounts.account;

    const repeat = select([...(isRule ? [] : [['', 'Just once']]), ...Object.entries(FREQ_LABEL)], existing?.freq || '', { 'aria-label': 'Repeat' });
    const showRepeat = isRule || (isEntry && !existing);
    const date = line(isRule ? 'Starts on' : 'Date', h('input', { type: 'date', value: (isRule ? existing.start : existing?.date) || startDate || today() }));
    if (showRepeat) date.control.after(repeat);
    const notes = [...new Set(s.tx.slice(-500).reverse().map((t) => t.note).filter(Boolean))].slice(0, 60);
    const note = line('Note', h('input', { type: 'text', maxlength: 200, autocomplete: 'off', list: 'past-notes', value: existing?.note || '' }));
    note.append(h('datalist', { id: 'past-notes' }, notes.map((n) => h('option', { value: n }))));
    const photo = isEntry && photoField(existing);
    const star = h('input', { type: 'checkbox' });
    const starRow = isEntry && h('label', { class: 'check' }, star, h('span', null, 'Also save as a favourite, to add it with one tap'));
    const split = isEntry && splitField(existing, () => C.evaluate(amount.control.value, s.currency), () => { open(''); sync(); });
    const splitting = () => Boolean(split && type === 'expense' && split.active());

    // The lower part of the form: the number pad, or the choices for the row that was tapped.
    const panel = h('div', { class: 'panel', hidden: true });
    const rows = { amount, category, account, toAccount };
    let dlg;
    function open(name) {
      for (const [key, el] of Object.entries(rows)) el.classList.toggle('active', key === name);
      panel.hidden = !name;
      dlg?.classList.toggle('picking', Boolean(name));
      if (!name) { panel.replaceChildren(); return; }
      const choice = (item, emoji, color, chosen, run) => h('button', { type: 'button', class: 'cat', 'aria-pressed': String(chosen), style: { '--tile': UI.color(color) },
        onclick: () => { run(); rows[name].error(''); sync(); open(''); } }, tile(emoji, color), h('span', { class: 'cat-name' }, item.name));
      const body = name === 'amount' ? keypad(amount.control, amountDone) : h('div', { class: 'cat-grid' }, name === 'category'
        ? s.categories.filter((c) => c.type === type).map((c) => choice(c, c.icon, c.color, picked[type] === c.id, () => { picked[type] = c.id; }))
        : s.accounts.map((a) => choice(a, C.ACCOUNT_KINDS[a.kind][0], 1, accounts[name] === a.id, () => { accounts[name] = a.id; })));
      panel.replaceChildren(h('div', { class: 'panel-head' }, h('span', null, rows[name].querySelector('label').textContent),
        h('button', { type: 'button', class: 'round', 'aria-label': 'Close choices', onclick: () => open('') }, icon('close'))), body);
    }

    /** OK on the number pad: finish the sum and move on to what is still missing. */
    function amountDone() {
      const value = C.evaluate(amount.control.value, s.currency);
      if (!amount.error(value > 0 ? '' : amountError())) return;
      amount.control.value = C.amountForInput(value, s.currency);
      split?.refresh();
      const missing = type !== 'transfer' && !picked[type];
      if (missing && !phone) category.control.focus();
      open(missing ? 'category' : '');
    }

    function sync() {
      const transfer = type === 'transfer';
      category.hidden = transfer;
      toAccount.hidden = !transfer;
      account.querySelector('label').textContent = transfer ? 'From' : 'Account';
      amount.dataset.type = type;
      if (split) {
        // A shared bill is a one-off, so it can't repeat or be a favourite.
        split.hidden = type !== 'expense';
        starRow.hidden = repeat.hidden = splitting();
        amount.querySelector('label').textContent = splitting() ? 'Total paid' : 'Amount';
      }
      const chosen = s.categories.find((c) => c.id === picked[type]);
      category.control.textContent = chosen ? `${chosen.icon} ${chosen.name}` : 'Choose';
      category.control.classList.toggle('unset', !chosen);
      for (const key of ['account', 'toAccount']) {
        const a = s.accounts.find((x) => x.id === accounts[key]);
        rows[key].control.textContent = `${C.ACCOUNT_KINDS[a.kind][0]} ${a.name}`;
      }
    }
    sync();

    function save() {
      const value = C.evaluate(amount.control.value, s.currency);
      if (!amount.error(value > 0 ? '' : amountError())) return false;
      if (type !== 'transfer' && !picked[type]) {
        category.error('Choose a category.');
        open('category');
        return false;
      }
      if (type === 'transfer' && !toAccount.error(accounts.toAccount === accounts.account ? 'Choose two different accounts.' : '')) return false;
      const day = date.control.value;
      if (!isFavorite && !date.error(C.isDate(day) ? '' : 'Enter a date.')) return false;
      const freq = showRepeat && !splitting() ? repeat.value : '';
      if (freq && day !== existing?.start && day < `${C.addMonths(C.monthOf(today()), -12)}-01`
        && !date.error('Repeating entries can start up to a year ago.')) return false;

      const shared = splitting() ? split.read(value) : { mine: value };
      if (!shared) return false;
      if (shared.split?.some((p) => p.paidOn && p.paidOn < day) && !date.error('A friend paid this back before that date.')) return false;

      const entry = {
        type, amount: shared.mine, accountId: accounts.account, note: note.control.value.trim(),
        ...(type === 'transfer' ? { toAccountId: accounts.toAccount } : { categoryId: picked[type] }),
      };
      const id = existing?.id || C.newId();
      let message = isFavorite ? 'Favourite saved.' : shared.split
        ? `Saved. Your share is ${money(shared.mine)}, and friends owe you ${money(shared.split.reduce((n, p) => n + (p.paidOn ? 0 : p.amount), 0))}.` : `${money(value)} saved.`;
      return attempt(() => Store.commit((st) => {
        if (star.checked && !splitting()) st.favorites.push({ ...entry, id: C.newId() });
        if (isFavorite) {
          st.favorites = st.favorites.map((f) => (f.id === id ? { ...entry, id } : f));
        } else if (freq) {
          const rule = { ...entry, id, start: day, freq, lastDate: existing?.lastDate || '' };
          if (isRule) st.rules = st.rules.map((r) => (r.id === id ? rule : r));
          else st.rules.push(rule);
          const added = C.postDue(st, today());
          // The photo belongs to the first entry only.
          const first = photo?.photo && st.tx.find((t) => t.id === `${id}:${day}`);
          if (first) first.photo = photo.photo;
          message = `Repeating entry saved. Next: ${fmt.full(C.nextDate(rule))}.${added > 1 ? ` ${added} entries were added up to today.` : ''}`;
        } else {
          const item = { ...entry, id, date: day, created: existing?.created || Date.now(), ...(photo.photo ? { photo: photo.photo } : {}), ...(shared.split ? { split: shared.split } : {}) };
          if (existing) st.tx = st.tx.map((t) => (t.id === id ? item : t));
          else st.tx.push(item);
        }
      }), () => message);
    }

    const key = { rule: 'rules', favorite: 'favorites', entry: 'tx' }[mode];
    dlg = dialog(isRule ? 'Edit repeating entry' : isFavorite ? 'Edit favourite' : existing ? 'Edit entry' : 'Add entry', [
      segmented('Type', [['income', 'Income'], ['expense', 'Expense'], ['transfer', 'Transfer']], type, (v) => {
        type = v;
        sync();
        if (category.classList.contains('active')) open(type === 'transfer' ? '' : 'category');
      }),
      h('div', { class: 'lines' }, !isFavorite && date, amount, category, account, toAccount, note),
      split, photo, starRow,
    ], {
      cls: 'entry', panel,
      onsave: save,
      also: isEntry && !existing && { label: 'Save and add another', run: () => entryDialog({ date: date.control.value, type }) },
      remove: existing && {
        label: 'Delete',
        run: () => attempt(() => Store.commit((st) => { st[key] = st[key].filter((t) => t.id !== existing.id); }),
          isRule ? 'Repeating entry deleted. Entries already added were kept.' : isFavorite ? 'Favourite deleted.' : 'Entry deleted.', true),
      },
    });
    if (phone) {
      // Typing elsewhere needs the room that the number pad takes.
      dlg.querySelector('.dialog-body').addEventListener('focusin', (e) => {
        if (e.target !== amount.control && e.target.matches('input:not([type=radio]), select')) open('');
      });
    }
    if (!existing) {
      amount.control.focus();
      open(phone ? 'amount' : 'category');
    }
  }

  function nameField(list, existing, ofType) {
    const el = field('Name', h('input', { type: 'text', maxlength: 40, autocomplete: 'off', value: existing?.name || '' }));
    el.read = () => {
      const name = el.control.value.trim();
      const taken = list.some((i) => i.id !== existing?.id && (!ofType || i.type === ofType()) && i.name.toLowerCase() === name.toLowerCase());
      return el.error(!name ? 'Enter a name.' : taken ? 'That name is already used.' : '') ? name : null;
    };
    return el;
  }

  function accountDialog(existing, seeEntries) {
    const name = nameField(S().accounts, existing);
    const kind = field('Kind', select(Object.entries(C.ACCOUNT_KINDS).map(([k, [emoji, label]]) => [k, `${emoji} ${label}`]), existing?.kind || 'bank'));
    const opening = field('Starting balance', amountInput(C.amountForInput(existing?.opening || 0, S().currency)),
      'What it held before your first entry. Use a minus sign for money you owe, such as on a card or loan.');
    opening.control.setAttribute('inputmode', 'text'); // number pads often have no minus sign
    const dlg = dialog(existing ? 'Edit account' : 'Add account', [seeEntries && h('button', { type: 'button', onclick: () => { dlg.close_(); seeEntries(); } }, 'See its entries'),
      h('div', { class: 'pair' }, name, kind), opening], {
      onsave() {
        const n = name.read();
        if (n === null) return false;
        const value = C.parseAmount(opening.control.value || '0', S().currency, { allowNegative: true });
        if (!opening.error(value === null ? amountError() : '')) return false;
        const fields = { name: n, kind: kind.control.value, opening: value };
        return attempt(() => Store.commit((s) => {
          if (existing) Object.assign(s.accounts.find((a) => a.id === existing.id), fields);
          else s.accounts.push({ id: C.newId(), ...fields });
        }), 'Account saved.');
      },
      remove: existing && S().accounts.length > 1 && {
        label: 'Delete',
        run() {
          if (C.accountInUse(S(), existing.id)) {
            name.error('This account has entries. Delete them or move them to another account first.');
            return false;
          }
          return attempt(() => Store.commit((s) => { s.accounts = s.accounts.filter((a) => a.id !== existing.id); }), 'Account deleted.', true);
        },
      },
    });
  }

  function categoryDialog(existing) {
    const type = field('Type', select([['expense', 'Expense'], ['income', 'Income']], existing?.type || 'expense'));
    const name = nameField(S().categories, existing, () => existing?.type || type.control.value);
    const builtIn = existing && Object.values(C.FALLBACK).includes(existing.id);
    let chosen = existing?.icon || '🏷️';
    let hue = existing?.color ?? (S().categories.length % 8) + 1;
    const colorNames = ['Grey', 'Blue', 'Orange', 'Aqua', 'Yellow', 'Pink', 'Green', 'Violet', 'Red'];
    const radios = (legend, cls, items, current, pick, draw) => h('fieldset', { class: 'field' }, h('legend', null, legend),
      h('div', { class: cls }, items.map((v, i) => h('label', null,
        h('input', { type: 'radio', name: cls, checked: v === current, 'aria-label': legend === 'Colour' ? colorNames[i] : v, onchange: () => pick(v) }), draw(v)))));
    dialog(existing ? 'Edit category' : 'Add category', [
      h('div', { class: 'pair' }, name, !existing && type),
      radios('Icon', 'emoji-grid', EMOJI.includes(chosen) ? EMOJI : [chosen, ...EMOJI], chosen, (v) => { chosen = v; }, (v) => h('span', null, v)),
      radios('Colour', 'swatches', [0, 1, 2, 3, 4, 5, 6, 7, 8], hue, (v) => { hue = v; }, (v) => h('span', { style: { background: UI.color(v) } })),
      builtIn && h('p', { class: 'hint' }, "This category can't be deleted. It holds entries from categories you delete."),
    ], {
      onsave() {
        const n = name.read();
        if (n === null) return false;
        const fields = { name: n, icon: chosen, color: hue };
        return attempt(() => Store.commit((s) => {
          if (existing) Object.assign(s.categories.find((c) => c.id === existing.id), fields);
          else s.categories.push({ id: C.newId(), type: type.control.value, budget: 0, ...fields });
        }), 'Category saved.');
      },
      remove: existing && !builtIn && {
        label: 'Delete',
        run: () => attempt(() => Store.commit((s) => { C.removeCategory(s, existing.id); }),
          `Category deleted. Its entries are now in ${nameOf(S().categories, C.FALLBACK[existing.type])}.`, true),
      },
    });
  }

  function budgetDialog() {
    const fields = S().categories.filter((c) => c.type === 'expense').map((c) => {
      const el = field(`${c.icon} ${c.name}`, amountInput(c.budget ? C.amountForInput(c.budget, S().currency) : ''));
      el.categoryId = c.id;
      return el;
    });
    dialog('Monthly budgets', [h('p', { class: 'hint' }, 'The same amounts apply every month. Leave a category blank to skip it.'),
      h('div', { class: 'pair' }, fields)], {
      onsave() {
        const values = {};
        for (const el of fields) {
          const value = el.control.value.trim() ? C.parseAmount(el.control.value, S().currency) : 0;
          if (!el.error(value === null ? amountError() : '')) return false;
          values[el.categoryId] = value;
        }
        return attempt(() => Store.commit((s) => {
          for (const c of s.categories) if (c.id in values) c.budget = values[c.id];
        }), 'Budgets saved.');
      },
    });
  }

  window.Dialogs = { entryDialog, settleDialog, accountDialog, categoryDialog, budgetDialog, FREQ_LABEL, TYPE_LABEL };
})();
