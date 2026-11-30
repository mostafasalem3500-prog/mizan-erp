/**
 * 3.69.0 — what each item costs and what it leaves: the cost it stands at now (the weighted average of what is in stock),
 * what the last purchase cost and how that moved from the one before, the price it sells at before VAT, the margin at
 * that price, what was really sold in the period and at what margin, and the sales lines that went out below their cost.
 * The establishment sets a target margin; an item under it gets the price that would reach it.
 */
import { Db } from "../db/pool";
import { bad, num, r2, isDate, today, addDays } from "../lib/core";
import { VAT_RATE } from "../lib/country";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: any) => Number(v || 0);
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const r4 = (v: number) => Math.round((v + Number.EPSILON) * 10000) / 10000;

export async function costSettings(t: Db, C: string) {
  const c = await t.one(`SELECT accounting->'costing' s, prices_include_vat FROM companies WHERE id=$1`, [C]);
  const s = c.s || {};
  return { targetMarginPct: Math.min(95, Math.max(0, r2(num(s.targetMarginPct, 25)))), risePct: Math.min(100, Math.max(0.5, r2(num(s.risePct, 5)))), pricesIncludeVat: !!c.pricesIncludeVat, vatRate: VAT_RATE };
}
export async function saveCostSettings(t: Db, C: string, b: any) {
  const cur = await costSettings(t, C);
  const tm = b.targetMarginPct === undefined ? cur.targetMarginPct : r2(num(b.targetMarginPct)), rp = b.risePct === undefined ? cur.risePct : r2(num(b.risePct));
  if (!(tm >= 0 && tm <= 95)) throw bad("الهامش المستهدف بين 0 و95%");
  if (!(rp >= 0.5 && rp <= 100)) throw bad("نسبة التنبيه على ارتفاع التكلفة بين 0.5 و100%");
  await t.exec(`UPDATE companies SET accounting = jsonb_set(COALESCE(accounting,'{}'::jsonb), '{costing}', $2::jsonb) WHERE id=$1`, [C, JSON.stringify({ targetMarginPct: tm, risePct: rp })]);
  return costSettings(t, C);
}
const marginPct = (price: number, cost: number) => (price > 0 ? r2(((price - cost) / price) * 100) : null);

