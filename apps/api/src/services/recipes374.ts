/**
 * 3.74.0 — more ways to write recipes, and what an ingredient's price does to them:
 *  • import many recipes at once from a sheet (dish, ingredient, quantity, unit, waste, portions, batch output) —
 *    checked as a whole first, nothing saved unless every row is right;
 *  • copy a recipe from another item, scaled (a large size from the medium, a new dish from a similar one);
 *  • the impact of an ingredient's price: every dish and preparation that uses it (through preparations too), its cost
 *    now and after the change, its food-cost share, and the effect on a month of its sales.
 */
import { Db } from "../db/pool";
import { bad, notFound, num, r2, today, addDays } from "../lib/core";
import { saveRecipe, getRecipe, loadRecipes } from "./round343";
import { normUnit } from "./recipeUnits";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key = (s: any) => normUnit(s); // same folding as units: case, alef forms, spaces

export async function importRecipes(t: Db, C: string, b: any) {
  const rows: any[] = Array.isArray(b?.rows) ? b.rows : [];
  if (!rows.length) throw bad("الملف فارغ");
  if (rows.length > 3000) throw bad("3000 سطر على الأكثر في المرة");
  const prods = await t.rows(`SELECT id, sku, name, type, unit FROM products WHERE company_id=$1 AND is_active IS NOT FALSE`, [C]);
  const bySku = new Map<string, any>(), byName = new Map<string, any[]>();
  for (const p of prods) { if (p.sku) bySku.set(key(p.sku), p); const k = key(p.name); byName.set(k, [...(byName.get(k) || []), p]); }
  const find = (v: any) => { const k = key(v); if (!k) return { err: "فارغ" }; const s = bySku.get(k); if (s) return { p: s }; const n = byName.get(k) || []; return n.length === 1 ? { p: n[0] } : n.length > 1 ? { err: "الاسم يطابق أكثر من صنف — استخدم الرمز" } : { err: "غير موجود" }; };
  const errors: any[] = [], dishes = new Map<string, { p: any; lines: any[]; portions: any; output: any; rows: number[] }>();
  rows.forEach((r, i) => {
    const n = i + 2; // the sheet's row number (row 1 is the header)
    const d = find(r.dish), c = find(r.component);
    if (d.err) { errors.push({ row: n, message: `الصنف «${r.dish ?? ""}»: ${d.err}` }); return; }
    if (c.err) { errors.push({ row: n, message: `المكوّن «${r.component ?? ""}»: ${c.err}` }); return; }
    if (!(num(r.qty) > 0)) { errors.push({ row: n, message: `كمية «${c.p.name}» يجب أن تكون أكبر من صفر` }); return; }
    const w = r.wastePct === undefined || r.wastePct === null || r.wastePct === "" ? 0 : num(r.wastePct);
    if (w < 0 || w > 90) { errors.push({ row: n, message: `هالك «${c.p.name}» بين 0 و90%` }); return; }
    const g = dishes.get(d.p.id) || { p: d.p, lines: [], portions: null, output: null, rows: [] };
    if (g.lines.some((l) => l.componentId === c.p.id)) { errors.push({ row: n, message: `«${c.p.name}» مكرر في وصفة «${d.p.name}»` }); return; }
    g.lines.push({ componentId: c.p.id, qty: num(r.qty), unit: r.unit ? String(r.unit).trim() : null, wastePct: w });
    if (r.portions !== undefined && r.portions !== null && r.portions !== "" && g.portions === null) g.portions = num(r.portions);
    if (r.outputQty !== undefined && r.outputQty !== null && r.outputQty !== "" && g.output === null) g.output = num(r.outputQty);
    g.rows.push(n); dishes.set(d.p.id, g);
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 200), dishes: dishes.size };
  // preps need their batch output before anything is saved, so a bad prep never leaves earlier dishes half-imported
  const bodies: { g: any; body: any; isPrep: boolean }[] = [];
  for (const g of dishes.values()) {
    const isPrep = g.p.type === "STOCK", head = isPrep ? await t.maybe(`SELECT output_qty, method, min_batch FROM recipe_headers WHERE product_id=$1`, [g.p.id]) : null;
    const body: any = { lines: g.lines };
    if (isPrep) { body.outputQty = g.output ?? head?.outputQty; body.method = head?.method || "BATCH"; body.minBatch = head?.minBatch ?? null; if (!(num(body.outputQty) > 0)) errors.push({ row: g.rows[0], message: `«${g.p.name}» صنف مخزني (تحضيرة): اكتب ناتج الطبخة في عمود «ناتج الطبخة»` }); }
    else body.portions = g.portions ?? 1;
    bodies.push({ g, body, isPrep });
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 200), dishes: dishes.size };
  const saved: any[] = [];
  for (const { g, body, isPrep } of bodies) {
    try { const r = await saveRecipe(t, C, g.p.id, body); saved.push({ productId: g.p.id, name: g.p.name, lines: g.lines.length, cost: r.cost, isPrep }); }
    catch (e: any) { throw bad(`«${g.p.name}» (السطر ${g.rows[0]}): ${e.message}`); }
  }
  return { ok: true, saved, errors: [] };
}

