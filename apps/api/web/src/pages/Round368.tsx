/**
 * 3.68.0 — fixed assets by policy (the policy and the classes, an asset's own page with its schedule and what happened
 * to it, the movement report and the register's check) and warehouse settings.
 */
import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, Modal, Field, Input, Select, NumInput, Money, money, Loading, Empty, DateRange, ExportBtn, PrintBtn, Tabs, Picker, accountFetcher, partnerFetcher, SearchBox, today, confirmDlg, fmtDate, useToast } from "../lib";
import { CFG } from "../shared/country";

export const nn = (v: any, d = 2) => (v === null || v === undefined || v === "" ? "—" : Number(v).toLocaleString("en", { maximumFractionDigits: d }));
export const Fact = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => <div className={"fact" + (wide ? " wide" : "")}><span>{label}</span><b>{children ?? "—"}</b></div>;
/** A cash or bank account to pay from (or receive in). */
export function PayAccount({ value, onChange, empty, ...rest }: { value: string; onChange: (id: string) => void; empty?: string } & Record<string, any>) {
  const { data } = useFetch<any>("/accounts");
  const rows = (data?.rows || []).filter((a: any) => a.isCashBank && !a.isGroup && a.isActive !== false);
  return <Select {...rest} value={value} onChange={(e: any) => onChange(e.target.value)}><option value="">{empty || "— اختر الصندوق أو البنك —"}</option>{rows.map((a: any) => <option key={a.id} value={a.id}>{a.code} {a.nameAr}</option>)}</Select>;
}
const VAT = () => CFG.vatRate / 100;
const ASSET_ST: Record<string, string> = { ACTIVE: "نشط", FULLY_DEPRECIATED: "مهلك بالكامل", DISPOSED: "مستبعد" };
const ST_TONE: Record<string, string> = { ACTIVE: "green", FULLY_DEPRECIATED: "gray", DISPOSED: "red" };
const EVENT_AR: Record<string, string> = { ADDITION: "إضافة رأسمالية", ESTIMATE: "تغيير تقدير", IMPAIRMENT: "اضمحلال", TRANSFER: "نقل", DISPOSAL: "استبعاد" };

