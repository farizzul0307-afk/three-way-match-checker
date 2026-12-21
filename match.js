/* Three-way match: purchase order line, goods receipts and supplier invoices.
   Decides which invoice lines can be paid, which are blocked and why. No browser needed. */
(function (root) {
  "use strict";

  function parseCSV(text) {
    var rows = [], row = [], cell = "", q = false, s = String(text).replace(/^\uFEFF/, "");
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (q) { if (ch === '"') { if (s.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === "," || ch === "\t") { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s.charAt(i + 1) === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.map(function (r) { return r.map(function (c) { return c.trim(); }); })
      .filter(function (r) { return r.some(function (c) { return c !== ""; }) && r[0].charAt(0) !== "#"; });
  }

  /**
   * Read rows with a fixed column order. spec: list of [name, type] where type is "text", "num" or "date".
   * The first row is skipped when its first cell matches the first column name.
   */
  function readTable(text, spec, label) {
    var out = [], errors = [];
    parseCSV(text).forEach(function (r, i) {
      if (i === 0 && r[0].toLowerCase() === spec[0][0].toLowerCase()) return;
      var rec = {}, bad = false;
      spec.forEach(function (col, k) {
        var v = r[k] == null ? "" : r[k];
        if (col[1] === "num") { if (v === "" || !isFinite(Number(v))) bad = true; rec[col[0]] = Number(v); }
        else if (col[1] === "date") { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) bad = true; rec[col[0]] = v; }
        else { if (v === "") bad = true; rec[col[0]] = v; }
      });
      if (bad) errors.push(label + " row " + (i + 1) + ": expected " + spec.map(function (c) { return c[0]; }).join(", "));
      else out.push(rec);
    });
    return { rows: out, errors: errors };
  }

  var PO = [["po", "text"], ["item", "text"], ["material", "text"], ["qty", "num"], ["price", "num"]];
  var GR = [["po", "text"], ["item", "text"], ["date", "date"], ["qty", "num"]];
  var INV = [["invoice", "text"], ["date", "date"], ["po", "text"], ["item", "text"], ["qty", "num"], ["price", "num"]];

  function r2(x) { return Math.round(x * 100) / 100; }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  function key(po, item) { return po + "/" + item; }

  /**
   * Check every invoice line in date order.
   * tol.pct: allowed price increase as a fraction (0.05 = 5%); tol.amount: allowed price increase in money per invoice line.
   * A line is blocked if it breaks either price limit, or if the quantity invoiced so far would exceed
   * what was received by the invoice date (goods-receipt-based check) or what was ordered.
   */
  function check(pos, grs, invs, tol) {
    tol = tol || { pct: 0.05, amount: 50 };
    var lines = {}, out = [];
    pos.forEach(function (p) { lines[key(p.po, p.item)] = { po: p, invoiced: 0 }; });
    var sorted = invs.map(function (v, i) { return { v: v, i: i }; })
      .sort(function (a, b) { return a.v.date < b.v.date ? -1 : a.v.date > b.v.date ? 1 : a.i - b.i; });

    sorted.forEach(function (x) {
      var v = x.v, L = lines[key(v.po, v.item)], value = r2(v.qty * v.price);
      if (!L) {
        out.push({ inv: v, value: value, status: "rejected", reasons: ["no purchase order line " + key(v.po, v.item)] });
        return;
      }
      var p = L.po, reasons = [], notes = [];
      var received = r3(grs.filter(function (g) { return g.po === v.po && g.item === v.item && g.date <= v.date; })
        .reduce(function (s, g) { return s + g.qty; }, 0));
      var after = r3(L.invoiced + v.qty);
      if (after > received) {
        reasons.push("quantity: " + after + " invoiced so far, only " + received + " received by " + v.date);
      }
      if (after > p.qty) reasons.push("quantity: " + after + " invoiced, only " + p.qty + " ordered");
      var diff = v.price - p.price, pct = p.price > 0 ? diff / p.price : 0, extra = r2(diff * v.qty);
      if (diff > 0 && (pct > tol.pct + 1e-12 || extra > tol.amount + 1e-9)) {
        reasons.push("price: " + v.price + " vs PO " + p.price + " (+" + (pct * 100).toFixed(1) + "%, +" + extra.toFixed(2) + " on this line)");
      } else if (diff > 0) {
        notes.push("price " + (pct * 100).toFixed(1) + "% above PO, within tolerance");
      } else if (diff < 0) {
        notes.push("price below PO");
      }
      L.invoiced = after; // a blocked invoice is still posted, so it counts for later lines
      out.push({ inv: v, value: value, status: reasons.length ? "blocked" : "ok", reasons: reasons, notes: notes,
                 received: received, invoicedSoFar: after, poPrice: p.price });
    });

    // GR/IR view per PO line: value received at PO price minus value invoiced at PO price.
    var grir = pos.map(function (p) {
      var rec = r3(grs.filter(function (g) { return g.po === p.po && g.item === p.item; }).reduce(function (s, g) { return s + g.qty; }, 0));
      var inv = lines[key(p.po, p.item)].invoiced;
      return { po: p.po, item: p.item, material: p.material, ordered: p.qty, received: rec, invoiced: inv,
               balance: r2((rec - inv) * p.price) || 0,
               state: rec === inv ? (rec === p.qty ? "complete" : "matched so far") : rec > inv ? "received, not yet invoiced" : "invoiced, not yet received" };
    });

    var sum = function (st) { return r2(out.filter(function (o) { return o.status === st; }).reduce(function (s, o) { return s + o.value; }, 0)); };
    return { lines: out, grir: grir,
             totals: { ok: sum("ok"), blocked: sum("blocked"), rejected: sum("rejected"),
                       counts: { ok: out.filter(function (o) { return o.status === "ok"; }).length,
                                 blocked: out.filter(function (o) { return o.status === "blocked"; }).length,
                                 rejected: out.filter(function (o) { return o.status === "rejected"; }).length } } };
  }

  var api = { parseCSV: parseCSV, readTable: readTable, PO: PO, GR: GR, INV: INV, check: check };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Match = api;
})(typeof window !== "undefined" ? window : this);
