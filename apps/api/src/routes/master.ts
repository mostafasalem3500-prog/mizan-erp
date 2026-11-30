import { Router } from "express";
import { validTaxId, validPartnerTaxId, TAX_ID_MSG } from "../lib/country";
import { checkPartner, enforcePartner, normPhone, ID_TYPES, REGIONS } from "../lib/partnerRules";
import { WHT_TYPES } from "../services/round23";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { issueToken, mailLink, linkOf, cleanLimits, isShowcaseEmail } from "../services/round363";
import { db, tx } from "../db/pool";
import { h, bad, conflict, notFound, req as need, num, paging, TAX_CODES, AppError, today } from "../lib/core";
import { authenticate, perm, cid, actor, p, ROLES, roleDef, can, safeCompany } from "../lib/auth";
import { TYPE_BY_CLASS, SUBTYPE_AR, SUBTYPES_BY_TYPE, normalizeSubtype } from "../accounting/coa";
import { BASE_CURRENCY, IS_EG, COUNTRY } from "../lib/country";
import { CAT_TREE } from "../services/round347";
import { EG_WHT_TYPES } from "../services/egypt";
const TYPE_AR: Record<string, string> = { ASSET: "أصول", LIABILITY: "خصوم", EQUITY: "حقوق ملكية", REVENUE: "إيرادات", EXPENSE: "مصروفات" };

export const master = Router();
master.use(authenticate);

export async function audit(req: any, action: string, entity: string, entityId: string | null, details?: any) {
  await db.insert("audit_logs", { companyId: req.company?.id || null, userId: req.auth.userId, userName: actor(req), action, entity, entityId, details: details || null }).catch(() => undefined);
}

// ─── partners ──────────────────────────────────────────────────────────────
const AR_DIGITS = (v: any) => (v == null ? v : String(v).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim());
/** Numeric fields typed with Arabic-Indic digits or spaces are stored as plain digits. */
function cleanPartnerBody(b: any) {
  for (const k of ["vatNumber", "crNumber", "idNumber", "buildingNo", "additionalNo", "postalCode"]) if (typeof b[k] === "string") b[k] = AR_DIGITS(b[k]).replace(/\s+/g, "") || null;
  for (const k of ["phone", "phone2"]) if (typeof b[k] === "string") b[k] = normPhone(b[k]);
  if (typeof b.email === "string") b.email = b.email.trim().toLowerCase() || null;
  if (b.idType !== undefined && !ID_TYPES[b.idType]) b.idType = null;
  return b;
}
master.get("/partners/meta", perm("partners.read"), h(async () => ({ idTypes: Object.fromEntries(Object.entries(ID_TYPES).map(([k, v]) => [k, { ar: v.ar, hint: v.hint || null }])), regions: REGIONS })));
master.get(
  "/partners",
  perm("partners.read"),
  h(async (req) => {
    const { limit, offset } = paging(req.query);
    const role = req.query.role === "SUPPLIER" ? "is_supplier" : req.query.role === "CUSTOMER" ? "is_customer" : null;
    const params: any[] = [cid(req)];
    const where = ["p.company_id=$1"];
    if (role) where.push(`p.${role}`);
    if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`(p.name ILIKE $${params.length} OR p.code ILIKE $${params.length} OR p.phone ILIKE $${params.length} OR p.vat_number ILIKE $${params.length})`); }
    if (req.query.active !== "all") where.push("p.is_active");
    params.push(limit, offset);
    const rows = await db.rows(
      `SELECT p.*, COALESCE((SELECT SUM(CASE WHEN a.system_key='AR' THEN l.debit-l.credit ELSE l.credit-l.debit END) FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE l.company_id=p.company_id AND l.partner_id=p.id AND a.system_key IN ('AR','AP') AND e.status='POSTED' AND ((a.system_key='AR' AND p.is_customer) OR (a.system_key='AP' AND p.is_supplier))),0) balance
,
         COALESCE((SELECT SUM(i.total - i.amount_paid) FROM invoices i WHERE i.company_id=p.company_id AND i.partner_id=p.id AND i.status='POSTED' AND i.kind IN ('INVOICE','DEBIT_NOTE') AND i.total - i.amount_paid > 0.001 AND COALESCE(i.due_date, i.date) < CURRENT_DATE
           AND ((i.direction='SALE' AND p.is_customer) OR (i.direction='PURCHASE' AND p.is_supplier AND NOT p.is_customer))),0) overdue,
         (SELECT MAX(i.date) FROM invoices i WHERE i.company_id=p.company_id AND i.partner_id=p.id AND i.status='POSTED') last_doc_date
       FROM partners p WHERE ${where.join(" AND ")} ORDER BY p.name LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    for (const r of rows) { const c = checkPartner(r); const asSup = role === "is_supplier" || (r.isSupplier && !r.isCustomer); r.taxReady = asSup ? c.supplierReady : c.taxReady; r.taxMissing = asSup ? c.supplierMissing : c.missing; }
    return rows;
  }),
);

master.get("/partners/:id", perm("partners.read"), h(async (req) => { const r = await db.one(`SELECT * FROM partners WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)], "الطرف غير موجود"); const c = checkPartner(r); return { ...r, taxReady: c.taxReady, taxMissing: c.missing, taxErrors: c.errors }; }));

master.post(
  "/partners",
  perm("partners.write"),
  h(async (req) => {
    const b = cleanPartnerBody(req.body || {});
    const name = String(need(b, "name", "الاسم")).trim();
    if (!b.isCustomer && !b.isSupplier) b.isCustomer = true;
    if (b.vatNumber && !validPartnerTaxId(b.vatNumber)) throw bad(TAX_ID_MSG);
    if (!IS_EG) { const err = enforcePartner({ kind: "COMPANY", country: COUNTRY, ...b, name }, { strict: b.strict !== false }); if (err) throw bad(err); }
    const code = b.code?.trim() || (await nextCode(cid(req), b.isSupplier && !b.isCustomer ? "S" : "C"));
    const row = await db.insert("partners", {
      companyId: cid(req), code, name, nameEn: b.nameEn || null, isCustomer: !!b.isCustomer, isSupplier: !!b.isSupplier, kind: b.kind === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY",
      vatNumber: b.vatNumber || null, crNumber: b.crNumber || null, phone: b.phone || null, email: b.email || null, street: b.street || null, buildingNo: b.buildingNo || null,
      district: b.district || null, city: b.city || null, postalCode: b.postalCode || null, country: b.country || COUNTRY, creditLimit: num(b.creditLimit), paymentTerms: Math.max(0, Math.round(num(b.paymentTerms))), notes: b.notes || null,
      currency: /^[A-Z]{3}$/.test(String(b.currency || "").toUpperCase()) ? String(b.currency).toUpperCase() : BASE_CURRENCY, priceListId: b.priceListId || null,
      isNonResident: !!b.isNonResident, whtType: IS_EG ? (EG_WHT_TYPES[b.whtType] ? b.whtType : null) : b.isNonResident && WHT_TYPES[b.whtType] ? b.whtType : null,
      etaType: ["B", "P", "F"].includes(b.etaType) ? b.etaType : null, governate: b.governate || null, idNumber: b.idNumber || null,
      additionalNo: b.additionalNo || null, region: b.region || null, phone2: b.phone2 || null, contactPerson: b.contactPerson || null, idType: b.idType || null, vatExemptReason: b.vatExemptReason || null,
    }).catch((e) => { if (e.code === "23505") throw conflict("كود العميل/المورد مستخدم مسبقاً"); throw e; });
    await audit(req, "CREATE", "partner", row.id, { name });
    return row;
  }),
);