export async function copyRecipe(t: Db, C: string, toId: string, b: any) {
  const fromId = String(b?.fromId || ""), factor = b?.factor === undefined || b?.factor === "" ? 1 : num(b.factor);
  if (!UUID.test(toId) || !UUID.test(fromId)) throw notFound("الصنف غير موجود");
  if (fromId === toId) throw bad("اختر صنفاً آخر تنسخ منه");
  if (!(factor > 0) || factor > 1000) throw bad("معامل النسخ يجب أن يكون أكبر من صفر");
  const [to, from] = await Promise.all([t.maybe(`SELECT id, name, type FROM products WHERE id=$1 AND company_id=$2`, [toId, C]), t.maybe(`SELECT id, name, type FROM products WHERE id=$1 AND company_id=$2`, [fromId, C])]);
  if (!to || !from) throw notFound("الصنف غير موجود");
  if ((to.type === "STOCK") !== (from.type === "STOCK")) throw bad("انسخ وصفة طبق إلى طبق، وتحضيرة إلى تحضيرة");
  const src = await getRecipe(t, C, fromId);
  if (!src.lines.length) throw bad(`«${from.name}» بلا وصفة`);
  const lines = src.lines.filter((l: any) => l.componentId !== toId).map((l: any) => ({ componentId: l.componentId, qty: Math.round(l.enteredQty * factor * 10000) / 10000, unit: l.entryUnit, wastePct: l.wastePct }));
  const body: any = { lines };
  if (to.type === "STOCK") { body.outputQty = Math.round(src.outputQty * factor * 10000) / 10000; body.method = src.method || "BATCH"; }
  else {
    body.portions = src.card.portions;
    const mine = await t.maybe(`SELECT instructions FROM recipe_meta WHERE product_id=$1`, [toId]);
    if (!mine?.instructions && src.card.instructions) body.instructions = src.card.instructions;
  }
  return saveRecipe(t, C, toId, body);
}

/** standard cost of one unit from the recipes all the way down, with some items' prices scaled */
function stdWith(all: any, id: string, scale: Map<string, number>, depth = 0): number {
  const n = all.nodes.get(id), i = all.infos.get(id);
  if (!n || depth > 8) return (i ? i.avg ?? i.purchasePrice : 0) * (scale.get(id) ?? 1);
  return n.lines.reduce((a: number, l: any) => a + l.used * stdWith(all, l.componentId, scale, depth + 1), 0) / n.output;
}
export async function ingredientImpact(t: Db, C: string, q: any = {}) {
  const id = String(q.componentId || ""), pct = q.pct === undefined || q.pct === "" ? 10 : num(q.pct);
  if (!UUID.test(id)) throw bad("اختر المكوّن");
  if (!(pct > -100) || pct > 1000) throw bad("نسبة التغيير بين −99% و1000%");
  const comp = await t.maybe(`SELECT id, name, unit, purchase_price FROM products WHERE id=$1 AND company_id=$2`, [id, C]);
  if (!comp) throw notFound("المكوّن غير موجود");
  const all = await loadRecipes(t, C);
  const uses = (x: string, depth = 0): boolean => depth < 9 && (all.nodes.get(x)?.lines || []).some((l: any) => l.componentId === id || uses(l.componentId, depth + 1));
  const ids = [...all.nodes.keys()].filter((x) => uses(x));
  const sold = ids.length ? await t.rows(`SELECT l.product_id, SUM(l.qty * COALESCE(l.factor,1) * CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) q FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
      WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind IN ('INVOICE','CREDIT_NOTE') AND i.status='POSTED' AND i.date BETWEEN $2 AND $3 AND l.product_id = ANY($4::uuid[]) GROUP BY 1`, [C, addDays(today(), -29), today(), `{${ids.join(",")}}`]) : [];
  const prices = ids.length ? new Map((await t.rows(`SELECT id, sale_price FROM products WHERE id = ANY($1::uuid[])`, [`{${ids.join(",")}}`])).map((r: any) => [r.id, Number(r.salePrice || 0)])) : new Map();
  const up = new Map([[id, 1 + pct / 100]]), price0 = all.infos.get(id) ? all.infos.get(id)!.avg ?? all.infos.get(id)!.purchasePrice : Number(comp.purchasePrice || 0);
  const rows = ids.map((x) => {
    const n = all.nodes.get(x)!, now = stdWith(all, x, new Map()), after = stdWith(all, x, up), price = prices.get(x) || 0;
    const qtyMonth = Number(sold.find((s: any) => s.productId === x)?.q || 0), delta = after - now;
    return { productId: x, name: n.name, isPrep: n.type === "STOCK", salePrice: price, costNow: r2(now), costAfter: r2(after), delta: Math.round(delta * 10000) / 10000,
      sharePct: now > 0 && pct !== 0 ? Math.round(((delta / pct) * 100 / now) * 1000) / 10 : null,
      foodCostNow: price > 0 ? Math.round((now / price) * 1000) / 10 : null, foodCostAfter: price > 0 ? Math.round((after / price) * 1000) / 10 : null,
      soldMonth: Math.round(qtyMonth * 1000) / 1000, monthImpact: r2(qtyMonth * delta), priceToKeepMargin: price > 0 && now < price ? r2(price * (after / now)) : null };
  }).sort((a, b) => b.monthImpact - a.monthImpact || b.delta - a.delta);
  return { component: { id, name: comp.name, unit: comp.unit, cost: Math.round(price0 * 10000) / 10000, costAfter: Math.round(price0 * (1 + pct / 100) * 10000) / 10000 }, pct, rows,
    totals: { items: rows.length, dishes: rows.filter((r) => !r.isPrep).length, monthImpact: r2(rows.filter((r) => !r.isPrep).reduce((a, r) => a + r.monthImpact, 0)) } };
}
