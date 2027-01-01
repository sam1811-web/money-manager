// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');

const tx = (o) => ({ id: C.newId(), type: 'expense', amount: 100, accountId: 'cash', note: '', created: 0,
  ...(o.type === 'transfer' ? {} : { categoryId: o.type === 'income' ? 'salary' : 'groceries' }), ...o });

test('amounts: reads clear amounts and refuses unclear ones', () => {
  assert.equal(C.parseAmount('1,200', 'JPY'), 120000);
  assert.equal(C.parseAmount('１２００', 'JPY'), 120000);
  assert.equal(C.parseAmount('¥ 500', 'JPY'), 50000);
  assert.equal(C.parseAmount('1,00,000', 'INR'), 10000000);
  assert.equal(C.parseAmount('0.1', 'USD') + C.parseAmount('0.2', 'USD'), C.parseAmount('0.3', 'USD'));
  assert.equal(C.parseAmount('19.99', 'USD'), 1999);
  assert.equal(C.parseAmount('-50', 'USD', { allowNegative: true }), -5000);
  for (const bad of ['', 'abc', '12,50', '1.234', '-5', '1e5', '99999999999999999']) {
    assert.equal(C.parseAmount(bad, 'USD'), null, bad);
  }
  assert.equal(C.parseAmount('10.5', 'JPY'), null);
});

test('amounts: formatting, and editing round-trips', () => {
  assert.equal(C.formatMoney(120000, 'JPY'), '¥1,200');
  assert.equal(C.formatMoney(1999, 'USD'), '$19.99');
  for (const v of [5, 50, 1999, 120000]) assert.equal(C.parseAmount(C.amountForInput(v, 'USD'), 'USD'), v);
});

test('dates: month ends, leap years, year boundaries', () => {
  assert.equal(C.occurrence('2027-01-31', 'monthly', 1), '2027-02-28');
  assert.equal(C.occurrence('2027-01-31', 'monthly', 2), '2027-03-31');
  assert.equal(C.occurrence('2028-02-29', 'yearly', 1), '2029-02-28');
  assert.equal(C.occurrence('2026-12-28', 'weekly', 1), '2027-01-04');
  assert.equal(C.addMonths('2027-01', -1), '2026-12');
  assert.equal(C.isDate('2027-02-29'), false);
});