master.put(
  "/partners/:id",
  perm("partners.write"),
  h(async (req) => {
    const b = cleanPartnerBody(req.body || {});
    if (b.vatNumber && !validPartnerTaxId(b.vatNumber)) throw bad(TAX_ID_MSG);
    if (!IS_EG) {
      const cur = await db.one(`SELECT * FROM partners WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)], "الطرف غير موجود");
      const merged = { ...cur, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) };
      // the full-data rule applies when the customer form is saved, not to quick toggles (e.g. activate / deactivate)
      const formSave = ["street", "vatNumber", "phone", "buildingNo"].some((k) => k in b);
      const err = enforcePartner(merged, { strict: formSave && b.strict !== false && merged.isActive !== false });
      if (err) throw bad(err);
    }
    const row = await db.update("partners", { id: p(req).id, companyId: cid(req) }, {
      name: b.name, nameEn: b.nameEn, isCustomer: b.isCustomer, isSupplier: b.isSupplier, kind: b.kind, vatNumber: b.vatNumber ?? null, crNumber: b.crNumber ?? null, phone: b.phone ?? null, email: b.email ?? null,
      street: b.street ?? null, buildingNo: b.buildingNo ?? null, district: b.district ?? null, city: b.city ?? null, postalCode: b.postalCode ?? null, country: b.country, creditLimit: b.creditLimit === undefined ? undefined : num(b.creditLimit),
      paymentTerms: b.paymentTerms === undefined ? undefined : Math.round(num(b.paymentTerms)), notes: b.notes ?? null, isActive: b.isActive,
      currency: b.currency === undefined ? undefined : /^[A-Z]{3}$/.test(String(b.currency).toUpperCase()) ? String(b.currency).toUpperCase() : BASE_CURRENCY, priceListId: b.priceListId === undefined ? undefined : b.priceListId || null,
      isNonResident: b.isNonResident === undefined ? undefined : !!b.isNonResident, whtType: b.whtType === undefined ? undefined : IS_EG ? (EG_WHT_TYPES[b.whtType] ? b.whtType : null) : b.isNonResident !== false && WHT_TYPES[b.whtType] ? b.whtType : null,
      etaType: b.etaType === undefined ? undefined : ["B", "P", "F"].includes(b.etaType) ? b.etaType : null, governate: b.governate === undefined ? undefined : b.governate || null, idNumber: b.idNumber === undefined ? undefined : b.idNumber || null,
      additionalNo: b.additionalNo === undefined ? undefined : b.additionalNo || null, region: b.region === undefined ? undefined : b.region || null, phone2: b.phone2 === undefined ? undefined : b.phone2 || null,
      contactPerson: b.contactPerson === undefined ? undefined : b.contactPerson || null, idType: b.idType === undefined ? undefined : b.idType || null, vatExemptReason: b.vatExemptReason === undefined ? undefined : b.vatExemptReason || null,
    });
    if (!row) throw notFound();
    await audit(req, "UPDATE", "partner", row.id, { name: row.name });
    return row;
  }),
);

master.delete(
  "/partners/:id",
  perm("partners.write"),
  h(async (req) => {
    await db.one(`SELECT id FROM partners WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)], "الطرف غير موجود");
    const used = await db.maybe(`SELECT 1 FROM invoices WHERE partner_id=$1 UNION SELECT 1 FROM payments WHERE partner_id=$1 UNION SELECT 1 FROM journal_lines WHERE partner_id=$1 LIMIT 1`, [p(req).id]);
    if (used) {
      await db.exec(`UPDATE partners SET is_active=false WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)]);
      return { ok: true, deactivated: true, message: "الطرف مرتبط بحركات — تم إيقافه بدلاً من حذفه" };
    }
    await db.exec(`DELETE FROM partners WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)]);
    return { ok: true };
  }),
);

export async function nextCode(companyId: string, prefix: string) {
  const r = await db.one(`INSERT INTO sequences(company_id, key, next) VALUES ($1,$2,2) ON CONFLICT (company_id, key) DO UPDATE SET next=sequences.next+1 RETURNING next-1 AS n`, [companyId, `CODE-${prefix}`]);
  return `${prefix}-${String(r.n).padStart(4, "0")}`;
}

// ─── products & categories ────────────────────────────────────────────────

/** Product columns for lists — the image travels as a cacheable media URL (versioned), never as inline base64. */
export const PRODUCT_COLS = `p.id, p.company_id, p.sku, p.barcode, p.name, p.name_en, p.type, p.category_id, p.unit, p.sale_price, p.purchase_price, p.tax_code, p.reorder_level, p.is_active, p.is_demo, p.created_at, p.track_lots, p.shelf_life_days, p.image_updated_at, p.buy_roles, p.sale_class,
  CASE WHEN p.image IS NOT NULL THEN '/api/media/products/' || p.id || '?v=' || COALESCE(floor(extract(epoch FROM p.image_updated_at))::bigint, 0) END AS image`;

const IMG_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
/** Validates an uploaded image: data URL → stored; null/"" → removed; existing media URL → unchanged (undefined). */
export function cleanImage(v: any): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const s = String(v);
  if (s.startsWith("/api/media/")) return undefined;
  if (!IMG_RE.test(s)) throw bad("صيغة الصورة غير مدعومة — استخدم JPG أو PNG أو WEBP");
  if (s.length > 700000) throw bad("الصورة كبيرة — الحد 500 كيلوبايت تقريباً");
  return s;
}

