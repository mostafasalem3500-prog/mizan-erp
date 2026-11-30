import { CUR, CFG } from "../shared/country";
import { CurrenciesTab } from "./Pricing";
import { LinkModal, LimitsModal, limitsText } from "./Round363";
import { AccessModal, hoursText } from "./Round367";
import { IntegrationsTab } from "./Integrations";
import { BranchesTab, SallaTab, ZidTab, BranchSelect } from "./Branches";
import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, q, DownloadBtn, useFetch, Money, money, Loading, Empty, Badge, Modal, Field, Input, Select, NumInput, useAction, useToast, useCompanyContext, fmtDate, fmtDT, fileToDataUrl, confirmDlg, ZATCA_AR, session , SearchBox, FilterInfo, matches, PeriodFilter, ExportBtn } from "../lib";

const TABS = [{ key: "company", label: "بيانات المنشأة" }, { key: "invoice", label: "الفاتورة والطباعة" }, { key: "currencies", label: "العملات" }, { key: "branches", label: "الفروع والمستودعات" }, { key: "integrations", label: "التكامل والربط (API)" }, { key: "salla", label: "متجر سلة" }, { key: "zid", label: "متجر زد" }, { key: "users", label: "المستخدمون والصلاحيات" }, { key: "license", label: "الاشتراك والترخيص" }, { key: "demo", label: "البيانات التجريبية" }, { key: "backup", label: "النسخ الاحتياطي" }, { key: "audit", label: "سجل التدقيق" }];

function MailStatus() {
  const { data } = useFetch("/mail/status");
  if (!data) return <span className="muted">…</span>;
  return data.configured ? <span className="badge green">مفعّل — {data.from}</span> : <span className="badge amber">غير مفعّل</span>;
}

export function SettingsPage() {
  const { tab = "company" } = useParams();
  const nav = useNavigate();
  return (
    <div className="grid">
      <div className="tabs">{TABS.map((t) => <button key={t.key} className={tab === t.key ? "active" : ""} onClick={() => nav(`/settings/${t.key}`)}>{t.label}</button>)}</div>
      {tab === "company" && <CompanyForm />}
      {tab === "invoice" && <InvoiceSettings />}
      {tab === "currencies" && <CurrenciesTab />}
      {tab === "integrations" && <IntegrationsTab />}
      {tab === "branches" && <BranchesTab />}
      {tab === "salla" && <SallaTab />}
      {tab === "zid" && <ZidTab />}
      {tab === "users" && <Users />}
      {tab === "license" && <License />}
      {tab === "demo" && <DemoData />}
      {tab === "backup" && <Backup />}
      {tab === "audit" && <Audit />}
    </div>
  );
}

function CompanyForm() {
  const { me, reload, can } = useCompanyContext();
  const { run, busy } = useAction();
  const [f, setF] = useState<any>({ ...me.company });
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  return (
    <div className="card"><div className="card-h"><h3>بيانات المنشأة</h3></div><div className="card-b">
      <div className="form-grid">
        <Field label="الاسم بالعربية" span2><Input value={f.nameAr || ""} onChange={s("nameAr")} /></Field>
        <Field label="الاسم بالإنجليزية"><Input value={f.nameEn || ""} onChange={s("nameEn")} dir="ltr" /></Field>
        <Field label={CFG.taxIdLabel} hint={`${CFG.taxIdHint} — مطلوب للفوترة الإلكترونية`}><Input value={f.vatNumber || ""} onChange={s("vatNumber")} dir="ltr" /></Field>
        <Field label="السجل التجاري"><Input value={f.crNumber || ""} onChange={s("crNumber")} dir="ltr" /></Field>
        <Field label="الهاتف"><Input value={f.phone || ""} onChange={s("phone")} dir="ltr" /></Field>
        <Field label="البريد"><Input value={f.email || ""} onChange={s("email")} dir="ltr" /></Field>
        <Field label="الموقع"><Input value={f.website || ""} onChange={s("website")} dir="ltr" /></Field>
        <Field label="الشارع"><Input value={f.street || ""} onChange={s("street")} /></Field>
        <Field label="رقم المبنى"><Input value={f.buildingNo || ""} onChange={s("buildingNo")} dir="ltr" /></Field>
        <Field label="الرقم الإضافي"><Input value={f.additionalNo || ""} onChange={s("additionalNo")} dir="ltr" /></Field>
        <Field label="الحي"><Input value={f.district || ""} onChange={s("district")} /></Field>
        <Field label="المدينة"><Input value={f.city || ""} onChange={s("city")} /></Field>
        <Field label="الرمز البريدي"><Input value={f.postalCode || ""} onChange={s("postalCode")} dir="ltr" /></Field>
        <Field label="بداية السنة المالية (شهر)"><Select value={f.fiscalYearStart} onChange={s("fiscalYearStart")}>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</Select></Field>
        <Field label="خيارات المخزون"><label className="check"><input type="checkbox" checked={!!f.allowNegativeStock} onChange={s("allowNegativeStock")} /> السماح بالبيع بالسالب (رصيد مخزون سالب)</label></Field>
        <Field label="نقطة البيع عند نقص الرصيد" hint="الافتراضي: يُنبَّه الكاشير، وبعد تأكيده يتم البيع ويُسجَّل التخطي باسمه ويظهر الصنف بالسالب حتى يُسجَّل الوارد"><Select data-oversell value={f.accounting?.pos?.oversell === "BLOCK" ? "BLOCK" : "ASK"} disabled={!!f.allowNegativeStock} onChange={(e) => run(async () => { await api("/pos/oversell", { method: "PUT", body: { mode: e.target.value } }); setF({ ...f, accounting: { ...(f.accounting || {}), pos: { ...(f.accounting?.pos || {}), oversell: e.target.value } } }); }, "تم الحفظ")}><option value="ASK">يتخطى الكاشير بعد التأكيد</option><option value="BLOCK">منع البيع نهائياً</option></Select></Field>
        <Field label="حد الائتمان لعميل هو مورد أيضاً" hint="الافتراضي: يُطرح ما له عندنا كمورد مما عليه كعميل، ويُقارن الصافي بحد الائتمان. المقاصة هنا لاحتساب الحد فقط ولا تسجّل قيداً"><Select data-credit-netting value={f.accounting?.creditNetting === "GROSS" ? "GROSS" : "NET"} onChange={(e) => run(async () => { await api("/credit-netting", { method: "PUT", body: { mode: e.target.value } }); setF({ ...f, accounting: { ...(f.accounting || {}), creditNetting: e.target.value } }); }, "تم الحفظ")}><option value="NET">الصافي بعد خصم ما له كمورد</option><option value="GROSS">ما عليه كعميل فقط</option></Select></Field>
        <Field label="الصلاحية"><label className="check"><input type="checkbox" checked={f.blockExpiredSales !== false} onChange={s("blockExpiredSales")} /> منع بيع الدفعات المنتهية الصلاحية</label></Field>
        <Field label="التسعير"><label className="check"><input type="checkbox" checked={!!f.pricesIncludeVat} onChange={s("pricesIncludeVat")} /> أسعار البيع شاملة الضريبة (للتجزئة)</label></Field>
        <Field label="البريد الصادر (SMTP)" hint="يُضبط من متغيرات الخادم SMTP_HOST/PORT/USER/PASS/FROM ثم يظهر زر «بريد» في الفواتير وشاشة التحصيل"><MailStatus /></Field>
        <Field label="دورية الإقرار الضريبي" hint={CFG.country === "EG" ? "إقرار ضريبة القيمة المضافة في مصر شهري (يُقدَّم خلال الشهر التالي)، وربع سنوي للمسجَّل في النظام المبسط" : `ربع سنوي للمنشآت دون 40 مليون ${CUR()}، وشهري لمن فوقها`}><Select value={f.vatPeriod || "QUARTERLY"} onChange={s("vatPeriod")}><option value="QUARTERLY">ربع سنوي</option><option value="MONTHLY">شهري</option></Select></Field>
        {CFG.country === "EG" && <Field label="النظام الضريبي" hint="للمشروعات حتى 20 مليون جنيه حجم أعمال بعد قبول طلبها لدى مصلحة الضرائب (القانون 6 لسنة 2025)"><label className="check"><input type="checkbox" checked={!!f.egSimplified} onChange={(e) => setF({ ...f, egSimplified: e.target.checked, vatPeriod: e.target.checked ? "QUARTERLY" : "MONTHLY" })} /> مسجَّل في النظام الضريبي المبسط (ضريبة على حجم الأعمال وإقرار قيمة مضافة ربع سنوي)</label></Field>}
        <Field label="الشعار"><div className="row"><label className="btn sm">رفع شعار<input type="file" accept="image/*" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) setF({ ...f, logo: await fileToDataUrl(file, 400) }); }} /></label>{f.logo && <><img src={f.logo} style={{ height: 40 }} alt="" /><button className="btn ghost sm" onClick={() => setF({ ...f, logo: null })}>✕</button></>}</div></Field>
      </div>
      {can("settings.write") && <button className="btn primary mt" disabled={busy} onClick={() => run(async () => { await api("/settings", { method: "PUT", body: f }); reload(); }, "تم الحفظ")}>حفظ</button>}
    </div></div>
  );
}

