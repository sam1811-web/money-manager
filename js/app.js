/* The screens. */
(function () {
  'use strict';
  const C = Core;
  const { h, icon, tile, fmt, toast, attempt, download, field, select, segmented, dialog } = UI;
  const { entryDialog, settleDialog, accountDialog, categoryDialog, budgetDialog, FREQ_LABEL, TYPE_LABEL } = Dialogs;
  const main = document.getElementById('main');

  const view = {
    month: C.monthOf(C.toISO(new Date())), tab: 'daily', period: 'month', type: '', categoryId: '', accountId: '', text: '', limit: 100, filters: false,
    statType: 'expense', statPeriod: 'month',
  };
  const NO_FILTERS = { type: '', categoryId: '', accountId: '', text: '', limit: 100, filters: false };
  const S = () => Store.state;
  const today = () => C.toISO(new Date());
  const thisMonth = () => C.monthOf(today());
  const money = (n, opts) => C.formatMoney(n, S().currency, opts);
  const net = (n) => (n < 0 ? '−' : '') + money(Math.abs(n));
  const find = (list, id) => list.find((i) => i.id === id);

  // ---------- shared pieces ----------
  const button = (label, onclick, cls = '', props) => h('button', { type: 'button', class: cls, onclick, ...props }, label);
  const card = (title, action, ...body) => h('section', { class: 'card' },
    title && h('div', { class: 'card-head' }, h('h2', null, title), action), body);
  const empty = (emoji, text, label, run) => h('div', { class: 'empty' }, h('span', { class: 'empty-icon', 'aria-hidden': 'true' }, emoji),
    h('p', null, text), label && button(label, run));

  /** The coloured top of every page: one bar with a title and round buttons, then tabs. */
  const band = (...body) => h('header', { class: 'band' }, h('div', { class: 'wrap' }, body));
  const bar = (left, title, right) => h('div', { class: 'bar' }, h('div', { class: 'bar-side' }, left), title, h('div', { class: 'bar-side end' }, right));
  const roundButton = (name, label, onclick, props) => button(icon(name), onclick, 'round', { 'aria-label': label, ...props });
  const subPage = (title) => band(bar(h('a', { class: 'round', href: '#settings', 'aria-label': 'Back to More' }, icon('prev')), h('h1', null, title)));
  const tabs = (label, options, value, onpick) => { const el = segmented(label, options, value, onpick); el.classList.add('tabs'); return el; };

  /** Three figures in a row under the top, always in view. */
  const strip = (items) => h('div', { class: 'strip' }, h('dl', { class: 'wrap' },
    items.map(([label, value, cls]) => h('div', null, h('dt', null, label), h('dd', { class: `num ${cls || ''}` }, value)))));
  const monthStrip = (m) => strip([['Income', money(m.income), 'income'], ['My expenses', money(m.spent), 'expense'], ['Total', net(m.net)]]);

  function monthNav(byYear, left, right) {
    const go = (n) => () => { view.month = C.addMonths(view.month, byYear ? n * 12 : n); view.limit = 100; render(); };
    const unit = byYear ? 'year' : 'month';
    return bar(left, h('div', { class: 'month-nav' },
      roundButton('prev', `Previous ${unit}`, go(-1), { 'data-keep': 'prev' }),
      h('h1', null, byYear ? view.month.slice(0, 4) : fmt.month(view.month)),
      roundButton('next', `Next ${unit}`, go(1), { 'data-keep': 'next' })), right);
  }

  const inOut = (m) => h('span', { class: 'in-out num' },
    h('span', { class: m.income ? 'income' : 'zero' }, m.income ? `+${money(m.income)}` : money(0)),
    h('span', { class: m.spent ? 'expense' : 'zero' }, m.spent ? `−${money(m.spent)}` : money(0)));

  function describe(t) {
    const s = S();
    if (t.type === 'transfer') return { icon: '🔁', color: 0, title: t.note || 'Transfer', sub: `${find(s.accounts, t.accountId).name} to ${find(s.accounts, t.toAccountId).name}` };
    const c = find(s.categories, t.categoryId);
    const waiting = (t.split || []).reduce((n, p) => n + (p.paidOn ? 0 : p.amount), 0);
    return { icon: c.icon, color: c.color, title: t.note || c.name, sub: [
      t.split && `👥 ${waiting ? `${money(waiting)} to get back` : 'All paid back'}`, t.note && c.name, find(s.accounts, t.accountId).name,
    ].filter(Boolean).join(' · ') };
  }
  const signed = (t) => ({ income: '+', expense: '−', transfer: '' }[t.type] + money(t.amount));

  function row(t, onclick, sub) {
    const d = describe(t);
    return h('li', null, h('button', { type: 'button', class: 'row', onclick },
      tile(d.icon, d.color),
      h('span', { class: 'what' }, h('span', { class: 'title' }, d.title), h('span', { class: 'sub' }, sub || d.sub, t.photo && ' · 📷')),
      h('span', { class: `num ${t.type}` }, signed(t))));
  }
  const entryRow = (t) => row(t, () => entryDialog({ existing: t }));

  function byDay(items, withYear) {
    const days = new Map();
    for (const t of items) days.has(t.date) ? days.get(t.date).push(t) : days.set(t.date, [t]);
    return [...days].map(([date, list]) => {
      const sum = (type) => list.reduce((n, t) => n + (t.type === type ? t.amount : 0), 0);
      return h('section', { class: 'day card flat' },
        h('h3', null, h('span', { class: 'day-num' }, String(Number(date.slice(8)))),
          h('span', { class: 'day-name' }, date === today() ? 'Today' : fmt.weekday(date), withYear && h('span', null, ` ${fmt.full(date)}`)),
          inOut({ income: sum('income'), spent: sum('expense') })),
        h('ul', { class: 'rows' }, list.map(entryRow)));
    });
  }

  function meter(spent, budget, label) {
    return h('div', { class: `meter${spent > budget ? ' over' : ''}`, role: 'img', 'aria-label': label },
      h('span', { style: { width: `${Math.min(100, (spent / budget) * 100)}%` } }));
  }

  // ---------- summary ----------
  function headline(b, m) {
    if (!b.budget) {
      return [h('p', { class: 'hero-label' }, m.net < 0 ? 'Spent more than came in' : 'Kept this month'),
        h('p', { class: 'hero-num' }, money(Math.abs(m.net))),
        h('p', { class: 'hero-note' }, 'Set monthly budgets to see what you can still spend each day.'),
        button('Set budgets', budgetDialog, 'on-band')];
    }
    const over = b.left < 0;
    const used = Math.round((b.spent / b.budget) * 100);
    const now = ((b.day - 0.5) / b.days) * 100;
    const perDay = b.isCurrent && !over && (b.daysLeft === 1 ? 'Today is the last day of the month.' : `About ${money(b.perDay)} a day for the next ${b.daysLeft} days.`);
    return [h('p', { class: 'hero-label' }, over ? 'Over budget by' : view.month >= thisMonth() ? 'Left to spend' : 'Stayed under budget by'),
      h('p', { class: 'hero-num' }, money(Math.abs(b.left))),
      h('p', { class: 'hero-note' }, perDay || `${money(b.spent)} of ${money(b.budget)} budget used.`),
      h('div', { class: `pace${over ? ' over' : ''}`, role: 'img', 'aria-label': `${used}% of the budget used${b.isCurrent ? `, day ${b.day} of ${b.days}` : ''}` },
        h('div', { class: 'pace-track' }, h('span', { class: 'pace-fill', style: { width: `${Math.min(100, used)}%` } })),
        b.isCurrent && h('span', { class: 'pace-now', style: { left: `${now}%`, '--shift': `${-now}%` } }, h('span', null, `Day ${b.day} of ${b.days}`)))];
  }

  function friends() {
    const people = C.friendDebts(S(), today());
    if (!people.length) return null;
    return card('Friends owe you', h('span', { class: 'num title' }, money(people.reduce((n, p) => n + p.amount, 0))),
      h('ul', { class: 'rows' }, people.map((p) => h('li', null, h('button', { type: 'button', class: 'row', onclick: () => settleDialog(p) },
        h('span', { class: 'tile initial', 'aria-hidden': 'true' }, [...p.name][0].toUpperCase()),
        h('span', { class: 'what' }, h('span', { class: 'title' }, p.name), h('span', { class: 'sub' }, p.bills.length === 1 ? `1 bill, ${fmt.short(p.bills[0].date)}` : `${p.bills.length} bills`)),
        h('span', { class: 'num' }, money(p.amount)), icon('next'))))));
  }

  function favourites() {
    const list = S().favorites;
    const add = (f) => () => {
      dlg.close_();
      attempt(() => Store.commit((s) => { s.tx.push({ ...f, id: C.newId(), date: today(), created: Date.now() }); }),
        `${describe(f).title} ${money(f.amount)} added for today.`, true);
    };
    const dlg = dialog('Favourites', list.length
      ? [h('p', { class: 'hint' }, 'Tap one to add it for today.'), h('ul', { class: 'rows' }, list.map((f) => {
        const item = row(f, add(f));
        item.classList.add('with-edit');
        item.append(button('Edit', () => { dlg.close_(); entryDialog({ existing: f, mode: 'favorite' }); }, 'quiet'));
        return item;
      }))]
      : empty('⭐', 'For things you buy often, such as tea or a train ticket. Add an entry and tick “Also save as a favourite”.'), { save: 'Close' });
  }

  function compareText(m) {
    const isNow = view.month === thisMonth();
    const day = Number(today().slice(8));
    const before = C.monthSummary(S(), C.addMonths(view.month, -1), isNow ? day : 31);
    if (!before.count) return '';
    const diff = (isNow ? C.monthSummary(S(), view.month, day).spent : m.spent) - before.spent;
    return `${diff === 0 ? 'Same as' : `${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than`} ${isNow ? 'this point last month' : 'the month before'}`;
  }

  const openCategory = (id, period) => () => {
    Object.assign(view, NO_FILTERS, { tab: 'daily', period, categoryId: id });
    location.hash = 'entries';
  };

  const ranked = (m, type) => S().categories.filter((c) => c.type === type && m.byCategory[c.id])
    .map((c) => ({ ...c, total: m.byCategory[c.id] })).sort((a, b) => b.total - a.total);

  function shareList(items, total, period) {
    return h('ul', { class: 'shares' }, items.map((c) => {
      const share = (c.total / total) * 100;
      return h('li', null, h('button', { type: 'button', class: 'row', onclick: openCategory(c.id, period) },
        tile(c.icon, c.color), h('span', { class: 'what' }, h('span', { class: 'title' }, c.name),
          h('span', { class: 'share-bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${share}%`, background: UI.color(c.color) } }))),
        h('span', { class: 'amounts num' }, h('span', null, money(c.total)), h('span', { class: 'sub' }, `${share < 1 ? '<1' : Math.round(share)}%`))));
    }));
  }

  const lastMonths = (n) => Array.from({ length: n }, (_, i) => C.addMonths(view.month, i - n + 1))
    .map((month) => ({ month, ...C.monthSummary(S(), month) }));

  function budgetsCard() {
    const s = S();
    const b = C.budgetStatus(s, view.month, today());
    return card('Budgets', b.budget > 0 && button('Edit', budgetDialog, 'quiet'),
      b.items.length ? h('ul', { class: 'budgets' }, b.items.map((i) => {
        const c = find(s.categories, i.id);
        const left = i.budget - i.spent;
        return h('li', null, tile(c.icon, c.color), h('div', null,
          h('div', { class: 'between' }, h('span', { class: 'title' }, i.name),
            h('span', { class: `num status${left < 0 ? ' bad' : ''}` }, left < 0 ? `⚠ Over by ${money(-left)}` : `${money(left)} left`)),
          meter(i.spent, i.budget, `${i.name}: ${money(i.spent)} of ${money(i.budget)} spent`),
          h('span', { class: 'sub' }, `${money(i.spent)} of ${money(i.budget)}`)));
      })) : empty('🎯', 'Decide what each category can cost per month, and see what is left here.', 'Set budgets', budgetDialog));
  }

  const headlineCard = () => h('section', { class: 'card brand-card' },
    headline(C.budgetStatus(S(), view.month, today()), C.monthSummary(S(), view.month)));

  function summaryView() {
    const m = C.monthSummary(S(), view.month);
    const compare = compareText(m);
    const top = ranked(m, 'expense').slice(0, 5);
    return [headlineCard(), friends(),
      card('My spending', h('a', { href: '#stats' }, 'See stats'),
        compare && h('p', { class: 'sub' }, `${compare}.`),
        top.length ? shareList(top, m.spent, 'month') : empty('🌱', 'No spending this month.')),
      budgetsCard()];
  }

  /** What a new user sees before the first entry. */
  function firstSteps() {
    const step = (emoji, color, title, text, run) => h('li', null, h('button', { type: 'button', class: 'row', onclick: run },
      tile(emoji, color), h('span', { class: 'what wrap-text' }, h('span', { class: 'title' }, title), h('span', { class: 'sub' }, text)), icon('next')));
    return card('Start here', null, h('ul', { class: 'rows' },
      step('➕', 3, 'Add your first expense', 'Amount, OK, category, done', () => entryDialog()),
      step('🏦', 1, 'Enter your balances', 'What is in your wallet, bank and cards now', () => { location.hash = 'accounts'; }),
      step('🎯', 2, 'Set monthly budgets', 'See what is left to spend each day', budgetDialog)),
    h('p', { class: 'hint after' }, 'Everything is saved on this device only. Nothing is sent online.'));
  }

  // ---------- entries ----------
  function dailyView() {
    const s = S();
    const results = h('div', { class: 'days' });
    const month = { month: view.month, year: view.month.slice(0, 4), all: '' }[view.period];
    const filtered = () => view.type || view.categoryId || view.accountId || view.text;

    function draw() {
      const items = C.filterTx(s, { ...view, month });
      if (!items.length) {
        results.replaceChildren(filtered()
          ? empty('🔍', 'No entries match your filters.', 'Clear filters', () => { Object.assign(view, NO_FILTERS); render(); })
          : s.tx.length ? empty('🧾', 'No entries here yet.', 'Add entry', () => entryDialog()) : firstSteps());
        return;
      }
      const total = (type) => money(items.reduce((n, t) => n + (t.type === type ? t.amount : 0), 0));
      const showCount = view.filters || filtered() || view.period !== 'month';
      results.replaceChildren(
        ...(showCount ? [h('div', { class: 'card flat card-head' },
          h('p', { class: 'sub' }, `${items.length} ${items.length === 1 ? 'entry' : 'entries'}${filtered() ? `: ${total('expense')} spent, ${total('income')} income` : ''}`),
          button('Export CSV', () => download(`money-${month || 'all'}.csv`, `\uFEFF${C.toCSV(s, items)}`, 'text/csv'), 'quiet'))] : []),
        ...byDay(items.slice(0, view.limit), view.period !== 'month'),
        ...(items.length > view.limit ? [button('Show more', () => { view.limit += 200; draw(); }, 'more')] : []));
    }

    const filter = (key, label, options) => select([['', label], ...options], view[key], {
      'aria-label': label, 'data-keep': key, class: view[key] ? 'on' : '',
      onchange: (e) => { view[key] = e.target.value; e.target.classList.toggle('on', Boolean(view[key])); view.limit = 100; draw(); },
    });
    const group = (type) => s.categories.filter((c) => c.type === type).map((c) => [c.id, `${c.icon} ${c.name}`]);
    draw();
    const owed = C.owedBy(s, today());
    return [(view.filters || filtered() || view.period !== 'month') && h('div', { class: 'filters' },
      h('div', { class: 'search' }, icon('search'), h('input', { type: 'search', placeholder: 'Search notes, categories, amounts', 'aria-label': 'Search entries', 'data-keep': 'text', value: view.text, oninput: (e) => { view.text = e.target.value; view.limit = 100; draw(); } })),
      select([['month', fmt.month(view.month)], ['year', `All of ${view.month.slice(0, 4)}`], ['all', 'All time']], view.period, { 'aria-label': 'Period', 'data-keep': 'period', onchange: (e) => { view.period = e.target.value; render(); } }),
      filter('type', 'All types', Object.entries(TYPE_LABEL)),
      filter('categoryId', 'All categories', [...group('expense'), ...group('income')]),
      filter('accountId', 'All accounts', s.accounts.map((a) => [a.id, a.name]))),
    owed > 0 && button([h('span', null, '👥 Friends owe you'), h('span', { class: 'num' }, money(owed), icon('next'))], () => { view.tab = 'summary'; render(); scrollUp(); }, 'owed'), results];
  }

  function dayDialog(date) {
    const items = C.filterTx(S(), { month: date });
    const dlg = dialog(fmt.day(date), items.length
      ? h('ul', { class: 'rows' }, items.map((t) => row(t, () => { dlg.close_(); entryDialog({ existing: t }); })))
      : empty('🗓️', 'Nothing on this day.'), { save: 'Add entry', onsave: () => { setTimeout(() => entryDialog({ date })); return true; } });
  }

  function calendarView() {
    const days = C.dayTotals(S(), view.month);
    const [y, mo] = view.month.split('-').map(Number);
    const blanks = C.weekday(`${view.month}-01`);
    const short = (n) => money(Math.round(n / 100) * 100, { compact: n >= 1e7 }).replace(/^[^\d]+/, '');
    return h('div', { class: 'card flat calendar' },
      ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => h('span', { class: 'dow', 'aria-hidden': 'true' }, d)),
      Array.from({ length: C.daysInMonth(y, mo) }, (_, i) => {
        const date = `${view.month}-${String(i + 1).padStart(2, '0')}`;
        const d = days[date] || { income: 0, spent: 0 };
        return h('button', {
          type: 'button', class: `cell${date === today() ? ' today' : ''}`, style: i ? null : { 'grid-column-start': blanks + 1 },
          'aria-label': `${fmt.day(date)}. Income ${money(d.income)}, spent ${money(d.spent)}`, onclick: () => dayDialog(date),
        }, h('span', { class: 'cell-day' }, String(i + 1)),
        d.income > 0 && h('span', { class: 'income' }, short(d.income)), d.spent > 0 && h('span', { class: 'expense' }, short(d.spent)));
      }));
  }

  const totalRows = (items) => h('div', { class: 'card flat' }, h('ul', { class: 'rows' }, items.map(({ label, sub, week, now, onclick, ...m }) =>
    h('li', null, h('button', { type: 'button', class: `row${now ? ' now' : ''}${week ? ' week' : ''}`, onclick },
      h('span', { class: 'what' }, h('span', { class: 'title' }, label), sub && h('span', { class: 'sub' }, sub)), inOut(m))))));

  const openMonth = (month) => () => { Object.assign(view, NO_FILTERS, { month, tab: 'daily', period: 'month' }); render(); };

  /** Newest month first. The chosen month also shows its weeks. */
  function monthlyView() {
    const year = view.month.slice(0, 4);
    return totalRows(Array.from({ length: 12 }, (_, i) => `${year}-${String(12 - i).padStart(2, '0')}`)
      .map((month) => ({ ...C.monthSummary(S(), month), month }))
      .filter((m) => m.month <= thisMonth() || m.month === view.month || m.count)
      .flatMap((m) => [
        { ...m, label: fmt.month(m.month).split(' ')[0], now: m.month === thisMonth(), onclick: openMonth(m.month) },
        ...(m.month !== view.month ? [] : C.weeksOf(S(), m.month).filter((w) => w.start <= today() || w.income || w.spent).reverse().map((w) => ({
          ...w, week: true, label: w.start === w.end ? fmt.short(w.start) : `${fmt.short(w.start)} – ${fmt.short(w.end)}`, onclick: openMonth(m.month),
        }))),
      ]));
  }

  function entries() {
    const byYear = view.tab === 'monthly' || (view.tab === 'daily' && view.period === 'year');
    const body = { daily: dailyView, calendar: calendarView, monthly: monthlyView, summary: summaryView }[view.tab]();
    const allTime = view.tab === 'daily' && view.period === 'all';
    const search = (focus) => () => {
      const close = view.tab === 'daily' && view.filters;
      if (close) Object.assign(view, NO_FILTERS, { period: 'month' }); else Object.assign(view, { tab: 'daily', filters: true });
      render();
      if (focus && !close) main.querySelector('input[type=search]').focus();
    };
    const left = roundButton('search', 'Search', search(true), { 'data-keep': 'search' });
    const right = [roundButton('star', 'Favourites', favourites), roundButton('filter', 'Filter', search(false), { 'aria-expanded': String(view.tab === 'daily' && view.filters), 'data-keep': 'filter' })];
    return [[band(allTime ? bar(left, h('h1', null, 'All time'), right) : monthNav(byYear, left, right),
      tabs('View', [['daily', 'Daily'], ['calendar', 'Calendar'], ['monthly', 'Monthly'], ['summary', 'Summary']], view.tab, (v) => { view.tab = v; render(); scrollUp(); })),
    monthStrip(C.monthSummary(S(), allTime ? '' : byYear ? view.month.slice(0, 4) : view.month))], body];
  }

  // ---------- stats ----------
  function stats() {
    const byYear = view.statPeriod === 'year';
    const m = C.monthSummary(S(), byYear ? view.month.slice(0, 4) : view.month);
    const items = ranked(m, view.statType);
    const total = view.statType === 'expense' ? m.spent : m.income;
    const months = lastMonths(6);
    return [band(monthNav(byYear, null, button(byYear ? 'Year' : 'Month', () => { view.statPeriod = byYear ? 'month' : 'year'; render(); }, 'on-band', { 'aria-label': `Showing one ${view.statPeriod}. Switch to one ${byYear ? 'month' : 'year'}`, 'data-keep': 'span' })),
      tabs('Show', [['income', `Income ${money(m.income)}`], ['expense', `Expenses ${money(m.spent)}`]], view.statType, (v) => { view.statType = v; render(); })),
    card('By category', null, items.length
      ? h('div', { class: 'split' }, UI.donut(items, total, view.statType === 'expense' ? 'Spent' : 'Income', money), shareList(items, total, view.statPeriod))
      : empty('📊', `No ${view.statType === 'expense' ? 'spending' : 'income'} in ${byYear ? view.month.slice(0, 4) : fmt.month(view.month)}.`)),
    card(`Six months to ${fmt.month(view.month)}`, null, months.some((x) => x.income || x.spent) ? UI.incomeSpentChart(months, money) : empty('📈', 'Nothing to compare yet.'))];
  }

  // ---------- plan ----------
  function plan() {
    const s = S();
    const rules = s.rules.map((r) => ({ ...r, next: C.nextDate(r) })).sort((x, y) => x.next.localeCompare(y.next));
    return [band(monthNav(false, h('a', { class: 'round', href: '#settings', 'aria-label': 'Back to More' }, icon('prev')))),
      headlineCard(), budgetsCard(),
      card('Repeating entries', null, rules.length
        ? h('ul', { class: 'rows' }, rules.map((r) => row(r, () => entryDialog({ existing: r, mode: 'rule' }), `${FREQ_LABEL[r.freq]}, next on ${fmt.full(r.next)}`)))
        : empty('🔁', 'Rent, salary and subscriptions can add themselves. Add an entry and choose how often it repeats.', 'Add entry', () => entryDialog()))];
  }

  // ---------- accounts ----------
  function accounts() {
    const s = S();
    const bal = C.balances(s, today());
    const values = Object.values(bal);
    const sum = (list) => list.reduce((a, b) => a + b, 0);
    const friendsOwe = C.owedBy(s, today());
    const own = sum(values.filter((v) => v > 0)) + friendsOwe;
    const owe = Math.abs(sum(values.filter((v) => v < 0)));
    const kindColor = { cash: 6, bank: 1, card: 2, ewallet: 3, savings: 5, investment: 7, loan: 8 };
    const signedMoney = (n) => h('span', { class: `num${n < 0 ? ' expense' : n > 0 ? ' income' : ' zero'}` }, net(n));
    const seeEntries = (a) => () => { Object.assign(view, NO_FILTERS, { tab: 'daily', period: 'all', accountId: a.id, filters: true }); location.hash = 'entries'; };
    const groups = Object.entries(C.ACCOUNT_KINDS).map(([kind, [emoji, label]]) => ({ kind, emoji, label, list: s.accounts.filter((a) => a.kind === kind) })).filter((g) => g.list.length);
    return [[band(bar(null, h('h1', null, 'Accounts'), roundButton('plus', 'Add account', () => accountDialog()))),
      strip([['I have', money(own), 'income'], ['I owe', money(owe), 'expense'], ['Total', net(own - owe)]])],
    h('div', { class: 'days' }, groups.map((g) => h('section', { class: 'card flat group' },
      h('h2', null, h('span', null, g.label), signedMoney(sum(g.list.map((a) => bal[a.id])))),
      h('ul', { class: 'rows' }, g.list.map((a) => h('li', null, h('button', { type: 'button', class: 'row', onclick: () => accountDialog(a, seeEntries(a)) },
        tile(g.emoji, kindColor[g.kind]), h('span', { class: 'what' }, h('span', { class: 'title' }, a.name)), signedMoney(bal[a.id])))))))),
    friends(),
    s.accounts.length > 1 && button('Move money between accounts', () => entryDialog({ type: 'transfer' })),
    card('Total over twelve months', null, UI.balanceChart(C.balanceTrend(s, today()), (n, o) => (n < 0 ? '−' : '') + money(Math.abs(n), o)))];
  }

  // ---------- settings ----------
  async function backup() {
    const photos = {};
    try {
      for (const t of S().tx) {
        const data = t.photo && await Photos.get(t.photo);
        if (data) photos[t.photo] = data;
      }
    } catch {
      toast("Your receipt photos couldn't be read, so no backup was made. Reload the page and try again.");
      return;
    }
    const saved = await download(`money-manager-backup-${today()}.json`, JSON.stringify({ ...S(), photos }), 'application/json');
    if (saved) toast('Backup saved.');
  }

  async function restore(file) {
    let data;
    let photos;
    try {
      const raw = JSON.parse(await file.text());
      data = C.validateState(raw);
      photos = Object.entries(raw.photos || {}).filter(([, p]) => Photos.isPhoto(p));
    } catch (error) {
      toast(error instanceof SyntaxError ? "That file isn't a Money Manager backup." : `That backup can't be used. ${error.message}`);
      return;
    }
    dialog('Replace your data?', h('p', null, `The backup has ${data.tx.length} entries and ${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}. It replaces the ${S().tx.length} entries you have now.`), {
      save: 'Replace data', danger: true,
      onsave: () => {
        const ok = attempt(() => Store.commit((s) => { Object.assign(s, data); C.postDue(s, today()); }), 'Backup restored.', true);
        if (ok) Promise.all(photos.map(([id, p]) => Photos.put(id, p))).catch(() => toast("Your entries were restored, but some photos couldn't be saved."));
        return ok;
      },
    });
  }

  async function earlierVersions() {
    let copies;
    try { copies = await Copies.list(); } catch { toast("Earlier versions couldn't be opened in this browser."); return; }
    const dlg = dialog('Earlier versions', copies.length ? [
      h('p', { class: 'hint' }, 'The app keeps a copy for each of the last 14 days you used it. Tap one to go back to it.'),
      h('ul', { class: 'rows' }, copies.map((c) => h('li', null, h('button', { type: 'button', class: 'row', onclick: () => {
        dlg.close_();
        dialog('Go back to this version?', h('p', null, `Your data will be as it was on ${fmt.full(c.day)}, with ${count(c.state.tx.length)}. You have ${count(S().tx.length)} now.`), {
          save: 'Go back', onsave: () => attempt(() => Store.commit((s) => { Object.assign(s, c.state); C.postDue(s, today()); }), 'Earlier version restored.', true),
        });
      } }, h('span', { class: 'what' }, h('span', { class: 'title' }, c.day === today() ? 'Today' : fmt.full(c.day)), h('span', { class: 'sub' }, count(c.state.tx.length))), icon('next'))))),
    ] : empty('🗂️', 'The first copy is made when you add an entry.'), { save: 'Close' });
  }
  const count = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

  function dataCard(picker) {
    const s = S();
    const first = s.tx.reduce((a, t) => (!a || t.date < a ? t.date : a), '');
    return card('Your data', null,
      h('div', { class: 'saved' }, tile(s.tx.length ? '✅' : '📒', 6), h('div', { class: 'what wrap-text' },
        h('span', { class: 'title' }, s.tx.length ? `${count(s.tx.length)} saved in this app` : 'Nothing saved yet'),
        h('span', { class: 'sub' }, s.tx.length ? `From ${fmt.full(first)}. Every change saves by itself.` : 'Every entry you add saves by itself.'))),
      h('div', { class: 'buttons' },
        button('See all entries', () => { Object.assign(view, NO_FILTERS, { tab: 'daily', period: 'all' }); location.hash = 'entries'; }, 'primary'),
        button('Earlier versions', earlierVersions), button('Download backup', backup), button('Restore backup', () => picker.click()),
        s.tx.length > 0 && button('Export for Excel', () => download('money-all.csv', `\uFEFF${C.toCSV(s, C.filterTx(s))}`, 'text/csv')), picker),
      h('p', { class: 'hint after' }, 'Your data is on this device only. Uninstalling the app or clearing browser data deletes it, so download a backup now and then and keep it somewhere else.'));
  }

  function installCard() {
    if (!Install.offer) return null;
    return card('Install the app', null,
      h('p', null, 'Put Money Manager on your home screen. It opens full screen and works without internet.'),
      Install.ready ? button('Install', () => Install.run(), 'primary')
        : h('p', { class: 'hint' }, Install.isApple ? 'On iPhone or iPad: open this page in Safari and tap the Share button (it may be inside the ••• menu, or press and hold the address). Then tap Add to Home Screen.'
          : 'On Android: open this page in Chrome, tap the three-dot menu, then Add to Home screen or Install app.'));
  }

  function settings() {
    const s = S();
    const item = (emoji, color, title, sub, go) => h('li', null, h(typeof go === 'string' ? 'a' : 'button',
      { class: 'row', ...(typeof go === 'string' ? { href: go } : { type: 'button', onclick: go }) },
      tile(emoji, color), h('span', { class: 'what' }, h('span', { class: 'title' }, title), h('span', { class: 'sub' }, sub)), icon('next')));
    const owed = C.owedBy(s, today());
    const group = (title, ...items) => h('section', { class: 'card flat group' }, h('h2', null, title), h('ul', { class: 'rows' }, items));
    return [band(bar(null, h('h1', null, 'More'))), installCard(), h('div', { class: 'days' },
      group('Entries',
        item('👥', 7, 'Friends who owe me', owed ? money(owed) : 'Nobody right now', () => { Object.assign(view, NO_FILTERS, { tab: 'summary', period: 'month' }); location.hash = 'entries'; }),
        item('🎯', 2, 'Budgets and repeating entries', `${s.categories.filter((c) => c.budget > 0).length} budgets, ${s.rules.length} repeating`, '#plan'),
        item('⭐', 4, 'Favourites', 'Add things you buy often in one tap', favourites),
        item('🏷️', 5, 'Categories', 'Names, icons and colours', '#categories')),
      group('App',
        item('🗂️', 6, 'Backup and my data', s.tx.length ? `${count(s.tx.length)} saved` : 'Nothing saved yet', '#data'),
        item('🎨', 1, 'Currency and style', `${C.CURRENCIES[s.currency]}, light or dark, app colour`, '#look')))];
  }

  function look() {
    const s = S();
    const currency = field('Currency', select(Object.entries(C.CURRENCIES).map(([k, v]) => [k, `${v} (${k})`]), s.currency, {
      'data-keep': 'currency', onchange: (e) => attempt(() => Store.commit((st) => { st.currency = e.target.value; }), 'Currency changed.'),
    }), 'Changes the symbol only. Amounts are not converted.');
    const theme = h('div', { class: 'field' }, h('p', { class: 'label' }, 'Appearance'),
      segmented('Appearance', [['', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']], document.documentElement.dataset.theme || '', Store.setTheme));
    const colours = h('fieldset', { class: 'field' }, h('legend', null, 'App colour'),
      h('div', { class: 'color-pick' }, Object.entries(Store.COLORS).map(([name, value]) => h('label', null,
        h('input', { type: 'radio', name: 'app-colour', checked: document.documentElement.dataset.color === name, onchange: () => Store.setColor(name) }),
        h('span', { style: { '--dot': value } }, { navy: 'Dark blue', blue: 'Bright blue' }[name] || name[0].toUpperCase() + name.slice(1))))));
    return [subPage('Currency and style'), card(null, null, h('div', { class: 'pair roomy' }, currency, theme), colours)];
  }

  function categories() {
    const s = S();
    const list = (type) => h('div', { class: 'chips' }, s.categories.filter((c) => c.type === type)
      .map((c) => h('button', { type: 'button', class: 'chip', onclick: () => categoryDialog(c) }, tile(c.icon, c.color), c.name)));
    return [subPage('Categories'),
      card('Expenses', button('Add category', () => categoryDialog(), 'quiet'), list('expense')),
      card('Income', null, list('income'))];
  }

  function data() {
    const s = S();
    const picker = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (e) => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; } });
    return [subPage('Backup and my data'),
      dataCard(picker),
      card('Erase everything', null, h('p', null, 'Deletes all entries, photos, earlier versions, budgets, accounts and categories from this app.'),
        button('Erase everything', () => dialog('Erase everything?', h('p', null, `This deletes ${s.tx.length} entries, their photos and all your settings. It can't be undone, so download a backup first if you may want them again.`), {
          save: 'Erase everything', danger: true,
          onsave: () => {
            const ok = attempt(() => Store.commit((st) => { Object.assign(st, C.defaultState()); }), 'Everything was erased.');
            if (ok) { clearTimeout(copyTimer); Promise.all([Photos.clear(), Copies.clear()]).catch(() => toast("Entries were erased, but photos couldn't be. Clear this site's data in your browser.")); }
            return ok;
          },
        }), 'danger-text'))];
  }

  // ---------- page ----------
  const pages = { entries, stats, plan, accounts, settings, look, categories, data };
  const currentPage = () => (Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'entries');

  /** Back to the top. On phones `main` scrolls; on computers the page does. */
  const scrollUp = () => { main.scrollTop = 0; scrollTo(0, 0); };

  function render() {
    // Keep keyboard focus on the same control after redrawing.
    const keep = main.contains(document.activeElement) && document.activeElement.dataset.keep;
    const page = currentPage();
    UI.hideTip();
    const [top, ...body] = pages[page]();
    main.replaceChildren(h('div', { class: 'top' }, top), h('div', { class: 'wrap content' },
      Store.problem && h('p', { class: 'problem', role: 'alert' }, Store.problem), body));
    for (const a of document.querySelectorAll('nav a')) {
      const inMore = a.hash === '#settings' && ['look', 'categories', 'data'].includes(page);
      if (a.hash === `#${page}` || inMore) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    if (keep) main.querySelector(`[data-keep="${keep}"]`)?.focus();
  }

  for (const a of document.querySelectorAll('nav a')) a.prepend(icon(a.hash.slice(1)));
  const add = document.getElementById('add');
  add.prepend(icon('plus'));
  add.addEventListener('click', () => entryDialog());
  window.addEventListener('hashchange', () => { render(); scrollUp(); main.focus({ preventScroll: true }); });
  Store.onChange(render);
  Store.onChange(Install.protect);
  let copyTimer;
  const saveCopy = () => { if (!Store.missing) Copies.save(today(), S()).catch(() => {}); };
  Store.onChange(() => { clearTimeout(copyTimer); copyTimer = setTimeout(saveCopy, 800); });
  Install.onChange(() => { if (currentPage() === 'settings') render(); });

  // Add repeating entries that fell due, at start and when the app is reopened on a later day.
  let checkedOn = '';
  function catchUp() {
    const day = today();
    if (document.hidden || checkedOn === day) return;
    if (checkedOn && view.month === C.monthOf(checkedOn)) view.month = C.monthOf(day);
    checkedOn = day;
    if (S().rules.some((r) => C.nextDate(r) <= day)) {
      let added = 0;
      attempt(() => Store.commit((s) => { added = C.postDue(s, day); }),
        () => added && `${added} repeating ${added === 1 ? 'entry was' : 'entries were'} added.`);
    } else render();
  }
  document.addEventListener('visibilitychange', catchUp);
  render();
  catchUp();
  // The home-screen icon's "Add entry" shortcut.
  if (new URLSearchParams(location.search).has('add')) {
    history.replaceState(null, '', location.pathname);
    entryDialog();
  }

  // iPhones can leave the whole page pushed up after the keyboard closes or the app reopens. Put it back.
  const settlePage = () => setTimeout(() => {
    if (matchMedia('(max-width: 700px)').matches && !document.activeElement?.matches('input, select')) scrollTo(0, 0);
  }, 60);
  for (const event of ['focusout', 'pageshow', 'visibilitychange']) window.addEventListener(event, settlePage);

  // The loading screen stays just long enough to be seen, then fades out.
  const splash = document.getElementById('splash');
  setTimeout(() => {
    splash.classList.add('done');
    setTimeout(() => splash.remove(), 300);
  }, Math.max(0, 1100 - performance.now()));

  /** If the saved data is gone or unreadable, bring back the newest automatic copy. */
  async function recover() {
    const copies = await Copies.list();
    if (Store.missing && copies.length) {
      const ok = attempt(() => Store.commit((s) => { Object.assign(s, copies[0].state); C.postDue(s, today()); }),
        `Your data was missing, so the copy from ${fmt.full(copies[0].day)} was brought back.`);
      if (ok) { Store.clearProblem(); render(); }
    } else if (S().tx.length) saveCopy();
    // Photos used by an earlier version stay too, so going back brings them along.
    await Photos.tidy([S(), ...copies.map((c) => c.state)].flatMap((s) => s.tx.map((t) => t.photo)).filter(Boolean));
  }
  recover().catch(() => {});
})();