master.get(
  "/products",
  perm("products.read"),
  h(async (req) => {
    const { limit, offset } = paging(req.query);
    const params: any[] = [cid(req)];
    const where = ["p.company_id=$1"];
    if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR p.barcode ILIKE $${params.length})`); }
    if (req.query.barcode) { params.push(req.query.barcode); where.push(`(p.barcode=$${params.length} OR p.sku=$${params.length} OR EXISTS (SELECT 1 FROM product_uoms u WHERE u.product_id=p.id AND u.barcode=$${params.length}))`); }
    if (req.query.categoryId && /^[0-9a-f-]{36}$/i.test(String(req.query.categoryId))) { params.push([String(req.query.categoryId)]); where.push(`p.category_id IN ${CAT_TREE(`$${params.length}`)}`); }
    if (req.query.active !== "all") where.push("p.is_active");
    // classification: what the sale screens, the purchase screens and the recipe editor offer
    if (req.query.use === "sale") where.push("p.sale_class IS NOT NULL");
    else if (req.query.use === "buy") where.push("cardinality(p.buy_roles) > 0");
    else if (req.query.use === "component") where.push("p.type='STOCK' AND ('COMPONENT' = ANY(p.buy_roles) OR EXISTS (SELECT 1 FROM product_recipes r WHERE r.product_id=p.id))");
    if (["STOCK", "RECIPE", "SERVICE"].includes(String(req.query.saleClass))) { params.push(String(req.query.saleClass)); where.push(`p.sale_class=$${params.length}`); }
    else if (req.query.saleClass === "NONE") where.push("p.sale_class IS NULL");
    params.push(limit, offset);
    const rows = await db.rows(
      `SELECT ${PRODUCT_COLS}, c.name AS category, c.color AS category_color, COALESCE(s.qty,0) qty, COALESCE(s.value,0) stock_value, CASE WHEN COALESCE(s.qty,0)>0 THEN s.value/s.qty ELSE p.purchase_price END avg_cost,
         COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'factor', u.factor, 'barcode', u.barcode, 'salePrice', u.sale_price, 'purchasePrice', u.purchase_price) ORDER BY u.sort, u.factor) FROM product_uoms u WHERE u.product_id=p.id), '[]'::json) uoms
       FROM products p LEFT JOIN product_categories c ON c.id=p.category_id
       LEFT JOIN (SELECT product_id, SUM(qty) qty, SUM(value) value FROM stock_balances WHERE company_id=$1${req.auth.lockedBranchId ? ` AND warehouse_id IN (SELECT id FROM warehouses WHERE branch_id='${req.auth.lockedBranchId}'::uuid)` : ""} GROUP BY product_id) s ON s.product_id=p.id
       WHERE ${where.join(" AND ")} ORDER BY p.sku LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    if (req.query.priceListId && rows.length) {
      const { resolvePrices } = require("../services/pricelists") as typeof import("../services/pricelists");
      const prices = await resolvePrices(db, cid(req), String(req.query.priceListId), rows.map((r) => r.id), Number(req.query.qty) || 1);
      for (const r of rows) if (prices[r.id] !== undefined) { r.listPrice = r.salePrice; r.salePrice = prices[r.id]; r.priceListApplied = true; }
    }
    return rows;
  }),
);

/**
 * Item classification. Purchases: any of stock / service / ingredient. Sales: stock item, item with a recipe, service,
 * or not sold. The engine's type follows: anything held in stock or made from a recipe is STOCK, the rest SERVICE.
 * A request that sends only `type` (imports, the public API, older screens) is classified from it.
 */
export function classify(b: any, current?: { type: string; buyRoles: string[]; saleClass: string | null }) {
  const sent = b.buyRoles !== undefined || b.saleClass !== undefined;
  if (!sent) return null;
  let roles: string[] = Array.isArray(b.buyRoles) ? [...new Set(b.buyRoles.map((x: any) => String(x).toUpperCase()))].filter((x) => ["STOCK", "SERVICE", "COMPONENT"].includes(x as string)) as string[] : current?.buyRoles || [];
  const sc = b.saleClass === undefined ? current?.saleClass ?? null : ["STOCK", "RECIPE", "SERVICE"].includes(String(b.saleClass).toUpperCase()) ? String(b.saleClass).toUpperCase() : null;
  if (!roles.length && !sc) throw bad("حدّد استخدام الصنف: في المشتريات (مخزني، خدمي، مكوِّن) أو في البيع (مخزني، له خلطة، خدمي)");
  const stockish = roles.includes("STOCK") || roles.includes("COMPONENT") || sc === "STOCK" || sc === "RECIPE";
  if (sc === "SERVICE" && roles.includes("COMPONENT")) throw bad("الصنف الذي يُباع كخدمة لا يكون مكوِّناً مخزنياً في الوقت نفسه — عرّف المكوِّن صنفاً مستقلاً");
  if (sc === "SERVICE" && roles.includes("STOCK")) throw bad("الصنف الذي يُباع كخدمة لا يُشترى كصنف مخزني — اختر «خدمي» في المشتريات أو غيّر تصنيف البيع");
  const type = sc === "SERVICE" ? "SERVICE" : stockish ? "STOCK" : "SERVICE";
  return { type, buyRoles: roles, saleClass: sc, classed: true };
}

/** Classification of an existing item: the new classes, and whether the engine's type would change (refused when the item has stock history). */
async function reclassCheck(companyId: string, id: string, b: any) {
  const cur = await db.one(`SELECT type, buy_roles, sale_class FROM products WHERE id=$1 AND company_id=$2`, [id, companyId], "الصنف غير موجود");
  const cls = classify(b, cur)!;
  const typeChanged = cls.type !== cur.type;
  if (typeChanged && cls.type === "SERVICE") {
    const used = await db.one(`SELECT (SELECT COUNT(*) FROM stock_moves WHERE company_id=$1 AND product_id=$2)::int moves, (SELECT COUNT(*) FROM product_recipes WHERE company_id=$1 AND component_id=$2)::int comp`, [companyId, id]);
    if (used.moves) throw bad("للصنف حركات مخزون، فلا يتحول إلى خدمة. أوقفه وعرّف صنفاً خدمياً جديداً");
    if (used.comp) throw bad("الصنف مكوِّن في خلطة، فلا يتحول إلى خدمة");
  }
  return { ...cls, typeChanged };
}

