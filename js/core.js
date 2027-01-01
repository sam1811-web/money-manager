/* Money logic only: no screen code here, so it can be tested with `node --test`.
 *
 * Amounts are whole numbers of 1/100 of a currency unit (¥500 is 50000), for
 * every currency. That avoids decimal rounding errors, and switching currency
 * never changes stored data. Dates are local "YYYY-MM-DD" strings.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CURRENCIES = {
    INR: 'Indian rupee', JPY: 'Japanese yen', USD: 'US dollar', EUR: 'Euro', GBP: 'British pound',
    AUD: 'Australian dollar', CAD: 'Canadian dollar', SGD: 'Singapore dollar', PHP: 'Philippine peso',
    CNY: 'Chinese yuan', THB: 'Thai baht',
  };
  const TYPES = ['expense', 'income', 'transfer'];
  const FREQS = ['weekly', 'monthly', 'yearly'];
  const ACCOUNT_KINDS = {
    cash: ['💵', 'Cash'], bank: ['🏦', 'Bank'], card: ['💳', 'Credit card'], ewallet: ['📱', 'UPI or e-wallet'],
    savings: ['🐷', 'Savings'], investment: ['📈', 'Investment'], loan: ['📄', 'Loan'],
  };
  // Looks for the built-in categories: emoji and colour number (0 is grey, 1-8 are in styles.css).
  const LOOKS = {
    groceries: ['🛒', 6], 'eating-out': ['🍜', 2], transport: ['🚃', 1], rent: ['🏠', 7], utilities: ['💡', 4],
    shopping: ['🛍️', 5], health: ['💊', 8], fun: ['🎬', 3], other: ['📦', 0], salary: ['💼', 1], 'other-income': ['🎁', 3],
  };
  const MAX_AMOUNT = 1e13; // 100 billion units; sums stay exact well past this

  const decimalsFor = (currency) => (currency === 'JPY' ? 0 : 2);

  // Equal shares and daily amounts are kept to whole yen and whole rupees.
  const roundingUnit = (currency) => (currency === 'JPY' || currency === 'INR' ? 100 : 1);

  // ---------- dates ----------
  const pad = (n) => String(n).padStart(2, '0');
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const monthOf = (iso) => iso.slice(0, 7);

  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    return y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
  }

  function addMonths(month, n) {
    const [y, m] = month.split('-').map(Number);
    const i = y * 12 + (m - 1) + n;
    return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
  }

  /** Date of the nth repeat (0 = start). The 31st becomes the last day of short months. */
  function occurrence(start, freq, n) {
    const [y, m, d] = start.split('-').map(Number);
    if (freq === 'weekly') return new Date(Date.UTC(y, m - 1, d + 7 * n)).toISOString().slice(0, 10);
    const month = addMonths(monthOf(start), freq === 'yearly' ? 12 * n : n);
    const [yy, mm] = month.split('-').map(Number);
    return `${month}-${pad(Math.min(d, daysInMonth(yy, mm)))}`;
  }

  function nextDate(rule) {
    let n = 0;
    let date = rule.start;
    while (rule.lastDate && date <= rule.lastDate) date = occurrence(rule.start, rule.freq, ++n);
    return date;
  }

  // ---------- amounts ----------
  /** Works out a sum such as "1200+350*2", or null. A plain amount works too. */
  function evaluate(text, currency) {
    const s = String(text).normalize('NFKC').replace(/[\s¥$€£₹]/g, '').replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/');
    if (!/[+\-*/]/.test(s)) return parseAmount(s, currency);
    const parts = s.split(/([+\-*/])/);
    const numbers = [];
    for (let i = 0; i < parts.length; i += 2) {
      let n = parts[i];
      if (/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(n)) n = n.replace(/,/g, '');
      if (!/^\d+(\.\d+)?$/.test(n)) return null;
      numbers.push(Number(n));
    }
    // Multiply and divide first, then add up what is left.
    const terms = [numbers[0]];
    for (let i = 1; i < numbers.length; i++) {
      const op = parts[2 * i - 1];
      if (op === '*') terms[terms.length - 1] *= numbers[i];
      else if (op === '/') terms[terms.length - 1] /= numbers[i];
      else terms.push(op === '-' ? -numbers[i] : numbers[i]);
    }
    const total = terms.reduce((a, b) => a + b, 0);
    const value = decimalsFor(currency) === 0 ? Math.round(total) * 100 : Math.round(total * 100);
    return Number.isSafeInteger(value) && value >= 0 && value <= MAX_AMOUNT ? value : null;
  }

  /** Text to stored amount, or null if it isn't a clear amount. */
  function parseAmount(text, currency, { allowNegative = false } = {}) {
    // NFKC turns full-width digits from a Japanese keyboard into normal ones.
    let s = String(text).normalize('NFKC').replace(/[\s¥$€£₹]/g, '').replace(/−/g, '-');
    let sign = 1;
    if (allowNegative && s.startsWith('-')) { sign = -1; s = s.slice(1); }
    // Commas must look like thousands separators, so "12,50" is refused, not read as 1250.
    if (s.includes(',')) {
      if (!/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(s)) return null;
      s = s.replace(/,/g, '');
    }
    const match = /^(\d+)(?:\.(\d+))?$/.exec(s);
    if (!match) return null;
    const fraction = match[2] || '';
    if (fraction.length > decimalsFor(currency)) return null;
    const value = Number(match[1]) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(value) || value > MAX_AMOUNT) return null;
    return value === 0 ? 0 : sign * value;
  }

  const formatters = {};
  function formatMoney(amount, currency, { compact = false } = {}) {
    const key = currency + compact;
    const digits = decimalsFor(currency);
    formatters[key] ||= new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', { // en-IN writes 1,00,000
      style: 'currency', currency, currencyDisplay: 'narrowSymbol',
      ...(compact
        ? { notation: 'compact', maximumFractionDigits: 1, minimumFractionDigits: 0 }
        : { minimumFractionDigits: digits, maximumFractionDigits: digits, trailingZeroDisplay: 'stripIfInteger' }),
    });
    return formatters[key].format(amount / 100);
  }

  const amountForInput = (amount, currency) => (amount / 100).toFixed(
    amount % 100 ? 2 : decimalsFor(currency)).replace(/\.00$/, '');

  // ---------- state ----------
  const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2));

  function defaultState() {
    const cat = (id, name, type) => ({ id, name, type, budget: 0, icon: LOOKS[id][0], color: LOOKS[id][1] });
    return {
      version: 2,
      currency: 'INR',
      accounts: [{ id: 'cash', name: 'Cash', kind: 'cash', opening: 0 }, { id: 'bank', name: 'Bank', kind: 'bank', opening: 0 }],
      categories: [
        cat('groceries', 'Groceries', 'expense'), cat('eating-out', 'Eating out', 'expense'),
        cat('transport', 'Transport', 'expense'), cat('rent', 'Rent', 'expense'),
        cat('utilities', 'Utilities & phone', 'expense'), cat('shopping', 'Shopping', 'expense'),
        cat('health', 'Health', 'expense'), cat('fun', 'Fun', 'expense'),
        cat('other', 'Other', 'expense'),
        cat('salary', 'Salary', 'income'), cat('other-income', 'Other income', 'income'),
      ],
      tx: [],
      rules: [],
      favorites: [],
    };
  }

  const FALLBACK = { expense: 'other', income: 'other-income' };

  /** Checks saved or restored data, keeping known fields only. Throws if it can't be trusted.
   *  Data from the first version of the app is upgraded: missing icons, colours and so on are filled in. */
  function validateState(raw) {
    const fail = (why) => { throw new Error(why); };
    const list = (v, name) => (Array.isArray(v) ? v : fail(`The ${name} list is missing.`));
    const str = (v, name) => (typeof v === 'string' && v ? v : fail(`A ${name} is missing.`));
    const int = (v, name) => (Number.isSafeInteger(v) && Math.abs(v) <= MAX_AMOUNT ? v : fail(`A ${name} is not valid.`));
    const date = (v) => (isDate(v) ? v : fail('A date is not valid.'));
    const unique = (items, name) => (new Set(items.map((i) => i.id)).size === items.length
      ? items : fail(`Two ${name} share the same ID.`));

    if (!raw || typeof raw !== 'object' || ![1, 2].includes(raw.version)) fail('This is not a Money Manager backup.');
    if (!Object.hasOwn(CURRENCIES, raw.currency)) fail('The currency is not supported.');

    const accounts = unique(list(raw.accounts, 'account').map((a) => ({
      id: str(a?.id, 'account ID'), name: str(a.name, 'account name'), opening: int(a.opening, 'starting balance'),
      kind: Object.hasOwn(ACCOUNT_KINDS, a.kind) ? a.kind : Object.hasOwn(ACCOUNT_KINDS, a.id) ? a.id : 'bank',
    })), 'accounts');
    if (!accounts.length) fail('There are no accounts.');

    const categories = unique(list(raw.categories, 'category').map((c, i) => ({
      id: str(c?.id, 'category ID'), name: str(c.name, 'category name'),
      type: c.type === 'income' || c.type === 'expense' ? c.type : fail('A category type is not valid.'),
      budget: Math.max(0, int(c.budget, 'budget')),
      icon: typeof c.icon === 'string' && c.icon && c.icon.length <= 12 ? c.icon : LOOKS[c.id]?.[0] || '🏷️',
      color: Number.isInteger(c.color) && c.color >= 0 && c.color <= 8 ? c.color : LOOKS[c.id]?.[1] ?? (i % 8) + 1,
    })), 'categories');
    for (const type of ['expense', 'income']) {
      if (!categories.some((c) => c.id === FALLBACK[type] && c.type === type)) fail('A built-in category is missing.');
    }

    const accountIds = new Set(accounts.map((a) => a.id));
    const categoryType = new Map(categories.map((c) => [c.id, c.type]));
    const entry = (t) => {
      if (!TYPES.includes(t?.type)) fail('An entry type is not valid.');
      const out = {
        id: str(t.id, 'entry ID'), type: t.type, amount: int(t.amount, 'amount'),
        accountId: accountIds.has(t.accountId) ? t.accountId : fail('An entry uses an unknown account.'),
        note: typeof t.note === 'string' ? t.note : '',
      };
      if (out.amount < 0 || (out.amount === 0 && !t.split)) fail('An amount is not valid.');
      if (t.type === 'transfer') {
        if (!accountIds.has(t.toAccountId) || t.toAccountId === t.accountId) fail('A transfer is not valid.');
        out.toAccountId = t.toAccountId;
      } else {
        if (categoryType.get(t.categoryId) !== t.type) fail('An entry uses an unknown category.');
        out.categoryId = t.categoryId;
      }
      return out;
    };
    const split = (t) => {
      if (t.split === undefined) return {};
      if (t.type !== 'expense' || !list(t.split, 'shared bill').length) fail('A shared bill is not valid.');
      return { split: t.split.map((p) => {
        const out = { name: str(p?.name, 'friend name'), amount: int(p.amount, 'share') };
        if (out.amount <= 0) fail('A share is not valid.');
        if (!p.paidOn) return out;
        return { ...out, paidOn: date(p.paidOn), paidTo: accountIds.has(p.paidTo) ? p.paidTo : fail('A repayment uses an unknown account.') };
      }) };
    };
    const tx = unique(list(raw.tx, 'entry').map((t) => ({
      ...entry(t), ...split(t), date: date(t.date), created: Number.isFinite(t.created) ? t.created : 0,
      ...(typeof t.photo === 'string' && t.photo ? { photo: t.photo } : {}),
    })), 'entries');
    const rules = unique(list(raw.rules, 'repeating entry').map((r) => ({
      ...entry(r), start: date(r.start), freq: FREQS.includes(r.freq) ? r.freq : fail('A repeat setting is not valid.'),
      lastDate: r.lastDate ? date(r.lastDate) : '',
    })), 'repeating entries');

    const favorites = unique(list(raw.favorites ?? [], 'favourite').map(entry), 'favourites');

    return { version: 2, currency: raw.currency, accounts, categories, tx, rules, favorites };
  }

  // ---------- shared bills ----------
  /* A shared bill is an expense whose `amount` is your own share. `split` lists what each
   * friend owes: { name, amount } and, once they pay you back, { paidOn, paidTo }. */
  const friendsPart = (t) => (t.split || []).reduce((n, p) => n + p.amount, 0);

  /** Shares a total equally. `fixed` has a set amount, or null for an equal share, per friend.
   *  Anything that doesn't divide evenly goes to you. `mine` is negative if the set amounts are too big. */
  function splitShares(total, fixed, currency) {
    const unit = roundingUnit(currency);
    const rest = total - fixed.reduce((n, a) => n + (a ?? 0), 0);
    const equal = fixed.filter((a) => a === null).length;
    const each = Math.max(0, Math.floor(rest / (equal + 1) / unit) * unit);
    return { amounts: fixed.map((a) => a ?? each), mine: rest - each * equal };
  }

  const nameKey = (name) => name.normalize('NFKC').trim().toLowerCase();

  /** Who still owes you, largest first, with the bills that make it up. */
  function friendDebts(state, today) {
    const people = new Map();
    for (const t of state.tx) {
      if (t.date > today) continue;
      for (const p of t.split || []) {
        if (p.paidOn && p.paidOn <= today) continue;
        const key = nameKey(p.name);
        if (!people.has(key)) people.set(key, { name: p.name, amount: 0, bills: [] });
        const person = people.get(key);
        person.amount += p.amount;
        person.bills.push({ id: t.id, date: t.date, amount: p.amount });
      }
    }
    return [...people.values()].sort((a, b) => b.amount - a.amount);
  }

  const owedBy = (state, today) => friendDebts(state, today).reduce((n, p) => n + p.amount, 0);

  const openShares = (state, name, ids) => state.tx.filter((t) => t.split && ids.includes(t.id))
    .flatMap((t) => t.split.filter((p) => !p.paidOn && nameKey(p.name) === nameKey(name)).map((p) => ({ t, p })));

  /** Records that a friend paid back their share of these bills. */
  function settle(state, name, ids, paidTo, paidOn) {
    for (const { p } of openShares(state, name, ids)) Object.assign(p, { paidOn, paidTo });
  }

  /** The friend won't pay, so their share becomes your own spending. */
  function coverShare(state, name, ids) {
    for (const { t, p } of openShares(state, name, ids)) {
      t.amount += p.amount;
      t.split = t.split.filter((other) => other !== p);
      if (!t.split.length) delete t.split;
    }
  }

  /** Adds every repeating entry due up to today. Safe to run again. Returns how many were added. */
  function postDue(state, today) {
    const existing = new Set(state.tx.map((t) => t.id));
    let added = 0;
    for (const rule of state.rules) {
      for (let date = nextDate(rule); date <= today; date = nextDate(rule)) {
        const { start, freq, lastDate, ...entry } = rule;
        const id = `${rule.id}:${date}`;
        if (!existing.has(id)) {
          state.tx.push({ ...entry, id, date, created: Date.now() });
          added++;
        }
        rule.lastDate = date;
      }
    }
    return added;
  }

  // ---------- summaries ----------
  const sum = (items) => items.reduce((total, t) => total + t.amount, 0);

  /** Balance of each account up to and including `today`. */
  function balances(state, today) {
    const out = Object.fromEntries(state.accounts.map((a) => [a.id, a.opening]));
    for (const t of state.tx) {
      if (t.date > today) continue;
      out[t.accountId] += t.type === 'income' ? t.amount : -t.amount;
      if (t.type === 'transfer') out[t.toAccountId] += t.amount;
      // You paid the friends' part too. It comes back when they repay you.
      for (const p of t.split || []) {
        out[t.accountId] -= p.amount;
        if (p.paidOn && p.paidOn <= today) out[p.paidTo] += p.amount;
      }
    }
    return out;
  }

  /** Income and spending for a month ("2027-01") or a year ("2027"). Transfers are neither. */
  function monthSummary(state, month, throughDay = 31) {
    const items = state.tx.filter((t) => t.date.startsWith(month) && Number(t.date.slice(8)) <= throughDay);
    const income = sum(items.filter((t) => t.type === 'income'));
    const expenses = items.filter((t) => t.type === 'expense');
    const byCategory = {};
    for (const t of items) if (t.categoryId) byCategory[t.categoryId] = (byCategory[t.categoryId] || 0) + t.amount;
    const spent = sum(expenses);
    return { income, spent, net: income - spent, byCategory, count: items.length };
  }

  /** How a month stands against the budgets. Only categories with a budget count. */
  function budgetStatus(state, month, today) {
    const { byCategory } = monthSummary(state, month);
    const items = state.categories.filter((c) => c.type === 'expense' && c.budget > 0)
      .map((c) => ({ id: c.id, name: c.name, budget: c.budget, spent: byCategory[c.id] || 0 }));
    const budget = items.reduce((n, i) => n + i.budget, 0);
    const spent = items.reduce((n, i) => n + i.spent, 0);
    const left = budget - spent;
    const [y, m] = month.split('-').map(Number);
    const days = daysInMonth(y, m);
    const isCurrent = monthOf(today) === month;
    const day = Number(today.slice(8));
    const daysLeft = isCurrent ? days - day + 1 : 0; // today counts
    const unit = roundingUnit(state.currency);
    const perDay = isCurrent && left > 0 ? Math.floor(left / daysLeft / unit) * unit : 0;
    return { items, budget, spent, left, days, day, isCurrent, daysLeft, perDay };
  }

  const addTo = (bucket, t) => {
    if (t.type === 'income') bucket.income += t.amount;
    if (t.type === 'expense') bucket.spent += t.amount;
  };

  /** Income and spending for each day of a month that has any. */
  function dayTotals(state, month) {
    const out = {};
    for (const t of state.tx) if (t.date.startsWith(month)) addTo(out[t.date] ||= { income: 0, spent: 0 }, t);
    return out;
  }

  const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 is Sunday

  /** The Sunday-to-Saturday weeks of a month, cut at the month's ends so they add up to its total. */
  function weeksOf(state, month) {
    const totals = dayTotals(state, month);
    const [y, m] = month.split('-').map(Number);
    const weeks = [];
    for (let d = 1; d <= daysInMonth(y, m); d++) {
      const date = `${month}-${pad(d)}`;
      if (!weeks.length || weekday(date) === 0) weeks.push({ start: date, end: date, income: 0, spent: 0 });
      const week = weeks.at(-1);
      week.end = date;
      week.income += totals[date]?.income || 0;
      week.spent += totals[date]?.spent || 0;
    }
    return weeks;
  }

  /** Total of all accounts, plus what friends owe you, at the end of each of the last `count` months. */
  function balanceTrend(state, today, count = 12) {
    return Array.from({ length: count }, (_, i) => {
      const month = addMonths(monthOf(today), i - count + 1);
      const end = month === monthOf(today) ? today : `${month}-31`;
      return { month, total: Object.values(balances(state, end)).reduce((a, b) => a + b, 0) + owedBy(state, end) };
    });
  }

  const usesAccount = (t, id) => t.accountId === id || t.toAccountId === id || Boolean(t.split?.some((p) => p.paidTo === id));

  function filterTx(state, { month = '', type = '', categoryId = '', accountId = '', text = '' } = {}) {
    const names = new Map([...state.categories, ...state.accounts].map((i) => [i.id, i.name]));
    const words = text.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
    return state.tx.filter((t) => {
      if (month && !t.date.startsWith(month)) return false;
      if (type && t.type !== type) return false;
      if (categoryId && t.categoryId !== categoryId) return false;
      if (accountId && !usesAccount(t, accountId)) return false;
      if (!words.length) return true;
      const hay = [t.note, names.get(t.categoryId), names.get(t.accountId), names.get(t.toAccountId), t.amount / 100,
        ...(t.split ? [(t.amount + friendsPart(t)) / 100, ...t.split.map((p) => p.name)] : [])]
        .join(' ').normalize('NFKC').toLowerCase();
      return words.every((w) => hay.includes(w));
    }).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  }

  /** Removes a category, moving its entries to the built-in "Other". */
  function removeCategory(state, id) {
    const category = state.categories.find((c) => c.id === id);
    if (!category || Object.values(FALLBACK).includes(id)) return false;
    for (const t of [...state.tx, ...state.rules, ...state.favorites]) if (t.categoryId === id) t.categoryId = FALLBACK[category.type];
    state.categories = state.categories.filter((c) => c.id !== id);
    return true;
  }

  const accountInUse = (state, id) => [...state.tx, ...state.rules, ...state.favorites]
    .some((t) => usesAccount(t, id));

  function toCSV(state, items) {
    const names = new Map([...state.categories, ...state.accounts].map((i) => [i.id, i.name]));
    const cell = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop a note running as a spreadsheet formula
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = items.map((t) => [
      t.date, t.type, names.get(t.categoryId), names.get(t.accountId), names.get(t.toAccountId),
      amountForInput(t.amount, state.currency), state.currency,
      t.split ? amountForInput(t.amount + friendsPart(t), state.currency) : '',
      (t.split || []).map((p) => `${p.name} ${amountForInput(p.amount, state.currency)}${p.paidOn ? ' (paid back)' : ''}`).join('; '), t.note,
    ]);
    return [['Date', 'Type', 'Category', 'Account', 'To account', 'Amount', 'Currency', 'Total you paid', 'Split with', 'Note'], ...rows]
      .map((r) => r.map(cell).join(',')).join('\r\n');
  }

  return {
    friendsPart, splitShares, nameKey, friendDebts, owedBy, settle, coverShare,
    CURRENCIES, FREQS, ACCOUNT_KINDS, evaluate, dayTotals, weekday, weeksOf, balanceTrend, FALLBACK, decimalsFor, toISO, monthOf, isDate, addMonths, daysInMonth, occurrence, nextDate,
    parseAmount, formatMoney, amountForInput, newId, defaultState, validateState, postDue, balances,
    monthSummary, budgetStatus, filterTx, removeCategory, accountInUse, toCSV,
  };
});
