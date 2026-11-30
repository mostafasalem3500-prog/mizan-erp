/**
 * 3.68.0 — the maintenance department: the board, the register of what is maintained, work orders (breakdowns and
 * planned work with checklist, spare parts, labour and outside services) and the preventive / periodic plans.
 */
import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, Modal, Field, Input, Select, NumInput, Money, money, Loading, Empty, DateRange, ExportBtn, PrintBtn, Tabs, Picker, productFetcher, partnerFetcher, SearchBox, today, confirmDlg } from "../lib";
import { CFG } from "../shared/country";
import { nn, Fact, PayAccount } from "./Round368";

const monthStart = () => today().slice(0, 8) + "01";
const dt = (v: any) => (v ? new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const local = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const hrs = (min: number) => (min >= 60 ? `${nn(min / 60, 1)} ساعة` : `${nn(min, 0)} دقيقة`);
const ST_TONE: Record<string, string> = { REQUESTED: "amber", OPEN: "blue", IN_PROGRESS: "teal", ON_HOLD: "gray", DONE: "green", CANCELLED: "gray" };
const PR_TONE: Record<string, string> = { URGENT: "red", HIGH: "amber", NORMAL: "gray", LOW: "gray" };
const AS_AR: Record<string, string> = { ACTIVE: "يعمل", DOWN: "متوقف (عطل)", RETIRED: "خارج الخدمة" };
const AS_TONE: Record<string, string> = { ACTIVE: "green", DOWN: "red", RETIRED: "gray" };
const PL_ST: Record<string, [string, string]> = { OVERDUE: ["red", "فات موعدها"], DUE: ["amber", "حان موعدها"], OK: ["green", "في موعدها"], NONE: ["gray", "—"] };
export const useMaintMeta = () => useFetch<any>("/maintenance/meta").data;

// ═══════════════════════════ the board ═══════════════════════════
export function MaintDashboard() {
  const { can } = useCompanyContext();
  const [r, setR] = useState({ from: monthStart(), to: today() });
  const { data } = useFetch<any>(`/maintenance/dashboard${q(r)}`, [r.from, r.to]);
  if (!data) return <Loading />;
  const K = data.kpis, top = Math.max(1, ...data.months.map((m: any) => m.cost));
  return (
    <div className="grid" data-maint-board>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} /><div className="grow" />
        <Link className="btn sm primary" data-maint-report to="/maintenance/orders?new=1">＋ بلاغ عطل / أمر عمل</Link><Link className="btn sm" to="/maintenance/plans">الخطط الوقائية</Link><PrintBtn pdfName="لوحة-الصيانة" /></div>
      <div className="fc-kpis" data-maint-kpis>
        <div className={"fc-kpi" + (K.down ? " high" : " good")} data-kpi-down><span>متوقف الآن بسبب عطل</span><b className="num">{K.down}</b><small>من {K.assets} معدة ومبنى ومركبة</small></div>
        <div className={"fc-kpi" + (K.urgent || K.late ? " high" : "")}><span>أوامر مفتوحة</span><b className="num">{K.open}</b><small>{K.urgent} عاجل/عالٍ · {K.late} متأخر{K.requested ? ` · ${K.requested} بلاغ ينتظر` : ""}</small></div>
        <div className="fc-kpi"><span>أعطال الفترة</span><b className="num">{K.failures}</b><small>{K.done} أمراً أُنجز</small></div>
        <div className={"fc-kpi" + (K.plannedPct !== null && K.plannedPct >= 60 ? " good" : "")} title="المنجز من الصيانة الوقائية والدورية والفحص ÷ كل ما أُنجز"><span>نسبة الصيانة المخططة</span><b className="num">{K.plannedPct === null ? "—" : `${nn(K.plannedPct, 0)}%`}</b><small>{K.plannedDone} أمراً مخططاً</small></div>
        <div className="fc-kpi" title="متوسط الزمن من بدء الإصلاح إلى انتهائه"><span>متوسط زمن الإصلاح (MTTR)</span><b className="num">{K.mttrHours === null ? "—" : nn(K.mttrHours, 1)} <small>ساعة</small></b><small>للأعطال المنجزة</small></div>
        <div className="fc-kpi" title="ساعات تشغيل كل الأصول في الفترة ÷ عدد الأعطال"><span>متوسط الزمن بين الأعطال (MTBF)</span><b className="num">{K.mtbfHours === null ? "—" : nn(K.mtbfHours, 0)} <small>ساعة</small></b><small>الإتاحة {nn(K.availabilityPct, 1)}%</small></div>
        <div className={"fc-kpi" + (K.pmCompliancePct !== null && K.pmCompliancePct < 80 ? " high" : "")} title="المخطط الذي حان موعده في الفترة وأُنجز في موعده أو قبله"><span>الالتزام بالوقائية</span><b className="num">{K.pmCompliancePct === null ? "—" : `${nn(K.pmCompliancePct, 0)}%`}</b><small>{K.pmOnTime} من {K.pmDue} في موعده</small></div>
        <div className="fc-kpi"><span>تكلفة الصيانة</span><b className="num">{money(K.cost)}</b><small>قطع {money(K.parts)} · خارجية {money(K.external)} · عمالة {money(K.labor)}</small></div>
      </div>
      {(K.plansOverdue > 0 || K.plansDue > 0) && <div className="alert warn" data-maint-due>{K.plansOverdue > 0 && <>{K.plansOverdue} خطة فات موعدها. </>}{K.plansDue > 0 && <>{K.plansDue} خطة حان موعدها. </>}<Link to="/maintenance/plans">افتح الخطط لتوليد أوامرها</Link></div>}
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>الأوامر المفتوحة</h3><Link className="btn sm ghost" to="/maintenance/orders?status=OPEN_ALL">الكل</Link></div>{!data.openOrders.length ? <Empty text="لا أوامر مفتوحة" /> : <div className="table-wrap"><table className="tbl compact" data-maint-open><thead><tr><th>الأمر</th><th>الأصل</th><th>النوع</th><th>الأولوية</th><th>الحالة</th></tr></thead>
          <tbody>{data.openOrders.map((o: any) => <tr key={o.id}><td><Link to={`/maintenance/orders?open=${o.id}`}>{o.number}</Link><div className="small">{o.title}</div></td><td className="small">{o.assetName}</td><td className="small">{o.typeAr}</td><td><span className={`badge ${PR_TONE[o.priority]}`}>{o.priorityAr}</span></td><td><span className={`badge ${ST_TONE[o.status]}`}>{o.statusAr}</span>{o.late && <span className="badge red" style={{ marginInlineStart: 4 }}>متأخر</span>}</td></tr>)}</tbody></table></div>}</div>
        <div className="card"><div className="card-h"><h3>الصيانة القادمة</h3></div>{!data.upcoming.length ? <Empty text="لا خطط مستحقة خلال 30 يوماً" /> : <div className="table-wrap"><table className="tbl compact" data-maint-upcoming><thead><tr><th>الخطة</th><th>الأصل</th><th>الموعد</th><th>الحالة</th></tr></thead>
          <tbody>{data.upcoming.map((p: any) => <tr key={p.id}><td>{p.title}</td><td className="small">{p.assetName}</td><td className="small">{p.basis === "TIME" ? p.nextDueDate : `عند ${nn(p.nextDueMeter, 0)}`}{p.leftDays !== null && <div className="muted">{p.leftDays < 0 ? `متأخرة ${-p.leftDays} يوماً` : `بعد ${p.leftDays} يوماً`}</div>}{p.leftMeter !== null && <div className="muted">{p.leftMeter < 0 ? `تجاوزت ${nn(-p.leftMeter, 0)}` : `باقٍ ${nn(p.leftMeter, 0)}`}</div>}</td><td><span className={`badge ${PL_ST[p.state][0]}`}>{PL_ST[p.state][1]}</span>{p.openOrderNumber && <div className="small muted">{p.openOrderNumber}</div>}</td></tr>)}</tbody></table></div>}</div>
      </div>
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>الأعلى تكلفة وأعطالاً في الفترة</h3></div>{!data.byAsset.length ? <Empty text="لا أوامر في الفترة" /> : <table className="tbl compact" data-maint-top><thead><tr><th>الأصل</th><th className="n">أوامر</th><th className="n">توقف (س)</th><th className="n">التكلفة</th></tr></thead>
          <tbody>{data.byAsset.map((a: any) => <tr key={a.assetId}><td><Link to={`/maintenance/assets/${a.assetId}`}>{a.name}</Link></td><td className="n">{a.count}</td><td className="n">{nn(a.downtimeHours, 1)}</td><td className="n"><Money v={a.cost} /></td></tr>)}</tbody></table>}</div>
        <div className="card"><div className="card-h"><h3>أسباب الأعطال</h3></div>{!data.byCause.length ? <Empty text="لا أعطال منجزة في الفترة" /> : <table className="tbl compact" data-maint-causes><thead><tr><th>السبب</th><th className="n">مرات</th><th className="n">توقف (س)</th><th className="n">التكلفة</th></tr></thead>
          <tbody>{data.byCause.map((c: any) => <tr key={c.code}><td>{c.causeAr}</td><td className="n">{c.count}</td><td className="n">{nn(c.downtimeHours, 1)}</td><td className="n"><Money v={c.cost} /></td></tr>)}</tbody></table>}</div>
      </div>
      <div className="card"><div className="card-h"><h3>آخر 6 أشهر</h3><span className="small muted">أعطال / مخططة / التكلفة</span></div>
        <div className="row" style={{ alignItems: "flex-end", gap: 10, height: 150, padding: "0 12px 10px" }} data-maint-trend>{data.months.map((m: any) => <div key={m.month} style={{ flex: 1, textAlign: "center", minWidth: 0 }}><div className="small num">{money(m.cost, true)}</div><div style={{ height: `${Math.round((m.cost / top) * 80)}px`, background: "var(--primary, #0f766e)", borderRadius: 4, minHeight: 2 }} /><div className="small muted">{m.month.slice(2)}</div><div className="small"><span className="neg-val">{m.breakdowns}</span> / <span className="pos-val">{m.planned}</span></div></div>)}</div></div>
      {!can("maint.write") && <p className="small muted">يمكنك تقديم بلاغ عطل؛ يعتمده مشرف الصيانة.</p>}
    </div>
  );
}