/** The last posted price of an item with a party (what this customer paid, what this supplier charged): before VAT, per base unit, base-currency invoices only. */
master.get("/products/:id/last-price", perm("products.read"), h(async (req) => {
  const direction = req.query.direction === "PURCHASE" ? "PURCHASE" : "SALE";
  const pid = /^[0-9a-f-]{36}$/i.test(String(req.query.partnerId || "")) ? String(req.query.partnerId) : null;
  if (!pid) return { last: null };
  const r = await db.maybe(`SELECT i.id, i.number, i.date, l.net_amount / NULLIF(l.qty * (1 - l.discount_pct/100.0) * l.factor, 0) AS price, l.discount_pct
     FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.company_id=$1 AND i.partner_id=$2 AND l.product_id=$3 AND i.direction=$4 AND i.kind='INVOICE' AND i.status='POSTED' AND i.exchange_rate=1 AND l.unit_price > 0 AND l.qty > 0 AND l.discount_pct < 100 AND COALESCE(l.promo_discount,0) = 0
     ORDER BY i.date DESC, i.created_at DESC LIMIT 1`, [cid(req), pid, p(req).id, direction]);
  return { last: r ? { invoiceId: r.id, number: r.number, date: r.date, price: Math.round(Number(r.price) * 10000) / 10000, discountPct: Number(r.discountPct) } : null };
}));

/** Classifies many items at once: the sale class, and adding or removing the «ingredient» use. Items that cannot take the change are skipped with the reason. */
master.post("/products/classify", perm("products.write"), h(async (req) => {
  const b = req.body || {};
  const ids: string[] = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))].filter((x) => /^[0-9a-f-]{36}$/i.test(x as string)) as string[] : [];
  if (!ids.length) throw bad("حدّد الأصناف");
  if (ids.length > 2000) throw bad("حتى 2000 صنف في المرة");
  const setSale = b.saleClass !== undefined, setComp = b.component === true || b.component === false;
  if (!setSale && !setComp) throw bad("اختر ما يتغير: تصنيف البيع أو استخدام «مكوِّن»");
  const rows = await db.rows(`SELECT id, name, buy_roles, sale_class FROM products WHERE company_id=$1 AND id = ANY($2::uuid[])`, [cid(req), ids]);
  let updated = 0; const skipped: { name: string; reason: string }[] = [];
  for (const r of rows) {
    let roles: string[] = r.buyRoles || [];
    if (setComp) roles = b.component ? [...new Set([...roles, "COMPONENT"])] : roles.filter((x) => x !== "COMPONENT");
    try {
      const cls = await reclassCheck(cid(req), r.id, { buyRoles: roles, ...(setSale ? { saleClass: b.saleClass } : {}) });
      await db.exec(`UPDATE products SET buy_roles=$2::text[], sale_class=$3, classed=true${cls.typeChanged ? ", type=$4" : ""}${cls.type === "SERVICE" ? ", track_lots=false" : ""} WHERE id=$1`, cls.typeChanged ? [r.id, `{${cls.buyRoles.join(",")}}`, cls.saleClass, cls.type] : [r.id, `{${cls.buyRoles.join(",")}}`, cls.saleClass]);
      updated++;
    } catch (e: any) { skipped.push({ name: r.name, reason: String(e?.message || "تعذّر") }); }
  }
  await audit(req, "CLASSIFY", "product", null, { count: updated, skipped: skipped.length, saleClass: setSale ? b.saleClass ?? null : undefined, component: setComp ? b.component : undefined });
  return { updated, skipped };
}));

master.post(
  "/products",
  perm("products.write"),
  h(async (req) => {
    const b = req.body || {};
    const name = String(need(b, "name", "اسم الصنف")).trim();
    if (b.taxCode && !TAX_CODES[b.taxCode]) throw bad("رمز ضريبي غير صحيح");
    const image = cleanImage(b.image) ?? null;
    const sku = b.sku?.trim() || (await nextCode(cid(req), "P"));
    const cls = classify(b);
    if (cls) b.type = cls.type;
    const row = await db.insert("products", {
      ...(cls ? { buyRoles: `{${cls.buyRoles.join(",")}}`, saleClass: cls.saleClass, classed: true } : {}),
      companyId: cid(req), sku, barcode: b.barcode || null, name, nameEn: b.nameEn || null, type: b.type === "SERVICE" ? "SERVICE" : "STOCK", categoryId: b.categoryId || null, unit: b.unit || "حبة",
      salePrice: num(b.salePrice), purchasePrice: num(b.purchasePrice), taxCode: b.taxCode || "S", reorderLevel: num(b.reorderLevel), image, imageUpdatedAt: image ? new Date() : null,
      trackLots: b.type !== "SERVICE" && !!b.trackLots, shelfLifeDays: b.shelfLifeDays ? Math.max(1, Math.round(num(b.shelfLifeDays))) : null,
      etaItemType: ["EGS", "GS1"].includes(b.etaItemType) ? b.etaItemType : null, etaItemCode: b.etaItemCode || null, etaUnitType: b.etaUnitType || null,
    }).catch((e) => { if (e.code === "23505") throw conflict("رمز الصنف (SKU) مستخدم مسبقاً"); throw e; });
    if (Array.isArray(b.uoms)) await saveUoms(cid(req), row.id, b.uoms);
    if (b.openingQty && row.type === "STOCK") {
      const { stockAdjustment } = require("../services/misc") as typeof import("../services/misc");
      await tx((t) => stockAdjustment(t, cid(req), actor(req), { kind: "OPENING", lines: [{ productId: row.id, qty: num(b.openingQty), unitCost: num(b.purchasePrice) }] }));
    }
    await audit(req, "CREATE", "product", row.id, { name });
    return productRow(cid(req), row.id);
  }),
);

master.put(
  "/products/:id",
  perm("products.write"),
  h(async (req) => {
    const b = req.body || {};
    if (b.taxCode && !TAX_CODES[b.taxCode]) throw bad("رمز ضريبي غير صحيح");
    const image = cleanImage(b.image);
    const cls = b.buyRoles !== undefined || b.saleClass !== undefined ? await reclassCheck(cid(req), p(req).id, b) : null;
    b.type = cls?.typeChanged ? cls.type : undefined; // the type of an existing item changes only through its classification
    if (cls && cls.type === "SERVICE") b.trackLots = false;
    const row = await db.update("products", { id: p(req).id, companyId: cid(req) }, {
      ...(cls ? { buyRoles: `{${cls.buyRoles.join(",")}}`, saleClass: cls.saleClass, classed: true } : {}),
      sku: b.sku, barcode: b.barcode ?? null, name: b.name, nameEn: b.nameEn ?? null, categoryId: b.categoryId ?? null, unit: b.unit, salePrice: b.salePrice === undefined ? undefined : num(b.salePrice),
      purchasePrice: b.purchasePrice === undefined ? undefined : num(b.purchasePrice), taxCode: b.taxCode, reorderLevel: b.reorderLevel === undefined ? undefined : num(b.reorderLevel), image, imageUpdatedAt: image === undefined ? undefined : new Date(), isActive: b.isActive, type: b.type,
      trackLots: b.trackLots === undefined ? undefined : !!b.trackLots, shelfLifeDays: b.shelfLifeDays === undefined ? undefined : b.shelfLifeDays ? Math.max(1, Math.round(num(b.shelfLifeDays))) : null,
      etaItemType: b.etaItemType === undefined ? undefined : ["EGS", "GS1"].includes(b.etaItemType) ? b.etaItemType : null, etaItemCode: b.etaItemCode === undefined ? undefined : b.etaItemCode || null, etaUnitType: b.etaUnitType === undefined ? undefined : b.etaUnitType || null,
    }).catch((e) => { if (e.code === "23505") throw conflict("رمز الصنف مستخدم مسبقاً"); throw e; });
    if (!row) throw notFound();
    if (row.trackLots) { const { openLotsForExisting } = require("../accounting/stock") as typeof import("../accounting/stock"); await tx((t) => openLotsForExisting(t, cid(req), row.id, today())); }
    if (Array.isArray(b.uoms)) await saveUoms(cid(req), row.id, b.uoms);
    return productRow(cid(req), row.id);
  }),
);