function InvoiceSettings() {
  const { me, reload, can } = useCompanyContext();
  const { run, busy } = useAction();
  const [f, setF] = useState<any>({ invoiceFooter: me.company.invoiceFooter || "", invoiceTerms: me.company.invoiceTerms || "" });
  return (
    <div className="card"><div className="card-h"><h3>الفاتورة والطباعة</h3></div><div className="card-b">
      <div className="grid">
        <Field label="شروط وملاحظات تظهر أسفل الفاتورة"><textarea className="input" value={f.invoiceTerms} onChange={(e) => setF({ ...f, invoiceTerms: e.target.value })} placeholder="مثال: البضاعة المباعة لا تُرد ولا تُستبدل بعد 3 أيام" /></Field>
        <Field label="تذييل الفاتورة والإيصال الحراري"><Input value={f.invoiceFooter} onChange={(e) => setF({ ...f, invoiceFooter: e.target.value })} placeholder="شكراً لتعاملكم معنا" /></Field>
        <div className="alert info">الفاتورة الضريبية تُطبع بصيغة A4 كاملة أو إيصال حراري 80 مم، وتحمل رمز QR وفق متطلبات الهيئة تلقائياً. الشعار والعنوان الوطني يُضبطان من تبويب بيانات المنشأة.</div>
      </div>
      {can("settings.write") && <button className="btn primary mt" disabled={busy} onClick={() => run(async () => { await api("/settings", { method: "PUT", body: f }); reload(); }, "تم الحفظ")}>حفظ</button>}
    </div></div>
  );
}

