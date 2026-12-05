/**
 * 3.74.0 — the units a recipe can be written in for an ingredient: its own base unit, its packs (كرتون، علبة… from
 * product_uoms), and the metric unit that goes with it (grams for an item stocked in kilograms, millilitres for litres,
 * and the reverse). The factor turns one written unit into the ingredient's base unit.
 */
import { Db } from "../db/pool";
import { bad } from "../lib/core";

export const normUnit = (s: any) => String(s ?? "").trim().toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\s.]+/g, "");
const KG = ["كجم", "كغ", "كغم", "كيلو", "كيلوجرام", "كيلوغرام", "kg", "kgs", "kilo", "kilogram"].map(normUnit);
const G = ["جم", "غ", "غم", "جرام", "غرام", "جرامات", "g", "gm", "gr", "gram", "grams"].map(normUnit);
const L = ["لتر", "ل", "لترات", "l", "lt", "ltr", "liter", "litre"].map(normUnit);
const ML = ["مل", "ملل", "مليلتر", "ملليلتر", "ml", "milliliter", "millilitre"].map(normUnit);
/** a unit's dimension and its size in the dimension's small unit (grams or millilitres) */
export function metric(u: any): { dim: "W" | "V"; size: number } | null {
  const n = normUnit(u);
  if (KG.includes(n)) return { dim: "W", size: 1000 };
  if (G.includes(n)) return { dim: "W", size: 1 };
  if (L.includes(n)) return { dim: "V", size: 1000 };
  if (ML.includes(n)) return { dim: "V", size: 1 };
  return null;
}
export type UnitOpt = { name: string; factor: number; kind: "BASE" | "PACK" | "METRIC" };
/** the units an ingredient can be written in, with what one of each is in its base unit */
export function unitOptions(base: string, packs: { name: string; factor: number }[]): UnitOpt[] {
  const out: UnitOpt[] = [{ name: base || "وحدة", factor: 1, kind: "BASE" }];
  const m = metric(base);
  if (m) {
    const other = m.dim === "W" ? (m.size === 1000 ? { name: "جم", size: 1 } : { name: "كجم", size: 1000 }) : m.size === 1000 ? { name: "مل", size: 1 } : { name: "لتر", size: 1000 };
    out.push({ name: other.name, factor: other.size / m.size, kind: "METRIC" });
  }
  for (const p of packs) if (Number(p.factor) > 0 && !out.some((o) => normUnit(o.name) === normUnit(p.name))) out.push({ name: p.name, factor: Number(p.factor), kind: "PACK" });
  return out;
}
/** packs of many products at once: productId → [{name, factor}] */
export async function packsOf(t: Db, C: string, ids: string[]) {
  const m = new Map<string, { name: string; factor: number }[]>();
  if (!ids.length) return m;
  for (const r of await t.rows(`SELECT product_id, name, factor FROM product_uoms WHERE company_id=$1 AND product_id = ANY($2::uuid[]) ORDER BY sort, name`, [C, `{${ids.join(",")}}`])) {
    const a = m.get(r.productId) || []; a.push({ name: r.name, factor: Number(r.factor) }); m.set(r.productId, a);
  }
  return m;
}
/** the factor of a written unit for an ingredient; any metric unit of the same kind converts (طن، ملغ are not offered but «كيلو»، «غرام» are) */
export function factorFor(itemName: string, base: string, packs: { name: string; factor: number }[], unit: any): number {
  if (unit === undefined || unit === null || String(unit).trim() === "" || normUnit(unit) === normUnit(base)) return 1;
  const p = packs.find((x) => normUnit(x.name) === normUnit(unit)); if (p) return Number(p.factor);
  const a = metric(unit), b = metric(base);
  if (a && b && a.dim === b.dim) return a.size / b.size;
  throw bad(`الوحدة «${unit}» لا تناسب «${itemName}» (وحدته ${base || "—"})`);
}