const productRow = (companyId: string, id: string) => db.one(`SELECT ${PRODUCT_COLS} FROM products p WHERE p.id=$1 AND p.company_id=$2`, [id, companyId]);

// ─── product images (single + bulk) ─────────────────────────────────────────
master.put("/products/:id/image", perm("products.write"), h(async (req) => {
  const image = cleanImage(req.body?.image ?? null);
  if (image === undefined) return productRow(cid(req), p(req).id);
  const r = await db.maybe(`UPDATE products SET image=$3, image_updated_at=now() WHERE id=$1 AND company_id=$2 RETURNING id`, [p(req).id, cid(req), image]);
  if (!r) throw notFound("الصنف غير موجود");
  await audit(req, image ? "SET_IMAGE" : "REMOVE_IMAGE", "product", p(req).id);
  return productRow(cid(req), p(req).id);
}));
master.post("/products/images", perm("products.write"), h(async (req) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length) throw bad("لم تُحدد صور");
  if (items.length > 60) throw bad("الحد الأقصى 60 صورة في المرة الواحدة");
  const done: string[] = [], errors: { productId: string; message: string }[] = [];
  for (const it of items) {
    try {
      const image = cleanImage(it.image ?? null);
      if (image === undefined) continue;
      const r = await db.maybe(`UPDATE products SET image=$3, image_updated_at=now() WHERE id::text=$1 AND company_id=$2 RETURNING id`, [String(it.productId), cid(req), image]);
      if (!r) throw notFound("الصنف غير موجود");
      done.push(r.id);
    } catch (e: any) { errors.push({ productId: String(it.productId), message: e.message }); }
  }
  await audit(req, "SET_IMAGES", "product", null, { count: done.length });
  return { updated: done.length, errors, rows: done.length ? await db.rows(`SELECT ${PRODUCT_COLS} FROM products p WHERE p.id = ANY($1::uuid[])`, [done]) : [] };
}));

/** Replaces a product's pack units (keeps ids of unchanged names so open documents keep referring to them). */
async function saveUoms(companyId: string, productId: string, uoms: any[]) {
  const clean = uoms.map((u, i) => ({ name: String(u.name || "").trim(), factor: num(u.factor), barcode: u.barcode ? String(u.barcode).trim() : null, salePrice: u.salePrice === "" || u.salePrice === null || u.salePrice === undefined ? null : num(u.salePrice), purchasePrice: u.purchasePrice === "" || u.purchasePrice === null || u.purchasePrice === undefined ? null : num(u.purchasePrice), sort: i })).filter((u) => u.name && u.factor > 0);
  const names = clean.map((u) => u.name);
  await db.exec(`DELETE FROM product_uoms WHERE company_id=$1 AND product_id=$2 AND NOT (name = ANY($3))`, [companyId, productId, names]);
  for (const u of clean) {
    await db.exec(`INSERT INTO product_uoms(company_id, product_id, name, factor, barcode, sale_price, purchase_price, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (product_id, name) DO UPDATE SET factor=EXCLUDED.factor, barcode=EXCLUDED.barcode, sale_price=EXCLUDED.sale_price, purchase_price=EXCLUDED.purchase_price, sort=EXCLUDED.sort`, [companyId, productId, u.name, u.factor, u.barcode, u.salePrice, u.purchasePrice, u.sort]);
  }
}

master.delete(
  "/products/:id",
  perm("products.write"),
  h(async (req) => {
    const used = await db.maybe(`SELECT 1 FROM invoice_lines WHERE product_id=$1 UNION SELECT 1 FROM stock_moves WHERE product_id=$1
      UNION SELECT 1 FROM mfg_boms b WHERE b.product_id=$1 OR b.lines @> jsonb_build_array(jsonb_build_object('componentId', $1::text)) OR b.byproducts @> jsonb_build_array(jsonb_build_object('productId', $1::text)) LIMIT 1`, [p(req).id]); // used in a bill of materials too
    if (used) { await db.exec(`UPDATE products SET is_active=false WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)]); return { ok: true, deactivated: true, message: "الصنف له حركات — تم إيقافه" }; }
    await db.exec(`DELETE FROM stock_balances WHERE product_id=$1`, [p(req).id]);
    await db.exec(`DELETE FROM products WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)]);
    return { ok: true };
  }),
);

master.get("/warehouses", perm("inventory.read"), h(async (req) => db.rows(`SELECT w.*, b.name AS branch_name FROM warehouses w LEFT JOIN branches b ON b.id=w.branch_id WHERE w.company_id=$1 ${req.auth.lockedBranchId ? "AND w.branch_id=$2" : ""} ORDER BY w.is_default DESC, w.code`, req.auth.lockedBranchId ? [cid(req), req.auth.lockedBranchId] : [cid(req)])));
/** Validates a branch id against the company; "" / null → null (no home branch). */
export async function ownBranch(companyId: string, id: any): Promise<string | null> {
  if (!id) return null;
  const b = await db.maybe(`SELECT id FROM branches WHERE id::text=$1 AND company_id=$2`, [String(id), companyId]);
  if (!b) throw bad("الفرع غير موجود");
  return b.id;
}
master.post("/warehouses", perm("inventory.write"), h(async (req) => db.insert("warehouses", { companyId: cid(req), code: String(need(req.body, "code", "الكود")), name: String(need(req.body, "name", "الاسم")), branchId: (await ownBranch(cid(req), req.body.branchId)) || (await db.one(`SELECT id FROM branches WHERE company_id=$1 ORDER BY is_main DESC, code LIMIT 1`, [cid(req)])).id }).catch((e) => { if (e.code === "23505") throw conflict("الكود مستخدم"); throw e; })));
master.put("/warehouses/:id", perm("inventory.write"), h(async (req) => { if (req.body.isDefault) await db.exec(`UPDATE warehouses SET is_default=false WHERE company_id=$1`, [cid(req)]); return db.update("warehouses", { id: p(req).id, companyId: cid(req) }, { name: req.body.name, code: req.body.code, isDefault: req.body.isDefault, isActive: req.body.isActive, branchId: req.body.branchId ? await ownBranch(cid(req), req.body.branchId) : undefined }); }));

