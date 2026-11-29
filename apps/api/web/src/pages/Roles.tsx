/**
 * 3.61.0: the roles of the establishment and what each may do — the built-in roles, and roles the establishment defines
 * itself (sections read and written, special powers, limits on saved documents, hidden screens, the first screen).
 * And «my establishments»: more than one company under the same account.
 */
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, useFetch, useAction, useCompanyContext, Loading, Modal, Field, Input, Select, NumInput, confirmDlg, session } from "../lib";
import { NAV_TREE } from "../nav";
import { CFG } from "../shared/country";

type Role = { key: string; id?: string; name: string; description?: string | null; perms: string[]; limits: string[]; backdateDays: number | null; hidden: string[]; landing: string | null; posOnly: boolean; custom: boolean; members: number };
const holds = (perms: string[], p: string) => perms.includes("*") || perms.includes(p) || (p.endsWith(".read") && perms.includes("*.read")) || (p === "hr.read" && perms.includes("accounting.read")) || (p === "hr.write" && perms.includes("accounting.write"));

/** One line that says what a role does, for the list. */
function summary(r: Role, cat: any) {
  if (r.perms.includes("*")) return "كل الصلاحيات";
  const w = cat.sections.filter((s: any) => s.write && holds(r.perms, s.write)).map((s: any) => s.ar);
  const rd = cat.sections.filter((s: any) => s.read && holds(r.perms, s.read)).length;
  return `${w.length ? "يُدخل ويعدّل: " + w.join("، ") : "لا يُدخل شيئاً"} · يطّلع على ${rd} قسماً`;
}

export function RolesPage() {
  const { me, can, reload: reloadMe } = useCompanyContext();
  const { data, reload } = useFetch<any>("/roles");
  const { run, busy } = useAction();
  const [edit, setEdit] = useState<{ role: any; readOnly: boolean } | null>(null);
  const manager = me.superAdmin || ["OWNER", "ADMIN"].includes(me.role);
  if (!data) return <Loading />;
  const cat = data.catalogue;
  const blank = { name: "", description: "", perms: ["dashboard.read"], limits: [], backdateDays: null, hidden: [], landing: null, posOnly: false };
  const copyOf = (r: Role) => ({ ...blank, name: r.name + " (معدّل)", description: "", perms: [...cat.sections.flatMap((s: any) => [s.read, s.write]), ...cat.powers.map((x: any) => x.key)].filter((x: string) => x && holds(r.perms, x) && (me.role === "OWNER" || me.superAdmin || !["settings.write", "users.write"].includes(x))), limits: [...r.limits], backdateDays: r.backdateDays, landing: r.landing, posOnly: r.posOnly });
  const row = (r: Role) => (
    <tr key={r.key} data-role-row={r.key}>
      <td><b>{r.name}</b>{r.posOnly && <span className="badge teal" style={{ marginInlineStart: 6 }}>شاشة البيع فقط</span>}{r.description && <div className="small muted">{r.description}</div>}</td>
      <td className="small">{summary(r, cat)}</td>
      <td className="small">{cat.powers.filter((x: any) => holds(r.perms, x.key)).map((x: any) => x.ar).join("، ") || "—"}</td>
      <td className="small">{[...r.limits.map((l) => cat.limits.find((x: any) => x.key === l)?.ar || l), r.backdateDays !== null ? `لا يؤرّخ أقدم من ${r.backdateDays} يوماً` : "", r.hidden.length ? `${r.hidden.length} شاشة مخفية` : ""].filter(Boolean).join(" · ") || "—"}</td>
      <td className="num">{r.members}</td>
      <td style={{ whiteSpace: "nowrap" }}>
        {r.custom && manager ? <><button className="btn sm" data-role-edit onClick={() => setEdit({ role: r, readOnly: false })}>تعديل</button> <button className="btn sm ghost" disabled={busy} onClick={() => confirmDlg(`حذف الدور «${r.name}»؟`) && run(async () => { await api(`/roles/${r.id}`, { method: "DELETE" }); reload(); reloadMe(); }, "حُذف الدور")}>حذف</button></>
          : <><button className="btn sm" onClick={() => setEdit({ role: r, readOnly: true })}>عرض</button>{manager && !r.perms.includes("*") && <> <button className="btn sm ghost" data-role-copy onClick={() => setEdit({ role: copyOf(r), readOnly: false })}>نسخه كدور جديد</button></>}</>}
      </td>
    </tr>
  );
  const head = <thead><tr><th>الدور</th><th>ما يفعله</th><th>صلاحيات خاصة</th><th>قيود</th><th>مستخدمون</th><th /></tr></thead>;
  return (
    <div data-roles-page>
      <div className="card"><div className="card-h"><h3>أدوار المنشأة</h3>{manager && can("users.write") && <button className="btn primary sm" data-role-new onClick={() => setEdit({ role: blank, readOnly: false })}>＋ دور جديد</button>}</div>
        <div className="card-b">
          <div className="alert info small">لكل مستخدم دور يحدد ما يراه وما يُدخله وما يعتمده. اختر دوراً جاهزاً، أو عرّف دوراً خاصاً بمنشأتك: الأقسام التي يطّلع عليها والتي يُدخل فيها، ما يعتمده، ما يُمنع عنه (الحذف، الإلغاء، تعديل المحفوظ، الرجوع بالتاريخ)، والشاشات التي تُخفى عنه. يُسنَد الدور للمستخدم من «المستخدمون والصلاحيات». الخادم يتحقق من كل عملية، فإخفاء الشاشة ليس هو الحماية.</div>
          {data.custom.length > 0 && <><h4>أدوار عرّفتها المنشأة</h4><div className="table-wrap"><table className="tbl" data-roles-custom>{head}<tbody>{data.custom.map(row)}</tbody></table></div></>}
          <h4 className="mt">الأدوار الجاهزة</h4>
          <div className="table-wrap"><table className="tbl" data-roles-builtin>{head}<tbody>{data.builtin.map(row)}</tbody></table></div>
        </div>
      </div>
      {edit && <RoleEditor role={edit.role} readOnly={edit.readOnly} cat={cat} owner={me.role === "OWNER" || me.superAdmin} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); reloadMe(); }} />}
    </div>
  );
}

