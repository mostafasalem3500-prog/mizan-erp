/**
 * 3.68.0 — warehouse settings: what each warehouse is for, who keeps it, whether it may go below zero or sell,
 * closing it for a stock count, and the minimum / maximum and shelf of each item in each warehouse.
 * The rules themselves are enforced where stock moves (`accounting/stock.ts`).
 */
import { Db } from "../db/pool";
import { bad, num, r2, r3 } from "../lib/core";

export const WH_KINDS: Record<string, string> = { MAIN: "رئيسي", RETAIL: "معرض / بيع", RAW: "مواد خام", FINISHED: "منتجات تامة", SPARE: "قطع غيار ومستلزمات صيانة", TRANSIT: "بضاعة بالطريق", DAMAGED: "تالف ومرتجعات", CONSIGNMENT: "أمانات لدى الغير" };
const text = (v: any, max = 200) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };

export async function inventorySettings(t: Db, C: string, branchId?: string | null) {
  const co = await t.one(`SELECT allow_negative_stock, block_expired_sales FROM companies WHERE id=$1`, [C]);
  const rows = await t.rows(`SELECT w.*, b.name branch_name,
      (SELECT COUNT(*)::int FROM stock_balances s WHERE s.warehouse_id=w.id AND s.qty <> 0) items,
      (SELECT COALESCE(SUM(s.value),0) FROM stock_balances s WHERE s.warehouse_id=w.id) value,
      (SELECT COUNT(*)::int FROM stock_balances s WHERE s.warehouse_id=w.id AND s.qty < 0) negatives,
      (SELECT COUNT(*)::int FROM warehouse_levels l LEFT JOIN stock_balances s ON s.warehouse_id=l.warehouse_id AND s.product_id=l.product_id WHERE l.warehouse_id=w.id AND l.min_qty IS NOT NULL AND COALESCE(s.qty,0) < l.min_qty) below,
      (SELECT COUNT(*)::int FROM warehouse_levels l LEFT JOIN stock_balances s ON s.warehouse_id=l.warehouse_id AND s.product_id=l.product_id WHERE l.warehouse_id=w.id AND l.max_qty IS NOT NULL AND COALESCE(s.qty,0) > l.max_qty) above,
      (SELECT COUNT(*)::int FROM warehouse_levels l WHERE l.warehouse_id=w.id) levels
    FROM warehouses w LEFT JOIN branches b ON b.id=w.branch_id WHERE w.company_id=$1 ${branchId ? "AND w.branch_id=$2" : ""} ORDER BY w.is_default DESC, w.code`, branchId ? [C, branchId] : [C]);
  return {
    company: { allowNegativeStock: !!co.allowNegativeStock, blockExpiredSales: co.blockExpiredSales !== false },
    kinds: WH_KINDS,
    warehouses: rows.map((w: any) => ({ id: w.id, code: w.code, name: w.name, branchId: w.branchId, branchName: w.branchName, isDefault: w.isDefault, isActive: w.isActive, kind: w.kind, kindAr: WH_KINDS[w.kind] || w.kind, address: w.address, keeper: w.keeper, phone: w.phone, negative: w.negative, sellable: w.sellable !== false, frozen: !!w.frozen, frozenAt: w.frozenAt, frozenBy: w.frozenBy, notes: w.notes,
      items: w.items, value: num(w.value), negatives: w.negatives, below: w.below, above: w.above, levels: w.levels,
      // what the two settings come to for this warehouse
      mayGoNegative: w.negative === "BLOCK" ? false : !!co.allowNegativeStock })),
  };
}
export async function saveCompanyStock(t: Db, C: string, b: any) {
  const set: string[] = [], args: any[] = [C];
  if (b.allowNegativeStock !== undefined) { args.push(!!b.allowNegativeStock); set.push(`allow_negative_stock=$${args.length}`); }
  if (b.blockExpiredSales !== undefined) { args.push(!!b.blockExpiredSales); set.push(`block_expired_sales=$${args.length}`); }
  if (set.length) await t.exec(`UPDATE companies SET ${set.join(", ")} WHERE id=$1`, args);
  return { ok: true };
}
export async function saveWarehouse(t: Db, C: string, id: string, b: any) {
  const w = await t.one(`SELECT * FROM warehouses WHERE id=$1 AND company_id=$2`, [id, C], "المستودع غير موجود");
  const set: any = {};
  if (b.kind !== undefined) { if (!WH_KINDS[b.kind]) throw bad("نوع المستودع غير معروف"); set.kind = b.kind; }
  if (b.negative !== undefined) { if (!["INHERIT", "BLOCK"].includes(b.negative)) throw bad("إعداد الرصيد السالب غير معروف"); set.negative = b.negative; }
  if (b.sellable !== undefined) set.sellable = !!b.sellable;
  for (const [k, max] of [["address", 200], ["keeper", 120], ["phone", 30], ["notes", 500]] as [string, number][]) if (b[k] !== undefined) set[k] = text(b[k], max);
  if (b.name !== undefined) { const n = text(b.name, 80); if (!n) throw bad("اسم المستودع مطلوب"); set.name = n; }
  if (set.negative === "BLOCK" || (set.negative === undefined && w.negative === "BLOCK")) {
    const neg = await t.one(`SELECT COUNT(*)::int n FROM stock_balances WHERE warehouse_id=$1 AND qty < 0`, [id]);
    if (neg.n && set.negative === "BLOCK" && w.negative !== "BLOCK") throw bad(`في المستودع ${neg.n} صنف رصيده سالب — سوِّها بالجرد قبل منع السالب`);
  }
  if (!Object.keys(set).length) return w;
  return t.update("warehouses", { id, companyId: C }, set);
}
/** Closes a warehouse for a stock count (nothing moves in it but the count's adjustments) or opens it again. */
export async function freezeWarehouse(t: Db, C: string, id: string, on: boolean, user: string) {
  const w = await t.one(`SELECT * FROM warehouses WHERE id=$1 AND company_id=$2`, [id, C], "المستودع غير موجود");
  if (!!w.frozen === on) return w;
  return t.update("warehouses", { id, companyId: C }, { frozen: on, frozenAt: on ? new Date() : null, frozenBy: on ? user : null });
}