// ─── chart of accounts ─────────────────────────────────────────────────────
master.get(
  "/accounts",
  perm("accounting.read"),
  h(async (req) => {
    const rows = await db.rows(
      `SELECT a.*, COALESCE(b.bal,0) balance FROM accounts a LEFT JOIN (SELECT l.account_id, SUM(l.debit-l.credit) bal FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.company_id=$1 AND e.status='POSTED' GROUP BY l.account_id) b ON b.account_id=a.id
       WHERE a.company_id=$1 ORDER BY a.code`,
      [cid(req)],
    );
    // roll balances up to group accounts
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const r of rows) {
      let p = r.parentId ? byId.get(r.parentId) : null;
      while (p) { p.balance = Number(p.balance) + Number(r.balance) * (r.isGroup ? 0 : 1); p = p.parentId ? byId.get(p.parentId) : null; }
    }
    return { rows, subtypes: SUBTYPE_AR, subtypesByType: SUBTYPES_BY_TYPE };
  }),
);

master.post(
  "/accounts",
  perm("accounting.write"),
  h(async (req) => {
    const b = req.body || {};
    const code = String(need(b, "code", "رقم الحساب")).trim();
    const nameAr = String(need(b, "nameAr", "اسم الحساب")).trim();
    const parent = b.parentId ? await db.one(`SELECT * FROM accounts WHERE id=$1 AND company_id=$2`, [b.parentId, cid(req)], "الحساب الرئيسي غير موجود") : null;
    if (!parent && !TYPE_BY_CLASS[code[0]]) throw bad("رقم الحساب يجب أن يبدأ بـ 1-5");
    const type = parent ? parent.type : TYPE_BY_CLASS[code[0]];
    if (b.subtype && !SUBTYPES_BY_TYPE[type]?.includes(b.subtype)) throw bad(`تصنيف «${SUBTYPE_AR[b.subtype] || b.subtype}» لا يناسب حساباً من نوع ${TYPE_AR[type] || type} — اختر من: ${SUBTYPES_BY_TYPE[type].map((x) => SUBTYPE_AR[x]).join("، ")}`);
    const subtype = normalizeSubtype(type, b.subtype || parent?.subtype);
    if (parent) {
      const posted = await db.maybe(`SELECT 1 FROM journal_lines WHERE account_id=$1 LIMIT 1`, [parent.id]);
      if (posted) throw bad("لا يمكن إضافة حساب فرعي تحت حساب عليه حركات");
      if (!parent.isGroup) await db.exec(`UPDATE accounts SET is_group=true WHERE id=$1`, [parent.id]);
    }
    const row = await db.insert("accounts", { companyId: cid(req), code, nameAr, nameEn: b.nameEn || null, type, subtype, parentId: parent?.id || null, level: parent ? parent.level + 1 : 1, isGroup: !!b.isGroup, isCashBank: !!b.isCashBank || ["CASH", "BANK"].includes(subtype) && !b.isGroup })
      .catch((e) => { if (e.code === "23505") throw conflict("رقم الحساب مستخدم مسبقاً"); throw e; });
    await audit(req, "CREATE", "account", row.id, { code, nameAr });
    return row;
  }),
);

master.put(
  "/accounts/:id",
  perm("accounting.write"),
  h(async (req) => {
    const a = await db.one(`SELECT * FROM accounts WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)]);
    const b = req.body || {};
    if (b.subtype && !SUBTYPES_BY_TYPE[a.type]?.includes(b.subtype)) throw bad(`تصنيف «${SUBTYPE_AR[b.subtype] || b.subtype}» لا يناسب حساباً من نوع ${TYPE_AR[a.type] || a.type} — اختر من: ${SUBTYPES_BY_TYPE[a.type].map((x) => SUBTYPE_AR[x]).join("، ")}`);
    if (b.isActive === false && a.systemKey) throw bad("لا يمكن إيقاف حساب نظامي");
    const row = await db.update("accounts", { id: a.id }, { code: b.code, nameAr: b.nameAr, nameEn: b.nameEn, subtype: b.subtype, isActive: b.isActive, isCashBank: b.isCashBank })
      .catch((e) => { if (e.code === "23505") throw conflict("رقم الحساب مستخدم مسبقاً"); throw e; });
    return row;
  }),
);

master.delete(
  "/accounts/:id",
  perm("accounting.write"),
  h(async (req) => {
    const a = await db.one(`SELECT * FROM accounts WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)]);
    if (a.systemKey || a.isSystem) throw bad("لا يمكن حذف حساب نظامي");
    const used = await db.maybe(`SELECT 1 FROM journal_lines WHERE account_id=$1 UNION SELECT 1 FROM accounts WHERE parent_id=$1 LIMIT 1`, [a.id]);
    if (used) throw bad("الحساب عليه حركات أو له حسابات فرعية");
    await db.exec(`DELETE FROM accounts WHERE id=$1`, [a.id]);
    return { ok: true };
  }),
);

master.get("/cost-centers", perm("dashboard.read"), h(async (req) => db.rows(`SELECT * FROM cost_centers WHERE company_id=$1 ORDER BY code`, [cid(req)])));
master.post("/cost-centers", perm("accounting.write"), h(async (req) => db.insert("cost_centers", { companyId: cid(req), code: String(need(req.body, "code", "الكود")), name: String(need(req.body, "name", "الاسم")) })));

// ─── company settings & users ──────────────────────────────────────────────
master.get("/settings", perm("settings.read"), h(async (req) => ({ ...safeCompany(await db.one(`SELECT * FROM companies WHERE id=$1`, [cid(req)])), zatca: await db.maybe(`SELECT company_id, phase, environment, egs_serial, egs_uuid, branch_name, industry, onboarded_at, icv_counter, (compliance_cert IS NOT NULL) has_compliance, (production_cert IS NOT NULL) has_production, (csr IS NOT NULL) has_csr FROM zatca_configs WHERE company_id=$1`, [cid(req)]) })));

