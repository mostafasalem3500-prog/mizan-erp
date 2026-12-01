/**
 * 3.68.0 — the fleet: the board, the vehicles and each one's page (papers, fuel, trips, drivers, violations and
 * accidents, maintenance, cost per kilometre), the fuel log, trips, incidents and the papers that end.
 */
import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, Modal, Field, Input, Select, NumInput, Money, money, Loading, Empty, DateRange, ExportBtn, PrintBtn, Tabs, SearchBox, today, confirmDlg } from "../lib";
import { nn, Fact, PayAccount } from "./Round368";
import { NewOrderModal, OrderPanel } from "./Maintenance";

const monthStart = () => today().slice(0, 8) + "01";
const VS_TONE: Record<string, string> = { ACTIVE: "green", IN_MAINTENANCE: "amber", OUT_OF_SERVICE: "red", SOLD: "gray" };
const DOC_ST: Record<string, [string, string]> = { EXPIRED: ["red", "منتهية"], SOON: ["amber", "تنتهي قريباً"], OK: ["green", "سارية"], MISSING: ["gray", "غير مسجلة"] };
const INC_TONE: Record<string, string> = { OPEN: "amber", PAID: "green", OBJECTED: "blue", CLOSED: "gray" };
const useMeta = () => useFetch<any>("/fleet/meta").data;
const left = (d: number | null) => (d === null ? "" : d < 0 ? `منذ ${-d} يوماً` : d === 0 ? "اليوم" : `بعد ${d} يوماً`);
const opts = (m: Record<string, string> | undefined) => Object.entries(m || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>);
function VehicleSelect({ value, onChange, all, ...rest }: { value: string; onChange: (v: string) => void; all?: boolean } & Record<string, any>) {
  const { data } = useFetch<any[]>("/fleet/vehicles");
  useEffect(() => { if (!all && !value && data?.length) onChange(data.find((v) => v.status !== "SOLD")?.id || ""); }, [data?.length]);
  return <Select {...rest} value={value} onChange={(e: any) => onChange(e.target.value)}>{all && <option value="">كل المركبات</option>}{(data || []).filter((v) => all || v.status !== "SOLD").map((v) => <option key={v.id} value={v.id}>{v.plate} — {v.name}</option>)}</Select>;
}

// ═══════════════════════════ the board ═══════════════════════════
export function FleetDashboard() {
  const [r, setR] = useState({ from: monthStart(), to: today() });
  const { data } = useFetch<any>(`/fleet/dashboard${q(r)}`, [r.from, r.to]);
  if (!data) return <Loading />;
  const K = data.kpis, top = Math.max(1, ...data.months.map((m: any) => m.fuel + m.maintenance));
  return (
    <div className="grid" data-fleet-board>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} /><div className="grow" /><Link className="btn sm primary" to="/fleet/vehicles?new=1">＋ مركبة</Link><Link className="btn sm" to="/fleet/fuel?new=1">＋ تعبئة وقود</Link><PrintBtn pdfName="لوحة-الأسطول" /></div>
      <div className="fc-kpis" data-fleet-kpis>
        <div className="fc-kpi good"><span>المركبات</span><b className="num">{K.vehicles}</b><small>{K.active} في الخدمة · {K.inMaintenance} في الصيانة · {K.stopped} متوقفة</small></div>
        <div className={"fc-kpi" + (K.papersExpired ? " high" : "")} data-kpi-papers><span>وثائق منتهية</span><b className="num">{K.papersExpired}</b><small>{K.papersSoon} تنتهي خلال 30 يوماً{K.papersMissing ? ` · ${K.papersMissing} غير مسجلة` : ""}</small></div>
        <div className="fc-kpi"><span>الوقود</span><b className="num">{money(K.fuel)}</b><small>{nn(K.liters, 0)} لتر</small></div>
        <div className="fc-kpi"><span>الصيانة</span><b className="num">{money(K.maintenance)}</b><small>قطع وعمالة وورش</small></div>
        <div className="fc-kpi"><span>المسافة المقطوعة</span><b className="num">{nn(K.distance, 0)} <small>كم</small></b><small>{K.openTrips} رحلة مفتوحة الآن</small></div>
        <div className="fc-kpi" title="الوقود + الصيانة + الوثائق + المخالفات + الإهلاك ÷ المسافة"><span>تكلفة الكيلومتر</span><b className="num">{K.costPerKm === null ? "—" : nn(K.costPerKm)}</b><small>تشغيل فقط {K.runningPerKm === null ? "—" : nn(K.runningPerKm)}</small></div>
        <div className={"fc-kpi" + (K.violations ? " high" : "")}><span>مخالفات / حوادث</span><b className="num">{K.violations} / {K.accidents}</b><small>مخالفات قائمة {money(K.openFines)}</small></div>
        <div className="fc-kpi"><span>إجمالي تكلفة الأسطول</span><b className="num">{money(K.total)}</b><small>وثائق {money(K.papers)} · إهلاك {money(K.depreciation)}</small></div>
      </div>
      {data.papers.length > 0 && <div className="card"><div className="card-h"><h3>وثائق تحتاج تجديداً</h3><Link className="btn sm ghost" to="/fleet/documents">الكل</Link></div><div className="table-wrap"><table className="tbl compact" data-fleet-papers><thead><tr><th>المركبة</th><th>الوثيقة</th><th>تنتهي</th><th>الحالة</th></tr></thead>
        <tbody>{data.papers.map((p: any, i: number) => <tr key={i}><td><Link to={`/fleet/vehicles/${p.vehicleId}`}>{p.plate}</Link> <span className="small muted">{p.vehicle}</span></td><td>{p.kindAr}</td><td className="small">{p.expiryDate || "—"} <span className="muted">{left(p.daysLeft)}</span></td><td><span className={`badge ${DOC_ST[p.state][0]}`}>{DOC_ST[p.state][1]}</span></td></tr>)}</tbody></table></div></div>}
      <div className="card"><div className="card-h"><h3>تكلفة كل مركبة في الفترة</h3>{data.vehicles.length > 0 && <ExportBtn name="تكلفة المركبات" rows={() => data.vehicles.map((v: any) => ({ اللوحة: v.plate, المركبة: v.name, السائق: v.driverName, "المسافة (كم)": v.distance, وقود: v.fuel, صيانة: v.maintenance, وثائق: v.papers, مخالفات: v.fines, إهلاك: v.depreciation, الإجمالي: v.total, "تكلفة الكم": v.costPerKm }))} />}</div>
        {!data.vehicles.length ? <Empty text="لا مركبات — أضف مركبات الأسطول" /> : <div className="table-wrap"><table className="tbl compact" data-fleet-costs><thead><tr><th>المركبة</th><th>السائق</th><th className="n">المسافة (كم)</th><th className="n">وقود</th><th className="n">صيانة</th><th className="n">وثائق</th><th className="n">مخالفات</th><th className="n">إهلاك</th><th className="n">الإجمالي</th><th className="n">للكيلومتر</th></tr></thead>
          <tbody>{data.vehicles.map((v: any) => <tr key={v.id}><td><Link to={`/fleet/vehicles/${v.id}`}><b>{v.plate}</b></Link> <span className="small muted">{v.name}</span>{v.status !== "ACTIVE" && <span className={`badge ${VS_TONE[v.status]}`} style={{ marginInlineStart: 4 }}>{v.statusAr}</span>}</td><td className="small">{v.driverName || "—"}</td><td className="n">{nn(v.distance, 0)}</td><td className="n">{money(v.fuel, true)}</td><td className="n">{money(v.maintenance, true)}</td><td className="n">{money(v.papers, true)}</td><td className="n">{money(v.fines, true)}</td><td className="n">{money(v.depreciation, true)}</td><td className="n"><b>{money(v.total)}</b></td><td className="n">{v.costPerKm === null ? "—" : nn(v.costPerKm)}</td></tr>)}</tbody></table></div>}</div>
      <div className="card"><div className="card-h"><h3>الوقود والصيانة — آخر 6 أشهر</h3></div>
        <div className="row" style={{ alignItems: "flex-end", gap: 10, height: 150, padding: "0 12px 10px" }} data-fleet-trend>{data.months.map((m: any) => <div key={m.month} style={{ flex: 1, textAlign: "center", minWidth: 0 }}><div className="small num">{money(m.fuel + m.maintenance, true)}</div><div style={{ height: `${Math.round(((m.fuel + m.maintenance) / top) * 80)}px`, background: "var(--primary, #0f766e)", borderRadius: 4, minHeight: 2 }} /><div className="small muted">{m.month.slice(2)}</div><div className="small muted">{nn(m.liters, 0)} ل</div></div>)}</div></div>
    </div>
  );
}