function Users() {
  const { me, can } = useCompanyContext();
  const { data, reload } = useFetch("/users");
  const { run, busy } = useAction();
  const [add, setAdd] = useState(false);
  const [f, setF] = useState<any>({ email: "", fullName: "", password: "", role: "ACCOUNTANT" });
  const [link, setLink] = useState<any>(null);
  const [limits, setLimits] = useState<any>(null);
  const [access, setAccess] = useState<any>(null);
  const manager = me.superAdmin || ["OWNER", "ADMIN"].includes(me.role);
  const [ut, setUt] = useState("");
  const [ur, setUr] = useState("");
  const urows = (data || []).filter((u: any) => matches(u, ut, ["fullName", "email", "branchName"]) && (!ur || u.role === ur));
  return (
    <div className="card"><div className="card-h"><h3>المستخدمون <span className="muted small">({data?.length || 0} / {me.company.maxUsers})</span></h3>{can("users.write") && <button className="btn primary sm" onClick={() => setAdd(true)}>＋ مستخدم</button>}</div>
      <div className="card-b">
        <div className="alert info small">🔒 <b>يرى فرعه فقط</b>: بعد اختيار الفرع الافتراضي للمستخدم فعّل الخيار ليرى مستندات وتقارير ولوحة مؤشرات فرعه فقط، ويسجل عليه وحده، وتُخفى عنه شاشات المنشأة العامة (الإقرار الضريبي، الرواتب، الإقفال، الإعدادات…). المالك ومدير النظام يرون كل الفروع دائماً.</div>
        <div className="alert info small" data-roles-hint>الأدوار الجاهزة تشمل المدير المالي، رئيس الحسابات، المحاسب، رئيس القسم، المراجع، مدخل البيانات، الكاشير وغيرها — ويمكن تعريف أدوار خاصة بمنشأتك. تفاصيل كل دور وما يسمح به في <Link to="/roles">الأدوار وصلاحياتها</Link>، وما يستطيعه كل مستخدم الآن في <Link to="/users/matrix" data-matrix-link>مصفوفة الصلاحيات</Link>.</div>
        {(data?.length || 0) > 3 && <div className="toolbar"><SearchBox value={ut} onChange={setUt} placeholder="بحث بالاسم / البريد / الفرع" /><Select value={ur} onChange={(e) => setUr(e.target.value)}><option value="">كل الأدوار</option>{Object.entries(me.roles).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select><FilterInfo shown={urows.length} total={data.length} active={!!(ut || ur)} onClear={() => { setUt(""); setUr(""); }} /></div>}
        {!data ? <Loading /> : <div className="table-wrap"><table className="tbl"><thead><tr><th>الاسم</th><th title="يُطبع على الفواتير والإيصالات التي يصدرها">رقم الموظف</th><th>البريد</th><th>الدور</th><th title="يبيع افتراضياً من مستودعات هذا الفرع وتُسجل قيوده عليه">الفرع الافتراضي</th><th>آخر دخول</th><th>الحالة</th><th /></tr></thead><tbody>{urows.map((u: any) => <tr key={u.id}><td><b>{u.fullName}</b></td><td>{can("users.write") ? <Input data-staff-no defaultValue={u.staffNo || ""} placeholder="—" style={{ width: 90 }} dir="ltr" onBlur={(e) => { const v = e.target.value.trim(); if (v !== (u.staffNo || "")) run(async () => { await api(`/users/${u.id}/staff-no`, { method: "PUT", body: { staffNo: v } }); reload(); }, "تم حفظ رقم الموظف"); }} /> : u.staffNo || "—"}</td><td dir="ltr">{u.email}</td><td>{can("users.write") && u.role !== "OWNER" ? <Select value={u.role} onChange={(e) => run(async () => { await api(`/users/${u.id}`, { method: "PUT", body: { role: e.target.value } }); reload(); })} style={{ width: 160 }}>{Object.entries(me.roles).filter(([k]) => k !== "OWNER").map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select> : me.roles[u.role]}</td><td>{can("users.write") ? <><BranchSelect value={u.branchId} style={{ width: 170 }} onChange={(v) => run(async () => { await api(`/users/${u.id}`, { method: "PUT", body: { branchId: v || null } }); reload(); }, "تم تحديث فرع المستخدم")} />{u.branchId && !["OWNER", "ADMIN"].includes(u.role) && <label className="check small" title="لا يرى إلا مستندات وتقارير فرعه، ولا يسجل إلا عليه، وتُخفى عنه شاشات المنشأة العامة"><input type="checkbox" checked={!!u.restrictBranch} onChange={(e) => run(async () => { await api(`/users/${u.id}`, { method: "PUT", body: { restrictBranch: e.target.checked } }); reload(); }, e.target.checked ? "أصبح المستخدم مقيداً بفرعه" : "أُلغي التقييد")} /> يرى فرعه فقط 🔒</label>}</> : <>{u.branchName || "—"}{u.restrictBranch && " 🔒"}</>}</td><td className="small">{fmtDT(u.lastLoginAt)}</td><td><Badge s={u.isActive ? "ACTIVE" : "CANCELLED"} map={{ ACTIVE: "نشط", CANCELLED: "موقوف" }} />{u.expiresAt && <div className={"small" + (String(u.expiresAt).slice(0, 10) < new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10) ? " neg-val" : "")} data-user-expires>{String(u.expiresAt).slice(0, 10) < new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10) ? "انتهت صلاحيته" : "حتى"} {String(u.expiresAt).slice(0, 10)}</div>}{u.accessHours && <div className="small muted" data-user-hours>{hoursText(u.accessHours)}</div>}</td><td className="row" style={{ gap: 4 }}>{can("users.write") && u.role !== "OWNER" && <><button className="btn sm ghost" onClick={() => run(async () => { const p = prompt("كلمة مرور جديدة (8 أحرف على الأقل)"); if (p) await api(`/users/${u.id}`, { method: "PUT", body: { password: p } }); }, "تم التغيير")}>كلمة المرور</button><button className="btn sm ghost" data-user-pwlink title="رابط لمرة واحدة يختار منه المستخدم كلمة مرور جديدة" onClick={() => run(async () => { const r = await api(`/users/${u.id}/password-link`, { body: {} }); setLink({ title: "رابط كلمة المرور", link: r.link, mailed: r.mailed, email: r.email, note: "صالح 24 ساعة ولمرة واحدة" }); })}>رابط كلمة المرور</button>{manager && !["OWNER", "ADMIN"].includes(u.role) && <button className="btn sm ghost" data-user-limits title={limitsText(u.amountLimits) || "بلا حدود"} onClick={() => setLimits(u)}>حدود الاعتماد{u.amountLimits ? " ●" : ""}</button>}{can("users.write") && u.role !== "OWNER" && u.userId !== me.user.id && <button className="btn sm ghost" data-user-access title="تاريخ انتهاء الدخول والأيام والساعات المسموحة" onClick={() => setAccess({ ...u, name: u.fullName })}>مدة الدخول{u.expiresAt || u.accessHours ? " ●" : ""}</button>}<button className="btn sm ghost" onClick={() => run(async () => { await api(`/users/${u.id}`, { method: "PUT", body: { isActive: !u.isActive } }); reload(); })}>{u.isActive ? "إيقاف" : "تفعيل"}</button><button className="btn sm ghost" onClick={() => run(async () => { if (confirmDlg("إزالة المستخدم من المنشأة؟")) { await api(`/users/${u.id}`, { method: "DELETE" }); reload(); } })}>إزالة</button></>}</td></tr>)}</tbody></table></div>}
      </div>
      {link && <LinkModal {...link} onClose={() => setLink(null)} />}
      {limits && <LimitsModal user={limits} onClose={(s) => { setLimits(null); if (s) reload(); }} />}
      {access && <AccessModal m={access} onClose={(s) => { setAccess(null); if (s) reload(); }} />}
      {add && <Modal narrow title="إضافة مستخدم" onClose={() => setAdd(false)} footer={<><button className="btn" onClick={() => setAdd(false)}>إلغاء</button><button className="btn primary" disabled={busy} data-user-add-save onClick={() => run(async () => { const r = await api("/users", { body: { ...f, password: f.password || undefined } }); setAdd(false); setF({ email: "", fullName: "", password: "", role: "ACCOUNTANT" }); reload(); if (r.inviteLink) setLink({ title: "دعوة المستخدم", link: r.inviteLink, mailed: r.mailed, email: r.email, note: "صالح سبعة أيام ولمرة واحدة: يفتحه المستخدم ويختار كلمة مروره" }); }, "تمت الإضافة")}>إضافة</button></>}>
        <div className="grid"><Field label="الاسم"><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field><Field label="البريد الإلكتروني"><Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} dir="ltr" /></Field><Field label="كلمة المرور (اختيارية)" hint="اتركها فارغة ليصله رابط دعوة يختار منه كلمة مروره بنفسه. إن كان البريد مسجلاً مسبقاً في ميزان تُتجاهل"><Input type="password" data-user-password value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} dir="ltr" /></Field><Field label="الدور"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(me.roles).filter(([k]) => k !== "OWNER").map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field></div>
      </Modal>}
    </div>
  );
}