master.put(
  "/settings",
  perm("settings.write"),
  h(async (req) => {
    const b = req.body || {};
    if (b.vatNumber && !validTaxId(b.vatNumber)) throw bad(TAX_ID_MSG);
    if (b.logo && String(b.logo).length > 400000) throw bad("الشعار كبير — الحد 300 كيلوبايت");
    const row = await db.update("companies", { id: cid(req) }, {
      nameAr: b.nameAr, nameEn: b.nameEn, vatNumber: b.vatNumber ?? null, crNumber: b.crNumber ?? null, phone: b.phone, email: b.email, website: b.website, logo: b.logo, street: b.street, buildingNo: b.buildingNo, additionalNo: b.additionalNo,
      district: b.district, city: b.city, postalCode: b.postalCode, fiscalYearStart: b.fiscalYearStart === undefined ? undefined : Math.min(12, Math.max(1, Math.round(num(b.fiscalYearStart)))),
      allowNegativeStock: b.allowNegativeStock, pricesIncludeVat: b.pricesIncludeVat, blockExpiredSales: b.blockExpiredSales, vatPeriod: b.vatPeriod === undefined ? undefined : b.vatPeriod === "MONTHLY" ? "MONTHLY" : "QUARTERLY", egSimplified: IS_EG && b.egSimplified !== undefined ? !!b.egSimplified : undefined, invoiceFooter: b.invoiceFooter, invoiceTerms: b.invoiceTerms, invoiceTemplate: b.invoiceTemplate, updatedAt: new Date(),
    });
    await audit(req, "UPDATE", "settings", cid(req));
    return row;
  }),
);

/** A ready role, or one the establishment defined («R:<id>»); null when it is neither. */
async function memberRole(companyId: string, raw: any): Promise<string | null> {
  const v = String(raw || "");
  if (/^R:[0-9a-f-]{36}$/i.test(v)) return (await db.maybe(`SELECT 1 FROM company_roles WHERE id=$1 AND company_id=$2`, [v.slice(2), companyId])) ? `R:${v.slice(2).toLowerCase()}` : null;
  return ROLES[v.toUpperCase()] ? v.toUpperCase() : null;
}
const origin = (req: any) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
/**
 * 3.63.0: a link for a member to choose a new password. For an account that exists in this establishment alone the link
 * is shown to whoever manages users (to hand over himself); for an account that also belongs elsewhere it only goes to
 * the person's own e-mail — otherwise an owner could invite any address and take the account over.
 */
master.post("/users/:id/password-link", perm("users.write"), h(async (req) => {
  const m = await db.one(`SELECT m.*, u.email, u.full_name, u.is_super_admin, (SELECT COUNT(*)::int FROM memberships x WHERE x.user_id=u.id AND x.company_id <> $2) others FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.id=$1 AND m.company_id=$2`, [p(req).id, cid(req)]);
  if (isShowcaseEmail(m.email)) throw new AppError(403, "هذا حساب العرض التجريبي المشترك — لا تُغيَّر كلمة مروره", "SHOWCASE");
  if (m.role === "OWNER" && req.auth.role !== "OWNER" && !req.auth.superAdmin) throw bad("لا يمكن تعديل المالك");
  mayGrant(req, m.role, m.role);
  const own = !m.others && !m.isSuperAdmin;
  const o = origin(req);
  const out = await tx(async (t) => { const raw = await issueToken(t, m.userId, "RESET", { companyId: cid(req), createdBy: req.auth.userId, hours: 24 }); return { raw }; });
  const mailed = await mailLink(o, m.email, "RESET", out.raw, { fullName: m.fullName, companyName: req.company.nameAr });
  if (!own && !mailed) throw new AppError(409, "لهذا المستخدم حساب في منشأة أخرى، فالرابط يُرسل إلى بريده فقط — والبريد غير مفعّل على الخادم", "MAIL_REQUIRED");
  await audit(req, "PASSWORD_LINK", "user", m.userId, { email: m.email, mailed });
  return { mailed, link: own ? linkOf(o, out.raw) : null, email: m.email, hours: 24 };
}));

/**
 * 3.61.0: whoever manages users through a role the establishment defined (not the owner or the system manager) hands out
 * only what he holds himself, and does not touch the owner's or a manager's membership — otherwise he could promote himself.
 */
function mayGrant(req: any, role: string, target?: string) {
  if (req.auth.superAdmin || ["OWNER", "ADMIN"].includes(req.auth.role || "")) return;
  if (target && ["OWNER", "ADMIN"].includes(target)) throw new AppError(403, "تعديل المالك أو مدير النظام للمالك أو مدير النظام", "FORBIDDEN");
  const perms = roleDef(role)?.perms || [];
  if (perms.some((x) => x === "*" || !can(req.auth.role, x))) throw new AppError(403, "لا تمنح دوراً فيه صلاحيات ليست لديك", "FORBIDDEN");
}
master.get("/users", perm("users.read"), h(async (req) => db.rows(`SELECT m.id, m.role, m.is_active, m.created_at, m.branch_id, m.restrict_branch, m.staff_no, m.amount_limits, m.expires_at, m.access_hours, (SELECT name FROM sales_reps sr WHERE sr.company_id=m.company_id AND sr.user_id=m.user_id) sales_rep, (SELECT name FROM branches b WHERE b.id=m.branch_id) branch_name, u.id AS user_id, u.email, u.full_name, u.phone, u.last_login_at FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 ORDER BY m.created_at`, [cid(req)])));

master.post(
  "/users",
  perm("users.write"),
  h(async (req) => {
    const b = req.body || {};
    const email = String(need(b, "email", "البريد")).trim().toLowerCase();
    const role = await memberRole(cid(req), b.role || "ACCOUNTANT");
    if (!role || role === "OWNER") throw bad("الدور غير صحيح");
    mayGrant(req, role);
    const count = await db.one(`SELECT COUNT(*)::int c FROM memberships WHERE company_id=$1 AND is_active`, [cid(req)]);
    if (count.c >= req.company.maxUsers) throw new AppError(402, `وصلت للحد الأقصى للمستخدمين في خطتك (${req.company.maxUsers}) — رقِّ الاشتراك`, "SUBSCRIPTION");
    return tx(async (t) => {
      let u = await t.maybe(`SELECT * FROM users WHERE email=$1`, [email]);
      let invite: string | null = null;
      if (!u) {
        // 3.63.0: without a password the user is invited — he sets his own from a one-use link
        const password = b.password ? String(b.password) : null;
        if (password !== null && password.length < 8) throw bad("كلمة المرور قصيرة");
        u = await t.insert("users", { email, passwordHash: await bcrypt.hash(password ?? crypto.randomBytes(24).toString("hex"), 10), fullName: String(need(b, "fullName", "الاسم")), phone: b.phone || null });
        if (password === null) invite = await issueToken(t, u.id, "INVITE", { companyId: cid(req), createdBy: req.auth.userId });
      }
      const m = await t.insert("memberships", { companyId: cid(req), userId: u.id, role, branchId: await ownBranch(cid(req), b.branchId), restrictBranch: !!b.restrictBranch && !!b.branchId }).catch((e) => { if (e.code === "23505") throw conflict("المستخدم عضو بالفعل"); throw e; });
      await audit(req, "CREATE", "user", u.id, { email, role, invited: !!invite });
      const o = origin(req);
      const mailed = invite ? await mailLink(o, email, "INVITE", invite, { fullName: u.fullName, companyName: req.company.nameAr, by: req.auth.userName }) : false;
      return { ...m, email, fullName: u.fullName, ...(invite ? { inviteLink: linkOf(o, invite), mailed } : {}) };
    });
  }),
);