/** Each stocked item of a warehouse with its balance, its minimum and maximum there, and its shelf. */
export async function warehouseLevels(t: Db, C: string, warehouseId: string, o: { q?: string; only?: string } = {}) {
  const w = await t.one(`SELECT id, name, code FROM warehouses WHERE id=$1 AND company_id=$2`, [warehouseId, C], "المستودع غير موجود");
  const args: any[] = [C, warehouseId]; let where = "";
  if (o.q) { args.push(`%${String(o.q).trim()}%`); where = ` AND (p.name ILIKE $3 OR p.sku ILIKE $3 OR p.barcode ILIKE $3 OR l.bin ILIKE $3)`; }
  const rows = await t.rows(`SELECT p.id, p.sku, p.name, p.unit, p.reorder_level, COALESCE(s.qty,0) qty, COALESCE(s.value,0) value, l.min_qty, l.max_qty, l.bin
    FROM products p LEFT JOIN stock_balances s ON s.product_id=p.id AND s.warehouse_id=$2 LEFT JOIN warehouse_levels l ON l.product_id=p.id AND l.warehouse_id=$2
    WHERE p.company_id=$1 AND p.type='STOCK' AND p.is_active AND (COALESCE(s.qty,0) <> 0 OR l.id IS NOT NULL OR $2 IN (SELECT id FROM warehouses WHERE company_id=$1 AND is_default))${where}
    ORDER BY p.name LIMIT 1500`, args);
  const list = rows.map((r: any) => {
    const qty = r3(num(r.qty)), min = r.minQty === null ? null : num(r.minQty), max = r.maxQty === null ? null : num(r.maxQty);
    const state = qty < 0 ? "NEGATIVE" : min !== null && qty < min ? "BELOW" : max !== null && qty > max ? "ABOVE" : min !== null || max !== null ? "OK" : "NONE";
    return { productId: r.id, sku: r.sku, name: r.name, unit: r.unit, qty, value: r2(num(r.value)), minQty: min, maxQty: max, bin: r.bin, state, toOrder: min !== null && qty < min ? r3((max !== null ? max : min) - qty) : 0 };
  });
  const rowsOut = o.only ? list.filter((r) => (o.only === "ISSUES" ? ["BELOW", "ABOVE", "NEGATIVE"].includes(r.state) : r.state === o.only)) : list;
  return { warehouse: w, rows: rowsOut, counts: { all: list.length, below: list.filter((r) => r.state === "BELOW").length, above: list.filter((r) => r.state === "ABOVE").length, negative: list.filter((r) => r.state === "NEGATIVE").length, set: list.filter((r) => r.state !== "NONE" && r.state !== "NEGATIVE" || r.minQty !== null || r.maxQty !== null).length } };
}
export async function saveLevels(t: Db, C: string, warehouseId: string, rows: any[]) {
  await t.one(`SELECT id FROM warehouses WHERE id=$1 AND company_id=$2`, [warehouseId, C], "المستودع غير موجود");
  if (!Array.isArray(rows) || !rows.length) throw bad("لا شيء للحفظ");
  if (rows.length > 2000) throw bad("حتى 2000 صنف في المرة");
  const ids = [...new Set(rows.map((r) => r.productId))];
  const known = new Set((await t.rows(`SELECT id FROM products WHERE company_id=$1 AND id = ANY($2)`, [C, ids])).map((p: any) => p.id));
  let saved = 0, cleared = 0;
  for (const r of rows) {
    if (!known.has(r.productId)) throw bad("صنف غير موجود");
    const v = (x: any) => (x === null || x === undefined || x === "" ? null : r3(num(x)));
    const min = v(r.minQty), max = v(r.maxQty), bin = text(r.bin, 40);
    if ((min !== null && min < 0) || (max !== null && max < 0)) throw bad("الحد لا يكون سالباً");
    if (min !== null && max !== null && max < min) throw bad("الحد الأعلى أقل من الحد الأدنى");
    if (min === null && max === null && !bin) { cleared += await t.exec(`DELETE FROM warehouse_levels WHERE warehouse_id=$1 AND product_id=$2`, [warehouseId, r.productId]); continue; }
    await t.exec(`INSERT INTO warehouse_levels(company_id, warehouse_id, product_id, min_qty, max_qty, bin) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (warehouse_id, product_id) DO UPDATE SET min_qty=EXCLUDED.min_qty, max_qty=EXCLUDED.max_qty, bin=EXCLUDED.bin`, [C, warehouseId, r.productId, min, max, bin]);
    saved++;
  }
  return { saved, cleared };
}
/** For «needs your attention»: items below their minimum in some warehouse, and warehouses left closed for a count. */
export async function stockSettingAlerts(t: Db, C: string) {
  const below = await t.one(`SELECT COUNT(*)::int n FROM warehouse_levels l JOIN warehouses w ON w.id=l.warehouse_id AND w.is_active LEFT JOIN stock_balances s ON s.warehouse_id=l.warehouse_id AND s.product_id=l.product_id WHERE l.company_id=$1 AND l.min_qty IS NOT NULL AND COALESCE(s.qty,0) < l.min_qty`, [C]);
  const frozen = await t.one(`SELECT COUNT(*)::int n FROM warehouses WHERE company_id=$1 AND frozen AND frozen_at < now() - interval '2 days'`, [C]);
  return { below: below.n as number, frozen: frozen.n as number };
}