function License() {
  const { me, reload } = useCompanyContext();
  const { run, busy } = useAction();
  const [key, setKey] = useState("");
  const s = me.subscription;
  const PLAN: Record<string, string> = { TRIAL: "تجريبية مجانية", BASIC: "الأساسية", PRO: "الاحترافية", ENTERPRISE: "المؤسسات" };
  return (
    <div className="grid c2">
      <div className="card"><div className="card-h"><h3>الاشتراك الحالي</h3></div><div className="card-b stat-list">
        <div className="item"><span>الخطة</span><b>{PLAN[me.company.plan] || me.company.plan}</b></div>
        <div className="item"><span>الحالة</span><b>{s.readOnly ? <span className="badge red">{s.reason === "SUSPENDED" ? "موقوف" : s.reason === "DEVICE" ? "جهاز مختلف — قراءة فقط" : "منتهٍ — قراءة فقط"}</span> : <span className="badge green">نشط</span>}</b></div>
        <div className="item"><span>ينتهي في</span><b>{me.company.subscriptionEndsAt ? fmtDate(me.company.subscriptionEndsAt) : "غير محدود"}{s.daysLeft !== null && ` (${s.daysLeft} يوم)`}</b></div>
        <div className="item"><span>الحد الأقصى للمستخدمين</span><b>{me.company.maxUsers}</b></div>
        {s.reason === "DEVICE" && <div className="alert err small">
          <div>الترخيص مسجَّل لجهاز سابق (<span dir="ltr">{me.company.licensedDevice}</span>) — تغيّر عدد من مكونات الجهاز أو نُقلت البيانات لجهاز جديد.</div>
          <button className="btn primary sm mt" disabled={busy} onClick={() => run(async () => { const r = await api("/auth/license/transfer-here", { body: {} }); reload(); return r; }, "تم نقل الترخيص إلى هذا الجهاز")}>🔁 نقل الترخيص لهذا الجهاز (يتطلب إنترنت)</button>
          <div className="mt">بدون إنترنت: أرسل لمزود النظام رقمي الجهازين (السابق والحالي) ليرسل لك <b>مفتاح نقل</b> تلصقه في خانة التفعيل. مدة الاشتراك لا تتغير بالنقل.</div>
        </div>}
      </div></div>
      {me.desktop && <div className="card"><div className="card-h"><h3>💻 نسخة سطح المكتب — هذا الجهاز</h3></div><div className="card-b stat-list">
        <div className="item"><span>اسم الجهاز</span><b dir="ltr">{me.desktop.computer}</b></div>
        <div className="item"><span>معرّف الجهاز (للترخيص)</span><b dir="ltr" style={{ fontFamily: "monospace", letterSpacing: 1 }}>{me.desktop.deviceId || "—"} {me.desktop.deviceId && <button className="btn sm ghost" onClick={() => navigator.clipboard?.writeText(me.desktop.deviceId)}>نسخ</button>}</b></div>
        <p className="muted small">لشراء الترخيص أرسل <b>معرّف الجهاز</b> لمزود النظام، وستحصل على مفتاح يبدأ بـ <span dir="ltr">MZD-</span> يعمل على هذا الجهاز فقط ويُفعَّل دون إنترنت.</p>
        <div className="item"><span>المشاركة على الشبكة المحلية</span><b>{me.desktop.lan ? <span className="badge green">مفعّلة</span> : <span className="badge">غير مفعّلة</span>}</b></div>
        {me.desktop.lan && <div className="small">الأجهزة الأخرى تتصل عبر: {me.desktop.urls.map((u: string) => <div key={u} dir="ltr" style={{ fontFamily: "monospace" }}>{u}</div>)}</div>}
      </div></div>}
      <div className="card"><div className="card-h"><h3>تفعيل مفتاح ترخيص</h3></div><div className="card-b">
        <p className="muted">أدخل مفتاح الترخيص (السيريال) الذي حصلت عليه من مزود النظام. يمدد المفتاح الاشتراك تلقائياً من تاريخ انتهاء الاشتراك الحالي.{me.desktop && " ويقبل هذا الحقل أيضاً «مفتاح نقل» لنقل ترخيص جهاز سابق إلى هذا الجهاز."}</p>
        <Field label="مفتاح الترخيص"><Input value={key} onChange={(e) => setKey(e.target.value)} placeholder={me.desktop ? "MZD-…" : "MZN-PRO-XXXXX-XXXXX-XXXXX-XXXXX"} dir="ltr" style={{ fontFamily: "monospace", letterSpacing: 1 }} /></Field>
        <button className="btn primary mt" disabled={busy || key.length < 10} onClick={() => run(async () => { await api("/auth/activate-license", { body: { key } }); setKey(""); reload(); }, "تم تفعيل الترخيص بنجاح")}>تفعيل</button>
      </div></div>
    </div>
  );
}

function DemoData() {
  const { me, reload, can } = useCompanyContext();
  const { run, busy } = useAction();
  const st = useFetch("/demo/status");
  const job = st.data?.demoJob;
  useEffect(() => { if (job && !job.done && !job.error) { const t = setTimeout(() => st.reload(), 1500); return () => clearTimeout(t); } if (job?.done && !me.company.demoLoaded) reload(); }, [job]);
  return (
    <div className="card"><div className="card-h"><h3>البيانات التجريبية</h3></div><div className="card-b">
      <p>تحمّل مجموعة بيانات واقعية لستة أشهر (عملاء وموردون وأصناف، مشتريات ومبيعات وورديات نقاط بيع، مصروفات وسندات، أصول وإهلاك، وإقرار ضريبي) تمر كلها عبر المحرك المحاسبي لتظهر كل التقارير بأرقام كاملة. كل سجل يُوسم <span className="badge amber">تجريبي</span> ويمكن حذفه بالكامل لاحقاً دون المساس ببياناتك الحقيقية.</p>
      {job && !job.done && !job.error && <div className="mt"><div className="row between small"><span>{job.step}</span><span>{job.pct}%</span></div><div className="progress mt"><div style={{ width: job.pct + "%" }} /></div></div>}
      {job?.error && <div className="alert err mt">{job.step}</div>}
      {st.data && can("settings.write") && <div className="row mt">
        {!st.data.demoLoaded ? <button className="btn primary" disabled={busy || (job && !job.done && !job.error)} onClick={() => run(async () => { await api("/demo/load", { body: {} }); st.reload(); })}>تحميل البيانات التجريبية</button>
          : <button className="btn danger" disabled={busy} onClick={() => run(async () => { if (!confirmDlg("حذف كل البيانات التجريبية (المستندات والقيود والأصناف والعملاء الموسومة تجريبي)؟")) return; await api("/demo/purge", { body: {} }); st.reload(); reload(); }, "تم حذف البيانات التجريبية")}>حذف البيانات التجريبية نهائياً</button>}
      </div>}
    </div></div>
  );
}

function Backup() {
  const { me } = useCompanyContext();
  const owner = ["OWNER", "ADMIN"].includes(me.role) || me.superAdmin;
  return (
    <div className="card"><div className="card-h"><h3>النسخ الاحتياطي</h3></div><div className="card-b">
      {me.desktop ? <div className="alert info">💻 <b>نسخة سطح المكتب:</b> البيانات محفوظة على هذا الجهاز فقط. يأخذ البرنامج نسخة كاملة تلقائية يومياً (آخر 7 نسخ)، ويمكنك أخذ نسخة كاملة على فلاشة أو قرص خارجي أو استعادتها من قائمة <b>«ميزان» ← نسخة احتياطية كاملة الآن / استعادة نسخة احتياطية</b>. احتفظ بنسخة خارج الجهاز أسبوعياً على الأقل.</div>
      : <p>قاعدة البيانات مستضافة على PostgreSQL في Railway مع نسخ احتياطي على مستوى الخادم.</p>}
      <p>إضافة لذلك يمكن للمالك تنزيل نسخة كاملة من بيانات المنشأة (دليل الحسابات، القيود، الأطراف، الأصناف، المخزون، المستندات، السندات، المصروفات، الأصول، الإقرارات، سجل التدقيق) بصيغة JSON للاحتفاظ بها خارج النظام أو لأغراض التدقيق.</p>
      {owner ? <DownloadBtn className="btn primary" path="/backup" name="mizan-backup.json">⬇ تنزيل نسخة كاملة (JSON)</DownloadBtn> : <div className="alert warn">النسخ الاحتياطي متاح للمالك ومدير النظام فقط.</div>}
      <div className="hint mt">للتصدير الجزئي بصيغة Excel استخدم زر Excel في كل شاشة (الأصناف، العملاء، الفواتير، القيود، التقارير…).</div>
    </div></div>
  );
}