master.put(
  "/users/:id",
  perm("users.write"),
  h(async (req) => {
    const m = await db.one(`SELECT * FROM memberships WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)]);
    if (m.role === "OWNER" && req.auth.role !== "OWNER") throw bad("لا يمكن تعديل المالك");
    const role = req.body.role ? await memberRole(cid(req), req.body.role) : undefined;
    if (req.body.role && (!role || (role === "OWNER" && req.auth.role !== "OWNER"))) throw bad("الدور غير صحيح");
    mayGrant(req, role || m.role, m.role);
    // the shared showcase account keeps its role and stays active, whoever is signed in to it
    if (process.env.DEMO_EMAIL && (req.body.role || req.body.isActive === false) && (await db.one(`SELECT email FROM users WHERE id=$1`, [m.userId])).email.toLowerCase() === process.env.DEMO_EMAIL.trim().toLowerCase()) throw new AppError(403, "دور حساب العرض التجريبي المشترك لا يُغيَّر", "SHOWCASE");
    // a person's password and name belong to the person: an establishment may set them only for an account that exists
    // in this establishment alone (one it created). Otherwise an owner could invite anyone's e-mail and take over the account.
    if (req.body.password || req.body.fullName) {
      const tgt = await db.one(`SELECT u.is_super_admin, (SELECT COUNT(*)::int FROM memberships x WHERE x.user_id=u.id AND x.company_id <> $2) others FROM users u WHERE u.id=$1`, [m.userId, cid(req)]);
      if ((tgt.others > 0 || tgt.isSuperAdmin) && m.userId !== req.auth.userId) throw new AppError(403, "لهذا المستخدم حساب في منشأة أخرى — يغيّر كلمة مروره واسمه بنفسه من «حسابي والأمان»", "FORBIDDEN");
    }
    if (req.body.password) {
      if (String(req.body.password).length < 8) throw bad("كلمة المرور قصيرة");
      await db.exec(`UPDATE users SET password_hash=$2 WHERE id=$1`, [m.userId, await bcrypt.hash(String(req.body.password), 10)]);
    }
    if (req.body.fullName) await db.exec(`UPDATE users SET full_name=$2 WHERE id=$1`, [m.userId, req.body.fullName]);
    // 3.63.0: what the member may post on his own — set by the owner or the system manager, never for them
    let amountLimits: any = undefined;
    if (req.body.amountLimits !== undefined) {
      if (!req.auth.superAdmin && !["OWNER", "ADMIN"].includes(req.auth.role || "")) throw new AppError(403, "حدود الاعتماد يضبطها المالك أو مدير النظام", "FORBIDDEN");
      if (["OWNER", "ADMIN"].includes(role || m.role)) throw bad("المالك ومدير النظام بلا حدود اعتماد");
      const lim = cleanLimits(req.body.amountLimits);
      amountLimits = lim ? JSON.stringify(lim) : null;
    }
    const branchId = req.body.branchId === undefined ? undefined : await ownBranch(cid(req), req.body.branchId);
    const restrictBranch = req.body.restrictBranch === undefined ? undefined : !!req.body.restrictBranch;
    if (restrictBranch && !(branchId ?? m.branchId)) throw bad("حدد الفرع الافتراضي أولاً قبل تقييد المستخدم به");
    if (restrictBranch && ["OWNER", "ADMIN"].includes(role || m.role)) throw bad("المالك ومدير النظام لا يُقيَّدان بفرع");
    await audit(req, "UPDATE", "user", m.userId, { role, branchId, restrictBranch, isActive: req.body.isActive });
    return db.update("memberships", { id: m.id }, { role, isActive: req.body.isActive, branchId, restrictBranch: branchId === null ? false : restrictBranch, amountLimits: ["OWNER", "ADMIN"].includes(role || "") ? null : amountLimits });
  }),
);

master.delete("/users/:id", perm("users.write"), h(async (req) => { const m = await db.one(`SELECT * FROM memberships WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req)]); mayGrant(req, m.role, m.role); if (m.role === "OWNER") throw bad("لا يمكن حذف المالك"); await db.exec(`DELETE FROM memberships WHERE id=$1`, [m.id]); return { ok: true }; }));

master.get("/audit", perm("settings.read"), h(async (req) => {
  const { limit, offset } = paging(req.query);
  const params: any[] = [cid(req)];
  const where = ["company_id=$1"];
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || ""))) { params.push(req.query.from); where.push(`created_at >= $${params.length}::date`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || ""))) { params.push(req.query.to); where.push(`created_at < $${params.length}::date + 1`); }
  params.push(limit, offset);
  return db.rows(`SELECT * FROM audit_logs WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
}));

master.get("/fiscal-years", perm("accounting.read"), h(async (req) => ({ years: await db.rows(`SELECT * FROM fiscal_years WHERE company_id=$1 ORDER BY start_date DESC`, [cid(req)]), periods: await db.rows(`SELECT * FROM periods WHERE company_id=$1 ORDER BY start_date`, [cid(req)]) })));
master.put("/periods/:id", perm("accounting.write"), h(async (req) => { if (!["LOCKED", "OPEN"].includes(req.body?.status)) throw bad("حالة الفترة: LOCKED أو OPEN"); const status = req.body.status; await db.exec(`UPDATE periods SET status=$3 WHERE id=$1 AND company_id=$2`, [p(req).id, cid(req), status]); await audit(req, status === "LOCKED" ? "LOCK_PERIOD" : "UNLOCK_PERIOD", "period", p(req).id); return { ok: true }; }));