/** Every stocked item that is sold: cost, price, margin, and the period's sales. */
export async function itemCosts(t: Db, C: string, q: any = {}) {
  const set = await costSettings(t, C);
  const to = isDate(q.to) ? String(q.to) : today(), from = isDate(q.from) ? String(q.from) : addDays(to, -89);
  const args: any[] = [C]; let w = "";
  if (q.categoryId && UUID.test(String(q.categoryId))) { args.push(q.categoryId); w += ` AND p.category_id=$${args.length}`; }
  const [prods, buys, sales] = await Promise.all([
    t.rows(`SELECT p.id, p.sku, p.name, p.unit, p.sale_price, p.purchase_price, p.tax_code, p.category_id, c.name category, COALESCE(b.qty,0) qty, COALESCE(b.value,0) value
        FROM products p LEFT JOIN product_categories c ON c.id=p.category_id LEFT JOIN (SELECT product_id, SUM(qty) qty, SUM(value) value FROM stock_balances WHERE company_id=$1 GROUP BY 1) b ON b.product_id=p.id
        WHERE p.company_id=$1 AND p.is_active AND p.type='STOCK' AND p.sale_class='STOCK'${w} ORDER BY p.name LIMIT 5000`, args),
    // the last two purchases of each item, in the base currency, per base unit
    t.rows(`SELECT * FROM (SELECT l.product_id, i.date, i.number, i.partner_name, (l.net_amount*COALESCE(i.exchange_rate,1)) / NULLIF(l.qty*COALESCE(l.factor,1),0) unit, ROW_NUMBER() OVER (PARTITION BY l.product_id ORDER BY i.date DESC, i.created_at DESC) rn
        FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.company_id=$1 AND i.direction='PURCHASE' AND i.kind='INVOICE' AND i.status='POSTED' AND l.product_id IS NOT NULL AND l.qty > 0) x WHERE rn <= 2`, [C]),
    t.rows(`SELECT l.product_id, SUM(l.qty*COALESCE(l.factor,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) qty, SUM(l.net_amount*COALESCE(i.exchange_rate,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) net,
          SUM(l.unit_cost*l.qty*COALESCE(l.factor,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) cost,
          COUNT(*) FILTER (WHERE i.kind='INVOICE' AND l.unit_cost > 0 AND l.net_amount*COALESCE(i.exchange_rate,1) < l.unit_cost*l.qty*COALESCE(l.factor,1) - 0.005)::int below,
          COALESCE(SUM(l.unit_cost*l.qty*COALESCE(l.factor,1) - l.net_amount*COALESCE(i.exchange_rate,1)) FILTER (WHERE i.kind='INVOICE' AND l.unit_cost > 0 AND l.net_amount*COALESCE(i.exchange_rate,1) < l.unit_cost*l.qty*COALESCE(l.factor,1) - 0.005),0) below_loss
        FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind IN ('INVOICE','CREDIT_NOTE') AND i.status='POSTED' AND l.product_id IS NOT NULL AND i.date BETWEEN $2 AND $3 GROUP BY 1`, [C, from, to]),
  ]);
  const vf = 1 + set.vatRate / 100;
  const rows = prods.map((p: any) => {
    const b = buys.filter((x: any) => x.productId === p.id).sort((a: any, x: any) => Number(a.rn) - Number(x.rn)), s = sales.find((x: any) => x.productId === p.id);
    const taxed = p.taxCode === "S", qty = n(p.qty);
    const avg = qty > 0.0005 ? r4(n(p.value) / qty) : null, last = b[0] ? r4(n(b[0].unit)) : null, prev = b[1] ? r4(n(b[1].unit)) : null;
    // the cost an item stands at: what is in stock; with none, the last purchase; with neither, the card's purchase price
    const cost = avg ?? last ?? (n(p.purchasePrice) > 0 ? r4(n(p.purchasePrice)) : null);
    const costFrom = avg !== null ? "AVG" : last !== null ? "LAST" : cost !== null ? "CARD" : "NONE";
    const price = set.pricesIncludeVat && taxed ? r4(n(p.salePrice) / vf) : r4(n(p.salePrice)); // before VAT
    const margin = cost !== null ? marginPct(price, cost) : null;
    const risePct = last !== null && prev !== null && prev > 0 ? r2(((last - prev) / prev) * 100) : null;
    const sold = s ? n(s.qty) : 0, net = s ? r2(n(s.net)) : 0, cogs = s ? r2(n(s.cost)) : 0;
    const suggestNet = cost !== null && set.targetMarginPct < 100 ? r2(cost / (1 - set.targetMarginPct / 100)) : null;
    const flags: string[] = [];
    if (cost === null) flags.push("NO_COST");
    else { if (price > 0 && price < cost - 0.00005) flags.push("BELOW_COST"); else if (price > 0 && margin !== null && margin + 0.005 < set.targetMarginPct) flags.push("LOW_MARGIN"); }
    if (!(price > 0)) flags.push("NO_PRICE");
    if (risePct !== null && risePct >= set.risePct) flags.push("COST_UP");
    if (s && s.below > 0) flags.push("SOLD_BELOW");
    return { id: p.id, sku: p.sku, name: p.name, unit: p.unit, category: p.category || null, categoryId: p.categoryId, stockQty: r2(qty), stockValue: r2(n(p.value)), cost, costFrom, avgCost: avg, lastCost: last, prevCost: prev, risePct, lastBuy: b[0] ? { date: iso(b[0].date), number: b[0].number, supplier: b[0].partnerName } : null,
      price, priceShown: r4(n(p.salePrice)), taxed, marginPct: margin, soldQty: r2(sold), soldNet: net, soldCost: cogs, soldMarginPct: Math.abs(net) > 0.005 ? r2(((net - cogs) / net) * 100) : null, soldProfit: r2(net - cogs), belowLines: s ? s.below : 0, belowLoss: s ? r2(n(s.belowLoss)) : 0,
      suggestNet, suggestShown: suggestNet === null ? null : r2(set.pricesIncludeVat && taxed ? suggestNet * vf : suggestNet), flags };
  });
  const flagged = (k: string) => rows.filter((r) => r.flags.includes(k)).length;
  const soldNet = r2(rows.reduce((a, r) => a + r.soldNet, 0)), soldCost = r2(rows.reduce((a, r) => a + r.soldCost, 0));
  return { from, to, settings: set, rows,
    totals: { items: rows.length, stockValue: r2(rows.reduce((a, r) => a + r.stockValue, 0)), soldNet, soldCost, soldProfit: r2(soldNet - soldCost), soldMarginPct: Math.abs(soldNet) > 0.005 ? r2(((soldNet - soldCost) / soldNet) * 100) : null,
      belowCost: flagged("BELOW_COST"), lowMargin: flagged("LOW_MARGIN"), costUp: flagged("COST_UP"), soldBelow: flagged("SOLD_BELOW"), noCost: flagged("NO_COST"), belowLoss: r2(rows.reduce((a, r) => a + r.belowLoss, 0)) } };
}
/** One item month by month for a year: what it was bought at, what it sold at, and how much of each. */
export async function costHistory(t: Db, C: string, productId: string) {
  const p = await t.one(`SELECT id, sku, name, unit FROM products WHERE id=$1 AND company_id=$2`, [UUID.test(String(productId)) ? productId : null, C], "الصنف غير موجود");
  const to = today(), from = addDays(to, -365).slice(0, 8) + "01";
  const rows = await t.rows(`SELECT to_char(i.date,'YYYY-MM') m, i.direction d, SUM(l.qty*COALESCE(l.factor,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) qty, SUM(l.net_amount*COALESCE(i.exchange_rate,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) net,
        SUM(l.unit_cost*l.qty*COALESCE(l.factor,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) cost
      FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.company_id=$1 AND l.product_id=$2 AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE') AND i.date BETWEEN $3 AND $4 GROUP BY 1,2 ORDER BY 1`, [C, p.id, from, to]);
  const months: string[] = []; for (let d = new Date(from + "T00:00:00Z"); d.toISOString().slice(0, 10) <= to; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
  const purchases = await t.rows(`SELECT i.id, i.number, i.date, i.partner_name, l.qty*COALESCE(l.factor,1) qty, (l.net_amount*COALESCE(i.exchange_rate,1)) / NULLIF(l.qty*COALESCE(l.factor,1),0) unit FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
      WHERE i.company_id=$1 AND l.product_id=$2 AND i.direction='PURCHASE' AND i.kind='INVOICE' AND i.status='POSTED' AND l.qty > 0 ORDER BY i.date DESC, i.created_at DESC LIMIT 12`, [C, p.id]);
  return { product: p, months: months.map((m) => { const b = rows.find((x: any) => x.m === m && x.d === "PURCHASE"), s = rows.find((x: any) => x.m === m && x.d === "SALE");
      const bq = n(b?.qty), sq = n(s?.qty);
      return { month: m, boughtQty: r2(bq), buyUnit: bq > 0 ? r4(n(b.net) / bq) : null, soldQty: r2(sq), sellUnit: sq > 0 ? r4(n(s.net) / sq) : null, costUnit: sq > 0 ? r4(n(s.cost) / sq) : null, marginPct: s && Math.abs(n(s.net)) > 0.005 ? r2(((n(s.net) - n(s.cost)) / n(s.net)) * 100) : null }; }),
    purchases: purchases.map((x: any) => ({ id: x.id, number: x.number, date: iso(x.date), supplier: x.partnerName, qty: r2(n(x.qty)), unit: r4(n(x.unit)) })) };
}
/** Sets the selling price of several items at once (the figure is written as the item card shows it). */
export async function applyPrices(t: Db, C: string, b: any) {
  const list = (Array.isArray(b?.items) ? b.items : []).filter((x: any) => UUID.test(String(x?.productId))).slice(0, 2000);
  if (!list.length) throw bad("اختر أصنافاً");
  let updated = 0; const changes: { name: string; from: number; to: number }[] = [];
  for (const x of list) {
    const price = r4(num(x.price)); if (!(price > 0)) throw bad("السعر يجب أن يكون أكبر من صفر");
    const cur = await t.maybe(`SELECT id, name, sale_price FROM products WHERE id=$1 AND company_id=$2 FOR UPDATE`, [x.productId, C]);
    if (!cur) throw bad("صنف غير موجود");
    if (Math.abs(n(cur.salePrice) - price) < 0.00005) continue;
    await t.exec(`UPDATE products SET sale_price=$2 WHERE id=$1`, [cur.id, price]);
    changes.push({ name: cur.name, from: n(cur.salePrice), to: price }); updated++;
  }
  return { updated, changes };
}
/** Short facts for the assistant and the alerts. */
export async function costStatus(t: Db, C: string) {
  const r = await itemCosts(t, C, {});
  const pick = (k: string) => r.rows.filter((x) => x.flags.includes(k));
  return { from: r.from, to: r.to, targetMarginPct: r.settings.targetMarginPct, totals: r.totals,
    belowCost: pick("BELOW_COST").slice(0, 8).map((x) => ({ name: x.name, cost: x.cost, price: x.price })), lowMargin: pick("LOW_MARGIN").sort((a, b) => (a.marginPct ?? 0) - (b.marginPct ?? 0)).slice(0, 8).map((x) => ({ name: x.name, marginPct: x.marginPct, suggest: x.suggestShown })),
    costUp: pick("COST_UP").sort((a, b) => (b.risePct ?? 0) - (a.risePct ?? 0)).slice(0, 8).map((x) => ({ name: x.name, risePct: x.risePct, lastCost: x.lastCost, prevCost: x.prevCost })),
    soldBelow: pick("SOLD_BELOW").sort((a, b) => b.belowLoss - a.belowLoss).slice(0, 8).map((x) => ({ name: x.name, lines: x.belowLines, loss: x.belowLoss })),
    best: [...r.rows].filter((x) => x.soldNet > 0).sort((a, b) => b.soldProfit - a.soldProfit).slice(0, 5).map((x) => ({ name: x.name, profit: x.soldProfit, marginPct: x.soldMarginPct })) };
}
export async function costAlerts(t: Db, C: string) {
  const c = await t.one(`SELECT COUNT(*)::int c, COALESCE(SUM(l.unit_cost*l.qty*COALESCE(l.factor,1) - l.net_amount*COALESCE(i.exchange_rate,1)),0) v FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
      WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND l.product_id IS NOT NULL AND i.date >= $2 AND l.unit_cost > 0 AND l.net_amount*COALESCE(i.exchange_rate,1) < l.unit_cost*l.qty*COALESCE(l.factor,1) - 0.005`, [C, addDays(today(), -30)]);
  return c.c ? [{ level: "warn", text: `${c.c} سطر بيع خلال 30 يوماً خرج بأقل من تكلفته (فرق ${r2(n(c.v))})`, to: "/costs?f=SOLD_BELOW", count: c.c }] : [];
}