const ACTION_AR: Record<string, string> = { CREATE: "إنشاء", UPDATE: "تعديل", DELETE: "حذف", POST: "ترحيل", CANCEL: "إلغاء", REVERSE: "عكس قيد", LOGIN: "دخول", LOCK_PERIOD: "قفل فترة", UNLOCK_PERIOD: "فتح فترة", DEPRECIATE: "إهلاك", CREDIT_LIMIT_OVERRIDE: "تجاوز حد ائتمان", SET_IMAGE: "صورة صنف", REMOVE_IMAGE: "حذف صورة صنف", SET_IMAGES: "صور أصناف" };
const ENTITY_AR: Record<string, string> = { invoice: "مستند", payment: "سند", expense: "مصروف", journal: "قيد", partner: "عميل/مورد", product: "صنف", account: "حساب", user: "مستخدم", settings: "الإعدادات", asset: "أصل", stock_adjustment: "حركة مخزون", period: "فترة", employee: "موظف", leave: "إجازة", estore_payout: "تحويل منصة", estore_connection: "ربط متجر", loan: "سلفة", settlement: "تصفية", payroll: "مسير رواتب", cheque: "شيك", budget: "موازنة", branch: "فرع", warehouse: "مستودع", price_list: "قائمة أسعار", recurring: "قالب دوري", api_key: "مفتاح API", webhook: "Webhook", zatca: "الفوترة الإلكترونية" };
function Audit() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data } = useFetch(`/audit${q({ limit: 2000, from, to })}`);
  const [text, setText] = useState("");
  const [user, setUser] = useState("");
  const [action, setAction] = useState("");
  const [entity, setEntity] = useState("");
  const users = [...new Set((data || []).map((a: any) => a.userName).filter(Boolean))] as string[];
  const actions = [...new Set((data || []).map((a: any) => a.action))] as string[];
  const entities = [...new Set((data || []).map((a: any) => a.entity))] as string[];
  const rows = (data || []).filter((a: any) => (!user || a.userName === user) && (!action || a.action === action) && (!entity || a.entity === entity) && matches(a, text, ["userName", "action", "entity", (x) => ACTION_AR[x.action], (x) => (x.details ? JSON.stringify(x.details) : "")]));
  return <div className="card"><div className="card-h"><h3>سجل التدقيق</h3>{data && <ExportBtn name="سجل التدقيق" rows={() => rows.map((a: any) => ({ الوقت: fmtDT(a.createdAt), المستخدم: a.userName, الإجراء: ACTION_AR[a.action] || a.action, الكيان: ENTITY_AR[a.entity] || a.entity, التفاصيل: a.details ? JSON.stringify(a.details) : "" }))} />}</div>
    <div className="card-b" style={{ paddingBottom: 0 }}><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث في التفاصيل (رقم مستند، مبلغ…)" /><PeriodFilter from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />{users.length > 1 && <Select value={user} onChange={(e) => setUser(e.target.value)}><option value="">كل المستخدمين</option>{users.map((u) => <option key={u} value={u}>{u}</option>)}</Select>}<Select value={action} onChange={(e) => setAction(e.target.value)}><option value="">كل الإجراءات</option>{actions.map((a) => <option key={a} value={a}>{ACTION_AR[a] || a}</option>)}</Select><Select value={entity} onChange={(e) => setEntity(e.target.value)}><option value="">كل الكيانات</option>{entities.map((a) => <option key={a} value={a}>{ENTITY_AR[a] || a}</option>)}</Select><FilterInfo shown={rows.length} total={data?.length || 0} active={!!(text || user || action || entity || from || to)} onClear={() => { setText(""); setUser(""); setAction(""); setEntity(""); setFrom(""); setTo(""); }} /></div></div>
    {!data ? <Loading /> : !rows.length ? <Empty text="لا سجلات مطابقة" /> : <div className="table-wrap"><table className="tbl compact"><thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>الكيان</th><th>التفاصيل</th></tr></thead><tbody>{rows.map((a: any) => <tr key={a.id}><td className="small num">{fmtDT(a.createdAt)}</td><td>{a.userName}</td><td><span className="badge gray">{ACTION_AR[a.action] || a.action}</span></td><td>{ENTITY_AR[a.entity] || a.entity}</td><td className="small muted" dir="ltr" style={{ maxWidth: 420, overflow: "hidden", textOverflow: "ellipsis" }} title={a.details ? JSON.stringify(a.details) : ""}>{a.details ? JSON.stringify(a.details).slice(0, 160) : ""}</td></tr>)}</tbody></table></div>}</div>;
}

// ─── ZATCA ─────────────────────────────────────────────────────────────────
/** Developer-portal rehearsal of the whole phase-2 onboarding (no real OTP needed). */
function ZatcaSelfTest({ last, at, w, onDone }: { last: any; at: string | null; w: boolean; onDone: () => void }) {
  const { run, busy } = useAction();
  const [r, setR] = useState<any>(last);
  const [env, setEnv] = useState("SANDBOX");
  const [otp, setOtp] = useState("");
  const TYPE: Record<string, string> = { "388": "فاتورة", "381": "إشعار دائن", "383": "إشعار مدين" };
  return (
    <div className="card"><div className="card-h"><div><h3>اختبار الربط مع الهيئة (المرحلة الثانية)</h3><div className="small muted">يجرّب دورة الاعتماد كاملة دون المساس بإعدادات الربط الفعلية أو تسلسل الفواتير: مفتاح وCSR ← شهادة امتثال ← توقيع وفحص 6 مستندات (قياسية ومبسطة: فاتورة/دائن/مدين) ← شهادة إنتاج.</div></div>
      {w && <div className="row" style={{ gap: 6 }}>
        <Select value={env} onChange={(e) => setEnv(e.target.value)} style={{ width: 230 }}><option value="SANDBOX">بوابة المطورين (بلا OTP)</option><option value="SIMULATION">بيئة المحاكاة (OTP حقيقي)</option></Select>
        {env === "SIMULATION" && <Input placeholder="OTP" value={otp} onChange={(e) => setOtp(e.target.value)} style={{ width: 110 }} dir="ltr" />}
        <button className="btn primary sm" disabled={busy} onClick={() => run(async () => { const x = await api("/zatca/selftest", { body: { environment: env, otp: otp || undefined } }); setR(x); onDone(); })}>{busy ? "جارٍ الاختبار…" : "تشغيل الاختبار"}</button>
      </div>}</div>
      {!r ? <div className="card-b muted small">لم يُشغَّل الاختبار بعد.</div> : <div className="card-b">
        <div className={"alert " + (r.ok ? "ok" : "err")} style={{ marginTop: 0 }}>{r.ok ? "✓ اجتاز النظام اختبار الربط بالكامل" : "✗ لم يكتمل الاختبار — راجع التفاصيل"} <span className="small muted">({r.environment === "SANDBOX" ? "بوابة المطورين" : "المحاكاة"} · {fmtDT(r.finishedAt || at)})</span></div>
        <div className="grid c2">
          <table className="tbl compact"><tbody>{r.steps.map((s: any, i: number) => <tr key={i}><td style={{ width: 24 }}>{s.ok ? "✅" : "❌"}</td><td><b>{s.name}</b><div className="small muted" dir="auto">{s.detail}</div></td></tr>)}</tbody></table>
          <table className="tbl compact"><thead><tr><th>المستند</th><th>النتيجة</th></tr></thead><tbody>{r.docs.map((d: any, i: number) => <tr key={i}><td>{d.ok ? "✅" : "❌"} {TYPE[d.typeCode]} {d.simplified ? "مبسط" : "قياسي"}</td><td className="small"><span dir="ltr">{d.status}</span>{d.errors.map((m: string, k: number) => <div key={k} style={{ color: "var(--danger, #c0392b)" }} dir="auto">{m}</div>)}{d.warnings.map((m: string, k: number) => <div key={k} className="muted" dir="auto">⚠ {m}</div>)}</td></tr>)}</tbody></table>
        </div>
        {r.notes?.length > 0 && <ul className="small muted" style={{ margin: "8px 0 0", paddingInlineStart: 18 }}>{r.notes.map((n: string, i: number) => <li key={i}>{n}</li>)}</ul>}
      </div>}
    </div>
  );
}