function RoleEditor({ role, readOnly, cat, owner, onClose, onSaved }: { role: any; readOnly: boolean; cat: any; owner: boolean; onClose: () => void; onSaved: () => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState<any>({ ...role, perms: [...role.perms], limits: [...role.limits], hidden: [...(role.hidden || [])] });
  const [showScreens, setShowScreens] = useState((role.hidden || []).length > 0);
  const has = (p: string) => holds(f.perms, p);
  const toggle = (p: string, on: boolean, s?: any) => {
    let perms = f.perms.filter((x: string) => x !== p);
    if (on) perms.push(p);
    // entering in a section needs reading it; no longer reading it stops entering
    if (s && on && p === s.write && s.read && !perms.includes(s.read)) perms.push(s.read);
    if (s && !on && p === s.read && s.write) perms = perms.filter((x: string) => x !== s.write);
    setF({ ...f, perms, posOnly: f.posOnly && perms.includes("pos.use") });
  };
  const flip = (k: "limits" | "hidden", v: string, on: boolean) => setF({ ...f, [k]: on ? [...f[k].filter((x: string) => x !== v), v] : f[k].filter((x: string) => x !== v) });
  // screens the role would see, by menu group
  const groups = NAV_TREE.filter((g) => !["home"].includes(g.key)).map((g) => ({ g, items: (g.items || []).filter((i) => !i.action && !(i.sa && CFG.country !== "SA") && !(i.eg && CFG.country !== "EG") && has(i.perm) && !["/account", "/companies"].includes(i.to)) })).filter((x) => (x.g.to ? has(x.g.perm!) : x.items.length > 0));
  const landings = groups.flatMap((x) => (x.g.to ? [{ to: x.g.to, label: x.g.label }] : x.items.map((i) => ({ to: i.to, label: `${x.g.label} ‹ ${i.label}` })))).filter((x) => !f.hidden.includes(x.to));
  const save = () => run(async () => {
    const body = { name: f.name, description: f.description, perms: f.perms, limits: f.limits, backdateDays: f.backdateDays === "" ? null : f.backdateDays, hidden: f.hidden, landing: f.landing, posOnly: f.posOnly };
    if (role.id) await api(`/roles/${role.id}`, { method: "PUT", body }); else await api("/roles", { body });
    onSaved();
  }, "حُفظ الدور");
  const dis = readOnly;
  return (
    <Modal wide title={readOnly ? `الدور: ${role.name}` : role.id ? `تعديل الدور: ${role.name}` : "دور جديد"} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{readOnly ? "إغلاق" : "إلغاء"}</button>{!readOnly && <button className="btn primary" data-role-save disabled={busy} onClick={save}>حفظ الدور</button>}</>}>
      <div data-role-editor>
        {!readOnly && <div className="grid"><Field label="اسم الدور"><Input data-role-name value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="مثال: محاسب الموردين" /></Field><Field label="وصف مختصر"><Input value={f.description || ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>}
        <h4>الأقسام</h4>
        <div className="table-wrap"><table className="tbl" data-role-matrix><thead><tr><th>القسم</th><th>يطّلع</th><th>يُدخل ويعدّل</th></tr></thead><tbody>
          {cat.sections.map((s: any) => { const lock = !owner && ["settings", "users"].includes(s.key); return (
            <tr key={s.key}>
              <td>{s.ar}</td>
              <td>{s.read ? <input type="checkbox" aria-label={`${s.ar}: يطّلع`} data-perm={s.read} disabled={dis} checked={has(s.read)} onChange={(e) => toggle(s.read, e.target.checked, s)} /> : "—"}</td>
              <td>{s.write ? <input type="checkbox" aria-label={`${s.ar}: يُدخل ويعدّل`} data-perm={s.write} disabled={dis || lock} title={lock ? "يمنحها المالك فقط" : undefined} checked={has(s.write)} onChange={(e) => toggle(s.write, e.target.checked, s)} /> : "—"}</td>
            </tr>); })}
        </tbody></table></div>
        <div className="grid c2 mt">
          <div><h4>صلاحيات خاصة</h4>
            {cat.powers.map((x: any) => <label key={x.key} className="row" style={{ gap: 8, marginBottom: 6 }}><input type="checkbox" data-perm={x.key} disabled={dis} checked={has(x.key)} onChange={(e) => toggle(x.key, e.target.checked)} /> {x.ar}</label>)}
            <div className="hint">الصلاحية الخاصة تكفي وحدها: المراجع يعتمد القيد دون أن يكون له إدخال في المحاسبة.</div>
          </div>
          <div><h4>قيود على ما حُفظ</h4>
            {cat.limits.map((x: any) => <label key={x.key} className="row" style={{ gap: 8, marginBottom: 6 }}><input type="checkbox" data-limit={x.key} disabled={dis} checked={f.limits.includes(x.key)} onChange={(e) => flip("limits", x.key, e.target.checked)} /> {x.ar}</label>)}
            <Field label="لا يؤرّخ أقدم من (يوم)" hint="فارغ = بلا حد. 0 = تاريخ اليوم فقط."><NumInput data-role-backdate disabled={dis} value={f.backdateDays ?? ""} onChange={(e) => setF({ ...f, backdateDays: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
          </div>
        </div>
        <h4 className="mt">الشاشات</h4>
        <label className="row" style={{ gap: 8, marginBottom: 6 }}><input type="checkbox" data-role-posonly disabled={dis || !has("pos.use")} checked={!!f.posOnly} onChange={(e) => setF({ ...f, posOnly: e.target.checked })} /> شاشة البيع فقط — يفتح البرنامج على نقطة البيع ولا يرى قائمة ولا شاشة أخرى (لأجهزة الكاشير)</label>
        {!f.posOnly && <>
          <Field label="الشاشة التي تُفتح بعد الدخول"><Select data-role-landing disabled={dis} value={f.landing || ""} onChange={(e) => setF({ ...f, landing: e.target.value || null })}><option value="">لوحة المؤشرات</option>{landings.map((l) => <option key={l.to} value={l.to}>{l.label}</option>)}</Select></Field>
          <button type="button" className="btn sm ghost" data-role-screens onClick={() => setShowScreens(!showScreens)}>{showScreens ? "▾" : "◂"} إخفاء شاشات بعينها {f.hidden.length > 0 && <span className="badge amber">{f.hidden.length}</span>}</button>
          {showScreens && <div className="mt" data-role-hidden>
            <div className="hint">القائمة تعرض ما تسمح به أقسام الدور. أزل العلامة عمّا تريد إخفاءه من القائمة ومنع فتحه.</div>
            {groups.map(({ g, items }) => { const gk = g.to ? g.to : "g:" + g.key; const goff = f.hidden.includes(gk); return (
              <div key={g.key} style={{ marginTop: 8 }}>
                <label className="row" style={{ gap: 8, fontWeight: 600 }}><input type="checkbox" data-screen={gk} disabled={dis} checked={!goff} onChange={(e) => flip("hidden", gk, !e.target.checked)} /> {g.ic} {g.label}</label>
                {!g.to && !goff && <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", paddingInlineStart: 26 }}>{items.map((i) => <label key={i.to} className="row small" style={{ gap: 6 }}><input type="checkbox" data-screen={i.to} disabled={dis} checked={!f.hidden.includes(i.to)} onChange={(e) => flip("hidden", i.to, !e.target.checked)} /> {i.label}</label>)}</div>}
              </div>); })}
          </div>}
        </>}
      </div>
    </Modal>
  );
}

const PLAN: Record<string, string> = { TRIAL: "تجريبية", BASIC: "الأساسية", PRO: "الاحترافية", ENTERPRISE: "المؤسسات" };

/** More than one company under the same account: each with its own books, users, numbering and subscription. */
export function CompaniesPage() {
  const { me, reload } = useCompanyContext();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const [f, setF] = useState<any>({ nameAr: "", vatNumber: "", city: "" });
  const go = (companyId: string) => run(async () => { const r = await api("/auth/switch", { body: { companyId } }); session.token = r.token; await reload(); nav("/"); });
  const roleName = (c: any) => (c.id === me.company.id ? me.roles?.[c.role] : null) || ({ OWNER: "المالك", ADMIN: "مدير النظام" } as any)[c.role] || (String(c.role).startsWith("R:") ? "دور خاص" : me.roles?.[c.role] || c.role);
  return (
    <div className="grid c2" data-companies-page>
      <div className="card"><div className="card-h"><h3>منشآتي <span className="muted small">({me.companies.length})</span></h3></div><div className="card-b">
        <div className="table-wrap"><table className="tbl" data-companies><thead><tr><th>المنشأة</th><th>دوري</th><th>الخطة</th><th /></tr></thead><tbody>
          {me.companies.map((c: any) => <tr key={c.id} data-company={c.id}><td><b>{c.nameAr}</b></td><td>{roleName(c)}</td><td>{PLAN[c.plan] || c.plan}</td><td>{c.id === me.company.id ? <span className="badge green">المفتوحة الآن</span> : <button className="btn sm" data-company-open disabled={busy} onClick={() => go(c.id)}>فتحها</button>}</td></tr>)}
        </tbody></table></div>
        <div className="hint mt">التنقل بين المنشآت من القائمة أعلى الشاشة أيضاً، دون تسجيل خروج.</div>
      </div></div>
      <div className="card"><div className="card-h"><h3>＋ منشأة جديدة</h3></div><div className="card-b">
        <div className="alert info small">كل منشأة مستقلة تماماً: دليل حسابات وقيود وأصناف وعملاء ومستخدمون وترقيم واشتراك خاص بها. لا تختلط بياناتها ببيانات منشأة أخرى، وتدخل إليها كلها بالحساب نفسه وأنت مالكها.{CFG.desktop ? " في نسخة سطح المكتب الفترة التجريبية واحدة للجهاز، وكل منشأة تحتاج ترخيصها." : ""}</div>
        <Field label="اسم المنشأة"><Input data-company-name value={f.nameAr} onChange={(e) => setF({ ...f, nameAr: e.target.value })} /></Field>
        <div className="grid"><Field label={CFG.taxIdLabel || "الرقم الضريبي"} hint="اختياري — يُكمل لاحقاً من الإعدادات"><Input dir="ltr" value={f.vatNumber} onChange={(e) => setF({ ...f, vatNumber: e.target.value })} /></Field><Field label="المدينة"><Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field></div>
        <button className="btn primary mt" data-company-create disabled={busy || !f.nameAr.trim()} onClick={() => run(async () => { const r = await api("/auth/companies", { body: { nameAr: f.nameAr.trim(), vatNumber: f.vatNumber || undefined, city: f.city || undefined } }); session.token = r.token; await reload(); nav("/"); }, "أُنشئت المنشأة وفُتحت")}>إنشاء المنشأة وفتحها</button>
      </div></div>
    </div>
  );
}