// ═══════════════════════════ the policy and the classes ═══════════════════════════
export function AssetPolicyPage() {
  const { can } = useCompanyContext();
  const { data, reload } = useFetch<any>("/assets/policy");
  const [f, setF] = useState<any>(null);
  const [cls, setCls] = useState<any>(null);
  const { run, busy } = useAction();
  useEffect(() => { if (data && !f) setF({ ...data.policy }); }, [data]);
  if (!data || !f) return <Loading />;
  const W = can("assets.write"), S = can("settings.write");
  const dirty = JSON.stringify(f) !== JSON.stringify(data.policy);
  return (
    <div className="grid" data-asset-policy>
      <div className="card"><div className="card-h"><h3>سياسة الإهلاك</h3><div className="row"><Link className="btn sm" to="/assets">الأصول الثابتة</Link><Link className="btn sm" to="/fixed-assets/movement">حركة الأصول والفحص</Link></div></div>
        <div className="card-b">
          <div className="form-grid">
            <Field label="متى يبدأ إهلاك الأصل الجديد" hint="تُطبَّق على ما يُسجَّل بعد الآن؛ ويمكن تغييرها لأصل بعينه عند تسجيله"><Select data-policy-convention disabled={!S} value={f.convention} onChange={(e: any) => setF({ ...f, convention: e.target.value })}>{Object.entries(data.conventions).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="إهلاك شهر الاستبعاد" hint="الأشهر السابقة للاستبعاد تُرحَّل دائماً قبل قيده"><Select data-policy-disposal disabled={!S} value={f.disposalMonth} onChange={(e: any) => setF({ ...f, disposalMonth: e.target.value })}>{Object.entries(data.disposalMonth).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="حد الرسملة" hint="ما يُشترى بأقل منه يُنبَّه إلى تسجيله مصروفاً. صفر = بلا حد"><NumInput data-policy-min disabled={!S} value={f.capitalizeMin} onChange={(e: any) => setF({ ...f, capitalizeMin: e.target.value === "" ? 0 : Number(e.target.value) })} /></Field>
            <Field label=" " span2><label className="check"><input type="checkbox" disabled={!S} checked={f.switchToSl} onChange={(e) => setF({ ...f, switchToSl: e.target.checked })} /> في القسط المتناقص: التحوّل إلى القسط الثابت حين يصير أكبر (فيُهلك الأصل كاملاً بنهاية عمره)</label></Field>
            <Field label=" " span2><label className="check"><input type="checkbox" data-policy-auto disabled={!S} checked={f.auto} onChange={(e) => setF({ ...f, auto: e.target.checked })} /> ترحيل إهلاك الشهر تلقائياً بعد انتهائه (دون الضغط على «تشغيل الإهلاك»)</label></Field>
          </div>
          {S ? <div className="row" style={{ marginTop: 12 }}><button className="btn primary" data-policy-save disabled={busy || !dirty} onClick={() => run(async () => { await api("/assets/policy", { method: "PUT", body: f }); setF(null); reload(); }, "حُفظت السياسة")}>حفظ السياسة</button>{dirty && <span className="small muted">تغييرات لم تُحفظ</span>}</div> : <p className="small muted">تعديل السياسة لمن له صلاحية الإعدادات.</p>}
        </div>
      </div>
      <div className="card"><div className="card-h"><h3>فئات الأصول</h3>{W && <button className="btn sm primary" data-class-new onClick={() => setCls({})}>＋ فئة</button>}</div>
        <div className="table-wrap"><table className="tbl compact" data-asset-classes><thead><tr><th>الفئة</th><th>طريقة الإهلاك</th><th className="n">العمر</th><th className="n">التخريدية %</th><th>حساب الأصل</th><th>مجمع الإهلاك</th><th className="n">أصول</th><th className="n">القيمة الدفترية</th><th /></tr></thead>
          <tbody>{data.categories.map((c: any) => <tr key={c.id} data-class={c.name} className={c.isActive ? "" : "muted"}><td><b>{c.name}</b>{!c.isActive && <span className="badge gray" style={{ marginInlineStart: 6 }}>موقوفة</span>}</td><td>{c.methodAr}{c.dbRate ? ` ${nn(c.dbRate)}%` : ""}</td><td className="n">{c.method === "NONE" ? "—" : c.lifeMonths % 12 === 0 ? `${c.lifeMonths / 12} سنة` : `${c.lifeMonths} شهراً`}</td><td className="n">{nn(c.salvagePct)}</td><td className="small">{c.assetAccount || <span className="muted">الافتراضي</span>}</td><td className="small">{c.accDepAccount || <span className="muted">الافتراضي</span>}</td><td className="n">{c.assets}</td><td className="n"><Money v={c.nbv} /></td>
            <td>{W && <button className="btn sm ghost" data-class-edit onClick={() => setCls(c)}>تعديل</button>}</td></tr>)}</tbody></table></div>
      </div>
      <div className="card"><div className="card-h"><h3>طرق الإهلاك المتاحة</h3></div><div className="card-b small">
        <p><b>القسط الثابت:</b> (التكلفة − التخريدية) ÷ العمر بالأشهر، وآخر شهر يأخذ ما بقي فيخرج المجموع مضبوطاً.</p>
        <p><b>القسط المتناقص:</b> قسط السنة = القيمة الدفترية أول السنة × النسبة، يوزَّع على شهورها بالتساوي. والمضاعف نسبته 2 ÷ العمر بالسنوات.</p>
        <p><b>مجموع أرقام السنوات:</b> أصل عمره 3 سنوات يأخذ 3/6 ثم 2/6 ثم 1/6 من القيمة القابلة للإهلاك.</p>
        <p><b>وحدات الإنتاج أو الاستخدام:</b> القيمة القابلة للإهلاك × ما استُخدم ÷ إجمالي وحدات الأصل (كيلومترات، ساعات، قطع)، من الوحدات التي تُدخل لكل شهر في صفحة الأصل.</p>
        <p><b>لا يُهلك:</b> الأراضي.</p>
        <p className="muted">أي تغيير بعد الشراء (إضافة رأسمالية، تقدير جديد للعمر أو التخريدية، اضمحلال) يسري على المستقبل: ما رُحّل يبقى، والباقي يوزَّع على العمر الباقي.</p></div></div>
      {cls && <ClassModal c={cls} methods={data.methods} onClose={(s) => { setCls(null); if (s) reload(); }} />}
    </div>
  );
}
function ClassModal({ c, methods, onClose }: { c: any; methods: Record<string, string>; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ name: c.name || "", method: c.method || "SL", lifeMonths: c.lifeMonths ?? 60, salvagePct: c.salvagePct ?? 0, dbRate: c.dbRate ?? "", isActive: c.isActive !== false });
  const [a, setA] = useState<any>(c.assetAccountId ? { id: c.assetAccountId, code: "", nameAr: c.assetAccount } : null);
  const [d, setD] = useState<any>(c.accDepAccountId ? { id: c.accDepAccountId, code: "", nameAr: c.accDepAccount } : null);
  const [x, setX] = useState<any>(c.depExpAccountId ? { id: c.depExpAccountId, code: "", nameAr: c.depExpAccount } : null);
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const lab = (t: any) => `${t.code} ${t.nameAr}`.trim();
  const save = () => run(async () => { await api(c.id ? `/assets/categories/${c.id}` : "/assets/categories", { method: c.id ? "PUT" : "POST", body: { ...f, lifeMonths: Number(f.lifeMonths), salvagePct: Number(f.salvagePct || 0), dbRate: f.dbRate === "" ? null : Number(f.dbRate), assetAccountId: a?.id || null, accDepAccountId: d?.id || null, depExpAccountId: x?.id || null } }); onClose(true); }, "حُفظت الفئة");
  return (
    <Modal title={c.id ? `فئة: ${c.name}` : "فئة أصول جديدة"} onClose={() => onClose()} footer={<>{c.id && !c.assets && <button className="btn danger" disabled={busy} onClick={() => confirmDlg("حذف الفئة؟") && run(async () => { await api(`/assets/categories/${c.id}`, { method: "DELETE" }); onClose(true); }, "حُذفت")}>حذف</button>}<div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-class-save disabled={busy || !f.name} onClick={save}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="اسم الفئة" span2><Input data-class-name autoFocus value={f.name} onChange={set("name")} /></Field>
        <Field label="طريقة الإهلاك"><Select data-class-method value={f.method} onChange={set("method")}>{Object.entries(methods).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {f.method !== "NONE" && <Field label="العمر الإنتاجي (شهر)"><NumInput data-class-life value={f.lifeMonths} onChange={set("lifeMonths")} /></Field>}
        {f.method === "DB" && <Field label="النسبة السنوية %"><NumInput value={f.dbRate} onChange={set("dbRate")} /></Field>}
        {f.method !== "NONE" && <Field label="القيمة التخريدية % من التكلفة"><NumInput data-class-salvage value={f.salvagePct} onChange={set("salvagePct")} /></Field>}
        <Field label="حساب الأصل"><Picker value={a} onChange={setA} fetcher={accountFetcher((t) => t.subtype === "FIXED_ASSET")} label={lab} placeholder="الافتراضي" /></Field>
        <Field label="حساب مجمع الإهلاك"><Picker value={d} onChange={setD} fetcher={accountFetcher((t) => t.subtype === "ACC_DEPRECIATION")} label={lab} placeholder="الافتراضي" /></Field>
        <Field label="حساب مصروف الإهلاك"><Picker value={x} onChange={setX} fetcher={accountFetcher((t) => t.type === "EXPENSE")} label={lab} placeholder="الافتراضي" /></Field>
        {c.id && <Field label=" "><label className="check"><input type="checkbox" checked={f.isActive} onChange={set("isActive")} /> مفعّلة</label></Field>}
      </div>
      <p className="small muted">ما هنا يُعبَّأ في نموذج الأصل الجديد عند اختيار الفئة، ويمكن تغييره للأصل. تعديل الفئة لا يغيّر أصولاً مسجلة.</p>
    </Modal>
  );
}

// ═══════════════════════════ recording an asset ═══════════════════════════
export function AssetEditor({ onClose }: { onClose: (s?: boolean) => void }) {
  const { run, busy } = useAction();
  const pol = useFetch<any>("/assets/policy");
  const ccs = useFetch<any[]>("/cost-centers");
  const [f, setF] = useState<any>({ name: "", categoryId: "", acquisitionDate: today(), cost: "", vatAmount: "", salvageValue: "", usefulLifeMonths: 60, method: "SL", dbRate: "", convention: "", totalUnits: "", unitName: "", noJournal: false, accumulated: "", openingDate: "", location: "", custodian: "", serialNo: "", costCenterId: "", payAccountId: "" });
  const [assetAcc, setAssetAcc] = useState<any>(null), [depAcc, setDepAcc] = useState<any>(null), [expAcc, setExpAcc] = useState<any>(null), [partner, setPartner] = useState<any>(null);
  const [credit, setCredit] = useState(false);
  const [pv, setPv] = useState<any>(null);
  const [small, setSmall] = useState<any>(null);
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  useEffect(() => { if (f.cost && !f.noJournal) setF((x: any) => ({ ...x, vatAmount: (Number(x.cost) * VAT()).toFixed(2) })); }, [f.cost]);
  const pick = (id: string) => { const c = (pol.data?.categories || []).find((x: any) => x.id === id); setF((x: any) => (c ? { ...x, categoryId: id, method: c.method, usefulLifeMonths: c.lifeMonths, dbRate: c.dbRate ?? "", salvageValue: x.cost ? ((Number(x.cost) * c.salvagePct) / 100).toFixed(2) : "" } : { ...x, categoryId: "" })); };
  const lab = (t: any) => `${t.code} ${t.nameAr}`;
  const body = (more: any = {}) => ({ ...f, cost: Number(f.cost), vatAmount: f.noJournal ? 0 : Number(f.vatAmount || 0), salvageValue: f.salvageValue === "" ? undefined : Number(f.salvageValue), usefulLifeMonths: Number(f.usefulLifeMonths || 1), dbRate: f.dbRate === "" ? null : Number(f.dbRate), totalUnits: f.totalUnits === "" ? null : Number(f.totalUnits), accumulated: f.noJournal ? Number(f.accumulated || 0) : 0, openingDate: f.noJournal && f.openingDate ? f.openingDate : null,
    categoryId: f.categoryId || null, convention: f.convention || undefined, costCenterId: f.costCenterId || null, assetAccountId: assetAcc?.id, accDepAccountId: depAcc?.id, depExpAccountId: expAcc?.id, payAccountId: credit || f.noJournal ? null : f.payAccountId || null, partnerId: credit && !f.noJournal ? partner?.id : null, ...more });
  const toast = useToast();
  const save = (more: any = {}) => run(async () => { try { await api("/assets", { body: body(more) }); toast("تم تسجيل الأصل", "ok"); onClose(true); } catch (e: any) { if (e?.code === "BELOW_CAPITALIZATION") { setSmall(e); return; } throw e; } });
  const timed = !["UOP", "NONE"].includes(f.method);
  return (
    <Modal wide title="تسجيل أصل ثابت" onClose={() => onClose()} footer={<>{timed && <button className="btn" data-asset-preview disabled={busy || !f.cost} onClick={() => run(async () => setPv(await api("/assets/preview", { body: body() })))}>معاينة جدول الإهلاك</button>}<div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-asset-save disabled={busy || !f.name || !f.cost} onClick={() => save()}>تسجيل</button></>}>
      <div className="form-grid">
        <Field label="اسم الأصل" span2><Input data-asset-name autoFocus value={f.name} onChange={s("name")} /></Field>
        <Field label="الفئة" hint="تعبّئ الطريقة والعمر والتخريدية"><Select data-asset-class value={f.categoryId} onChange={(e: any) => pick(e.target.value)}><option value="">— بلا فئة —</option>{(pol.data?.categories || []).filter((c: any) => c.isActive).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="تاريخ الشراء"><Input type="date" data-asset-date value={f.acquisitionDate} max={today()} onChange={s("acquisitionDate")} /></Field>
        <Field label="التكلفة (بدون ضريبة)"><NumInput data-asset-cost value={f.cost} onChange={s("cost")} /></Field>
        {!f.noJournal && <Field label="ضريبة القيمة المضافة"><NumInput value={f.vatAmount} onChange={s("vatAmount")} /></Field>}
        <Field label="طريقة الإهلاك"><Select data-asset-method value={f.method} onChange={s("method")}>{Object.entries(pol.data?.methods || { SL: "القسط الثابت" }).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {f.method !== "NONE" && <Field label="العمر الإنتاجي (بالأشهر)"><NumInput data-asset-life value={f.usefulLifeMonths} onChange={s("usefulLifeMonths")} /></Field>}
        {f.method === "DB" && <Field label="النسبة السنوية %"><NumInput data-asset-rate value={f.dbRate} onChange={s("dbRate")} /></Field>}
        {f.method === "UOP" && <><Field label="إجمالي وحدات الأصل"><NumInput data-asset-units value={f.totalUnits} onChange={s("totalUnits")} /></Field><Field label="الوحدة"><Input value={f.unitName} onChange={s("unitName")} placeholder="كم / ساعة / قطعة" /></Field></>}
        {f.method !== "NONE" && <Field label="القيمة التخريدية"><NumInput data-asset-salvage value={f.salvageValue} onChange={s("salvageValue")} /></Field>}
        {timed && <Field label="بدء الإهلاك"><Select data-asset-convention value={f.convention} onChange={s("convention")}><option value="">حسب السياسة{pol.data ? ` (${pol.data.conventions[pol.data.policy.convention]})` : ""}</option>{Object.entries(pol.data?.conventions || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
        <Field label="مركز التكلفة" hint="يُحمَّل عليه مصروف الإهلاك"><Select value={f.costCenterId} onChange={s("costCenterId")}><option value="">— عام —</option>{(ccs.data || []).filter((c: any) => c.isActive !== false).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="الموقع"><Input value={f.location} onChange={s("location")} /></Field>
        <Field label="في عهدة"><Input value={f.custodian} onChange={s("custodian")} /></Field>
        <Field label="الرقم التسلسلي"><Input value={f.serialNo} onChange={s("serialNo")} /></Field>
        <Field label=" " span3><label className="check"><input type="checkbox" data-asset-opening checked={f.noJournal} onChange={s("noJournal")} /> أصل قائم قبل بدء النظام (بلا قيد شراء — يدخل ضمن الأرصدة الافتتاحية)</label></Field>
        {f.noJournal ? <>
          <Field label="مجمع الإهلاك حتى التاريخ"><NumInput data-asset-acc value={f.accumulated} onChange={s("accumulated")} /></Field>
          <Field label="حتى تاريخ" hint="يكمل الإهلاك من الشهر التالي على ما بقي من العمر"><Input type="date" data-asset-opening-date value={f.openingDate} max={today()} onChange={s("openingDate")} /></Field>
        </> : <>
          <Field label="السداد"><div className="chip-toggle"><button type="button" className={!credit ? "on" : ""} onClick={() => setCredit(false)}>نقدي / بنك</button><button type="button" className={credit ? "on" : ""} onClick={() => setCredit(true)}>آجل لمورد</button></div></Field>
          {credit ? <Field label="المورد"><Picker value={partner} onChange={setPartner} fetcher={partnerFetcher("SUPPLIER")} label={(p: any) => p.name} /></Field> : <Field label="الدفع من"><PayAccount data-asset-pay value={f.payAccountId} onChange={(id) => setF({ ...f, payAccountId: id })} /></Field>}
        </>}
      </div>
      <details className="fold" style={{ marginTop: 10 }}><summary>الحسابات (تؤخذ من الفئة أو الافتراضية إن تُركت)</summary><div className="form-grid" style={{ marginTop: 8 }}>
        <Field label="حساب الأصل"><Picker value={assetAcc} onChange={setAssetAcc} fetcher={accountFetcher((a) => a.subtype === "FIXED_ASSET")} label={lab} placeholder="افتراضي" /></Field>
        <Field label="حساب مجمع الإهلاك"><Picker value={depAcc} onChange={setDepAcc} fetcher={accountFetcher((a) => a.subtype === "ACC_DEPRECIATION")} label={lab} placeholder="افتراضي" /></Field>
        <Field label="حساب مصروف الإهلاك"><Picker value={expAcc} onChange={setExpAcc} fetcher={accountFetcher((a) => a.type === "EXPENSE")} label={lab} placeholder="افتراضي" /></Field>
      </div></details>
      {small && <div className="alert warn" data-asset-small style={{ marginTop: 10 }}>{small.message}<div className="row" style={{ marginTop: 6 }}><button className="btn sm" onClick={() => { setSmall(null); save({ confirmSmall: true }); }}>سجّلها أصلاً مع ذلك</button></div></div>}
      {pv?.chosen && <div className="card" style={{ marginTop: 12 }} data-asset-preview-box><div className="card-h"><h3>الجدول المتوقع — {pv.chosen.methodAr}</h3><span className="small muted">يبدأ {pv.chosen.start.slice(0, 7)} وينتهي {pv.chosen.endsOn?.slice(0, 7)} · أول شهر {money(pv.chosen.first)}</span></div>
        <div className="table-wrap"><table className="tbl compact"><thead><tr><th>السنة</th>{pv.compare.map((m: any) => <th key={m.method} className="n">{m.methodAr}</th>)}</tr></thead>
          <tbody>{[...new Set(pv.compare.flatMap((m: any) => m.years.map((y: any) => y.year)))].sort().map((y: any) => <tr key={y}><td>{y}</td>{pv.compare.map((m: any) => <td key={m.method} className="n">{money(m.years.find((x: any) => x.year === y)?.amount, true)}</td>)}</tr>)}</tbody></table></div>
        <p className="small muted" style={{ padding: "0 12px 8px" }}>مقارنة بين الطرق لهذا الأصل: المجموع واحد، والاختلاف في توزيعه على السنوات.{!pv.compare.some((m: any) => m.method === "DB") && " (القسط المتناقص بنسبة يظهر إذا كُتبت النسبة)"}</p></div>}
    </Modal>
  );
}

// ═══════════════════════════ an asset's page ═══════════════════════════
export function AssetPage() {
  const { id } = useParams();
  const { can } = useCompanyContext();
  const nav = useNavigate();
  const { data: a, reload } = useFetch<any>(`/assets/${id}`, [id]);
  const [tab, setTab] = useState("schedule");
  const [m, setM] = useState<string | null>(null);
  if (!a) return <Loading />;
  const W = can("assets.write") && a.status !== "DISPOSED";
  const uop = a.method === "UOP", done = (s?: boolean) => { setM(null); if (s) reload(); };
  const rows = [...a.depreciations, ...a.schedule];
  return (
    <div className="grid" data-asset-page>
      <div className="card"><div className="card-h"><h3>{a.name} <span className="small muted">{a.code}</span> <span className={`badge ${ST_TONE[a.status]}`} data-asset-status>{ASSET_ST[a.status]}</span></h3>
        <div className="row"><button className="btn sm" onClick={() => nav("/assets")}>← الأصول</button>{W && <>
          {uop && <button className="btn sm" data-asset-usage onClick={() => setM("usage")}>وحدات الشهر</button>}
          <button className="btn sm" data-asset-add onClick={() => setM("add")}>＋ إضافة رأسمالية</button>
          {a.method !== "NONE" && <button className="btn sm" data-asset-estimate onClick={() => setM("estimate")}>تغيير التقدير</button>}
          <button className="btn sm" data-asset-impair onClick={() => setM("impair")}>اضمحلال</button>
          {a.impairment > 0 && <button className="btn sm" data-asset-unimpair onClick={() => setM("unimpair")}>عكس اضمحلال</button>}
          <button className="btn sm" data-asset-partial onClick={() => setM("partial")}>استبعاد جزئي</button>
          <button className="btn sm" data-asset-transfer onClick={() => setM("transfer")}>نقل</button>
          <button className="btn sm danger" data-asset-dispose onClick={() => setM("dispose")}>استبعاد / بيع</button></>}<PrintBtn pdfName={`أصل-${a.code}`} /></div></div>
        <div className="card-b"><div className="facts" data-asset-facts>
          <Fact label="التكلفة"><Money v={a.cost} /></Fact><Fact label="مجمع الإهلاك"><Money v={a.accumulated} /></Fact><Fact label="القيمة الدفترية"><Money v={a.nbv} /></Fact><Fact label="القيمة التخريدية"><Money v={a.salvageValue} /></Fact>
          <Fact label="طريقة الإهلاك">{a.methodAr}{a.dbRate ? ` ${nn(a.dbRate)}%` : ""}</Fact>
          {uop ? <Fact label="الاستخدام">{nn(a.unitsUsed, 0)} من {nn(a.totalUnits, 0)} {a.unitName || ""}</Fact> : a.method !== "NONE" && <Fact label="الباقي من العمر">{a.status === "ACTIVE" ? `${a.monthsLeft} شهراً` : "—"}{a.endsOn ? ` · ينتهي ${a.endsOn.slice(0, 7)}` : ""}</Fact>}
          {a.nextAmount !== null && <Fact label="إهلاك الشهر القادم"><Money v={a.nextAmount} /></Fact>}
          <Fact label="تاريخ الشراء">{fmtDate(a.acquisitionDate)}</Fact><Fact label="آخر إهلاك مرحّل">{a.lastDepreciation || "—"}</Fact>
          {a.impairment > 0 && <Fact label="منه اضمحلال"><Money v={a.impairment} /></Fact>}
          {a.openingDate && <Fact label="مجمع افتتاحي"><Money v={a.openingAccumulated} /> حتى {a.openingDate}</Fact>}
          {a.quantity !== null && <Fact label="الكمية">{nn(a.quantity, 3)}</Fact>}<Fact label="الفئة">{a.category}</Fact><Fact label="مركز التكلفة">{a.costCenterName}</Fact><Fact label="الفرع">{a.branchName}</Fact><Fact label="الموقع">{a.location}</Fact><Fact label="في عهدة">{a.custodian}</Fact><Fact label="الرقم التسلسلي">{a.serialNo}</Fact>
          <Fact label="حساب الأصل">{a.assetAccount}</Fact><Fact label="مجمع الإهلاك">{a.accDepAccount}</Fact><Fact label="مصروف الإهلاك">{a.depExpAccount}</Fact>
          {a.status === "DISPOSED" && <Fact label="استُبعد">{a.disposedAt} · متحصلات {money(a.disposalProceeds)}</Fact>}
        </div>
        {a.basis.partFirstMonth && <p className="small muted">الشهر الأول يأخذ {a.basis.partFirstMonth}% من قسطه (بالأيام من تاريخ الشراء)، ويُستكمل الباقي في شهر إضافي بآخر العمر.</p>}</div>
      </div>
      <Tabs tabs={[{ key: "schedule", label: `جدول الإهلاك (${rows.length})` }, { key: "years", label: "بالسنوات" }, { key: "events", label: `ما جرى على الأصل (${a.events.length})` }, ...(uop ? [{ key: "usage", label: "الاستخدام الشهري" }] : [])]} value={tab} onChange={setTab} />
      {tab === "schedule" && <div className="card">{!rows.length ? <Empty text={a.method === "NONE" ? "هذا الأصل لا يُهلك" : uop ? "أدخل وحدات الشهر ثم شغّل الإهلاك" : "لا أشهر"} /> : <div className="table-wrap"><table className="tbl compact" data-asset-schedule><thead><tr><th>الشهر</th><th className="n">الإهلاك</th><th className="n">المجمع بعده</th><th className="n">القيمة الدفترية</th><th>الحالة</th></tr></thead>
        <tbody>{rows.map((r: any) => <tr key={r.periodEnd + (r.posted ? "p" : "f")} className={r.posted ? "" : "muted"}><td>{r.periodEnd.slice(0, 7)}</td><td className="n"><Money v={r.amount} /></td><td className="n">{r.posted ? "" : <Money v={r.accumulated} />}</td><td className="n">{r.posted ? "" : <Money v={r.nbv} />}</td><td>{r.posted ? <>{r.journalId ? <Link to={`/journals/${r.journalId}`}>{r.number || "قيد"}</Link> : "مرحّل"}</> : <span className="small">متوقع</span>}</td></tr>)}</tbody></table></div>}</div>}
      {tab === "years" && <div className="card"><div className="table-wrap"><table className="tbl compact" data-asset-years><thead><tr><th>السنة</th><th className="n">مرحّل</th><th className="n">متوقع</th><th className="n">الإجمالي</th></tr></thead><tbody>{a.years.map((y: any) => <tr key={y.year}><td>{y.year}</td><td className="n"><Money v={y.posted} /></td><td className="n"><Money v={y.planned} /></td><td className="n"><b><Money v={y.posted + y.planned} /></b></td></tr>)}</tbody></table></div></div>}
      {tab === "events" && <div className="card">{!a.events.length ? <Empty text="لا إضافات ولا تغييرات منذ الشراء" /> : <div className="table-wrap"><table className="tbl compact" data-asset-events><thead><tr><th>التاريخ</th><th>الحدث</th><th className="n">المبلغ</th><th>التفاصيل</th><th>القيد</th><th>بواسطة</th></tr></thead>
        <tbody>{a.events.map((e: any) => <tr key={e.id}><td>{e.date}</td><td>{EVENT_AR[e.kind] || e.kind}</td><td className="n">{e.amount ? <Money v={e.amount} /> : ""}</td><td className="small">{eventText(e)}{e.note && <div className="muted">{e.note}</div>}</td><td>{e.journalId && <Link to={`/journals/${e.journalId}`}>{e.number || "قيد"}</Link>}</td><td className="small">{e.by}</td></tr>)}</tbody></table></div>}</div>}
      {tab === "usage" && <div className="card">{!a.usage.length ? <Empty text="لم تُدخل وحدات بعد" /> : <table className="tbl compact" data-asset-usage-log><thead><tr><th>الشهر</th><th className="n">الوحدات</th><th>الحالة</th></tr></thead><tbody>{a.usage.map((u: any) => <tr key={u.periodEnd}><td>{u.periodEnd.slice(0, 7)}</td><td className="n">{nn(u.units, 0)}</td><td>{u.counted ? "احتُسب إهلاكه" : <span className="badge amber">لم يُحتسب بعد</span>}</td></tr>)}</tbody></table>}</div>}
      {m === "add" && <AdditionModal a={a} onClose={done} />}
      {m === "estimate" && <EstimateModal a={a} onClose={done} />}
      {m === "impair" && <ImpairModal a={a} onClose={done} />}
      {m === "unimpair" && <UnimpairModal a={a} onClose={done} />}
      {m === "partial" && <PartialModal a={a} onClose={done} />}
      {m === "transfer" && <TransferModal a={a} onClose={done} />}
      {m === "dispose" && <DisposeModal a={a} onClose={done} />}
      {m === "usage" && <UsageModal a={a} onClose={done} />}
    </div>
  );
}
const eventText = (e: any) => {
  const d = e.data || {};
  if (e.kind === "ADDITION") return `${d.description || ""}${d.extendMonths ? ` · مُدّ العمر ${d.extendMonths} شهراً` : ""} · الباقي ${d.monthsLeft} شهراً`;
  if (e.kind === "ESTIMATE") return `الباقي من العمر ${d.before?.monthsLeft} ← ${d.after?.monthsLeft} شهراً · التخريدية ${money(d.before?.salvage)} ← ${money(d.after?.salvage)}${d.before?.method !== d.after?.method ? ` · الطريقة ${d.before?.method} ← ${d.after?.method}` : ""}`;
  if (e.kind === "IMPAIRMENT") return `القيمة الدفترية ${money(d.nbvBefore)} ← ${money(d.nbvAfter)}`;
  if (e.kind === "DISPOSAL") return `قيمة دفترية ${money(d.nbv)} · ${d.gainLoss >= 0 ? "ربح" : "خسارة"} ${money(Math.abs(d.gainLoss))}`;
  if (e.kind === "TRANSFER") return Object.keys(d.to || {}).map((k) => ({ location: "الموقع", custodian: "العهدة", branchId: "الفرع", costCenterId: "مركز التكلفة" } as any)[k] + (["location", "custodian"].includes(k) ? `: ${d.from?.[k] || "—"} ← ${d.to[k] || "—"}` : " تغيّر")).join(" · ");
  return "";
};
function AdditionModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ date: today(), amount: "", vatAmount: "", extendMonths: "", description: "", payAccountId: "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  useEffect(() => { if (f.amount) setF((x: any) => ({ ...x, vatAmount: (Number(x.amount) * VAT()).toFixed(2) })); }, [f.amount]);
  const newCost = a.cost + Number(f.amount || 0), left = a.monthsLeft + Number(f.extendMonths || 0), dep = newCost - a.accumulated - a.salvageValue;
  return (
    <Modal title={`إضافة رأسمالية — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-add-save disabled={busy || !(Number(f.amount) > 0) || !f.payAccountId} onClick={() => run(async () => { await api(`/assets/${a.id}/additions`, { body: { ...f, amount: Number(f.amount), vatAmount: Number(f.vatAmount || 0), extendMonths: Number(f.extendMonths || 0) } }); onClose(true); }, "أُضيفت على تكلفة الأصل")}>تسجيل</button></>}>
      <div className="form-grid">
        <Field label="التاريخ"><Input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
        <Field label="المبلغ (بدون ضريبة)"><NumInput data-add-amount value={f.amount} onChange={set("amount")} /></Field>
        <Field label="الضريبة"><NumInput value={f.vatAmount} onChange={set("vatAmount")} /></Field>
        <Field label="تمدّ عمر الأصل (شهر)" hint="صفر إن لم تمدّه"><NumInput data-add-extend value={f.extendMonths} onChange={set("extendMonths")} /></Field>
        <Field label="الدفع من"><PayAccount data-add-pay value={f.payAccountId} onChange={(id) => setF({ ...f, payAccountId: id })} /></Field>
        <Field label="البيان" span2><Input value={f.description} onChange={set("description")} placeholder="مثال: تركيب محرك جديد" /></Field>
      </div>
      <p className="small muted">تُضاف للتكلفة ما يزيد قيمة الأصل أو عمره أو طاقته؛ الصيانة العادية مصروف. يُرحَّل أولاً إهلاك الأشهر السابقة لتاريخ الإضافة.</p>
      {Number(f.amount) > 0 && a.method !== "NONE" && a.method !== "UOP" && left > 0 && <div className="alert info" data-add-effect>التكلفة تصير {money(newCost)} · الباقي للإهلاك {money(dep)} على {left} شهراً ≈ {money(dep / left)} شهرياً (القسط الثابت)</div>}
    </Modal>
  );
}
function EstimateModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const pol = useFetch<any>("/assets/policy");
  const [f, setF] = useState<any>({ date: today(), remainingMonths: a.monthsLeft, salvageValue: a.salvageValue, method: a.method, dbRate: a.dbRate ?? "", totalUnits: a.totalUnits ?? "", note: "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const timed = !["UOP", "NONE"].includes(f.method);
  return (
    <Modal title={`تغيير تقدير — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-estimate-save disabled={busy} onClick={() => run(async () => { await api(`/assets/${a.id}/estimate`, { body: f }); onClose(true); }, "حُفظ التقدير الجديد")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="يسري من"><Input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
        <Field label="طريقة الإهلاك"><Select value={f.method} onChange={set("method")}>{Object.entries(pol.data?.methods || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {timed && <Field label="الباقي من العمر (شهر)"><NumInput data-estimate-months value={f.remainingMonths} onChange={set("remainingMonths")} /></Field>}
        {f.method === "DB" && <Field label="النسبة السنوية %"><NumInput value={f.dbRate} onChange={set("dbRate")} /></Field>}
        {f.method === "UOP" && <Field label="إجمالي وحدات الأصل"><NumInput value={f.totalUnits} onChange={set("totalUnits")} /></Field>}
        {f.method !== "NONE" && <Field label="القيمة التخريدية"><NumInput data-estimate-salvage value={f.salvageValue} onChange={set("salvageValue")} /></Field>}
        <Field label="السبب" span2><Input value={f.note} onChange={set("note")} /></Field>
      </div>
      <p className="small muted">تغيير في التقدير المحاسبي: لا قيد له، وما رُحّل من إهلاك لا يتغير. القيمة الدفترية الحالية ({money(a.nbv)}) ناقص التخريدية الجديدة توزَّع على العمر الباقي الجديد.</p>
    </Modal>
  );
}
/** 3.70.0 — the value came back: an impairment written back, within what the asset would carry had it never been impaired. */
function UnimpairModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ date: today(), amount: "", note: "" });
  const { run, busy } = useAction();
  return (
    <Modal narrow title={`عكس اضمحلال — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-unimpair-save disabled={busy || !(Number(f.amount) > 0)} onClick={() => run(async () => { await api(`/assets/${a.id}/impairment-reversal`, { method: "POST", body: { ...f, amount: Number(f.amount) } }); onClose(true); })}>تسجيل</button></>}>
      <Field label="التاريخ"><Input type="date" value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      <Field label="المبلغ المعكوس" hint={`الاضمحلال المسجل ${money(a.impairment)}`}><NumInput data-unimpair-amount value={f.amount} onChange={(e: any) => setF({ ...f, amount: e.target.value })} /></Field>
      <Field label="السبب"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      <p className="small muted">القيد: من ح/ مجمع الإهلاك إلى ح/ عكس خسائر اضمحلال الأصول (إيراد). الحد الأقصى: الاضمحلال المسجل ناقص ما وفّره من إهلاك منذ تسجيله، فلا تزيد القيمة الدفترية عمّا كانت ستكونه لو لم يُسجَّل اضمحلال.</p>
    </Modal>
  );
}
/** 3.70.0 — part of the asset sold or scrapped: its share of cost, depreciation and residual value leaves the register. */
function PartialModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ date: today(), qty: "", pct: "", proceeds: "", vatAmount: "", accountId: "", note: "", quantity: a.quantity ?? "" });
  // 3.71.0: the sale tax is filled from the proceeds (it was only a placeholder, so a part sold went out without its output tax)
  useEffect(() => { setF((x: any) => ({ ...x, vatAmount: x.proceeds ? (Number(x.proceeds) * VAT()).toFixed(2) : "" })); }, [f.proceeds]);
  const { run, busy } = useAction();
  const share = a.quantity ? Number(f.qty) / a.quantity : Number(f.pct) / 100;
  const costOut = Math.round(a.cost * share * 100) / 100, accOut = Math.round(a.accumulated * share * 100) / 100, gain = Number(f.proceeds || 0) - (costOut - accOut);
  const save = () => run(async () => {
    if (!a.quantity && Number(f.quantity) > 0 && f.qty) await api(`/assets/${a.id}`, { method: "PUT", body: { quantity: Number(f.quantity) } });
    await api(`/assets/${a.id}/partial-dispose`, { method: "POST", body: { date: f.date, ...(a.quantity ? { qty: Number(f.qty) } : { pct: Number(f.pct) }), proceeds: Number(f.proceeds || 0), vatAmount: Number(f.vatAmount || 0), accountId: f.accountId || undefined, note: f.note } }); onClose(true);
  });
  return (
    <Modal narrow title={`استبعاد جزئي — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-partial-save disabled={busy || !(share > 0 && share < 1) || (Number(f.proceeds) > 0 && !f.accountId)} onClick={save}>تسجيل</button></>}>
      <Field label="التاريخ"><Input type="date" value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      {a.quantity ? <Field label={`العدد المستبعد من ${nn(a.quantity, 3)}`}><NumInput data-partial-qty value={f.qty} onChange={(e: any) => setF({ ...f, qty: e.target.value })} /></Field>
        : <Field label="النسبة المستبعدة %" hint="أو سجّل للأصل كمية (عدد الوحدات) من «تعديل البيانات» ليُستبعد بالعدد"><NumInput data-partial-pct value={f.pct} onChange={(e: any) => setF({ ...f, pct: e.target.value })} /></Field>}
      <Field label="المتحصلات قبل الضريبة (إن بيع)"><NumInput data-partial-proceeds value={f.proceeds} onChange={(e: any) => setF({ ...f, proceeds: e.target.value })} /></Field>
      {Number(f.proceeds) > 0 && <><Field label="ضريبة البيع"><NumInput data-partial-vat value={f.vatAmount} onChange={(e: any) => setF({ ...f, vatAmount: e.target.value })} /></Field>
        <Field label="استُلمت في"><PayAccount data-partial-account value={f.accountId} onChange={(v) => setF({ ...f, accountId: v })} /></Field></>}
      {share > 0 && share < 1 && <p className="small">يخرج من التكلفة {money(costOut)} ومن مجمع الإهلاك {money(accOut)} — القيمة الدفترية الخارجة {money(costOut - accOut)} — {gain >= 0 ? "ربح" : "خسارة"} {money(Math.abs(gain))}</p>}
      <p className="small muted">يُرحَّل إهلاك الأشهر السابقة أولاً، ثم يُستبعد الجزء بنسبته من التكلفة والمجمع والقيمة التخريدية، ويُهلك الباقي على العمر الباقي.</p>
    </Modal>
  );
}
function ImpairModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ date: today(), amount: "", note: "" });
  const { run, busy } = useAction();
  return (
    <Modal narrow title={`اضمحلال قيمة — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-impair-save disabled={busy || !(Number(f.amount) > 0)} onClick={() => run(async () => { await api(`/assets/${a.id}/impairment`, { body: { ...f, amount: Number(f.amount) } }); onClose(true); }, "سُجّل الاضمحلال")}>تسجيل</button></>}>
      <Field label="التاريخ"><Input type="date" value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      <Field label="مبلغ الاضمحلال" hint={`القيمة الدفترية الآن ${money(a.nbv)}`}><NumInput data-impair-amount value={f.amount} onChange={(e: any) => setF({ ...f, amount: e.target.value })} /></Field>
      <Field label="السبب"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      <p className="small muted">القيد: من ح/ خسائر اضمحلال الأصول إلى ح/ مجمع الإهلاك. وما بقي يُهلك على العمر الباقي.</p>
    </Modal>
  );
}
function TransferModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const brs = useFetch<any[]>("/branches"), ccs = useFetch<any[]>("/cost-centers");
  const [f, setF] = useState<any>({ date: today(), branchId: a.branchId || "", costCenterId: a.costCenterId || "", location: a.location || "", custodian: a.custodian || "", note: "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={`نقل — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-transfer-save disabled={busy} onClick={() => run(async () => { await api(`/assets/${a.id}/transfer`, { body: { ...f, branchId: f.branchId || null, costCenterId: f.costCenterId || null } }); onClose(true); }, "نُقل الأصل")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="التاريخ"><Input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
        {(brs.data || []).length > 1 && <Field label="الفرع"><Select value={f.branchId} onChange={set("branchId")}><option value="">—</option>{(brs.data || []).map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>}
        <Field label="مركز التكلفة"><Select value={f.costCenterId} onChange={set("costCenterId")}><option value="">— عام —</option>{(ccs.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="الموقع"><Input data-transfer-location value={f.location} onChange={set("location")} /></Field>
        <Field label="في عهدة"><Input value={f.custodian} onChange={set("custodian")} /></Field>
        <Field label="ملاحظة" span2><Input value={f.note} onChange={set("note")} /></Field>
      </div>
      <p className="small muted">لا قيد للنقل؛ إهلاك الأشهر القادمة يُحمَّل على مركز التكلفة والفرع الجديدين.</p>
    </Modal>
  );
}
function DisposeModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ date: today(), proceeds: "", vatAmount: "", accountId: "", note: "" });
  const [partner, setPartner] = useState<any>(null);
  const [credit, setCredit] = useState(false);
  const { run, busy } = useAction();
  useEffect(() => { setF((x: any) => ({ ...x, vatAmount: x.proceeds ? (Number(x.proceeds) * VAT()).toFixed(2) : "" })); }, [f.proceeds]);
  const p = Number(f.proceeds || 0);
  return (
    <Modal title={`استبعاد / بيع — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn danger" data-dispose-save disabled={busy || (p > 0 && (credit ? !partner : !f.accountId))} onClick={() => confirmDlg("استبعاد الأصل نهائياً؟") && run(async () => { await api(`/assets/${a.id}/dispose`, { body: { date: f.date, proceeds: p, vatAmount: p ? Number(f.vatAmount || 0) : 0, accountId: credit ? null : f.accountId || null, partnerId: credit ? partner?.id : null, note: f.note } }); onClose(true); }, "استُبعد الأصل")}>استبعاد</button></>}>
      <div className="form-grid">
        <Field label="تاريخ الاستبعاد"><Input type="date" data-dispose-date value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="متحصلات البيع (بدون ضريبة)" hint="صفر إن شُطب بلا مقابل"><NumInput data-dispose-proceeds value={f.proceeds} onChange={(e: any) => setF({ ...f, proceeds: e.target.value })} /></Field>
        {p > 0 && <><Field label="ضريبة البيع"><NumInput value={f.vatAmount} onChange={(e: any) => setF({ ...f, vatAmount: e.target.value })} /></Field>
          <Field label="القبض"><div className="chip-toggle"><button type="button" className={!credit ? "on" : ""} onClick={() => setCredit(false)}>نقدي / بنك</button><button type="button" className={credit ? "on" : ""} onClick={() => setCredit(true)}>آجل على عميل</button></div></Field>
          {credit ? <Field label="العميل"><Picker value={partner} onChange={setPartner} fetcher={partnerFetcher("CUSTOMER")} label={(x: any) => x.name} /></Field> : <Field label="القبض في"><PayAccount data-dispose-account value={f.accountId} onChange={(id) => setF({ ...f, accountId: id })} /></Field>}</>}
        <Field label="ملاحظة" span2><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
      <div className="alert info" data-dispose-effect>القيمة الدفترية الآن {money(a.nbv)} — يُرحَّل أولاً إهلاك ما قبل تاريخ الاستبعاد حسب السياسة، ثم يُقفل الأصل ومجمعه، والفرق بين المتحصلات والقيمة الدفترية ربح أو خسارة.</div>
    </Modal>
  );
}
function UsageModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ periodEnd: today(), units: "" });
  const { run, busy } = useAction();
  return (
    <Modal narrow title={`وحدات الشهر — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-usage-save disabled={busy || f.units === ""} onClick={() => run(async () => { await api(`/assets/${a.id}/usage`, { method: "PUT", body: { periodEnd: f.periodEnd, units: Number(f.units) } }); onClose(true); }, "حُفظت — شغّل الإهلاك الشهري لاحتسابها")}>حفظ</button></>}>
      <Field label="الشهر"><Input type="month" value={f.periodEnd.slice(0, 7)} max={today().slice(0, 7)} onChange={(e) => setF({ ...f, periodEnd: e.target.value + "-01" })} /></Field>
      <Field label={`الوحدات المستخدمة${a.unitName ? ` (${a.unitName})` : ""}`} hint={`المستخدم حتى الآن ${nn(a.unitsUsed, 0)} من ${nn(a.totalUnits, 0)}`}><NumInput data-usage-units value={f.units} onChange={(e: any) => setF({ ...f, units: e.target.value })} /></Field>
    </Modal>
  );
}

// ═══════════════════════════ movement and the register's check ═══════════════════════════
export function AssetMovementPage() {
  const [r, setR] = useState({ from: `${today().slice(0, 4)}-01-01`, to: today() });
  const { data } = useFetch<any>(`/assets/movement${q(r)}`, [r.from, r.to]);
  const vf = useFetch<any>("/assets/verify");
  const LV: Record<string, [string, string]> = { ok: ["green", "سليم"], info: ["blue", "للعلم"], warn: ["amber", "يحتاج متابعة"], bad: ["red", "خطأ"] };
  const cols: [string, string][] = [["costOpen", "تكلفة أول الفترة"], ["additions", "إضافات"], ["costOut", "استبعادات"], ["costClose", "تكلفة آخر الفترة"], ["accOpen", "مجمع أول الفترة"], ["charge", "إهلاك الفترة"], ["impairment", "اضمحلال"], ["accOut", "مجمع المستبعد"], ["accClose", "مجمع آخر الفترة"], ["nbvClose", "القيمة الدفترية"]];
  return (
    <div className="grid" data-asset-movement>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} /><div className="grow" /><Link className="btn sm" to="/assets">الأصول الثابتة</Link><Link className="btn sm" to="/fixed-assets/policy">سياسة الإهلاك</Link>
        {data && <ExportBtn name="حركة الأصول الثابتة" rows={() => [...data.rows, data.total].map((g: any) => Object.fromEntries([["الفئة", g.name], ...cols.map(([k, l]) => [l, g[k]])]))} />}<PrintBtn pdfName="حركة-الأصول-الثابتة" /></div>
      <div className="card"><div className="card-h"><h3>حركة الممتلكات والمعدات حسب الفئة</h3><span className="small muted">تكلفة أول الفترة + الإضافات − الاستبعادات = تكلفة آخرها، ومثلها لمجمع الإهلاك</span></div>
        {!data ? <Loading /> : !data.rows.length ? <Empty text="لا أصول في الفترة" /> : <div className="table-wrap"><table className="tbl compact" data-movement-table><thead><tr><th>الفئة</th>{cols.map(([k, l]) => <th key={k} className="n">{l}</th>)}</tr></thead>
          <tbody>{data.rows.map((g: any) => <tr key={g.name}><td>{g.name} <span className="small muted">({g.assets})</span></td>{cols.map(([k]) => <td key={k} className="n">{money(g[k], true)}</td>)}</tr>)}</tbody>
          <tfoot><tr><td>الإجمالي</td>{cols.map(([k]) => <td key={k} className="n"><b>{money(data.total[k])}</b></td>)}</tr></tfoot></table></div>}</div>
      <div className="card" data-asset-verify><div className="card-h"><h3>فحص سجل الأصول واحتساب الإهلاك</h3>{vf.data && <span className={`badge ${vf.data.ok ? "green" : "red"}`} data-verify-result>{vf.data.ok ? "السجل سليم" : "في السجل ما يحتاج تصحيحاً"}</span>}</div>
        {!vf.data ? <Loading /> : <><div className="card-b small muted">{vf.data.assets} أصلاً قائماً · التكلفة {money(vf.data.cost)} · المجمع {money(vf.data.accumulated)} · القيمة الدفترية {money(vf.data.nbv)}{vf.data.disposed ? ` · ${vf.data.disposed} مستبعد` : ""}</div>
          <div className="table-wrap"><table className="tbl compact"><thead><tr><th>الفحص</th><th>النتيجة</th><th>التفاصيل</th></tr></thead>
            <tbody>{vf.data.checks.map((c: any) => <tr key={c.key} data-check={c.key}><td>{c.label}</td><td><span className={`badge ${LV[c.level][0]}`}>{LV[c.level][1]}{c.count ? ` (${c.count})` : ""}</span></td>
              <td className="small">{c.text}{c.sample.length > 0 && <div className="muted">{c.sample.map((s: any) => `${s.code ? s.code + " " : ""}${s.name || ""}${s.expected !== undefined ? ` — المتوقع ${money(s.expected)}، الفعلي ${money(s.actual)}` : ""}${s.months ? ` — ${s.months} شهراً` : ""}`).join(" · ")}</div>}</td></tr>)}</tbody></table></div></>}</div>
    </div>
  );
}

// ═══════════════════════════ warehouse settings ═══════════════════════════
const NEG_AR: Record<string, string> = { INHERIT: "حسب إعداد المنشأة", BLOCK: "لا ينزل تحت الصفر أبداً" };
export function WarehouseSettingsPage() {
  const { can } = useCompanyContext();
  const { data, reload } = useFetch<any>("/inventory/settings");
  const [edit, setEdit] = useState<any>(null);
  const [lv, setLv] = useState<any>(null);
  const { run, busy } = useAction();
  if (!data) return <Loading />;
  const W = can("inventory.write"), S = can("settings.write");
  const co = (k: string, v: boolean) => run(async () => { await api("/inventory/settings", { method: "PUT", body: { [k]: v } }); reload(); }, "حُفظ");
  return (
    <div className="grid" data-wh-settings>
      <div className="card"><div className="card-h"><h3>إعدادات المخزون للمنشأة</h3></div><div className="card-b">
        <label className="check"><input type="checkbox" data-co-negative disabled={!S || busy} checked={data.company.allowNegativeStock} onChange={(e) => co("allowNegativeStock", e.target.checked)} /> السماح بالبيع والصرف بأكثر من الرصيد (رصيد سالب)</label>
        <label className="check" style={{ display: "block", marginTop: 6 }}><input type="checkbox" disabled={!S || busy} checked={data.company.blockExpiredSales} onChange={(e) => co("blockExpiredSales", e.target.checked)} /> منع بيع الدفعات المنتهية الصلاحية</label>
        <p className="small muted">التكلفة بالمتوسط المرجّح لكل صنف في كل مستودع. {!S && "تعديل هذين الإعدادين لمن له صلاحية الإعدادات."} ولكل مستودع إعداده أدناه: نوعه، أمينه، هل يبيع، وهل يُمنع فيه السالب مهما كان إعداد المنشأة.</p></div></div>
      <div className="card"><div className="card-h"><h3>المستودعات</h3><Link className="btn sm" to="/settings/branches">إضافة مستودع أو تغيير فرعه</Link></div>
        <div className="table-wrap"><table className="tbl compact" data-wh-table><thead><tr><th>المستودع</th><th>النوع</th><th>الأمين</th><th>الرصيد السالب</th><th>البيع منه</th><th className="n">أصناف</th><th className="n">قيمة المخزون</th><th>الحدود</th><th /></tr></thead>
          <tbody>{data.warehouses.map((w: any) => <tr key={w.id} data-wh={w.code}><td><b>{w.name}</b> <span className="small muted">{w.code}</span>{w.isDefault && <span className="badge blue" style={{ marginInlineStart: 6 }}>الافتراضي</span>}{w.frozen && <span className="badge red" data-wh-frozen style={{ marginInlineStart: 6 }}>مقفل للجرد</span>}{w.branchName && <div className="small muted">{w.branchName}</div>}</td>
            <td>{w.kindAr}</td><td className="small">{w.keeper || "—"}{w.phone && <div className="muted">{w.phone}</div>}</td>
            <td className="small">{w.mayGoNegative ? <span className="badge amber">مسموح</span> : <span className="badge green">ممنوع</span>}{w.negatives > 0 && <div className="neg-val">{w.negatives} صنف سالب</div>}</td>
            <td>{w.sellable ? "نعم" : <span className="badge gray">لا يبيع</span>}</td><td className="n">{w.items}</td><td className="n"><Money v={w.value} /></td>
            <td className="small">{w.levels ? <>{w.levels} صنف{w.below > 0 && <span className="badge red" data-wh-below style={{ marginInlineStart: 4 }}>{w.below} تحت الحد</span>}{w.above > 0 && <span className="badge amber" style={{ marginInlineStart: 4 }}>{w.above} فوق الحد</span>}</> : <span className="muted">لم تُحدد</span>}</td>
            <td className="row" style={{ gap: 4 }}><button className="btn sm" data-wh-levels onClick={() => setLv(w)}>الحدود والمواقع</button>{W && <><button className="btn sm ghost" data-wh-edit onClick={() => setEdit(w)}>إعداد</button>
              <button className="btn sm ghost" data-wh-freeze disabled={busy} onClick={() => (w.frozen || confirmDlg(`قفل «${w.name}» للجرد؟ لن تُسجَّل فيه أي حركة غير تسوية الجرد حتى تفتحه.`)) && run(async () => { await api(`/warehouses/${w.id}/freeze`, { body: { on: !w.frozen } }); reload(); }, w.frozen ? "فُتح المستودع" : "قُفل للجرد")}>{w.frozen ? "فتح بعد الجرد" : "قفل للجرد"}</button></>}</td></tr>)}</tbody></table></div></div>
      {edit && <WarehouseModal w={edit} kinds={data.kinds} onClose={(s) => { setEdit(null); if (s) reload(); }} />}
      {lv && <LevelsModal w={lv} canWrite={W} onClose={() => { setLv(null); reload(); }} />}
    </div>
  );
}
function WarehouseModal({ w, kinds, onClose }: { w: any; kinds: Record<string, string>; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ kind: w.kind, keeper: w.keeper || "", phone: w.phone || "", address: w.address || "", negative: w.negative, sellable: w.sellable, notes: w.notes || "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  return (
    <Modal title={`إعداد المستودع — ${w.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-wh-save disabled={busy} onClick={() => run(async () => { await api(`/warehouses/${w.id}/settings`, { method: "PUT", body: f }); onClose(true); }, "حُفظ")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="نوع المستودع"><Select data-wh-kind value={f.kind} onChange={set("kind")}>{Object.entries(kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="أمين المستودع"><Input data-wh-keeper value={f.keeper} onChange={set("keeper")} /></Field>
        <Field label="هاتفه"><Input value={f.phone} onChange={set("phone")} /></Field>
        <Field label="العنوان" span2><Input value={f.address} onChange={set("address")} /></Field>
        <Field label="الرصيد السالب"><Select data-wh-negative value={f.negative} onChange={set("negative")}>{Object.entries(NEG_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label=" "><label className="check"><input type="checkbox" data-wh-sellable checked={f.sellable} onChange={set("sellable")} /> يُباع منه (الفواتير ونقطة البيع)</label></Field>
        <Field label="ملاحظات" span3><Input value={f.notes} onChange={set("notes")} /></Field>
      </div>
      <p className="small muted">مستودع «لا يُباع منه» (تالف، بالطريق، قطع غيار) يرفض أي بيع منه. و«لا ينزل تحت الصفر» يُطبَّق حتى لو سمحت المنشأة بالسالب.</p>
    </Modal>
  );
}
function LevelsModal({ w, canWrite, onClose }: { w: any; canWrite: boolean; onClose: () => void }) {
  const [text, setText] = useState("");
  const [only, setOnly] = useState("");
  const { data, reload } = useFetch<any>(`/warehouses/${w.id}/levels${q({ only })}`, [w.id, only]);
  const [ed, setEd] = useState<Record<string, any>>({});
  const { run, busy } = useAction();
  const rows = (data?.rows || []).filter((r: any) => !text || `${r.name} ${r.sku} ${r.bin || ""}`.includes(text));
  const val = (r: any, k: string) => (ed[r.productId]?.[k] !== undefined ? ed[r.productId][k] : r[k] ?? "");
  const put = (r: any, k: string, v: string) => setEd({ ...ed, [r.productId]: { minQty: val(r, "minQty"), maxQty: val(r, "maxQty"), bin: val(r, "bin"), ...ed[r.productId], [k]: v } });
  const changed = Object.keys(ed).length;
  const ST: Record<string, [string, string]> = { BELOW: ["red", "تحت الحد الأدنى"], ABOVE: ["amber", "فوق الحد الأعلى"], NEGATIVE: ["red", "رصيد سالب"], OK: ["green", "ضمن الحدود"], NONE: ["gray", "بلا حدود"] };
  return (
    <Modal wide title={`الحدود والمواقع — ${w.name}`} onClose={onClose} footer={<><span className="small muted">{data ? `${data.counts.all} صنف · ${data.counts.below} تحت الحد · ${data.counts.above} فوقه` : ""}</span><div className="grow" /><button className="btn" onClick={onClose}>إغلاق</button>{canWrite && <button className="btn primary" data-levels-save disabled={busy || !changed} onClick={() => run(async () => { await api(`/warehouses/${w.id}/levels`, { method: "PUT", body: { rows: Object.entries(ed).map(([productId, v]: any) => ({ productId, ...v })) } }); setEd({}); reload(); }, "حُفظت الحدود")}>حفظ{changed ? ` (${changed})` : ""}</button>}</>}>
      <div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث بالاسم أو الرمز أو الموقع" /><Select data-levels-only value={only} onChange={(e: any) => setOnly(e.target.value)}><option value="">كل الأصناف</option><option value="ISSUES">ما يحتاج متابعة</option><option value="BELOW">تحت الحد الأدنى</option><option value="ABOVE">فوق الحد الأعلى</option></Select>
        <div className="grow" />{data && <ExportBtn name={`حدود ${w.name}`} rows={() => rows.map((r: any) => ({ الرمز: r.sku, الصنف: r.name, الموقع: r.bin, الرصيد: r.qty, "الحد الأدنى": r.minQty, "الحد الأعلى": r.maxQty, "المطلوب طلبه": r.toOrder, الحالة: ST[r.state][1] }))} />}</div>
      {!data ? <Loading /> : !rows.length ? <Empty text="لا أصناف" /> : <div className="table-wrap"><table className="tbl compact" data-levels-table><thead><tr><th>الصنف</th><th>الموقع (ممر-رف)</th><th className="n">الرصيد</th><th className="n">الحد الأدنى</th><th className="n">الحد الأعلى</th><th className="n">يُطلب</th><th>الحالة</th></tr></thead>
        <tbody>{rows.map((r: any) => <tr key={r.productId} data-level={r.sku}><td>{r.name} <span className="small muted">{r.sku}</span></td>
          <td>{canWrite ? <Input style={{ width: 110 }} data-level-bin value={val(r, "bin")} onChange={(e) => put(r, "bin", e.target.value)} /> : r.bin}</td><td className="n">{nn(r.qty, 3)} <span className="small muted">{r.unit}</span></td>
          <td className="n">{canWrite ? <NumInput style={{ width: 90 }} data-level-min value={val(r, "minQty")} onChange={(e: any) => put(r, "minQty", e.target.value)} /> : nn(r.minQty, 3)}</td>
          <td className="n">{canWrite ? <NumInput style={{ width: 90 }} data-level-max value={val(r, "maxQty")} onChange={(e: any) => put(r, "maxQty", e.target.value)} /> : nn(r.maxQty, 3)}</td>
          <td className="n">{r.toOrder ? <b>{nn(r.toOrder, 3)}</b> : ""}</td><td><span className={`badge ${ST[r.state][0]}`} data-level-state>{ST[r.state][1]}</span></td></tr>)}</tbody></table></div>}
      <p className="small muted">«يُطلب» = الحد الأعلى (أو الأدنى إن لم يُحدد الأعلى) − الرصيد. اترك الحدين والموقع فارغة لإزالة الصنف من المتابعة.</p>
    </Modal>
  );
}