export function ZatcaPage() {
  const { me, can } = useCompanyContext();
  const toast = useToast();
  const { data: z, reload } = useFetch("/zatca");
  const { run, busy } = useAction();
  const [otp, setOtp] = useState("");
  const [csr, setCsr] = useState("");
  const [imp, setImp] = useState(false);
  const [keys, setKeys] = useState<any>({ privateKey: "", csr: "", complianceCert: "", complianceSecret: "", productionCert: "", productionSecret: "" });
  const pending = useFetch(`/invoices${q({ direction: "SALE", status: "POSTED", limit: 50, zatca: "PENDING" })}`);
  if (!z) return <Loading />;
  const w = can("settings.write");
  return (
    <div className="grid">
      <ZatcaSelfTest last={z.selftest} at={z.selftestAt} w={w} onDone={reload} />
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>إعداد الفوترة الإلكترونية (ZATCA)</h3></div><div className="card-b">
          <div className="form-grid">
            <Field label="المرحلة"><Select value={z.phase} disabled={!w} onChange={(e) => run(async () => { await api("/zatca", { method: "PUT", body: { phase: Number(e.target.value), environment: z.environment } }); reload(); })}><option value={1}>المرحلة الأولى — إصدار فواتير مع QR</option><option value={2}>المرحلة الثانية — الربط والتكامل مع منصة فاتورة</option></Select></Field>
            <Field label="بيئة الهيئة"><Select value={z.environment} disabled={!w} onChange={(e) => run(async () => { await api("/zatca", { method: "PUT", body: { phase: z.phase, environment: e.target.value } }); reload(); })}><option value="SANDBOX">Sandbox (بوابة المطورين)</option><option value="SIMULATION">Simulation (محاكاة)</option><option value="PRODUCTION">Production (الإنتاج الفعلي)</option></Select></Field>
            <Field label="اسم الفرع (للشهادة)"><Input defaultValue={z.branchName || ""} onBlur={(e) => w && api("/zatca", { method: "PUT", body: { phase: z.phase, branchName: e.target.value } })} /></Field>
            <Field label="النشاط"><Input defaultValue={z.industry || ""} onBlur={(e) => w && api("/zatca", { method: "PUT", body: { phase: z.phase, industry: e.target.value } })} placeholder="Retail / Trading / Restaurant" dir="ltr" /></Field>
          </div>
          <div className="stat-list mt">
            <div className="item"><span>الرقم الضريبي للمنشأة</span><b className="num">{me.company.vatNumber || <span className="neg-val">غير مُدخل — أدخله من إعدادات المنشأة</span>}</b></div>
            <div className="item"><span>معرّف الجهاز (EGS UUID)</span><b className="num small">{z.egsUuid}</b></div>
            <div className="item"><span>عداد الفواتير (ICV)</span><b className="num">{z.icvCounter}</b></div>
            <div className="item"><span>المفتاح الخاص و CSR</span><b>{z.hasKey && z.csr ? <span className="badge green">جاهز</span> : <span className="badge gray">لم يُنشأ</span>}</b></div>
            <div className="item"><span>شهادة الامتثال (CCSID)</span><b>{z.hasCompliance ? <span className="badge green">صادرة</span> : <span className="badge gray">—</span>}</b></div>
            <div className="item"><span>شهادة الإنتاج (PCSID)</span><b>{z.hasProduction ? <span className="badge green">صادرة — {fmtDate(z.onboardedAt)}</span> : <span className="badge gray">—</span>}</b></div>
          </div>
        </div></div>
        <div className="card"><div className="card-h"><h3>خطوات الربط (المرحلة الثانية)</h3></div><div className="card-b">
          <ol style={{ paddingInlineStart: 18, display: "grid", gap: 10 }}>
            <li><b>توليد المفتاح وطلب الشهادة (CSR)</b> — يُولّد زوج مفاتيح secp256k1 على الخادم وفق مواصفة الهيئة.<div className="row mt">{w && <button className="btn sm" disabled={busy} onClick={() => run(async () => { if (z.hasKey && !confirmDlg("سيُستبدل المفتاح الحالي وتُلغى الشهادات — متابعة؟")) return; const r = await api("/zatca/csr", { body: {} }); setCsr(r.csr); reload(); }, "تم توليد CSR")}>توليد المفاتيح و CSR</button>}{w && <button className="btn sm ghost" onClick={() => setImp(true)}>أو استيراد مفاتيح جاهزة</button>}</div>{csr && <textarea className="input mt" dir="ltr" readOnly value={csr} style={{ fontSize: 10, fontFamily: "monospace", height: 90 }} />}</li>
            <li><b>الحصول على رمز OTP</b> من بوابة فاتورة (fatoora.zatca.gov.sa) ← إدارة الحلول والأجهزة ← ربط جهاز جديد.</li>
            <li><b>إصدار شهادة الامتثال</b> بإرسال CSR مع OTP.<div className="row mt"><Input placeholder="OTP (6 أرقام)" value={otp} onChange={(e) => setOtp(e.target.value)} dir="ltr" style={{ width: 140 }} />{w && <button className="btn sm primary" disabled={busy || !otp || !z.csr} onClick={() => run(async () => { await api("/zatca/compliance-csid", { body: { otp } }); reload(); }, "تم إصدار شهادة الامتثال")}>إصدار CCSID</button>}</div></li>
            <li><b>فحص الامتثال</b>: أصدر فاتورة ضريبية مبسطة وأخرى قياسية وإشعاراً دائناً ومديناً، ثم من صفحة كل مستند اضغط "إرسال للهيئة" — في بيئة الامتثال تُفحص الفواتير دون تسجيلها.</li>
            <li><b>إصدار شهادة الإنتاج</b> بعد اجتياز الفحص.<div className="mt">{w && <button className="btn sm primary" disabled={busy || !z.hasCompliance} onClick={() => run(async () => { await api("/zatca/production-csid", { body: {} }); reload(); }, "تم إصدار شهادة الإنتاج — الربط مكتمل")}>إصدار PCSID</button>}</div></li>
          </ol>
          <div className="alert info mt small">بعد الربط تُوقّع كل فاتورة بيع تلقائياً (XML UBL 2.1، هاش متسلسل PIH، عداد ICV، توقيع ECDSA، وQR بتسع خانات) وتُرسل للهيئة فور الترحيل: المبسطة عبر <b>الإبلاغ</b> خلال 24 ساعة، والقياسية عبر <b>الاعتماد</b> اللحظي. الفواتير الصادرة قبل الربط تحمل حالة "بانتظار الربط" وتُوقّع وتُرسل بضغطة زر بعد اكتماله.</div>
        </div></div>
      </div>
      <div className="card"><div className="card-h"><h3>حالة الفواتير لدى الهيئة</h3><div className="row">{z.stats.map((s: any) => <span key={s.status} className="row" style={{ gap: 4 }}><Badge s={s.status} map={ZATCA_AR} /><b>{s.c}</b></span>)}{w && z.phase === 2 && <button className="btn sm primary" disabled={busy} onClick={() => run(async () => { const r = await api("/zatca/submit-pending", { body: {} }); toast(`أُرسلت ${r.length} فاتورة — ناجحة: ${r.filter((x: any) => ["REPORTED", "CLEARED"].includes(x.status)).length}`, "ok"); reload(); pending.reload(); })}>إرسال كل الفواتير المعلقة</button>}</div></div>
        {pending.data && pending.data.rows.length > 0 && <div className="table-wrap"><table className="tbl compact"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>العميل</th><th className="n">الإجمالي</th><th>الحالة</th></tr></thead><tbody>{pending.data.rows.map((i: any) => <tr key={i.id}><td>{i.number}</td><td className="dt">{fmtDate(i.date)}</td><td>{i.partnerName}</td><td className="n"><Money v={i.total} /></td><td><Badge s={i.zatcaStatus} map={ZATCA_AR} /></td></tr>)}</tbody></table></div>}
      </div>
      {imp && <Modal title="استيراد مفاتيح وشهادات (من أداة الهيئة الرسمية)" onClose={() => setImp(false)} footer={<><button className="btn" onClick={() => setImp(false)}>إلغاء</button><button className="btn primary" onClick={() => run(async () => { await api("/zatca/import-keys", { body: keys }); setImp(false); reload(); }, "تم الاستيراد")}>حفظ</button></>}>
        <div className="grid">{[["privateKey", "المفتاح الخاص (EC PRIVATE KEY)"], ["csr", "طلب الشهادة CSR"], ["complianceCert", "شهادة الامتثال (اختياري)"], ["complianceSecret", "Secret شهادة الامتثال"], ["productionCert", "شهادة الإنتاج (اختياري)"], ["productionSecret", "Secret شهادة الإنتاج"]].map(([k, l]) => <Field key={k} label={l}><textarea className="input" dir="ltr" style={{ fontFamily: "monospace", fontSize: 11, minHeight: 50 }} value={keys[k]} onChange={(e) => setKeys({ ...keys, [k]: e.target.value })} /></Field>)}</div>
      </Modal>}
    </div>
  );
}