// ═══════════════════════════ vehicles ═══════════════════════════
export function VehiclesPage() {
  const { can } = useCompanyContext();
  const [sp, setSp] = useSearchParams();
  const { data, reload } = useFetch<any[]>("/fleet/vehicles");
  const [edit, setEdit] = useState<any>(sp.get("new") === "1" ? {} : null);
  const [text, setText] = useState("");
  useEffect(() => { if (sp.get("new") === "1") setEdit({}); }, [sp]);
  const W = can("maint.write");
  const rows = (data || []).filter((v) => !text || `${v.plate} ${v.name} ${v.driverName || ""} ${v.vin || ""}`.includes(text));
  const close = (s?: boolean) => { setEdit(null); if (sp.get("new")) { sp.delete("new"); setSp(sp, { replace: true }); } if (s) reload(); };
  return (
    <div className="card" data-fleet-vehicles>
      <div className="card-h"><h3>السيارات والمركبات</h3>{W && <button className="btn sm primary" data-vehicle-new onClick={() => setEdit({})}>＋ مركبة</button>}</div>
      <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث باللوحة أو الاسم أو السائق" /><div className="grow" />
        {data && <ExportBtn name="المركبات" rows={() => rows.map((v) => ({ الرمز: v.code, اللوحة: v.plate, المركبة: v.name, النوع: v.typeAr, الوقود: v.fuelTypeAr, السائق: v.driverName, العدّاد: v.odometer, الحالة: v.statusAr, "أقرب وثيقة": v.nextExpiry?.kindAr, "تنتهي": v.nextExpiry?.expiryDate, "وقود 90 يوماً": v.fuel90, "صيانة 90 يوماً": v.maint90 }))} />}</div>
        {!data ? <Loading /> : !rows.length ? <Empty text="لا مركبات مسجلة" /> : <div className="table-wrap"><table className="tbl" data-vehicles-table><thead><tr><th>اللوحة</th><th>المركبة</th><th>السائق</th><th className="n">العدّاد (كم)</th><th>الحالة</th><th>الوثائق</th><th className="n">وقود (90 يوماً)</th><th className="n">صيانة (90 يوماً)</th><th /></tr></thead>
          <tbody>{rows.map((v) => <tr key={v.id} data-vehicle={v.code}><td><Link to={`/fleet/vehicles/${v.id}`}><b>{v.plate}</b></Link><div className="small muted">{v.code}</div></td><td>{v.name}<div className="small muted">{v.typeAr} · {v.fuelTypeAr}</div></td><td className="small">{v.driverName || "—"}{v.onTrip && <div><span className="badge teal">في رحلة: {v.onTrip.destination}</span></div>}</td><td className="n">{nn(v.odometer, 0)}</td>
            <td><span className={`badge ${VS_TONE[v.status]}`} data-vehicle-status>{v.statusAr}</span>{v.openOrders > 0 && <div className="small muted">{v.openOrders} أمر صيانة</div>}</td>
            <td className="small">{v.papersExpired > 0 && <span className="badge red" data-vehicle-expired>{v.papersExpired} منتهية</span>} {v.papersSoon > 0 && <span className="badge amber">{v.papersSoon} قريباً</span>}{!v.papersExpired && !v.papersSoon && (v.nextExpiry ? <span className="muted">{v.nextExpiry.kindAr} {v.nextExpiry.expiryDate}</span> : <span className="muted">لم تُسجَّل</span>)}</td>
            <td className="n">{money(v.fuel90, true)}</td><td className="n">{money(v.maint90, true)}</td><td>{W && <button className="btn sm ghost" data-vehicle-edit onClick={() => setEdit(v)}>تعديل</button>}</td></tr>)}</tbody></table></div>}</div>
      {edit && <VehicleModal v={edit} onClose={close} />}
    </div>
  );
}
function VehicleModal({ v, onClose }: { v: any; onClose: (s?: boolean) => void }) {
  const meta = useMeta();
  const emps = useFetch<any>("/employees"), fas = useFetch<any[]>("/assets"), ccs = useFetch<any[]>("/cost-centers");
  const [f, setF] = useState<any>({ plate: v.plate || "", name: v.name || "", type: v.type || "CAR", make: v.make || "", model: v.model || "", year: v.year || "", color: v.color || "", vin: v.vin || "", engineNo: v.engineNo || "", fuelType: v.fuelType || "PETROL_91", tankLiters: v.tankLiters ?? "", seats: v.seats ?? "", ownership: v.ownership || "OWNED", purchaseDate: v.purchaseDate || "", purchasePrice: v.purchasePrice ?? "", odometer: v.odometer ?? "", status: v.status || "ACTIVE",
    driverName: v.driverName || "", driverPhone: v.driverPhone || "", driverLicense: v.driverLicense || "", driverLicenseEnd: v.driverLicenseEnd || "", employeeId: v.employeeId || "", fixedAssetId: v.fixedAssetId || "", costCenterId: v.costCenterId || "", notes: v.notes || "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const list = Array.isArray(emps.data) ? emps.data : emps.data?.rows || [];
  return (
    <Modal wide title={v.id ? `تعديل — ${v.plate}` : "مركبة جديدة"} onClose={() => onClose()} footer={<>{v.id && <button className="btn danger" disabled={busy} onClick={() => confirmDlg("حذف المركبة؟") && run(async () => { await api(`/fleet/vehicles/${v.id}`, { method: "DELETE" }); onClose(true); }, "حُذفت")}>حذف</button>}<div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-vehicle-save disabled={busy || !f.plate || !(f.name || f.make)} onClick={() => run(async () => { await api(v.id ? `/fleet/vehicles/${v.id}` : "/fleet/vehicles", { method: v.id ? "PUT" : "POST", body: f }); onClose(true); }, "حُفظت المركبة")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="رقم اللوحة"><Input data-vehicle-plate autoFocus value={f.plate} onChange={set("plate")} placeholder="أ ب ج 1234" /></Field>
        <Field label="الصانع"><Input data-vehicle-make value={f.make} onChange={set("make")} placeholder="تويوتا" /></Field>
        <Field label="الموديل"><Input data-vehicle-model value={f.model} onChange={set("model")} placeholder="هايلكس" /></Field>
        <Field label="سنة الصنع"><NumInput value={f.year} onChange={set("year")} /></Field>
        <Field label="الاسم المعروض" hint="يُركَّب من الصانع والموديل والسنة إن تُرك"><Input value={f.name} onChange={set("name")} /></Field>
        <Field label="النوع"><Select value={f.type} onChange={set("type")}>{opts(meta?.types)}</Select></Field>
        <Field label="الوقود"><Select data-vehicle-fuel value={f.fuelType} onChange={set("fuelType")}>{opts(meta?.fuelTypes)}</Select></Field>
        <Field label="سعة الخزان (لتر)"><NumInput data-vehicle-tank value={f.tankLiters} onChange={set("tankLiters")} /></Field>
        {!v.id && <Field label="قراءة العدّاد الآن (كم)"><NumInput data-vehicle-odo value={f.odometer} onChange={set("odometer")} /></Field>}
        <Field label="اللون"><Input value={f.color} onChange={set("color")} /></Field>
        <Field label="رقم الهيكل (VIN)"><Input value={f.vin} onChange={set("vin")} /></Field>
        <Field label="رقم المحرك"><Input value={f.engineNo} onChange={set("engineNo")} /></Field>
        <Field label="المقاعد"><NumInput value={f.seats} onChange={set("seats")} /></Field>
        <Field label="الملكية"><Select value={f.ownership} onChange={set("ownership")}>{opts(meta?.ownership)}</Select></Field>
        <Field label="تاريخ الشراء"><Input type="date" value={f.purchaseDate} onChange={set("purchaseDate")} /></Field>
        <Field label="ثمن الشراء"><NumInput value={f.purchasePrice} onChange={set("purchasePrice")} /></Field>
        {v.id && <Field label="الحالة"><Select data-vehicle-status-in value={f.status} onChange={set("status")}>{opts(meta?.statuses)}</Select></Field>}
        <Field label="السائق"><Input data-vehicle-driver value={f.driverName} onChange={set("driverName")} /></Field>
        {list.length > 0 && <Field label="أو موظف"><Select value={f.employeeId} onChange={(e: any) => { const emp = list.find((x: any) => x.id === e.target.value); setF({ ...f, employeeId: e.target.value, driverName: emp ? emp.name : f.driverName }); }}><option value="">—</option>{list.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>}
        <Field label="جوال السائق"><Input value={f.driverPhone} onChange={set("driverPhone")} /></Field>
        <Field label="رقم رخصة القيادة"><Input value={f.driverLicense} onChange={set("driverLicense")} /></Field>
        <Field label="انتهاء رخصة القيادة"><Input type="date" value={f.driverLicenseEnd} onChange={set("driverLicenseEnd")} /></Field>
        <Field label="الأصل الثابت المرتبط" hint="ليدخل إهلاكه في تكلفة المركبة"><Select value={f.fixedAssetId} onChange={set("fixedAssetId")}><option value="">—</option>{(fas.data || []).filter((x) => x.status !== "DISPOSED").map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</Select></Field>
        <Field label="مركز التكلفة"><Select value={f.costCenterId} onChange={set("costCenterId")}><option value="">— عام —</option>{(ccs.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="ملاحظات" span3><Input value={f.notes} onChange={set("notes")} /></Field>
      </div>
    </Modal>
  );
}

export function VehiclePage() {
  const { id } = useParams();
  const { can } = useCompanyContext();
  const nav = useNavigate();
  const [r, setR] = useState({ from: `${today().slice(0, 4)}-01-01`, to: today() });
  const { data: v, reload } = useFetch<any>(`/fleet/vehicles/${id}${q(r)}`, [id, r.from, r.to]);
  const [tab, setTab] = useState("papers");
  const [m, setM] = useState<any>(null);
  const [open, setOpen] = useState<string | null>(null);
  const { run, busy } = useAction();
  if (!v) return <Loading />;
  const W = can("maint.write"), c = v.cost, done = (s?: boolean) => { setM(null); if (s) reload(); };
  return (
    <div className="grid" data-vehicle-page>
      <div className="card"><div className="card-h"><h3>{v.plate} — {v.name} <span className={`badge ${VS_TONE[v.status]}`} data-vehicle-status>{v.statusAr}</span></h3>
        <div className="row"><button className="btn sm" onClick={() => nav("/fleet/vehicles")}>← المركبات</button>{W && <><button className="btn sm" data-v-fuel onClick={() => setM({ k: "fuel" })}>＋ وقود</button><button className="btn sm" data-v-doc onClick={() => setM({ k: "doc" })}>＋ وثيقة / تجديد</button><button className="btn sm" data-v-trip onClick={() => setM({ k: "trip" })}>＋ رحلة</button><button className="btn sm" data-v-inc onClick={() => setM({ k: "inc" })}>＋ مخالفة / حادث</button></>}
          <button className="btn sm" data-v-wo onClick={() => setM({ k: "wo" })}>＋ بلاغ صيانة</button><PrintBtn pdfName={`مركبة-${v.code}`} /></div></div>
        <div className="card-b"><div className="facts" data-vehicle-facts>
          <Fact label="العدّاد">{nn(v.odometer, 0)} كم</Fact><Fact label="السائق">{v.driverName}{v.driverPhone ? ` · ${v.driverPhone}` : ""}</Fact><Fact label="النوع">{v.typeAr}</Fact><Fact label="الوقود">{v.fuelTypeAr}{v.tankLiters ? ` · خزان ${nn(v.tankLiters, 0)} ل` : ""}</Fact>
          <Fact label="معدل الاستهلاك">{v.kmPerLiter === null ? "—" : `${nn(v.kmPerLiter)} كم/لتر (${nn(v.per100, 1)} ل/100كم)`}</Fact><Fact label="سنة الصنع">{v.year}</Fact><Fact label="اللون">{v.color}</Fact><Fact label="رقم الهيكل">{v.vin}</Fact>
          <Fact label="الملكية">{v.ownershipAr}</Fact>{v.fixedAssetId && <Fact label="القيمة الدفترية"><Link to={`/fixed-assets/${v.fixedAssetId}`}>{money(v.bookValue)}</Link></Fact>}<Fact label="مركز التكلفة">{v.costCenterName}</Fact>{v.maintAssetId && <Fact label="سجل الصيانة"><Link to={`/maintenance/assets/${v.maintAssetId}`}>بطاقة الصيانة والخطط</Link></Fact>}
        </div>
        <div className="pill-row" style={{ marginTop: 10 }} data-vehicle-papers>{v.papers.length === 0 && <span className="small muted">لم تُسجَّل وثائق المركبة (رخصة السير، التأمين، الفحص الدوري)</span>}{v.papers.map((p: any) => <span key={p.kind} className={`badge ${DOC_ST[p.state][0]}`} title={p.number || ""}>{p.kindAr}: {p.expiryDate} ({left(p.daysLeft)})</span>)}</div></div></div>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} /><span className="small muted">تكلفة المركبة في هذه الفترة</span></div>
      <div className="fc-kpis" data-vehicle-kpis>
        <div className="fc-kpi"><span>الوقود</span><b className="num">{money(c.fuel)}</b><small>{nn(c.liters, 0)} لتر</small></div>
        <div className="fc-kpi"><span>الصيانة</span><b className="num">{money(c.maintenance)}</b><small>{c.orders} أمراً</small></div>
        <div className="fc-kpi"><span>وثائق ومخالفات وإهلاك</span><b className="num">{money(c.papers + c.fines + c.depreciation)}</b><small>وثائق {money(c.papers)} · مخالفات {money(c.fines)} · إهلاك {money(c.depreciation)}</small></div>
        <div className="fc-kpi good" data-vehicle-cpk><span>تكلفة الكيلومتر</span><b className="num">{c.costPerKm === null ? "—" : nn(c.costPerKm)}</b><small>{money(c.total)} على {nn(c.distance, 0)} كم</small></div>
      </div>
      <Tabs tabs={[{ key: "papers", label: `الوثائق (${v.documents.length})` }, { key: "fuel", label: `الوقود (${v.fuel.length})` }, { key: "trips", label: `الرحلات (${v.trips.length})` }, { key: "maint", label: `الصيانة (${v.orders.length})` }, { key: "inc", label: `المخالفات والحوادث (${v.incidents.length})` }, { key: "drivers", label: `السائقون (${v.assignments.length})` }]} value={tab} onChange={setTab} />
      {tab === "papers" && <div className="card">{!v.documents.length ? <Empty text="لا وثائق — أضف رخصة السير والتأمين والفحص الدوري" /> : <div className="table-wrap"><table className="tbl compact" data-vehicle-docs><thead><tr><th>الوثيقة</th><th>الرقم</th><th>الجهة</th><th>الإصدار</th><th>الانتهاء</th><th className="n">الرسوم</th><th /></tr></thead>
        <tbody>{v.documents.map((d: any) => <tr key={d.id}><td>{d.kindAr}</td><td className="small">{d.number}</td><td className="small">{d.issuer}</td><td className="small">{d.issueDate}</td><td>{d.expiryDate}</td><td className="n">{money(d.cost, true)}{d.expenseId && <div className="small muted">مقيَّد</div>}</td><td>{W && <button className="btn sm ghost" aria-label="حذف الوثيقة" disabled={busy} onClick={() => confirmDlg(d.expenseId ? "حذف الوثيقة وإلغاء مصروفها؟" : "حذف الوثيقة؟") && run(async () => { await api(`/fleet/documents/${d.id}`, { method: "DELETE" }); reload(); }, "حُذفت")}>🗑</button>}</td></tr>)}</tbody></table></div>}</div>}
      {tab === "fuel" && <div className="card">{!v.fuel.length ? <Empty text="لا تعبئات" /> : <FuelTable rows={v.fuel} canWrite={W} reload={reload} single />}</div>}
      {tab === "trips" && <div className="card">{!v.trips.length ? <Empty text="لا رحلات" /> : <TripsTable rows={v.trips} canWrite={W} onClose={(t) => setM({ k: "closeTrip", t })} single />}</div>}
      {tab === "maint" && <div className="card">{v.plans.length > 0 && <div className="card-b small">{v.plans.map((p: any) => <div key={p.id}>🛠 {p.title} — {p.basis === "TIME" ? `كل ${p.everyDays} يوماً، القادم ${p.nextDueDate}` : `كل ${nn(p.everyMeter, 0)} كم، القادم عند ${nn(p.nextDueMeter, 0)} (باقٍ ${nn(p.leftMeter, 0)})`}</div>)}</div>}
        {!v.orders.length ? <Empty text="لا أوامر صيانة" /> : <div className="table-wrap"><table className="tbl compact" data-vehicle-orders><thead><tr><th>الأمر</th><th>النوع</th><th>الحالة</th><th>التاريخ</th><th className="n">التكلفة</th><th /></tr></thead><tbody>{v.orders.map((o: any) => <tr key={o.id}><td><b>{o.number}</b><div className="small">{o.title}</div></td><td className="small">{o.typeAr}</td><td className="small">{o.statusAr}</td><td className="small">{String(o.reportedAt).slice(0, 10)}</td><td className="n">{money(o.totalCost, true)}</td><td><button className="btn sm" onClick={() => setOpen(o.id)}>فتح</button></td></tr>)}</tbody></table></div>}</div>}
      {tab === "inc" && <div className="card">{!v.incidents.length ? <Empty text="لا مخالفات ولا حوادث" /> : <IncidentsTable rows={v.incidents} canWrite={W} onPay={(i) => setM({ k: "pay", i })} reload={reload} single />}</div>}
      {tab === "drivers" && <div className="card">{!v.assignments.length ? <Empty text="لم يُسجَّل سائق" /> : <table className="tbl compact" data-vehicle-drivers><thead><tr><th>السائق</th><th>من</th><th>إلى</th><th className="n">عدّاد الاستلام</th><th className="n">عدّاد التسليم</th><th className="n">المسافة (كم)</th></tr></thead><tbody>{v.assignments.map((a: any) => <tr key={a.id}><td>{a.driverName}</td><td>{a.fromDate}</td><td>{a.toDate || <span className="badge green">الحالي</span>}</td><td className="n">{nn(a.odoFrom, 0)}</td><td className="n">{nn(a.odoTo, 0)}</td><td className="n">{nn(a.distance, 0)}</td></tr>)}</tbody></table>}</div>}
      {m?.k === "fuel" && <FuelModal vehicleId={v.id} onClose={done} />}
      {m?.k === "doc" && <DocModal vehicleId={v.id} onClose={done} />}
      {m?.k === "trip" && <TripModal vehicleId={v.id} onClose={done} />}
      {m?.k === "closeTrip" && <CloseTripModal t={m.t} onClose={done} />}
      {m?.k === "inc" && <IncidentModal vehicleId={v.id} onClose={done} />}
      {m?.k === "pay" && <PayIncidentModal i={m.i} onClose={done} />}
      {m?.k === "wo" && <NewOrderModal preset={{ assetId: v.maintAssetId }} assets={[{ id: v.maintAssetId, code: v.code, name: `${v.name} — ${v.plate}` }]} onClose={done} />}
      {open && <OrderPanel id={open} onClose={() => { setOpen(null); reload(); }} />}
    </div>
  );
}

// ═══════════════════════════ fuel ═══════════════════════════
function FuelTable({ rows, canWrite, reload, single }: { rows: any[]; canWrite: boolean; reload: () => void; single?: boolean }) {
  const { run, busy } = useAction();
  return <div className="table-wrap"><table className="tbl compact" data-fuel-table><thead><tr><th>التاريخ</th>{!single && <th>المركبة</th>}<th className="n">العدّاد</th><th className="n">لتر</th><th className="n">المبلغ</th><th className="n">المسافة</th><th className="n">كم/لتر</th><th className="n">ل/100كم</th><th>المحطة</th><th /></tr></thead>
    <tbody>{rows.map((f) => <tr key={f.id} data-fill={f.odometer}><td>{f.date}</td>{!single && <td className="small"><Link to={`/fleet/vehicles/${f.vehicleId}`}>{f.plate}</Link></td>}<td className="n">{nn(f.odometer, 0)}</td><td className="n">{nn(f.liters)}{!f.fullTank && <div className="small muted">جزئية</div>}</td><td className="n"><Money v={f.amount} />{f.expenseId && <div className="small muted">مقيَّد</div>}</td><td className="n">{f.distance === null ? "" : nn(f.distance, 0)}</td>
      <td className="n" data-fill-kml>{f.kmPerLiter === null ? "" : <span className={f.abnormal ? "neg-val" : ""}>{nn(f.kmPerLiter)}</span>}</td><td className="n">{f.per100 === null ? "" : nn(f.per100, 1)}</td><td className="small">{f.station}</td>
      <td>{canWrite && <button className="btn sm ghost" aria-label="حذف التعبئة" disabled={busy} onClick={() => confirmDlg(f.expenseId ? "حذف التعبئة وإلغاء مصروفها؟" : "حذف التعبئة؟") && run(async () => { await api(`/fleet/fuel/${f.id}`, { method: "DELETE" }); reload(); }, "حُذفت")}>🗑</button>}</td></tr>)}</tbody></table></div>;
}
export function FuelPage() {
  const { can } = useCompanyContext();
  const [sp, setSp] = useSearchParams();
  const [f, setF] = useState<any>({ from: new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10), to: today(), vehicleId: "" });
  const { data, reload } = useFetch<any>(`/fleet/fuel${q(f)}`, [f.from, f.to, f.vehicleId]);
  const [add, setAdd] = useState(sp.get("new") === "1");
  useEffect(() => { if (sp.get("new") === "1") setAdd(true); }, [sp]);
  const W = can("maint.write");
  const close = (s?: boolean) => { setAdd(false); if (sp.get("new")) { sp.delete("new"); setSp(sp, { replace: true }); } if (s) reload(); };
  return (
    <div className="grid" data-fleet-fuel>
      <div className="toolbar"><DateRange from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} /><VehicleSelect all data-fuel-vehicle value={f.vehicleId} onChange={(vehicleId) => setF({ ...f, vehicleId })} /><div className="grow" />{W && <button className="btn sm primary" data-fuel-new onClick={() => setAdd(true)}>＋ تعبئة وقود</button>}
        {data && <ExportBtn name="سجل الوقود" rows={() => data.rows.map((r: any) => ({ التاريخ: r.date, اللوحة: r.plate, المركبة: r.vehicle, العدّاد: r.odometer, لتر: r.liters, المبلغ: r.amount, "سعر اللتر": r.pricePerLiter, "خزان كامل": r.fullTank ? "نعم" : "لا", المسافة: r.distance, "كم/لتر": r.kmPerLiter, المحطة: r.station, السائق: r.driverName }))} />}</div>
      {!data ? <Loading /> : <>
        <div className="fc-kpis" data-fuel-kpis><div className="fc-kpi"><span>التعبئات</span><b className="num">{data.total.fills}</b><small>{nn(data.total.liters, 0)} لتر</small></div><div className="fc-kpi"><span>تكلفة الوقود</span><b className="num">{money(data.total.amount)}</b><small>متوسط اللتر {data.total.pricePerLiter === null ? "—" : nn(data.total.pricePerLiter)}</small></div><div className="fc-kpi"><span>المسافة بين التعبئات</span><b className="num">{nn(data.total.distance, 0)} <small>كم</small></b><small>وقود الكيلومتر {data.total.costPerKm === null ? "—" : nn(data.total.costPerKm)}</small></div></div>
        {data.vehicles.length > 0 && <div className="card"><div className="card-h"><h3>استهلاك كل مركبة</h3><span className="small muted">المعدل يُحسب بين تعبئتين كاملتين</span></div><div className="table-wrap"><table className="tbl compact" data-fuel-vehicles><thead><tr><th>المركبة</th><th className="n">تعبئات</th><th className="n">لتر</th><th className="n">المبلغ</th><th className="n">المسافة (كم)</th><th className="n">كم/لتر</th><th className="n">وقود الكم</th></tr></thead>
          <tbody>{data.vehicles.map((x: any) => <tr key={x.vehicleId}><td><Link to={`/fleet/vehicles/${x.vehicleId}`}>{x.plate}</Link> <span className="small muted">{x.vehicle}</span></td><td className="n">{x.fills}</td><td className="n">{nn(x.liters, 0)}</td><td className="n"><Money v={x.amount} /></td><td className="n">{nn(x.distance, 0)}</td><td className="n">{x.kmPerLiter === null ? "—" : nn(x.kmPerLiter)}</td><td className="n">{x.costPerKm === null ? "—" : nn(x.costPerKm)}</td></tr>)}</tbody></table></div></div>}
        <div className="card"><div className="card-h"><h3>سجل التعبئات</h3></div>{!data.rows.length ? <Empty text="لا تعبئات في الفترة" /> : <FuelTable rows={data.rows} canWrite={W} reload={reload} />}</div></>}
      {add && <FuelModal vehicleId={f.vehicleId} onClose={close} />}
    </div>
  );
}
function FuelModal({ vehicleId, onClose }: { vehicleId?: string; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ vehicleId: vehicleId || "", date: today(), odometer: "", liters: "", amount: "", fullTank: true, station: "", payAccountId: "" });
  const { can } = useCompanyContext();
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  return (
    <Modal title="تعبئة وقود" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-fuel-save disabled={busy || !f.vehicleId || !(Number(f.liters) > 0) || !(Number(f.odometer) > 0)} onClick={() => run(async () => { await api("/fleet/fuel", { body: { ...f, odometer: Number(f.odometer), liters: Number(f.liters), amount: Number(f.amount || 0), payAccountId: f.payAccountId || null } }); onClose(true); }, "سُجّلت التعبئة")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="المركبة"><VehicleSelect data-fuel-vehicle-in value={f.vehicleId} onChange={(v) => setF((x: any) => ({ ...x, vehicleId: v }))} /></Field>
        <Field label="التاريخ"><Input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
        <Field label="قراءة العدّاد (كم)"><NumInput data-fuel-odo value={f.odometer} onChange={set("odometer")} /></Field>
        <Field label="الكمية (لتر)"><NumInput data-fuel-liters value={f.liters} onChange={set("liters")} /></Field>
        <Field label="المبلغ المدفوع (شامل الضريبة)"><NumInput data-fuel-amount value={f.amount} onChange={set("amount")} /></Field>
        <Field label="المحطة"><Input value={f.station} onChange={set("station")} /></Field>
        <Field label=" "><label className="check"><input type="checkbox" data-fuel-full checked={f.fullTank} onChange={set("fullTank")} /> امتلأ الخزان</label></Field>
        {can("expenses.write") && <Field label="قيد المصروف — الدفع من" hint="اتركه فارغاً إن كان الوقود ببطاقة أو فاتورة شهرية تُقيَّد لاحقاً"><PayAccount data-fuel-pay value={f.payAccountId} onChange={(v) => setF({ ...f, payAccountId: v })} empty="— لا يُقيَّد الآن —" /></Field>}
      </div>
      <p className="small muted">معدل الاستهلاك يُحسب من تعبئة كاملة إلى التي تليها؛ التعبئة الجزئية تُضاف إلى ما بعدها.</p>
    </Modal>
  );
}

// ═══════════════════════════ trips ═══════════════════════════
function TripsTable({ rows, canWrite, onClose, single }: { rows: any[]; canWrite: boolean; onClose: (t: any) => void; single?: boolean }) {
  return <div className="table-wrap"><table className="tbl compact" data-trips-table><thead><tr><th>الرحلة</th>{!single && <th>المركبة</th>}<th>السائق</th><th>الخروج</th><th>العودة</th><th>من ← إلى</th><th>الغرض</th><th className="n">المسافة (كم)</th><th>الحالة</th><th /></tr></thead>
    <tbody>{rows.map((t) => <tr key={t.id} data-trip={t.number}><td><b>{t.number}</b></td>{!single && <td className="small"><Link to={`/fleet/vehicles/${t.vehicleId}`}>{t.plate}</Link></td>}<td className="small">{t.driverName}</td><td className="small">{t.date}</td><td className="small">{t.returnDate || "—"}</td><td className="small">{t.origin || "—"} ← {t.destination}</td><td className="small">{t.purpose}</td><td className="n" data-trip-distance>{t.distance === null ? "" : nn(t.distance, 0)}</td>
      <td>{t.status === "OPEN" ? <span className="badge teal">في الطريق</span> : t.status === "DONE" ? <span className="badge green">عادت</span> : <span className="badge gray">ملغاة</span>}</td><td>{canWrite && t.status === "OPEN" && <button className="btn sm" data-trip-close onClick={() => onClose(t)}>تسجيل العودة</button>}</td></tr>)}</tbody></table></div>;
}
export function TripsPage() {
  const { can } = useCompanyContext();
  const [f, setF] = useState<any>({ from: monthStart(), to: today(), vehicleId: "" });
  const { data, reload } = useFetch<any[]>(`/fleet/trips${q(f)}`, [f.from, f.to, f.vehicleId]);
  const [m, setM] = useState<any>(null);
  const W = can("maint.write");
  const done = (s?: boolean) => { setM(null); if (s) reload(); };
  return (
    <div className="card" data-fleet-trips>
      <div className="card-h"><h3>الرحلات وأوامر الحركة</h3>{W && <button className="btn sm primary" data-trip-new onClick={() => setM({ k: "new" })}>＋ رحلة</button>}</div>
      <div className="card-b"><div className="toolbar"><DateRange from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} /><VehicleSelect all value={f.vehicleId} onChange={(vehicleId) => setF({ ...f, vehicleId })} /><div className="grow" />
        {data && <ExportBtn name="الرحلات" rows={() => data.map((t) => ({ الرقم: t.number, اللوحة: t.plate, السائق: t.driverName, الخروج: t.date, العودة: t.returnDate, من: t.origin, إلى: t.destination, الغرض: t.purpose, "عدّاد البداية": t.odoStart, "عدّاد العودة": t.odoEnd, "المسافة": t.distance }))} />}</div>
        {!data ? <Loading /> : !data.length ? <Empty text="لا رحلات في الفترة" /> : <TripsTable rows={data} canWrite={W} onClose={(t) => setM({ k: "close", t })} />}</div>
      {m?.k === "new" && <TripModal vehicleId={f.vehicleId} onClose={done} />}
      {m?.k === "close" && <CloseTripModal t={m.t} onClose={done} />}
    </div>
  );
}
function TripModal({ vehicleId, onClose }: { vehicleId?: string; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ vehicleId: vehicleId || "", date: today(), origin: "", destination: "", purpose: "", driverName: "", odoStart: "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="رحلة / أمر حركة" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-trip-save disabled={busy || !f.vehicleId || !f.destination} onClick={() => run(async () => { await api("/fleet/trips", { body: { ...f, odoStart: f.odoStart === "" ? undefined : Number(f.odoStart) } }); onClose(true); }, "خرجت المركبة في الرحلة")}>بدء الرحلة</button></>}>
      <div className="form-grid">
        <Field label="المركبة"><VehicleSelect value={f.vehicleId} onChange={(v) => setF((x: any) => ({ ...x, vehicleId: v }))} /></Field>
        <Field label="تاريخ الخروج"><Input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
        <Field label="من"><Input value={f.origin} onChange={set("origin")} /></Field>
        <Field label="إلى"><Input data-trip-dest value={f.destination} onChange={set("destination")} /></Field>
        <Field label="الغرض" span2><Input value={f.purpose} onChange={set("purpose")} /></Field>
        <Field label="السائق" hint="سائق المركبة إن تُرك"><Input value={f.driverName} onChange={set("driverName")} /></Field>
        <Field label="عدّاد البداية" hint="عدّاد المركبة إن تُرك"><NumInput value={f.odoStart} onChange={set("odoStart")} /></Field>
      </div>
    </Modal>
  );
}
function CloseTripModal({ t, onClose }: { t: any; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ odoEnd: "", returnDate: today() });
  const { run, busy } = useAction();
  return <Modal narrow title={`عودة الرحلة ${t.number}`} onClose={() => onClose()} footer={<><button className="btn ghost" disabled={busy} onClick={() => confirmDlg("إلغاء الرحلة؟") && run(async () => { await api(`/fleet/trips/${t.id}/close`, { body: { cancel: true } }); onClose(true); }, "أُلغيت")}>إلغاء الرحلة</button><div className="grow" /><button className="btn primary" data-trip-close-save disabled={busy || !(Number(f.odoEnd) >= t.odoStart)} onClick={() => run(async () => { await api(`/fleet/trips/${t.id}/close`, { body: { odoEnd: Number(f.odoEnd), returnDate: f.returnDate } }); onClose(true); }, "سُجّلت العودة")}>حفظ</button></>}>
    <Field label="تاريخ العودة"><Input type="date" value={f.returnDate} max={today()} onChange={(e) => setF({ ...f, returnDate: e.target.value })} /></Field>
    <Field label="عدّاد العودة (كم)" hint={`عدّاد الخروج ${nn(t.odoStart, 0)}`}><NumInput data-trip-odo-end autoFocus value={f.odoEnd} onChange={(e: any) => setF({ ...f, odoEnd: e.target.value })} /></Field>
    {Number(f.odoEnd) >= t.odoStart && <p className="small muted">المسافة {nn(Number(f.odoEnd) - t.odoStart, 0)} كم</p>}</Modal>;
}

// ═══════════════════════════ violations and accidents ═══════════════════════════
function IncidentsTable({ rows, canWrite, onPay, reload, single }: { rows: any[]; canWrite: boolean; onPay: (i: any) => void; reload: () => void; single?: boolean }) {
  const { run, busy } = useAction();
  return <div className="table-wrap"><table className="tbl compact" data-incidents-table><thead><tr><th>التاريخ</th><th>النوع</th>{!single && <th>المركبة</th>}<th>السائق</th><th>الوصف</th><th className="n">المبلغ</th><th>يتحمله</th><th>الحالة</th><th /></tr></thead>
    <tbody>{rows.map((i) => <tr key={i.id} data-incident={i.reference || i.id}><td>{i.date}</td><td>{i.kindAr}<div className="small muted">{i.reference}</div></td>{!single && <td className="small"><Link to={`/fleet/vehicles/${i.vehicleId}`}>{i.plate}</Link></td>}<td className="small">{i.driverName}</td><td className="small">{i.description}{i.place && <div className="muted">{i.place}</div>}</td><td className="n"><Money v={i.amount} /></td><td className="small">{i.borneByAr}</td>
      <td><span className={`badge ${INC_TONE[i.status]}`} data-incident-status>{i.statusAr}</span>{i.expenseId && <div className="small muted">مقيَّد</div>}</td>
      <td className="row" style={{ gap: 4 }}>{canWrite && i.status !== "PAID" && <button className="btn sm" data-incident-pay onClick={() => onPay(i)}>سداد / إقفال</button>}{canWrite && i.status === "PAID" && <button className="btn sm ghost" disabled={busy} onClick={() => confirmDlg("إلغاء السداد؟") && run(async () => { await api(`/fleet/incidents/${i.id}/unpay`, { body: {} }); reload(); }, "أُلغي السداد")}>إلغاء السداد</button>}
        {canWrite && !i.expenseId && <button className="btn sm ghost" aria-label="حذف" disabled={busy} onClick={() => confirmDlg("حذف السجل؟") && run(async () => { await api(`/fleet/incidents/${i.id}`, { method: "DELETE" }); reload(); }, "حُذف")}>🗑</button>}</td></tr>)}</tbody></table></div>;
}
export function IncidentsPage() {
  const { can } = useCompanyContext();
  const [f, setF] = useState<any>({ kind: "", status: "", vehicleId: "" });
  const { data, reload } = useFetch<any[]>(`/fleet/incidents${q(f)}`, [f.kind, f.status, f.vehicleId]);
  const [m, setM] = useState<any>(null);
  const W = can("maint.write");
  const done = (s?: boolean) => { setM(null); if (s) reload(); };
  const open = (data || []).filter((i) => i.status === "OPEN");
  return (
    <div className="card" data-fleet-incidents>
      <div className="card-h"><h3>المخالفات والحوادث</h3>{W && <button className="btn sm primary" data-incident-new onClick={() => setM({ k: "new" })}>＋ مخالفة / حادث</button>}</div>
      <div className="card-b"><div className="toolbar"><Select value={f.kind} onChange={(e: any) => setF({ ...f, kind: e.target.value })}><option value="">الكل</option><option value="VIOLATION">المخالفات</option><option value="ACCIDENT">الحوادث</option></Select>
        <Select value={f.status} onChange={(e: any) => setF({ ...f, status: e.target.value })}><option value="">كل الحالات</option><option value="OPEN">القائمة</option><option value="PAID">المسددة</option><option value="OBJECTED">معترض عليها</option></Select><VehicleSelect all value={f.vehicleId} onChange={(vehicleId) => setF({ ...f, vehicleId })} />
        <div className="grow" />{open.length > 0 && <span className="small">قائمة: <b>{money(open.reduce((s, i) => s + i.amount, 0))}</b> ({open.length})</span>}
        {data && <ExportBtn name="المخالفات والحوادث" rows={() => data.map((i) => ({ التاريخ: i.date, النوع: i.kindAr, المرجع: i.reference, اللوحة: i.plate, السائق: i.driverName, الوصف: i.description, المبلغ: i.amount, "يتحمله": i.borneByAr, الحالة: i.statusAr }))} />}</div>
        {!data ? <Loading /> : !data.length ? <Empty text="لا مخالفات ولا حوادث" /> : <IncidentsTable rows={data} canWrite={W} onPay={(i) => setM({ k: "pay", i })} reload={reload} />}</div>
      {m?.k === "new" && <IncidentModal vehicleId={f.vehicleId} onClose={done} />}
      {m?.k === "pay" && <PayIncidentModal i={m.i} onClose={done} />}
    </div>
  );
}
function IncidentModal({ vehicleId, onClose }: { vehicleId?: string; onClose: (s?: boolean) => void }) {
  const meta = useMeta();
  const [f, setF] = useState<any>({ vehicleId: vehicleId || "", kind: "VIOLATION", date: today(), reference: "", description: "", place: "", driverName: "", amount: "", borneBy: "COMPANY", employeeId: "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const emps = useFetch<any[]>(f.borneBy === "DRIVER" ? "/employees" : null, [f.borneBy]);
  return (
    <Modal title="مخالفة مرورية / حادث" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-incident-save disabled={busy || !f.vehicleId} onClick={() => run(async () => { await api("/fleet/incidents", { body: { ...f, amount: Number(f.amount || 0) } }); onClose(true); }, "سُجّلت")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="المركبة"><VehicleSelect value={f.vehicleId} onChange={(v) => setF((x: any) => ({ ...x, vehicleId: v }))} /></Field>
        <Field label="النوع"><Select data-incident-kind value={f.kind} onChange={set("kind")}>{opts(meta?.incidentKinds)}</Select></Field>
        <Field label="التاريخ"><Input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
        <Field label={f.kind === "VIOLATION" ? "رقم المخالفة" : "رقم البلاغ / المحضر"}><Input data-incident-ref value={f.reference} onChange={set("reference")} /></Field>
        <Field label={f.kind === "VIOLATION" ? "قيمة المخالفة" : "تكلفة الإصلاح / التحمل"}><NumInput data-incident-amount value={f.amount} onChange={set("amount")} /></Field>
        <Field label="يتحمله"><Select data-incident-borne value={f.borneBy} onChange={set("borneBy")}>{opts(meta?.borne)}</Select></Field>
        <Field label="السائق" hint="سائق المركبة في ذلك اليوم إن تُرك"><Input value={f.driverName} onChange={set("driverName")} /></Field>
        {f.borneBy === "DRIVER" && <Field label="ملف الموظف (السائق)" hint="تُسدَّد عنه وتُخصم من راتبه سلفةً بالأقساط — يُعرف تلقائياً من تكليف المركبة إن تُرك"><Select data-incident-employee value={f.employeeId} onChange={set("employeeId")}><option value="">— تلقائياً من تكليف المركبة —</option>{(emps.data || []).filter((e: any) => e.isActive !== false).map((e: any) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select></Field>}
        <Field label="المكان"><Input value={f.place} onChange={set("place")} /></Field>
        <Field label="الوصف" span3><Input value={f.description} onChange={set("description")} /></Field>
      </div>
    </Modal>
  );
}
function PayIncidentModal({ i, onClose }: { i: any; onClose: (s?: boolean) => void }) {
  const { can } = useCompanyContext();
  const [f, setF] = useState<any>({ date: today(), payAccountId: "", installment: "" });
  const { run, busy } = useAction();
  const books = i.borneBy === "COMPANY" && i.amount > 0 && can("expenses.write");
  // 3.70.0: what the driver bears, paid by the establishment, becomes an advance to him recovered from his salary
  const driver = i.borneBy === "DRIVER" && i.amount > 0 && can("payments.write");
  return <Modal narrow title={`سداد — ${i.kindAr} ${i.reference || ""}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-pay-save disabled={busy} onClick={() => run(async () => { await api(`/fleet/incidents/${i.id}/pay`, { body: { date: f.date, payAccountId: books || driver ? f.payAccountId || null : null, installment: Number(f.installment) || undefined } }); onClose(true); }, "أُقفلت")}>تأكيد</button></>}>
    <Field label="تاريخ السداد"><Input type="date" value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
    {driver && <><Field label="سددتها المنشأة من" hint="تُسجَّل سلفةً على السائق (مدين: سلف وعهد الموظفين) وتُخصم من راتبه؛ اتركه فارغاً إن سددها هو"><PayAccount data-pay-account value={f.payAccountId} onChange={(v) => setF({ ...f, payAccountId: v })} empty="— سددها السائق بنفسه —" /></Field>
      {f.payAccountId && <Field label="القسط الشهري من راتبه" hint="فارغ = تُخصم كاملة من الراتب القادم"><NumInput data-pay-installment value={f.installment} placeholder={String(i.amount)} onChange={(e: any) => setF({ ...f, installment: e.target.value })} /></Field>}</>}
    {books ? <Field label="الدفع من" hint="يُسجَّل مصروفاً؛ اتركه فارغاً لإقفالها بلا قيد"><PayAccount data-pay-account value={f.payAccountId} onChange={(v) => setF({ ...f, payAccountId: v })} empty="— بلا قيد —" /></Field> : driver ? null : <p className="small muted">{i.borneBy === "COMPANY" ? "تُقفل بلا قيد (تسجيل المصروف يحتاج صلاحية المصروفات)." : `يتحملها ${i.borneByAr}: تُقفل بلا قيد على المنشأة.`}</p>}
    <p className="small"><b>{money(i.amount)}</b> — {i.vehicle} ({i.plate})</p></Modal>;
}

// ═══════════════════════════ papers ═══════════════════════════
export function FleetDocumentsPage() {
  const { can } = useCompanyContext();
  const { data, reload } = useFetch<any>("/fleet/documents");
  const [st, setSt] = useState("");
  const [add, setAdd] = useState<any>(null);
  const W = can("maint.write");
  const rows = (data?.rows || []).filter((r: any) => !st || r.state === st);
  return (
    <div className="card" data-fleet-documents>
      <div className="card-h"><h3>وثائق المركبات: رخص السير والتأمين والفحص الدوري</h3>{W && <button className="btn sm primary" data-doc-new onClick={() => setAdd({})}>＋ وثيقة / تجديد</button>}</div>
      <div className="card-b"><div className="toolbar"><Select data-docs-state value={st} onChange={(e: any) => setSt(e.target.value)}><option value="">الكل</option>{Object.entries(DOC_ST).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</Select>
        {data && <span className="small muted" data-docs-counts>{data.counts.expired} منتهية · {data.counts.soon} تنتهي خلال 30 يوماً · {data.counts.missing} غير مسجلة · {data.counts.ok} سارية</span>}<div className="grow" />
        {data && <ExportBtn name="وثائق المركبات" rows={() => rows.map((r: any) => ({ اللوحة: r.plate, المركبة: r.vehicle, الوثيقة: r.kindAr, الرقم: r.number, الجهة: r.issuer, "تنتهي": r.expiryDate, "الأيام الباقية": r.daysLeft, الحالة: DOC_ST[r.state][1] }))} />}</div>
        {!data ? <Loading /> : !rows.length ? <Empty text="لا وثائق" /> : <div className="table-wrap"><table className="tbl" data-docs-table><thead><tr><th>المركبة</th><th>الوثيقة</th><th>الرقم</th><th>الجهة</th><th>تنتهي</th><th>الحالة</th><th /></tr></thead>
          <tbody>{rows.map((r: any, i: number) => <tr key={i} data-doc={r.kind}><td><Link to={`/fleet/vehicles/${r.vehicleId}`}><b>{r.plate}</b></Link> <span className="small muted">{r.vehicle}</span>{r.kind === "DRIVER_LICENSE" && <div className="small muted">{r.driverName}</div>}</td><td>{r.kindAr}{r.renewals > 1 && <div className="small muted">جُدّدت {r.renewals - 1} مرة</div>}</td><td className="small">{r.number}</td><td className="small">{r.issuer}</td><td>{r.expiryDate || "—"}<div className="small muted">{left(r.daysLeft)}</div></td><td><span className={`badge ${DOC_ST[r.state][0]}`} data-doc-state>{DOC_ST[r.state][1]}</span></td>
            <td>{W && r.kind !== "DRIVER_LICENSE" && <button className="btn sm" data-doc-renew onClick={() => setAdd({ vehicleId: r.vehicleId, kind: r.kind, number: r.number, issuer: r.issuer })}>{r.state === "MISSING" ? "تسجيل" : "تجديد"}</button>}</td></tr>)}</tbody></table></div>}</div>
      {add && <DocModal vehicleId={add.vehicleId} preset={add} onClose={(s) => { setAdd(null); if (s) reload(); }} />}
    </div>
  );
}
function DocModal({ vehicleId, preset, onClose }: { vehicleId?: string; preset?: any; onClose: (s?: boolean) => void }) {
  const meta = useMeta();
  const { can } = useCompanyContext();
  const [f, setF] = useState<any>({ vehicleId: vehicleId || "", kind: preset?.kind || "REGISTRATION", number: preset?.number || "", issuer: preset?.issuer || "", issueDate: today(), expiryDate: "", cost: "", payAccountId: "", notes: "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="وثيقة مركبة / تجديد" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-doc-save disabled={busy || !f.vehicleId || !f.expiryDate} onClick={() => run(async () => { await api("/fleet/documents", { body: { ...f, cost: Number(f.cost || 0), payAccountId: f.payAccountId || null } }); onClose(true); }, "حُفظت الوثيقة")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="المركبة"><VehicleSelect value={f.vehicleId} onChange={(v) => setF((x: any) => ({ ...x, vehicleId: v }))} /></Field>
        <Field label="الوثيقة"><Select data-doc-kind value={f.kind} onChange={set("kind")}>{opts(meta?.docKinds)}</Select></Field>
        <Field label="الرقم"><Input data-doc-number value={f.number} onChange={set("number")} /></Field>
        <Field label={f.kind === "INSURANCE" ? "شركة التأمين" : "جهة الإصدار"}><Input value={f.issuer} onChange={set("issuer")} /></Field>
        <Field label="تاريخ الإصدار"><Input type="date" value={f.issueDate} onChange={set("issueDate")} /></Field>
        <Field label="تاريخ الانتهاء"><Input type="date" data-doc-expiry value={f.expiryDate} onChange={set("expiryDate")} /></Field>
        <Field label="الرسوم / القسط (شامل الضريبة)"><NumInput data-doc-cost value={f.cost} onChange={set("cost")} /></Field>
        {can("expenses.write") && Number(f.cost) > 0 && <Field label="قيد المصروف — الدفع من" hint="فارغ = يُحفظ المبلغ للمعلومية بلا قيد"><PayAccount value={f.payAccountId} onChange={(v) => setF({ ...f, payAccountId: v })} empty="— لا يُقيَّد الآن —" /></Field>}
        <Field label="ملاحظات" span2><Input value={f.notes} onChange={set("notes")} /></Field>
      </div>
      <p className="small muted">التجديد يُسجَّل وثيقة جديدة، والأحدث انتهاءً من كل نوع هي السارية. التنبيه قبل الانتهاء بثلاثين يوماً.</p>
    </Modal>
  );
}