test('repeating: catches up once, and never re-adds a deleted entry', () => {
  const s = C.defaultState();
  const { date, created, ...base } = tx({});
  s.rules.push({ ...base, id: 'r', start: '2027-01-31', freq: 'monthly', lastDate: '' });
  assert.equal(C.postDue(s, '2027-03-31'), 3);
  assert.deepEqual(s.tx.map((t) => t.date), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.equal(C.postDue(s, '2027-03-31'), 0);
  s.tx.pop();
  assert.equal(C.postDue(s, '2027-04-01'), 0);
  assert.equal(C.nextDate(s.rules[0]), '2027-04-30');
  C.validateState(s);
});

test('balances: transfers move money, future entries wait', () => {
  const s = C.defaultState();
  s.accounts[0].opening = 1000;
  s.tx.push(
    tx({ date: '2027-01-01', type: 'income', amount: 5000, accountId: 'bank' }),
    tx({ date: '2027-01-02', type: 'transfer', amount: 2000, accountId: 'bank', toAccountId: 'cash' }),
    tx({ date: '2027-01-03', amount: 300 }),
    tx({ date: '2027-02-01', amount: 999 }),
  );
  assert.deepEqual(C.balances(s, '2027-01-31'), { cash: 2700, bank: 3000 });
  const m = C.monthSummary(s, '2027-01');
  assert.deepEqual([m.income, m.spent, m.net], [5000, 300, 4700]);
});

test('budgets: left to spend per day counts today and rounds down', () => {
  const s = C.defaultState();
  s.categories[0].budget = 3100000; // ¥31,000
  s.tx.push(tx({ date: '2027-01-02', amount: 100000 }), tx({ date: '2027-01-02', amount: 500, categoryId: 'fun' }));
  const b = C.budgetStatus(s, '2027-01', '2027-01-22');
  assert.equal(b.left, 3000000);
  assert.equal(b.daysLeft, 10);
  assert.equal(b.perDay, 300000);
  s.tx.push(tx({ date: '2027-01-03', amount: 9900000 }));
  assert.equal(C.budgetStatus(s, '2027-01', '2027-01-22').perDay, 0);
});

test('search, category removal and account use', () => {
  const s = C.defaultState();
  s.tx.push(tx({ date: '2027-01-01', note: 'Weekly shop' }), tx({ date: '2027-01-05', categoryId: 'fun', note: 'Cinema' }));
  assert.equal(C.filterTx(s, { text: 'GROCERIES shop' }).length, 1);
  assert.equal(C.filterTx(s, {})[0].note, 'Cinema');
  assert.equal(C.removeCategory(s, 'fun'), true);
  assert.equal(C.removeCategory(s, 'other'), false);
  assert.equal(s.tx[1].categoryId, 'other');
  assert.equal(C.accountInUse(s, 'cash'), true);
  assert.equal(C.accountInUse(s, 'bank'), false);
});

test('backup: good data round-trips, bad data is refused', () => {
  const s = C.defaultState();
  s.tx.push(tx({ date: '2027-01-01' }));
  assert.deepEqual(C.validateState(JSON.parse(JSON.stringify(s))), s);
  const broken = (change) => { const c = structuredClone(s); change(c); return () => C.validateState(c); };
  assert.throws(() => C.validateState(null));
  assert.throws(broken((c) => { c.tx[0].amount = 1.5; }));
  assert.throws(broken((c) => { c.tx[0].accountId = 'nope'; }));
  assert.throws(broken((c) => { c.tx[0].date = '2027-13-01'; }));
  assert.throws(broken((c) => { c.tx.push(c.tx[0]); }));
  assert.throws(broken((c) => { c.currency = 'constructor'; }));
});

test('CSV: quotes text and disarms formulas', () => {
  const s = C.defaultState();
  s.tx.push(tx({ date: '2027-01-01', note: '=1+1, "hi"' }));
  assert.match(C.toCSV(s, s.tx), /"'=1\+1, ""hi"""$/);
});

test('calculator: sums in the amount box', () => {
  assert.equal(C.evaluate('1,200+350×2', 'JPY'), 190000);
  assert.equal(C.evaluate('１０００−１', 'JPY'), 99900);
  assert.equal(C.evaluate('1000/3', 'JPY'), 33300);
  assert.equal(C.evaluate('10÷4', 'USD'), 250);
  assert.equal(C.evaluate('500', 'JPY'), 50000);
  for (const bad of ['5+', '-5', '5/0', '1-2', '12,50+1', '1++2']) assert.equal(C.evaluate(bad, 'USD'), null, bad);
});

test('upgrade: data from the first version is kept', () => {
  const old = C.defaultState();
  old.version = 1;
  delete old.favorites;
  old.accounts.forEach((a) => delete a.kind);
  old.categories.forEach((c) => { delete c.icon; delete c.color; });
  old.categories.push({ id: 'mine', name: 'Pets', type: 'expense', budget: 500 });
  old.tx.push(tx({ date: '2027-01-01', categoryId: 'mine' }));
  const now = C.validateState(old);
  assert.equal(now.version, 2);
  assert.deepEqual(now.tx, old.tx);
  assert.equal(now.categories[0].icon, '🛒');
  assert.equal(now.accounts[0].kind, 'cash');
  assert.equal(now.categories.at(-1).budget, 500);
  assert.deepEqual(C.validateState(now), now);
});

test('views: weeks and days add up to the month, trend follows balances', () => {
  const s = C.defaultState();
  s.tx.push(tx({ date: '2027-01-01', amount: 100 }), tx({ date: '2027-01-03', amount: 200 }),
    tx({ date: '2027-01-31', amount: 400 }), tx({ date: '2026-12-31', type: 'income', amount: 5000 }));
  const weeks = C.weeksOf(s, '2027-01');
  assert.deepEqual([weeks[0].start, weeks[0].end, weeks[1].start], ['2027-01-01', '2027-01-02', '2027-01-03']);
  assert.equal(weeks.reduce((n, w) => n + w.spent, 0), C.monthSummary(s, '2027-01').spent);
  assert.equal(C.monthSummary(s, '2026').income, 5000);
  assert.deepEqual(C.balanceTrend(s, '2027-01-15', 3).map((m) => m.total), [0, 5000, 4700]);
});

test('shared bills: equal shares, set shares, and the odd yen is yours', () => {
  assert.deepEqual(C.splitShares(400000, [null, null, null], 'JPY'), { amounts: [100000, 100000, 100000], mine: 100000 });
  assert.deepEqual(C.splitShares(100000, [null, null], 'JPY'), { amounts: [33300, 33300], mine: 33400 });
  assert.deepEqual(C.splitShares(400000, [200000, null], 'JPY'), { amounts: [200000, 100000], mine: 100000 });
  assert.deepEqual(C.splitShares(1000, [null, null], 'USD'), { amounts: [333, 333], mine: 334 });
  assert.ok(C.splitShares(1000, [1500], 'USD').mine < 0);
});

test('shared bills: only your share is spending, and repayment is not income', () => {
  const s = C.defaultState();
  s.accounts[0].opening = 1000000;
  const split = ['Aiko', 'Ken', 'Mei'].map((name) => ({ name, amount: 100000 }));
  s.tx.push(tx({ id: 'lunch', date: '2027-01-10', amount: 100000, categoryId: 'eating-out', split }));
  assert.equal(C.monthSummary(s, '2027-01').spent, 100000);
  assert.deepEqual(C.balances(s, '2027-01-10'), { cash: 600000, bank: 0 });
  assert.equal(C.owedBy(s, '2027-01-10'), 300000);
  assert.equal(C.owedBy(s, '2027-01-09'), 0);

  C.settle(s, ' aiko', ['lunch'], 'bank', '2027-01-12');
  assert.deepEqual(C.balances(s, '2027-01-12'), { cash: 600000, bank: 100000 });
  assert.equal(C.owedBy(s, '2027-01-11'), 300000);
  assert.equal(C.owedBy(s, '2027-01-12'), 200000);
  assert.equal(C.monthSummary(s, '2027-01').income, 0);
  assert.equal(C.accountInUse(s, 'bank'), true);

  C.coverShare(s, 'Ken', ['lunch']);
  assert.equal(C.monthSummary(s, '2027-01').spent, 200000);
  assert.deepEqual(C.friendDebts(s, '2027-01-12').map((p) => [p.name, p.amount]), [['Mei', 100000]]);
  // What you own only ever fell by your own spending.
  assert.equal(C.balanceTrend(s, '2027-01-12', 1)[0].total, 800000);
  assert.deepEqual(C.validateState(JSON.parse(JSON.stringify(s))), s);
  assert.equal(C.filterTx(s, { text: 'mei' }).length, 1);
  s.tx[0].split[0].paidTo = 'nope';
  assert.throws(() => C.validateState(s));
});

test('rupees: default currency, lakh commas, whole-rupee shares', () => {
  assert.equal(C.defaultState().currency, 'INR');
  assert.equal(C.formatMoney(12345600, 'INR'), '₹1,23,456');
  assert.equal(C.formatMoney(1250, 'INR'), '₹12.50');
  assert.equal(C.parseAmount('₹1,23,456', 'INR'), 12345600);
  assert.deepEqual(C.splitShares(100000, [null, null], 'INR'), { amounts: [33300, 33300], mine: 33400 });
});