// ─── super admin ───────────────────────────────────────────────────────────
export function AdminPage() {
  const { data, reload } = useFetch("/admin/overview");
  const { run, busy } = useAction();
  const toast = useToast();
  const [f, setF] = useState<any>({ plan: "PRO", months: 12, maxUsers: 10, count: 1, note: "" });
  const [made, setMade] = useState<any[]>([]);
  if (!data) return <Loading />;
  return (
    <div className="grid">
      <div className="grid c3">
        <div className="card kpi"><div className="label">المنشآت المسجلة</div><div className="value">{data.companies.length}</div></div>
        <div className="card kpi info"><div className="label">المستخدمون</div><div className="value">{data.usersCount}</div></div>
        <div className="card kpi accent"><div className="label">مفاتيح ترخيص غير مستخدمة</div><div className="value">{data.keys.filter((k: any) => !k.activatedAt && !k.desktop).length}</div></div>
      </div>
      <AdminErrors />
      <div className="card"><div className="card-h"><h3>إصدار مفاتيح ترخيص (سيريال)</h3></div><div className="card-b">
        <div className="form-grid"><Field label="الخطة"><Select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}><option value="BASIC">BASIC — أساسية</option><option value="PRO">PRO — احترافية</option><option value="ENTERPRISE">ENTERPRISE — مؤسسات</option></Select></Field><Field label="المدة (أشهر)"><NumInput value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></Field><Field label="عدد المستخدمين"><NumInput value={f.maxUsers} onChange={(e) => setF({ ...f, maxUsers: e.target.value })} /></Field><Field label="عدد المفاتيح"><NumInput value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} /></Field><Field label="ملاحظة (العميل/الموزع)" span2><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field><Field label="نوع المفتاح" span2><label className="check"><input type="checkbox" checked={!!f.desktop} onChange={(e) => setF({ ...f, desktop: e.target.checked })} /> مفتاح لنسخة سطح المكتب المحلية (يُفعَّل دون إنترنت — موقَّع رقمياً)</label></Field>
          {f.desktop && <Field label="معرّف جهاز العميل" span2 hint="يظهر لدى العميل في الإعدادات ← الاشتراك والترخيص، أو من قائمة «ميزان» ← معرّف الجهاز. المفتاح المرتبط بجهاز لا يعمل على غيره"><Input value={f.deviceId || ""} onChange={(e) => setF({ ...f, deviceId: e.target.value })} placeholder="XXXX-XXXX-XXXX-XXXX" dir="ltr" style={{ fontFamily: "monospace", letterSpacing: 1 }} /><label className="check small"><input type="checkbox" checked={!!f.anyDevice} onChange={(e) => setF({ ...f, anyDevice: e.target.checked })} /> مفتاح عام غير مرتبط بجهاز (غير موصى به — يمكن تفعيله على أي جهاز مرة لكل قاعدة بيانات)</label></Field>}</div>
        <button className="btn primary mt" disabled={busy || (f.desktop && !f.anyDevice && !/^[0-9A-Fa-f]{4}(-[0-9A-Fa-f]{4}){3}$/.test((f.deviceId || "").trim()))} onClick={() => run(async () => { const r = await api("/admin/license-keys", { body: { ...f, deviceId: f.desktop && !f.anyDevice ? f.deviceId : null } }); setMade(r); reload(); }, "تم الإصدار")}>إصدار</button>
        {made.length > 0 && <div className="alert ok mt" dir="ltr" style={{ fontFamily: "monospace", wordBreak: "break-all", fontSize: made[0].desktop ? 11 : undefined }}>{made.map((k, i) => <div key={k.id || i} style={{ marginBottom: 6 }}>{k.key} <button className="btn sm ghost" onClick={() => navigator.clipboard?.writeText(k.key)}>نسخ</button></div>)}{made[0].desktop && <div dir="rtl" className="small">أرسل المفتاح كاملاً للعميل (نسخ/لصق)؛ يُفعَّل من الإعدادات ← الاشتراك والترخيص على جهازه دون إنترنت. يبقى سجل له في القائمة أدناه.</div>}</div>}
      </div></div>
      <div className="card"><div className="card-h"><h3>المنشآت</h3></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>المنشأة</th><th>الرقم الضريبي</th><th>الخطة</th><th>ينتهي</th><th>المستخدمون</th><th>الفواتير</th><th>آخر نشاط</th><th>الحالة</th><th /></tr></thead>
        <tbody>{data.companies.map((c: any) => <tr key={c.id}><td><b>{c.nameAr}</b><div className="small muted">{c.email} · {c.phone}</div></td><td className="num">{c.vatNumber}</td><td>{c.plan}</td><td className="dt">{fmtDate(c.subscriptionEndsAt) || "∞"}</td><td>{c.users} / {c.maxUsers}</td><td>{c.invoices}</td><td className="small">{fmtDT(c.lastActivity)}</td><td><Badge s={c.status} map={{ ACTIVE: "نشط", SUSPENDED: "موقوف" }} /></td>
          <td className="row" style={{ gap: 4 }}><button className="btn sm ghost" onClick={() => run(async () => { const m = prompt("تمديد بعدد الأشهر", "12"); if (m) { await api(`/admin/companies/${c.id}/extend`, { body: { months: Number(m), plan: c.plan === "TRIAL" ? "PRO" : undefined } }); reload(); } }, "تم التمديد")}>تمديد</button><button className="btn sm ghost" onClick={() => run(async () => { await api(`/admin/companies/${c.id}/status`, { body: { status: c.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" } }); reload(); })}>{c.status === "ACTIVE" ? "إيقاف" : "تفعيل"}</button><button className="btn sm ghost" onClick={() => run(async () => { const r = await api("/auth/switch", { body: { companyId: c.id } }); session.token = r.token; location.href = "/"; })}>دخول</button></td></tr>)}</tbody></table></div></div>
      <div className="card"><div className="card-h"><h3>مفاتيح الترخيص</h3></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>المفتاح</th><th>النوع / الجهاز</th><th>الخطة</th><th>الأشهر</th><th>المستخدمون</th><th>ملاحظة</th><th>المنشأة</th><th>فُعّل في</th></tr></thead><tbody>{data.keys.map((k: any) => <tr key={k.id} className={k.activatedAt ? "muted" : ""}><td dir="ltr" style={{ fontFamily: "monospace" }}>{k.desktop ? <>{k.key.slice(0, 18)}… <button className="btn sm ghost" onClick={() => navigator.clipboard?.writeText(k.key)}>نسخ</button></> : k.key}</td><td className="small">{k.desktop ? <>سطح المكتب<div dir="ltr" style={{ fontFamily: "monospace" }}>{k.currentDevice || k.deviceId || "أي جهاز"}</div>{(k.transferLog || []).length > 0 && <div className="muted" title={(k.transferLog || []).map((x: any) => `${String(x.at).slice(0, 10)} ${x.from} ← ${x.to} (${x.by === "self" ? "ذاتي" : "المزود"})`).join("\n")}>نُقل {k.transferLog.length} مرة</div>}{k.deviceId && <button className="btn sm ghost" onClick={() => run(async () => { const d = prompt("معرّف الجهاز الجديد للعميل (XXXX-XXXX-XXXX-XXXX)"); if (!d) return; const r = await api(`/admin/license-keys/${k.id}/transfer`, { body: { deviceId: d } }); setMade([{ ...r, desktop: true }]); reload(); window.scrollTo(0, 0); }, "تم إصدار مفتاح النقل — انسخه من الأعلى")}>نقل لجهاز آخر</button>}</> : "سحابي"}</td><td>{k.plan}</td><td>{k.months}</td><td>{k.maxUsers}</td><td>{k.note}</td><td>{k.companyName}</td><td className="small">{fmtDT(k.activatedAt)}</td></tr>)}</tbody></table></div></div>
    </div>
  );
}

/** Errors the monitor recorded (server 5xx and browser errors) — for the system's general manager. */
function AdminErrors() {
  const [days, setDays] = useState(7);
  const { data } = useFetch<any>(`/admin/errors?days=${days}`, [days]);
  const [open, setOpen] = useState<string | null>(null);
  const rows: any[] = data?.rows || [];
  return (
    <div className="card" data-admin-errors>
      <div className="card-h"><div><h3>أخطاء النظام</h3><div className="small muted">أخطاء الخادم غير المتوقعة وأخطاء المتصفح، مجمّعة يومياً. آخر 24 ساعة: خادم {data?.last24h?.server || 0} · متصفح {data?.last24h?.client || 0} · <a href="/status" target="_blank" rel="noreferrer">صفحة حالة الخدمة</a></div></div>
        <Select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 140 }}><option value={1}>اليوم</option><option value={7}>آخر 7 أيام</option><option value={30}>آخر 30 يوماً</option></Select></div>
      <div className="card-b">{!data ? <Loading /> : !rows.length ? <Empty text="لا توجد أخطاء مسجلة في هذه الفترة ✓" /> : (
        <div className="table-wrap"><table className="tbl compact"><thead><tr><th>آخر مرة</th><th>المصدر</th><th>الرسالة</th><th>المسار</th><th className="n">العدد</th><th>الإصدار</th></tr></thead>
          <tbody>{rows.map((r) => <React.Fragment key={r.id}>
            <tr className="clickable" onClick={() => setOpen(open === r.id ? null : r.id)}><td className="dt">{fmtDT(r.lastAt)}</td><td><span className={"badge " + (r.source === "server" ? "red" : "amber")}>{r.source === "server" ? "الخادم" : "المتصفح"}</span></td>
              <td dir="auto" style={{ maxWidth: 420, overflowWrap: "anywhere" }}>{r.message}{r.companyName && <div className="small muted">{r.companyName}</div>}</td><td className="small" dir="ltr">{r.method ? r.method + " " : ""}{r.path}</td><td className="n">{r.count}</td><td className="num small">{r.version}</td></tr>
            {open === r.id && r.stack && <tr><td colSpan={6}><pre className="code-box" dir="ltr" style={{ maxHeight: 260 }}>{r.stack}</pre></td></tr>}
          </React.Fragment>)}</tbody></table></div>)}
        {data?.performance && <div className="mt" data-admin-perf>
          <h4 style={{ margin: "8px 0" }}>سرعة الاستجابة</h4>
          <div className="small muted mb">منذ آخر تشغيل للخادم ({fmtDT(data.performance.since)}): الوسيط {data.performance.medianMs} مللي ثانية، و95% من الطلبات أسرع من {data.performance.p95Ms} مللي ثانية (آخر {data.performance.requests} طلب). الطلب البطيء: {data.performance.slowMs} مللي ثانية فأكثر.</div>
          <div className="table-wrap"><table className="tbl compact"><thead><tr><th>المسار</th><th className="n">الطلبات</th><th className="n">المتوسط</th><th className="n">95%</th><th className="n">الأقصى</th><th className="n">بطيئة</th></tr></thead>
            <tbody>{data.performance.rows.map((r: any) => <tr key={r.route}><td className="small" dir="ltr">{r.route}</td><td className="n">{r.count}</td><td className="n">{r.avgMs}</td><td className="n">{r.p95Ms}</td><td className="n">{r.maxMs}</td><td className="n" style={r.slow ? { color: "var(--danger)", fontWeight: 700 } : undefined}>{r.slow}</td></tr>)}</tbody></table></div>
        </div>}</div>
    </div>
  );
}
