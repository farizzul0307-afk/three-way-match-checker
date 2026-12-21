// Run with: node test.js
const assert = require("assert");
const M = require("./match.js");
let n = 0;
const test = (name, fn) => { fn(); n++; console.log("ok -", name); };
const run = (po, gr, inv, tol) => M.check(M.readTable(po, M.PO, "PO").rows, M.readTable(gr, M.GR, "GR").rows, M.readTable(inv, M.INV, "Invoice").rows, tol);

const PO = "po,item,material,qty,price\n4500000101,10,BOLT-M8,1000,0.20\n4500000101,20,PUMP-200,4,640";
const TOL = { pct: 0.05, amount: 50 };

test("a clean match is ready for payment", () => {
  const r = run(PO, "4500000101,10,2027-01-05,1000", "INV-1,2027-01-06,4500000101,10,1000,0.20", TOL);
  assert.strictEqual(r.lines[0].status, "ok");
  assert.strictEqual(r.totals.ok, 200);
  assert.strictEqual(r.grir[0].state, "complete");
  assert.strictEqual(r.grir[0].balance, 0);
});

test("invoicing more than received is blocked, and only receipts up to the invoice date count", () => {
  const r = run(PO, "4500000101,10,2027-01-05,600\n4500000101,10,2027-01-20,400", "INV-1,2027-01-10,4500000101,10,1000,0.20", TOL);
  assert.strictEqual(r.lines[0].status, "blocked");
  assert.match(r.lines[0].reasons[0], /1000 invoiced so far, only 600 received by 2027-01-10/);
});

test("partial invoices add up across invoices, in date order", () => {
  const r = run(PO, "4500000101,10,2027-01-05,700",
    "INV-2,2027-01-09,4500000101,10,300,0.20\nINV-1,2027-01-07,4500000101,10,500,0.20", TOL);
  assert.deepStrictEqual(r.lines.map(l => [l.inv.invoice, l.status]), [["INV-1", "ok"], ["INV-2", "blocked"]]);
  assert.match(r.lines[1].reasons[0], /800 invoiced so far, only 700 received/);
  assert.strictEqual(r.grir[0].state, "invoiced, not yet received");
  assert.strictEqual(r.grir[0].balance, -20); // 700 received, 800 invoiced, at the PO price of 0.20
});

test("a goods receipt reversal (negative quantity) reduces what can be invoiced", () => {
  const r = run(PO, "4500000101,20,2027-01-05,4\n4500000101,20,2027-01-06,-1", "INV-9,2027-01-08,4500000101,20,4,640", TOL);
  assert.strictEqual(r.lines[0].status, "blocked");
  assert.match(r.lines[0].reasons[0], /only 3 received/);
});

test("price: blocked above either the % or the money limit, allowed within both", () => {
  const gr = "4500000101,20,2027-01-05,4\n4500000101,10,2027-01-05,1000";
  // pump: +1% (6.40 per unit) but +25.60 on 4 units -> within both
  assert.strictEqual(run(PO, gr, "A,2027-01-06,4500000101,20,4,646.40", TOL).lines[0].status, "ok");
  // pump: +3% is within 5%, but +76.80 is over the 50 limit
  const b = run(PO, gr, "A,2027-01-06,4500000101,20,4,659.20", TOL).lines[0];
  assert.strictEqual(b.status, "blocked");
  assert.match(b.reasons[0], /price: 659.2 vs PO 640 \(\+3\.0%, \+76\.80/);
  // bolts: +10% is only +20 in money, but over 5%
  assert.strictEqual(run(PO, gr, "A,2027-01-06,4500000101,10,1000,0.22", TOL).lines[0].status, "blocked");
});

test("a lower price is never blocked", () => {
  const r = run(PO, "4500000101,10,2027-01-05,1000", "A,2027-01-06,4500000101,10,1000,0.15", TOL);
  assert.strictEqual(r.lines[0].status, "ok");
  assert.deepStrictEqual(r.lines[0].notes, ["price below PO"]);
});

test("an invoice without a PO line is rejected; bad rows are reported", () => {
  const r = run(PO, "", "X,2027-01-06,4500000999,10,1,1", TOL);
  assert.strictEqual(r.lines[0].status, "rejected");
  assert.strictEqual(r.totals.counts.rejected, 1);
  const t = M.readTable("invoice,date,po,item,qty,price\nA,06/01/2027,450,10,1,1\nB,2027-01-06,450,10,x,1", M.INV, "Invoice");
  assert.strictEqual(t.rows.length, 0);
  assert.strictEqual(t.errors.length, 2);
});

test("GR/IR shows goods received but not yet invoiced", () => {
  const r = run(PO, "4500000101,20,2027-01-05,4", "A,2027-01-06,4500000101,20,1,640", TOL);
  assert.deepStrictEqual([r.grir[1].state, r.grir[1].balance], ["received, not yet invoiced", 1920]);
});

console.log(`\n${n} tests passed`);
