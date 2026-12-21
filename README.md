# three-way-match-checker

Before a supplier is paid, the invoice should agree with what was ordered (the purchase order) and what actually arrived (the goods receipt). Paste the three lists and this page shows which invoice lines can be paid, which would be blocked and why.

**Live page:** https://farizzul0307-afk.github.io/three-way-match-checker/

- **Quantity check:** the quantity invoiced so far may not exceed what was received by the invoice date, or what was ordered. Partial deliveries, partial invoices and goods receipt reversals (negative quantities) are handled.
- **Price check:** a price increase is blocked if it goes over either limit, a percentage or a money amount per line. This catches both small items with a big percentage jump and expensive items with a small one. A lower price is accepted.
- Invoices with no matching purchase order line are rejected.
- **GR/IR view:** for each purchase order line, goods received minus goods invoiced at the PO price, showing what has arrived but not been billed and what has been billed but not arrived.

In SAP these checks happen during invoice verification (MIRO); blocked invoices get a payment block and are released later (MRBR). This page shows the logic in a simplified form.

## Use it

Open `index.html` in a browser. The sample data (5 purchase order lines, 6 goods receipts, 6 invoice lines) is invented and covers a clean match, a price over the money limit, an invoice before the goods arrived, a partial receipt with a reversal, and an invoice with no purchase order.

## Tests

The matching rules are in `match.js`, which runs without a browser:

```
node test.js
```

8 tests check a clean match, receipts counted only up to the invoice date, partial invoices adding up in date order, reversals, both price limits, lower prices, rejected lines and bad input rows, and the GR/IR balance.

## Limits

One currency, no taxes, freight or unplanned costs, no service lines, and the same tolerance for every supplier. Real tolerance settings are configured per company and can differ.

MIT License.