// ═══════════════════════════ the register ═══════════════════════════
export function MaintAssetsPage() {
  const { can } = useCompanyContext();
  const meta = useMaintMeta();
  const [kind, setKind] = useState("");
  const [text, setText] = useState("");
  const { data, reload } = useFetch<any[]>(`/maintenance/assets${q({ kind })}`, [kind]);
  const [edit, setEdit] = useState<any>(null);
  const W = can("maint.write");
  const rows = (data || []).filter((a) => !text || `${a.name} ${a.code} ${a.location || ""} ${a.serialNo || ""}`.includes(text));
  return (
    <div className="card" data-maint-assets>
      <div className="card-h"><h3>المعدات والمباني والأجهزة</h3>{W && <button className="btn sm primary" data-masset-new onClick={() => setEdit({})}>＋ إضافة</button>}</div>
      <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث بالاسم أو الرمز أو الموقع" /><Select data-masset-kind value={kind} onChange={(e: any) => setKind(e.target.value)}><option value="">كل الأنواع</option>{Object.entries(meta?.kinds || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select><div className="grow" />
        {data && <ExportBtn name="سجل الصيانة" rows={() => rows.map((a) => ({ الرمز: a.code, الاسم: a.name, النوع: a.kindAr, الموقع: a.location, الحالة: AS_AR[a.status], الأهمية: a.criticality, "أوامر مفتوحة": a.openOrders, "أعطال 12 شهراً": a.failures12m, "تكلفة 12 شهراً": a.cost12m, "الصيانة القادمة": a.nextDue }))} />}</div>
        {!data ? <Loading /> : !rows.length ? <Empty text="لا شيء مسجل — أضف المعدات والمباني والأجهزة التي تُصان" /> : <div className="table-wrap"><table className="tbl" data-masset-table><thead><tr><th>الرمز</th><th>الاسم</th><th>النوع</th><th>الموقع</th><th>الحالة</th><th>الأهمية</th><th className="n">أوامر مفتوحة</th><th className="n">أعطال (12 شهراً)</th><th className="n">التكلفة (12 شهراً)</th><th>الصيانة القادمة</th><th /></tr></thead>
          <tbody>{rows.map((a) => <tr key={a.id} data-masset={a.code}><td>{a.code}</td><td><Link to={`/maintenance/assets/${a.id}`}><b>{a.name}</b></Link>{a.parentName && <div className="small muted">ضمن {a.parentName}</div>}</td><td className="small">{a.kindAr}</td><td className="small">{a.location || "—"}</td><td><span className={`badge ${AS_TONE[a.status]}`}>{AS_AR[a.status]}</span></td><td>{a.criticality}</td><td className="n">{a.openOrders || ""}</td><td className="n">{a.failures12m || ""}</td><td className="n">{money(a.cost12m, true)}</td>
            <td className="small">{a.nextDue ? <span className={a.overdue ? "neg-val" : ""}>{a.nextDue}</span> : a.plans ? "بالعدّاد" : <span className="muted">بلا خطة</span>}</td><td>{W && !a.vehicleId && <button className="btn sm ghost" onClick={() => setEdit(a)}>تعديل</button>}</td></tr>)}</tbody></table></div>}</div>
      {edit && <MaintAssetModal a={edit} meta={meta} all={data || []} onClose={(s) => { setEdit(null); if (s) reload(); }} />}
    </div>
  );
}
function MaintAssetModal({ a, meta, all, onClose }: { a: any; meta: any; all: any[]; onClose: (s?: boolean) => void }) {
  const fas = useFetch<any[]>("/assets"), wcs = useFetch<any[]>("/mfg/work-centers"), ccs = useFetch<any[]>("/cost-centers");
  const [f, setF] = useState<any>({ name: a.name || "", kind: a.kind || "EQUIPMENT", category: a.category || "", parentId: a.parentId || "", location: a.location || "", manufacturer: a.manufacturer || "", model: a.model || "", serialNo: a.serialNo || "", purchaseDate: a.purchaseDate || "", warrantyEnd: a.warrantyEnd || "", criticality: a.criticality || "B", status: a.status || "ACTIVE", meterUnit: a.meterUnit || "", meter: a.meter ?? "", fixedAssetId: a.fixedAssetId || "", workCenterId: a.workCenterId || "", costCenterId: a.costCenterId || "", notes: a.notes || "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal wide title={a.id ? `تعديل — ${a.name}` : "إضافة معدة أو مبنى أو جهاز"} onClose={() => onClose()} footer={<>{a.id && <button className="btn danger" disabled={busy} onClick={() => confirmDlg("حذف من السجل؟") && run(async () => { await api(`/maintenance/assets/${a.id}`, { method: "DELETE" }); onClose(true); }, "حُذف")}>حذف</button>}<div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-masset-save disabled={busy || !f.name} onClick={() => run(async () => { await api(a.id ? `/maintenance/assets/${a.id}` : "/maintenance/assets", { method: a.id ? "PUT" : "POST", body: { ...f, meter: f.meter === "" ? 0 : Number(f.meter) } }); onClose(true); }, "حُفظ")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="الاسم" span2><Input data-masset-name autoFocus value={f.name} onChange={set("name")} placeholder="مثال: مكيف مركزي — الدور الأول" /></Field>
        <Field label="النوع"><Select data-masset-kind-in value={f.kind} onChange={set("kind")}>{Object.entries(meta?.kinds || {}).filter(([k]) => k !== "VEHICLE" || a.kind === "VEHICLE").map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="التصنيف"><Input value={f.category} onChange={set("category")} placeholder="تكييف / كهرباء / إنتاج…" /></Field>
        <Field label="جزء من"><Select value={f.parentId} onChange={set("parentId")}><option value="">—</option>{all.filter((x) => x.id !== a.id && !x.vehicleId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        <Field label="الموقع"><Input data-masset-location value={f.location} onChange={set("location")} /></Field>
        <Field label="الأهمية" hint="A: توقفه يوقف العمل"><Select value={f.criticality} onChange={set("criticality")}><option value="A">A — حرج</option><option value="B">B — مهم</option><option value="C">C — عادي</option></Select></Field>
        {a.id && <Field label="الحالة"><Select value={f.status} onChange={set("status")}>{Object.entries(AS_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
        <Field label="الصانع"><Input value={f.manufacturer} onChange={set("manufacturer")} /></Field>
        <Field label="الموديل"><Input value={f.model} onChange={set("model")} /></Field>
        <Field label="الرقم التسلسلي"><Input value={f.serialNo} onChange={set("serialNo")} /></Field>
        <Field label="تاريخ الشراء"><Input type="date" value={f.purchaseDate} onChange={set("purchaseDate")} /></Field>
        <Field label="نهاية الضمان"><Input type="date" value={f.warrantyEnd} onChange={set("warrantyEnd")} /></Field>
        <Field label="العدّاد" hint="لخطط الصيانة بالساعات أو الكيلومترات"><Select data-masset-meter-unit value={f.meterUnit} onChange={set("meterUnit")}><option value="">بلا عدّاد</option>{Object.entries(meta?.meterUnits || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {!a.id && f.meterUnit && <Field label="القراءة الحالية"><NumInput data-masset-meter value={f.meter} onChange={set("meter")} /></Field>}
        <Field label="الأصل الثابت المرتبط" hint="لرسملة التحسينات على تكلفته"><Select value={f.fixedAssetId} onChange={set("fixedAssetId")}><option value="">—</option>{(fas.data || []).filter((x) => x.status !== "DISPOSED").map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</Select></Field>
        {(wcs.data || []).length > 0 && <Field label="مركز العمل (التصنيع)" hint="توقفه يُحتسب في OEE"><Select value={f.workCenterId} onChange={set("workCenterId")}><option value="">—</option>{(wcs.data || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>}
        <Field label="مركز التكلفة"><Select value={f.costCenterId} onChange={set("costCenterId")}><option value="">— عام —</option>{(ccs.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="ملاحظات" span3><Input value={f.notes} onChange={set("notes")} /></Field>
      </div>
    </Modal>
  );
}
export function MaintAssetPage() {
  const { id } = useParams();
  const { can } = useCompanyContext();
  const nav = useNavigate();
  const { data: a, reload } = useFetch<any>(`/maintenance/assets/${id}`, [id]);
  const [meter, setMeter] = useState(false);
  const [plan, setPlan] = useState<any>(null);
  const [wo, setWo] = useState<any>(null);
  const [open, setOpen] = useState<string | null>(null);
  if (!a) return <Loading />;
  const W = can("maint.write"), R = a.reliability;
  return (
    <div className="grid" data-masset-page>
      <div className="card"><div className="card-h"><h3>{a.name} <span className="small muted">{a.code}</span> <span className={`badge ${AS_TONE[a.status]}`} data-masset-status>{AS_AR[a.status]}</span></h3>
        <div className="row"><button className="btn sm" onClick={() => nav(a.vehicleId ? `/fleet/vehicles/${a.vehicleId}` : "/maintenance/assets")}>← {a.vehicleId ? "صفحة المركبة" : "السجل"}</button><button className="btn sm primary" data-masset-wo onClick={() => setWo({ assetId: a.id })}>＋ بلاغ / أمر عمل</button>{W && <>{a.meterUnit && <button className="btn sm" data-masset-read onClick={() => setMeter(true)}>قراءة العدّاد</button>}<button className="btn sm" data-masset-plan onClick={() => setPlan({ assetId: a.id })}>＋ خطة صيانة</button></>}</div></div>
        <div className="card-b"><div className="facts">
          <Fact label="النوع">{a.kindAr}</Fact><Fact label="الموقع">{a.location}</Fact><Fact label="الأهمية">{a.criticality}</Fact>{a.meterUnit && <Fact label="العدّاد">{nn(a.meter, 0)} {a.meterUnitAr}</Fact>}
          <Fact label="الصانع والموديل">{[a.manufacturer, a.model].filter(Boolean).join(" ") || "—"}</Fact><Fact label="الرقم التسلسلي">{a.serialNo}</Fact><Fact label="الضمان">{a.warrantyEnd ? <span className={a.underWarranty ? "pos-val" : ""}>{a.warrantyEnd}{a.underWarranty ? " (سارٍ)" : " (انتهى)"}</span> : "—"}</Fact>
          {a.fixedAssetId && <Fact label="الأصل الثابت"><Link to={`/fixed-assets/${a.fixedAssetId}`}>{a.fixedAssetCode}</Link></Fact>}{a.workCenterName && <Fact label="مركز العمل">{a.workCenterName}</Fact>}{a.parentName && <Fact label="جزء من">{a.parentName}</Fact>}<Fact label="مركز التكلفة">{a.costCenterName}</Fact>
        </div></div></div>
      <div className="fc-kpis" data-masset-kpis>
        <div className={"fc-kpi" + (R.failures ? " high" : " good")}><span>أعطال آخر 12 شهراً</span><b className="num">{R.failures}</b><small>توقف {nn(R.downtimeHours, 1)} ساعة</small></div>
        <div className="fc-kpi"><span>الإتاحة</span><b className="num">{nn(R.availabilityPct, 1)}%</b><small>MTBF {R.mtbfHours === null ? "—" : `${nn(R.mtbfHours, 0)} س`}</small></div>
        <div className="fc-kpi"><span>متوسط زمن الإصلاح</span><b className="num">{R.mttrHours === null ? "—" : nn(R.mttrHours, 1)} <small>ساعة</small></b><small>{a.totals.orders} أمراً إجمالاً</small></div>
        <div className="fc-kpi"><span>تكلفة الصيانة حتى الآن</span><b className="num">{money(a.totals.cost)}</b><small>قطع {money(a.totals.parts)} · خارجية {money(a.totals.external)}</small></div>
      </div>
      <div className="card"><div className="card-h"><h3>خطط الصيانة</h3></div>{!a.plans.length ? <Empty text="لا خطط — أضف صيانة وقائية أو دورية" /> : <PlansTable rows={a.plans} canWrite={W} onEdit={setPlan} hideAsset />}</div>
      <div className="card"><div className="card-h"><h3>أوامر العمل</h3></div>{!a.orders.length ? <Empty text="لا أوامر" /> : <OrdersTable rows={a.orders} onOpen={setOpen} hideAsset />}</div>
      {a.children.length > 0 && <div className="card"><div className="card-h"><h3>أجزاؤه</h3></div><div className="card-b pill-row">{a.children.map((c: any) => <Link key={c.id} className="btn sm" to={`/maintenance/assets/${c.id}`}>{c.name}</Link>)}</div></div>}
      {a.meters.length > 0 && <div className="card"><div className="card-h"><h3>قراءات العدّاد</h3></div><table className="tbl compact"><thead><tr><th>التاريخ</th><th className="n">القراءة</th><th>المصدر</th></tr></thead><tbody>{a.meters.map((m: any, i: number) => <tr key={i}><td>{m.date}</td><td className="n">{nn(m.reading, 1)}</td><td className="small">{m.source}</td></tr>)}</tbody></table></div>}
      {meter && <MeterModal a={a} onClose={(s) => { setMeter(false); if (s) reload(); }} />}
      {plan && <PlanModal p={plan} assets={[a]} onClose={(s) => { setPlan(null); if (s) reload(); }} />}
      {wo && <NewOrderModal preset={wo} assets={[a]} onClose={(s) => { setWo(null); if (s) reload(); }} />}
      {open && <OrderPanel id={open} onClose={() => { setOpen(null); reload(); }} />}
    </div>
  );
}
function MeterModal({ a, onClose }: { a: any; onClose: (s?: boolean) => void }) {
  const [v, setV] = useState("");
  const { run, busy } = useAction();
  return <Modal narrow title={`قراءة العدّاد — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-meter-save disabled={busy || v === ""} onClick={() => run(async () => { await api(`/maintenance/assets/${a.id}/meter`, { body: { reading: Number(v) } }); onClose(true); }, "سُجّلت القراءة")}>حفظ</button></>}>
    <Field label={`القراءة الحالية (${a.meterUnitAr})`} hint={`آخر قراءة ${nn(a.meter, 1)}`}><NumInput data-meter-value autoFocus value={v} onChange={(e: any) => setV(e.target.value)} /></Field></Modal>;
}

// ═══════════════════════════ plans ═══════════════════════════
function PlansTable({ rows, canWrite, onEdit, hideAsset }: { rows: any[]; canWrite: boolean; onEdit: (p: any) => void; hideAsset?: boolean }) {
  return <div className="table-wrap"><table className="tbl compact" data-plans-table><thead><tr><th>الخطة</th>{!hideAsset && <th>الأصل</th>}<th>النوع</th><th>التكرار</th><th>آخر تنفيذ</th><th>الموعد القادم</th><th>الحالة</th><th /></tr></thead>
    <tbody>{rows.map((p) => <tr key={p.id} data-plan={p.title} className={p.isActive ? "" : "muted"}><td><b>{p.title}</b>{p.checklist.length > 0 && <div className="small muted">{p.checklist.length} بند فحص</div>}</td>{!hideAsset && <td className="small"><Link to={`/maintenance/assets/${p.assetId}`}>{p.assetName}</Link></td>}<td className="small">{p.kindAr}</td>
      <td className="small">{p.basis === "TIME" ? `كل ${p.everyDays} يوماً` : `كل ${nn(p.everyMeter, 0)} ${p.meterUnit === "KM" ? "كم" : p.meterUnit === "HOURS" ? "ساعة" : "دورة"}`}</td><td className="small">{p.lastDoneDate || "—"}{p.lastDoneMeter !== null && <div className="muted">عند {nn(p.lastDoneMeter, 0)}</div>}</td>
      <td className="small">{p.basis === "TIME" ? p.nextDueDate : `عند ${nn(p.nextDueMeter, 0)} (الآن ${nn(p.meter, 0)})`}</td>
      <td>{!p.isActive ? <span className="badge gray">موقوفة</span> : <span className={`badge ${PL_ST[p.state][0]}`} data-plan-state>{PL_ST[p.state][1]}</span>}{p.openOrderNumber && <div className="small"><Link to={`/maintenance/orders?open=${p.openOrderId}`}>{p.openOrderNumber}</Link></div>}</td>
      <td>{canWrite && <button className="btn sm ghost" onClick={() => onEdit(p)}>تعديل</button>}</td></tr>)}</tbody></table></div>;
}
export function MaintPlansPage() {
  const { can } = useCompanyContext();
  const { data, reload } = useFetch<any[]>("/maintenance/plans");
  const assets = useFetch<any[]>("/maintenance/assets");
  const [edit, setEdit] = useState<any>(null);
  const [st, setSt] = useState("");
  const { run, busy } = useAction();
  const W = can("maint.write");
  const rows = (data || []).filter((p) => !st || (st === "DUE" ? p.isActive && (p.state === "DUE" || p.state === "OVERDUE") : p.state === st));
  const due = (data || []).filter((p) => p.isActive && !p.openOrderId && (p.state === "DUE" || p.state === "OVERDUE")).length;
  return (
    <div className="card" data-maint-plans>
      <div className="card-h"><h3>الصيانة الوقائية والدورية</h3><div className="row">{W && <><button className="btn sm" data-plans-generate disabled={busy || !due} title="يفتح أمر عمل لكل خطة حان موعدها وليس لها أمر مفتوح" onClick={() => run(async () => { const r = await api("/maintenance/plans/generate", { body: {} }); reload(); return r; }, "فُتحت أوامر الخطط المستحقة")}>توليد الأوامر المستحقة{due ? ` (${due})` : ""}</button><button className="btn sm primary" data-plan-new onClick={() => setEdit({})}>＋ خطة</button></>}</div></div>
      <div className="card-b"><div className="toolbar"><Select value={st} onChange={(e: any) => setSt(e.target.value)}><option value="">كل الخطط</option><option value="DUE">المستحقة والمتأخرة</option><option value="OK">في موعدها</option></Select><span className="small muted">الأوامر تُفتح تلقائياً كل ساعة للخطط التي يحين موعدها (قبله بمهلة التنبيه)</span></div>
        {!data ? <Loading /> : !rows.length ? <Empty text="لا خطط — أضف خطة بالأيام أو بقراءة العدّاد لكل معدة" /> : <PlansTable rows={rows} canWrite={W} onEdit={setEdit} />}</div>
      {edit && <PlanModal p={edit} assets={assets.data || []} onClose={(s) => { setEdit(null); if (s) reload(); }} />}
    </div>
  );
}
function PlanModal({ p, assets, onClose }: { p: any; assets: any[]; onClose: (s?: boolean) => void }) {
  const meta = useMaintMeta();
  const [f, setF] = useState<any>({ assetId: p.assetId || assets[0]?.id || "", title: p.title || "", kind: p.kind || "PREVENTIVE", basis: p.basis || "TIME", everyDays: p.everyDays ?? 90, everyMeter: p.everyMeter ?? "", leadDays: p.leadDays ?? 7, leadMeter: p.leadMeter ?? 0, lastDoneDate: p.lastDoneDate || "", lastDoneMeter: p.lastDoneMeter ?? "", checklist: (p.checklist || []).map((x: any) => x.text).join("\n"), estMinutes: p.estMinutes ?? "", estCost: p.estCost ?? "", assignedTo: p.assignedTo || "", isActive: p.isActive !== false });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const asset = assets.find((a) => a.id === f.assetId);
  return (
    <Modal wide title={p.id ? `خطة: ${p.title}` : "خطة صيانة جديدة"} onClose={() => onClose()} footer={<>{p.id && <button className="btn danger" disabled={busy} onClick={() => confirmDlg("حذف الخطة؟") && run(async () => { await api(`/maintenance/plans/${p.id}`, { method: "DELETE" }); onClose(true); }, "حُذفت")}>حذف</button>}<div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-plan-save disabled={busy || !f.title || !f.assetId} onClick={() => run(async () => { await api(p.id ? `/maintenance/plans/${p.id}` : "/maintenance/plans", { method: p.id ? "PUT" : "POST", body: { ...f, nextDueDate: undefined } }); onClose(true); }, "حُفظت الخطة")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="الأصل"><Select data-plan-asset value={f.assetId} disabled={!!p.id} onChange={set("assetId")}>{assets.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</Select></Field>
        <Field label="عنوان الخطة" span2><Input data-plan-title autoFocus value={f.title} onChange={set("title")} placeholder="مثال: تنظيف فلاتر المكيف" /></Field>
        <Field label="النوع"><Select value={f.kind} onChange={set("kind")}>{Object.entries(meta?.planKinds || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="التكرار حسب"><div className="chip-toggle"><button type="button" data-plan-time className={f.basis === "TIME" ? "on" : ""} onClick={() => setF({ ...f, basis: "TIME" })}>المدة</button><button type="button" data-plan-meter className={f.basis === "METER" ? "on" : ""} disabled={!asset?.meterUnit} title={asset?.meterUnit ? "" : "هذا الأصل بلا عدّاد"} onClick={() => setF({ ...f, basis: "METER" })}>العدّاد</button></div></Field>
        {f.basis === "TIME" ? <>
          <Field label="كل (يوم)"><NumInput data-plan-every value={f.everyDays} onChange={set("everyDays")} /></Field>
          <Field label="تاريخ آخر تنفيذ" hint="القادم = آخر تنفيذ + التكرار"><Input type="date" data-plan-last value={f.lastDoneDate} max={today()} onChange={set("lastDoneDate")} /></Field>
          <Field label="يُفتح الأمر قبل الموعد بـ (يوم)"><NumInput value={f.leadDays} onChange={set("leadDays")} /></Field>
        </> : <>
          <Field label={`كل (${asset?.meterUnitAr || "وحدة"})`}><NumInput data-plan-every-meter value={f.everyMeter} onChange={set("everyMeter")} /></Field>
          <Field label="القراءة عند آخر تنفيذ" hint={`العدّاد الآن ${nn(asset?.meter, 0)}`}><NumInput data-plan-last-meter value={f.lastDoneMeter} onChange={set("lastDoneMeter")} /></Field>
          <Field label="يُفتح الأمر قبل الموعد بـ"><NumInput data-plan-lead-meter value={f.leadMeter} onChange={set("leadMeter")} /></Field>
        </>}
        <Field label="المسؤول"><Input value={f.assignedTo} onChange={set("assignedTo")} /></Field>
        <Field label="الزمن المتوقع (دقيقة)"><NumInput value={f.estMinutes} onChange={set("estMinutes")} /></Field>
        <Field label="التكلفة المتوقعة"><NumInput value={f.estCost} onChange={set("estCost")} /></Field>
        <Field label="بنود الفحص (بند في كل سطر)" span3><textarea className="input" data-plan-checklist rows={4} value={f.checklist} onChange={set("checklist")} placeholder={"فحص مستوى الزيت\nتنظيف الفلتر\nشد السيور"} /></Field>
        {p.id && <Field label=" "><label className="check"><input type="checkbox" checked={f.isActive} onChange={set("isActive")} /> مفعّلة</label></Field>}
      </div>
    </Modal>
  );
}

// ═══════════════════════════ work orders ═══════════════════════════
function OrdersTable({ rows, onOpen, hideAsset }: { rows: any[]; onOpen: (id: string) => void; hideAsset?: boolean }) {
  return <div className="table-wrap"><table className="tbl" data-orders-table><thead><tr><th>الأمر</th>{!hideAsset && <th>الأصل</th>}<th>النوع</th><th>الأولوية</th><th>الحالة</th><th>البلاغ</th><th>المسؤول</th><th className="n">التكلفة</th><th /></tr></thead>
    <tbody>{rows.map((o) => <tr key={o.id} data-order={o.number} className={`prio-${o.priority}`}><td><b>{o.number}</b><div className="small">{o.title}</div></td>{!hideAsset && <td className="small"><Link to={`/maintenance/assets/${o.assetId}`}>{o.assetName}</Link></td>}<td className="small">{o.typeAr}{o.stopped && <div className="neg-val">أوقف الأصل</div>}</td>
      <td><span className={`badge ${PR_TONE[o.priority]}`}>{o.priorityAr}</span></td><td><span className={`badge ${ST_TONE[o.status]}`} data-order-status>{o.statusAr}</span>{o.late && <span className="badge red" style={{ marginInlineStart: 4 }}>متأخر</span>}</td>
      <td className="small">{dt(o.reportedAt)}<div className="muted">{o.reportedBy}</div></td><td className="small">{o.assignedTo || "—"}</td><td className="n">{money(o.totalCost, true)}</td><td><button className="btn sm" data-order-open onClick={() => onOpen(o.id)}>فتح</button></td></tr>)}</tbody></table></div>;
}
export function MaintOrdersPage() {
  const [sp, setSp] = useSearchParams();
  const meta = useMaintMeta();
  const [f, setF] = useState<any>({ status: sp.get("status") || "OPEN_ALL", type: "" });
  const [text, setText] = useState("");
  const { data, reload } = useFetch<any[]>(`/maintenance/orders${q(f)}`, [f.status, f.type]);
  const assets = useFetch<any[]>("/maintenance/assets");
  const [create, setCreate] = useState(sp.get("new") === "1");
  const [open, setOpen] = useState<string | null>(sp.get("open"));
  useEffect(() => { if (sp.get("new") === "1") setCreate(true); if (sp.get("open")) setOpen(sp.get("open")); }, [sp]);
  const clear = () => { if (sp.get("new") || sp.get("open")) { sp.delete("new"); sp.delete("open"); setSp(sp, { replace: true }); } };
  const rows = (data || []).filter((o) => !text || `${o.number} ${o.title} ${o.assetName} ${o.assignedTo || ""}`.includes(text));
  return (
    <div className="card" data-maint-orders>
      <div className="card-h"><h3>أوامر العمل والأعطال</h3><button className="btn sm primary" data-order-new onClick={() => setCreate(true)}>＋ بلاغ عطل / أمر عمل</button></div>
      <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث بالرقم أو العنوان أو الأصل" />
        <Select data-orders-status value={f.status} onChange={(e: any) => setF({ ...f, status: e.target.value })}><option value="OPEN_ALL">المفتوحة</option><option value="">الكل</option>{Object.entries(meta?.statuses || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select value={f.type} onChange={(e: any) => setF({ ...f, type: e.target.value })}><option value="">كل الأنواع</option><option value="BREAKDOWN">الأعطال</option><option value="PLANNED">المخططة</option>{Object.entries(meta?.types || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select><div className="grow" />
        {data && <ExportBtn name="أوامر الصيانة" rows={() => rows.map((o) => ({ الرقم: o.number, العنوان: o.title, الأصل: o.assetName, النوع: o.typeAr, الأولوية: o.priorityAr, الحالة: o.statusAr, البلاغ: dt(o.reportedAt), الإنجاز: o.finishedAt ? dt(o.finishedAt) : "", "التوقف (دقيقة)": o.downtimeMinutes, "قطع غيار": o.partsCost, عمالة: o.laborCost, خارجية: o.externalCost, الإجمالي: o.totalCost, "سبب العطل": o.failureCodeAr }))} />}</div>
        {!data ? <Loading /> : !rows.length ? <Empty text="لا أوامر" /> : <OrdersTable rows={rows} onOpen={setOpen} />}</div>
      {create && <NewOrderModal preset={{}} assets={(assets.data || []).filter((a) => a.status !== "RETIRED")} onClose={(s, id) => { setCreate(false); clear(); if (s) { reload(); if (id) setOpen(id); } }} />}
      {open && <OrderPanel id={open} onClose={() => { setOpen(null); clear(); reload(); }} />}
    </div>
  );
}
export function NewOrderModal({ preset, assets, onClose }: { preset: any; assets: any[]; onClose: (s?: boolean, id?: string) => void }) {
  const meta = useMaintMeta();
  const [f, setF] = useState<any>({ assetId: preset.assetId || assets[0]?.id || "", type: "CORRECTIVE", priority: "NORMAL", title: "", description: "", stopped: false, failureAt: local(), dueDate: "", assignedTo: "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  useEffect(() => { if (!f.assetId && assets[0]) setF((x: any) => ({ ...x, assetId: assets[0].id })); }, [assets.length]);
  const breakdown = f.type === "CORRECTIVE" || f.type === "EMERGENCY";
  return (
    <Modal title="بلاغ عطل / أمر عمل" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-order-save disabled={busy || !f.title || !f.assetId} onClick={() => run(async () => { const o = await api("/maintenance/orders", { body: { ...f, failureAt: f.stopped ? new Date(f.failureAt).toISOString() : null, dueDate: f.dueDate || null } }); onClose(true, o.id); }, "سُجّل")}>تسجيل</button></>}>
      {!assets.length ? <div className="alert warn">أضف أولاً المعدة أو المبنى في <Link to="/maintenance/assets">سجل الصيانة</Link>.</div> : <div className="form-grid">
        <Field label="الأصل" span2><Select data-order-asset value={f.assetId} onChange={set("assetId")}>{assets.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</Select></Field>
        <Field label="النوع"><Select data-order-type value={f.type} onChange={(e: any) => setF({ ...f, type: e.target.value, priority: e.target.value === "EMERGENCY" ? "URGENT" : f.priority })}>{Object.entries(meta?.types || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="الأولوية"><Select data-order-priority value={f.priority} onChange={set("priority")}>{Object.entries(meta?.priorities || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="العطل أو العمل المطلوب" span2><Input data-order-title autoFocus value={f.title} onChange={set("title")} placeholder="مثال: المكيف لا يبرّد" /></Field>
        <Field label="الوصف" span3><textarea className="input" rows={2} value={f.description} onChange={set("description")} /></Field>
        {breakdown && <Field label=" " span2><label className="check"><input type="checkbox" data-order-stopped checked={f.stopped} onChange={set("stopped")} /> العطل أوقف الأصل عن العمل (يُحتسب زمن التوقف)</label></Field>}
        {breakdown && f.stopped && <Field label="وقت التوقف"><Input type="datetime-local" value={f.failureAt} max={local()} onChange={set("failureAt")} /></Field>}
        <Field label="مطلوب قبل"><Input type="date" value={f.dueDate} onChange={set("dueDate")} /></Field>
        <Field label="المسؤول"><Input value={f.assignedTo} onChange={set("assignedTo")} /></Field>
      </div>}
    </Modal>
  );
}

/** A work order with everything done on it. */
export function OrderPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useCompanyContext();
  const meta = useMaintMeta();
  const { data: o, reload } = useFetch<any>(`/maintenance/orders/${id}`, [id]);
  const whs = useFetch<any[]>("/warehouses");
  const [sub, setSub] = useState<string | null>(null);
  const { run, busy } = useAction();
  if (!o) return <Modal wide title="أمر العمل" onClose={onClose}><Loading /></Modal>;
  const W = can("maint.write"), live = ["OPEN", "IN_PROGRESS", "ON_HOLD"].includes(o.status);
  const act = (action: string, body: any = {}, msg = "تم") => run(async () => { await api(`/maintenance/orders/${id}/${action}`, { body }); reload(); }, msg);
  const tick = (i: number) => { const list = o.checklist.map((x: any, k: number) => (k === i ? { ...x, done: !x.done } : x)); run(async () => { await api(`/maintenance/orders/${id}`, { method: "PUT", body: { checklist: list } }); reload(); }); };
  const done = (s?: boolean) => { setSub(null); if (s) reload(); };
  const breakdown = o.type === "CORRECTIVE" || o.type === "EMERGENCY";
  return (
    <Modal wide title={<>{o.number} — {o.title} <span className={`badge ${ST_TONE[o.status]}`} data-panel-status>{o.statusAr}</span></>} onClose={onClose} footer={<><div className="steps">
      {W && o.status === "REQUESTED" && <button className="btn primary" data-order-approve disabled={busy} onClick={() => act("approve", {}, "اعتُمد البلاغ")}>اعتماد البلاغ</button>}
      {W && ["OPEN", "ON_HOLD"].includes(o.status) && <button className="btn" data-order-start disabled={busy} onClick={() => act("start", {}, "بدأ التنفيذ")}>بدء التنفيذ</button>}
      {W && o.status === "IN_PROGRESS" && <button className="btn" disabled={busy} onClick={() => { const reason = window.prompt("سبب التعليق (انتظار قطعة، مقاول…)"); if (reason !== null) act("hold", { reason }, "عُلّق"); }}>تعليق</button>}
      {W && live && <button className="btn primary" data-order-complete disabled={busy} onClick={() => setSub("complete")}>إنجاز وإقفال</button>}
      {W && (live || o.status === "REQUESTED") && <button className="btn ghost" data-order-cancel disabled={busy} onClick={() => confirmDlg("إلغاء الأمر؟") && act("cancel", {}, "أُلغي")}>إلغاء الأمر</button>}
      {W && o.status === "DONE" && <button className="btn ghost" disabled={busy} onClick={() => confirmDlg("إعادة فتح الأمر؟") && act("reopen", {}, "أُعيد فتحه")}>إعادة فتح</button>}
    </div><div className="grow" /><PrintBtn pdfName={`أمر-صيانة-${o.number}`} /><button className="btn" onClick={onClose}>إغلاق</button></>}>
      <div className="facts" data-order-facts>
        <Fact label="الأصل"><Link to={`/maintenance/assets/${o.assetId}`} onClick={onClose}>{o.assetName}</Link></Fact><Fact label="النوع">{o.typeAr}</Fact><Fact label="الأولوية"><span className={`badge ${PR_TONE[o.priority]}`}>{o.priorityAr}</span></Fact><Fact label="المسؤول">{o.assignedTo}</Fact>
        <Fact label="البلاغ">{dt(o.reportedAt)} — {o.reportedBy}</Fact>{o.dueDate && <Fact label="مطلوب قبل"><span className={o.late ? "neg-val" : ""}>{o.dueDate}</span></Fact>}{o.startedAt && <Fact label="بدء التنفيذ">{dt(o.startedAt)}</Fact>}{o.finishedAt && <Fact label="الإنجاز">{dt(o.finishedAt)}</Fact>}
        {o.stopped && <Fact label="توقف الأصل">{o.status === "DONE" ? hrs(o.downtimeMinutes) : `منذ ${dt(o.failureAt)}`}</Fact>}{o.planTitle && <Fact label="من خطة">{o.planTitle}</Fact>}{o.failureCodeAr && <Fact label="سبب العطل">{o.failureCodeAr}</Fact>}{o.meterAt !== null && <Fact label="قراءة العدّاد">{nn(o.meterAt, 0)}</Fact>}
        <Fact label="التكلفة" wide><b data-order-total>{money(o.totalCost)}</b> <span className="small muted">قطع {money(o.partsCost)} · عمالة {money(o.laborCost)} · خارجية {money(o.externalCost)}{o.capitalised ? ` (منها ${money(o.capitalised)} رُسملت)` : ""}</span></Fact>
      </div>
      {o.description && <p className="small" style={{ marginTop: 8 }}>{o.description}</p>}
      {o.resolution && <div className="alert ok" style={{ marginTop: 8 }}><b>ما تم:</b> {o.resolution}{o.rootCause && <div className="small">السبب الجذري: {o.rootCause}</div>}</div>}
      {o.checklist.length > 0 && <div className="card" style={{ marginTop: 10 }}><div className="card-h"><h3>بنود الفحص ({o.checklist.filter((x: any) => x.done).length}/{o.checklist.length})</h3></div><div className="card-b"><ul className="checklist" data-order-checklist>{o.checklist.map((x: any, i: number) => <li key={i}><label><input type="checkbox" checked={!!x.done} disabled={!W || !live || busy} onChange={() => tick(i)} /> <span>{x.text}</span></label></li>)}</ul></div></div>}
      <div className="card" style={{ marginTop: 10 }}><div className="card-h"><h3>قطع الغيار</h3>{W && live && can("inventory.write") && <button className="btn sm" data-order-parts onClick={() => setSub("parts")}>＋ صرف قطع من المخزن</button>}</div>
        {!o.parts.length ? <Empty text="لم تُصرف قطع" /> : <table className="tbl compact" data-parts-table><thead><tr><th>القطعة</th><th>المستودع</th><th className="n">الكمية</th><th className="n">التكلفة</th><th /></tr></thead><tbody>{o.parts.map((p: any) => <tr key={p.id}><td>{p.name} <span className="small muted">{p.sku}</span></td><td className="small">{p.warehouse}</td><td className="n">{nn(p.qty, 3)} {p.unit}</td><td className="n"><Money v={p.value} /></td>
          <td>{W && live && can("inventory.write") && <button className="btn sm ghost" data-part-return disabled={busy} onClick={() => { const v = window.prompt(`كمية الإرجاع للمخزن (حتى ${p.qty})`, String(p.qty)); if (v !== null && Number(v) > 0) run(async () => { await api(`/maintenance/orders/${id}/parts/${p.id}/return`, { body: { qty: Number(v) } }); reload(); }, "أُرجعت للمخزن"); }}>إرجاع</button>}</td></tr>)}</tbody></table>}</div>
      <div className="grid c2" style={{ marginTop: 10 }}>
        <div className="card"><div className="card-h"><h3>عمالة المنشأة</h3>{W && live && <button className="btn sm" data-order-labor onClick={() => setSub("labor")}>＋ ساعات</button>}</div>
          {!o.labor.length ? <Empty text="—" /> : <table className="tbl compact" data-labor-table><thead><tr><th>الفني</th><th className="n">ساعات</th><th className="n">التكلفة</th><th /></tr></thead><tbody>{o.labor.map((l: any) => <tr key={l.id}><td>{l.name}</td><td className="n">{nn(l.hours)}</td><td className="n"><Money v={l.total} /></td><td>{W && live && <button className="btn sm ghost" aria-label="حذف" disabled={busy} onClick={() => run(async () => { await api(`/maintenance/orders/${id}/labor`, { body: { remove: l.id } }); reload(); })}>🗑</button>}</td></tr>)}</tbody></table>}
          <p className="small muted" style={{ padding: "0 12px 8px" }}>للمعلومية في تكلفة الأمر — أجور الفنيين مقيّدة في الرواتب.</p></div>
        <div className="card"><div className="card-h"><h3>خدمات خارجية</h3>{W && live && can("expenses.write") && <button className="btn sm" data-order-external onClick={() => setSub("external")}>＋ فاتورة ورشة / مقاول</button>}</div>
          {!o.external.length ? <Empty text="—" /> : <table className="tbl compact" data-external-table><thead><tr><th>الجهة</th><th className="n">المبلغ</th><th>المصروف</th><th /></tr></thead><tbody>{o.external.map((x: any) => <tr key={x.id}><td>{x.payee || "—"}<div className="small muted">{x.description}</div></td><td className="n"><Money v={x.amount} /></td><td className="small">{x.capitalized ? <span className="badge blue">رُسمل على الأصل</span> : x.number}</td>
            <td>{W && live && !x.capitalized && can("expenses.write") && <button className="btn sm ghost" disabled={busy} onClick={() => confirmDlg("إلغاء المصروف؟") && run(async () => { await api(`/maintenance/orders/${id}/external/${x.id}`, { method: "DELETE" }); reload(); }, "أُلغي المصروف")}>إلغاء</button>}</td></tr>)}</tbody></table>}</div>
      </div>
      {sub === "parts" && <PartsModal id={id} whs={whs.data || []} onClose={done} />}
      {sub === "labor" && <LaborModal id={id} who={o.assignedTo} onClose={done} />}
      {sub === "external" && <ExternalModal id={id} o={o} onClose={done} />}
      {sub === "complete" && <CompleteModal o={o} codes={meta?.failureCodes || {}} breakdown={breakdown} onClose={done} />}
    </Modal>
  );
}
function PartsModal({ id, whs, onClose }: { id: string; whs: any[]; onClose: (s?: boolean) => void }) {
  const spare = whs.find((w) => w.kind === "SPARE") || whs.find((w) => w.isDefault) || whs[0];
  const [wh, setWh] = useState(spare?.id || "");
  const [lines, setLines] = useState<any[]>([{ product: null, qty: "1" }]);
  const { run, busy } = useAction();
  useEffect(() => { if (!wh && spare) setWh(spare.id); }, [whs.length]);
  const ok = wh && lines.some((l) => l.product && Number(l.qty) > 0);
  return (
    <Modal title="صرف قطع غيار للأمر" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-parts-save disabled={busy || !ok} onClick={() => run(async () => { await api(`/maintenance/orders/${id}/parts`, { body: { warehouseId: wh, lines: lines.filter((l) => l.product && Number(l.qty) > 0).map((l) => ({ productId: l.product.id, qty: Number(l.qty) })) } }); onClose(true); }, "صُرفت القطع")}>صرف</button></>}>
      <Field label="من مستودع"><Select data-parts-wh value={wh} onChange={(e: any) => setWh(e.target.value)}>{whs.filter((w) => w.isActive !== false).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>
      {lines.map((l, i) => <div className="row" key={i} style={{ gap: 8, marginTop: 8, alignItems: "flex-end" }}>
        <div className="grow"><Field label={i ? undefined : "القطعة"}><Picker value={l.product} onChange={(p: any) => setLines(lines.map((x, k) => (k === i ? { ...x, product: p } : x)))} fetcher={async (s: string) => (await productFetcher(s)).filter((p: any) => p.type === "STOCK")} label={(p: any) => `${p.sku} ${p.name}`} placeholder="ابحث بالاسم أو الرمز" /></Field></div>
        <div style={{ width: 110 }}><Field label={i ? undefined : "الكمية"}><NumInput data-parts-qty value={l.qty} onChange={(e: any) => setLines(lines.map((x, k) => (k === i ? { ...x, qty: e.target.value } : x)))} /></Field></div>
        {lines.length > 1 && <button className="btn sm ghost" aria-label="حذف السطر" onClick={() => setLines(lines.filter((_, k) => k !== i))}>🗑</button>}</div>)}
      <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => setLines([...lines, { product: null, qty: "1" }])}>＋ قطعة أخرى</button>
      <p className="small muted">القيد: من ح/ الصيانة والإصلاح إلى ح/ المخزون بمتوسط تكلفة القطع.</p>
    </Modal>
  );
}
function LaborModal({ id, who, onClose }: { id: string; who: string; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ name: who || "", hours: "", rate: "" });
  const { run, busy } = useAction();
  return <Modal narrow title="ساعات عمل فني" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-labor-save disabled={busy || !f.name || !(Number(f.hours) > 0)} onClick={() => run(async () => { await api(`/maintenance/orders/${id}/labor`, { body: { name: f.name, hours: Number(f.hours), rate: Number(f.rate || 0) } }); onClose(true); }, "أُضيفت")}>إضافة</button></>}>
    <Field label="الفني"><Input data-labor-name value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label="الساعات"><NumInput data-labor-hours value={f.hours} onChange={(e: any) => setF({ ...f, hours: e.target.value })} /></Field>
    <Field label="تكلفة الساعة" hint="للمعلومية؛ لا قيد"><NumInput data-labor-rate value={f.rate} onChange={(e: any) => setF({ ...f, rate: e.target.value })} /></Field></Modal>;
}
function ExternalModal({ id, o, onClose }: { id: string; o: any; onClose: (s?: boolean) => void }) {
  const { can } = useCompanyContext();
  const asset = useFetch<any>(`/maintenance/assets/${o.assetId}`).data;
  const [f, setF] = useState<any>({ payee: "", description: "", amount: "", taxCode: "S", amountIncludesVat: false, payAccountId: "", supplierVat: "", supplierRef: "", capitalize: false, extendMonths: "", vatAmount: "" });
  const [partner, setPartner] = useState<any>(null);
  const [credit, setCredit] = useState(false);
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const canCap = !!asset?.fixedAssetId && can("assets.write");
  useEffect(() => { if (f.capitalize && f.amount) setF((x: any) => ({ ...x, vatAmount: ((Number(x.amount) * CFG.vatRate) / 100).toFixed(2) })); }, [f.amount, f.capitalize]);
  return (
    <Modal title="خدمة خارجية (ورشة / مقاول)" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-external-save disabled={busy || !(Number(f.amount) > 0) || (credit ? !partner : !f.payAccountId)} onClick={() => run(async () => { await api(`/maintenance/orders/${id}/external`, { body: { ...f, amount: Number(f.amount), vatAmount: Number(f.vatAmount || 0), extendMonths: Number(f.extendMonths || 0), payAccountId: credit ? null : f.payAccountId, partnerId: credit ? partner?.id : null, payee: f.payee || partner?.name || "" } }); onClose(true); }, f.capitalize ? "رُسملت على تكلفة الأصل" : "سُجّل المصروف")}>تسجيل</button></>}>
      <div className="form-grid">
        <Field label="السداد"><div className="chip-toggle"><button type="button" className={!credit ? "on" : ""} onClick={() => setCredit(false)}>نقدي / بنك</button><button type="button" className={credit ? "on" : ""} onClick={() => setCredit(true)}>آجل لمورد</button></div></Field>
        {credit ? <Field label="المورد"><Picker value={partner} onChange={setPartner} fetcher={partnerFetcher("SUPPLIER")} label={(p: any) => p.name} /></Field> : <><Field label="الجهة"><Input data-external-payee value={f.payee} onChange={set("payee")} /></Field><Field label="الدفع من"><PayAccount data-external-pay value={f.payAccountId} onChange={(v) => setF({ ...f, payAccountId: v })} /></Field></>}
        <Field label="البيان" span2><Input value={f.description} onChange={set("description")} placeholder={o.title} /></Field>
        <Field label={f.capitalize ? "المبلغ (بدون ضريبة)" : "المبلغ"}><NumInput data-external-amount value={f.amount} onChange={set("amount")} /></Field>
        {f.capitalize ? <><Field label="الضريبة"><NumInput value={f.vatAmount} onChange={set("vatAmount")} /></Field><Field label="تمدّ عمر الأصل (شهر)"><NumInput value={f.extendMonths} onChange={set("extendMonths")} /></Field></> : <>
          <Field label="الضريبة"><Select value={f.taxCode} onChange={set("taxCode")}><option value="S">خاضع {CFG.vatRate}%</option><option value="Z">صفرية</option><option value="E">معفى</option><option value="O">خارج النطاق</option></Select></Field>
          <Field label=" "><label className="check"><input type="checkbox" checked={f.amountIncludesVat} onChange={set("amountIncludesVat")} /> المبلغ شامل الضريبة</label></Field>
          <Field label="الرقم الضريبي للمورد"><Input value={f.supplierVat} onChange={set("supplierVat")} /></Field><Field label="رقم فاتورة المورد"><Input value={f.supplierRef} onChange={set("supplierRef")} /></Field></>}
        {canCap && <Field label=" " span3><label className="check"><input type="checkbox" data-external-capitalize checked={f.capitalize} onChange={set("capitalize")} /> تحسين يزيد قيمة الأصل أو عمره: يُضاف إلى تكلفة الأصل الثابت {asset.fixedAssetCode} بدل تسجيله مصروفاً</label></Field>}
      </div>
      <p className="small muted">{f.capitalize ? "القيد: من ح/ الأصل الثابت (وضريبة المدخلات) إلى الصندوق/البنك أو المورد، ويُهلك الباقي على العمر الباقي." : "يُسجَّل مصروفاً على ح/ الصيانة والإصلاح ويظهر في شاشة المصروفات."}</p>
    </Modal>
  );
}
function CompleteModal({ o, codes, breakdown, onClose }: { o: any; codes: Record<string, string>; breakdown: boolean; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ finishedAt: local(), resolution: "", rootCause: "", failureCode: o.failureCode || "", downtimeMinutes: "", meterAt: "" });
  const [timed, setTimed] = useState(false); // left as it was, the order closes at this very moment
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const pending = o.checklist.filter((x: any) => !x.done).length;
  return (
    <Modal title={`إنجاز ${o.number}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-complete-save disabled={busy || !f.resolution || (breakdown && !f.failureCode)} onClick={() => run(async () => { await api(`/maintenance/orders/${o.id}/complete`, { body: { ...f, finishedAt: timed ? new Date(f.finishedAt).toISOString() : undefined, downtimeMinutes: f.downtimeMinutes === "" ? undefined : Number(f.downtimeMinutes), meterAt: f.meterAt === "" ? undefined : Number(f.meterAt) } }); onClose(true); }, "أُنجز الأمر")}>إنجاز وإقفال</button></>}>
      {pending > 0 && <div className="alert warn">{pending} بند فحص لم يُؤشَّر عليه.</div>}
      <div className="form-grid">
        <Field label="وقت الإنجاز"><Input type="datetime-local" value={f.finishedAt} max={local()} onChange={(e) => { setTimed(true); setF({ ...f, finishedAt: e.target.value }); }} /></Field>
        {breakdown && <Field label="سبب العطل"><Select data-complete-cause value={f.failureCode} onChange={set("failureCode")}><option value="">— اختر —</option>{Object.entries(codes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
        {o.stopped && <Field label="زمن التوقف (دقيقة)" hint="يُحسب من وقت العطل إن تُرك فارغاً"><NumInput value={f.downtimeMinutes} onChange={set("downtimeMinutes")} /></Field>}
        {o.meterUnit && <Field label="قراءة العدّاد عند الإنجاز"><NumInput data-complete-meter value={f.meterAt} onChange={set("meterAt")} /></Field>}
        <Field label="ما تم عمله" span3><textarea className="input" data-complete-resolution rows={3} value={f.resolution} onChange={set("resolution")} /></Field>
        {breakdown && <Field label="السبب الجذري وما يمنع تكراره" span3><Input value={f.rootCause} onChange={set("rootCause")} /></Field>}
      </div>
      {o.planTitle && <p className="small muted">الأمر من خطة «{o.planTitle}»: موعدها القادم يُحسب من تاريخ هذا الإنجاز.</p>}
    </Modal>
  );
}
