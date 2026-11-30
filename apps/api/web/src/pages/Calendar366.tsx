/**
 * 3.66.0 — the business calendar: one month with everything that has a date ahead of it — tasks and activities,
 * invoices falling due, cheques, recurring documents, employees' documents and leaves, documents that expire,
 * subscription renewals, rental deliveries and returns. A day opens its list; a task is added on any day.
 */
import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, Loading, Modal, Field, Input, Select, money, today } from "../lib";
import { CFG, CUR } from "../shared/country";
import { hijri } from "../shared/hijri";
import { isEn } from "../i18n";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => { const x = new Date(Date.UTC(y, m, d)); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; };
const weekStart = () => (CFG.country === "EG" ? 6 : 0);
const loc = () => (isEn() ? "en-GB" : "ar-EG-u-nu-latn");
const monthTitle = (y: number, m: number) => new Intl.DateTimeFormat(loc(), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m, 1)));
const dayTitle = (s: string) => new Intl.DateTimeFormat(loc(), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(s + "T00:00:00Z"));
const weekday = (i: number) => new Intl.DateTimeFormat(loc(), { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 8, 1 + i)));
const hDay = (s: string) => (CFG.country === "SA" ? hijri(s, "short").slice(0, 2) : "");
const HIDE_KEY = "mz_cal_hide";

export function CalendarPage() {
  const { me } = useCompanyContext();
  const { run, busy } = useAction();
  const td = today();
  const [ym, setYm] = useState(td.slice(0, 7));
  const [sel, setSel] = useState(td);
  const [hide, setHide] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(HIDE_KEY) || "[]"); } catch { return []; } });
  const [task, setTask] = useState<any>(null);
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1;
  const first = iso(y, m, 1);
  const lead = (new Date(first + "T00:00:00Z").getUTCDay() - weekStart() + 7) % 7;
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => iso(y, m, 1 - lead + i)), [ym]);
  const { data: d, reload } = useFetch<any>("/calendar" + q({ from: days[0], to: days[41] }), [ym]);
  const members = useFetch<any>(task ? "/tasks?status=OPEN&mine=1" : null);
  const shown = (d?.events || []).filter((e: any) => !hide.includes(e.type));
  const by = useMemo(() => { const g: Record<string, any[]> = {}; for (const e of shown) (g[e.date] ||= []).push(e); return g; }, [d, hide.join()]);
  const tone = (t: string) => d?.types.find((x: any) => x.key === t)?.tone || "gray";
  const icon = (t: string) => d?.types.find((x: any) => x.key === t)?.icon || "•";
  const toggle = (k: string) => { const next = hide.includes(k) ? hide.filter((x) => x !== k) : [...hide, k]; setHide(next); try { localStorage.setItem(HIDE_KEY, JSON.stringify(next)); } catch { /* private mode */ } };
  const go = (n: number) => { const x = new Date(Date.UTC(y, m + n, 1)); setYm(`${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}`); };
  const list = by[sel] || [];
  const inMonth = shown.filter((e: any) => e.date.slice(0, 7) === ym);
  const sum = (t: string) => inMonth.filter((e: any) => e.type === t).reduce((a: number, e: any) => a + (e.amount || 0), 0);
  return (
    <div className="grid" data-calendar-page>
      <div className="card"><div className="card-h" style={{ flexWrap: "wrap", gap: 10 }}>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn sm" data-cal-prev aria-label="الشهر السابق" onClick={() => go(-1)}>‹</button>
          <h3 style={{ margin: 0, minWidth: 150, textAlign: "center" }} data-cal-title>{monthTitle(y, m)}</h3>
          <button className="btn sm" data-cal-next aria-label="الشهر التالي" onClick={() => go(1)}>›</button>
          <button className="btn sm ghost" data-cal-today onClick={() => { setYm(td.slice(0, 7)); setSel(td); }}>اليوم</button>
          <Input type="month" data-cal-month value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} style={{ width: 150 }} aria-label="الانتقال إلى شهر" />
        </div>
        <div className="row" style={{ gap: 14 }}>
          {d?.types.some((t: any) => t.key === "receivable") && !hide.includes("receivable") && <span className="small">يستحق على العملاء في الشهر: <b className="num pos-val" data-cal-ar>{money(sum("receivable"))}</b></span>}
          {d?.types.some((t: any) => t.key === "payable") && !hide.includes("payable") && <span className="small">يستحق للموردين: <b className="num neg-val" data-cal-ap>{money(sum("payable"))}</b></span>}
          <button className="btn primary sm" data-cal-new onClick={() => setTask({ title: "", dueDate: sel, assignedTo: "", priority: "NORMAL" })}>＋ مهمة</button>
        </div>
      </div>
      {d && <div className="card-b row" style={{ gap: 6, flexWrap: "wrap", paddingBottom: 0 }} data-cal-types>{d.types.map((t: any) => <button key={t.key} data-cal-type={t.key} className={"chip cal-chip tone-" + t.tone + (hide.includes(t.key) ? " off" : " on")} aria-pressed={!hide.includes(t.key)} onClick={() => toggle(t.key)}>{t.icon} {t.name} <b className="num">{t.n}</b></button>)}</div>}
      <div className="card-b">
        {!d ? <Loading /> : <div className="cal" data-cal-grid>
          {Array.from({ length: 7 }, (_, i) => <div key={i} className="cal-wd">{weekday((weekStart() + i) % 7)}</div>)}
          {days.map((day) => { const ev = by[day] || []; const dd = Number(day.slice(8)); const w = new Date(day + "T00:00:00Z").getUTCDay();
            return <button key={day} type="button" data-cal-day={day} className={"cal-day" + (day.slice(0, 7) !== ym ? " out" : "") + (day === td ? " today" : "") + (day === sel ? " sel" : "") + (w === 5 || w === 6 ? " we" : "")} onClick={() => setSel(day)} onDoubleClick={() => setTask({ title: "", dueDate: day, assignedTo: "", priority: "NORMAL" })}>
              <span className="cal-num"><b>{dd}</b>{hDay(day) && <small>{Number(hDay(day))}</small>}</span>
              {ev.slice(0, 3).map((e: any, i: number) => <span key={i} className={"cal-ev tone-" + tone(e.type) + (e.done ? " done" : "") + (e.late ? " late" : "")} title={e.title}>{icon(e.type)} {e.title}</span>)}
              {ev.length > 3 && <span className="cal-more">+{ev.length - 3} أخرى</span>}
              {ev.length > 0 && <span className="cal-dots" aria-hidden="true">{ev.slice(0, 5).map((e: any, i: number) => <i key={i} className={"tone-" + tone(e.type)} />)}</span>}
            </button>; })}
        </div>}
      </div></div>
      <div className="card" data-cal-list><div className="card-h"><h3>{dayTitle(sel)} {CFG.country === "SA" && <span className="small muted">{hijri(sel)}</span>}</h3><span className="small muted">{list.length ? `${list.length} موعد` : ""}</span></div><div className="card-b">
        {!list.length ? <div className="muted small">لا مواعيد في هذا اليوم. اضغط «＋ مهمة» لإضافة واحدة، أو انقر اليوم مرتين.</div> : <div className="rp-list" style={{ marginTop: 0 }}>{list.map((e: any, i: number) => <div key={i} className={"cal-row tone-" + tone(e.type)} data-cal-event={e.type}>
          <span className="rp-ic">{icon(e.type)}</span>
          <div className="grow"><div><b className={e.done ? "muted" : ""} style={e.done ? { textDecoration: "line-through" } : undefined}>{e.title}</b>{e.late && <span className="badge red" style={{ marginInlineStart: 6 }}>متأخر</span>}{e.done && <span className="badge green" style={{ marginInlineStart: 6 }}>تم</span>}</div>{e.sub && <div className="small muted">{e.sub}</div>}</div>
          {e.amount ? <b className="num">{money(e.amount)} <span className="small muted">{CUR()}</span></b> : null}
          {e.type === "task" && !e.done && e.id && <button className="btn sm" data-cal-done disabled={busy} onClick={() => run(async () => { await api(`/activities/${e.id}/done`, { body: {} }); reload(); window.dispatchEvent(new Event("mz-tasks")); })}>✔ تم</button>}
          {e.to && <Link className="btn sm ghost" to={e.to}>فتح ←</Link>}
        </div>)}</div>}
      </div></div>
      {task && <Modal narrow title="مهمة جديدة" onClose={() => setTask(null)} footer={<><button className="btn" onClick={() => setTask(null)}>إلغاء</button><button className="btn primary" data-cal-task-save disabled={busy || !task.title.trim()} onClick={() => run(async () => { await api("/tasks", { body: { title: task.title, dueDate: task.dueDate, priority: task.priority, assignedTo: task.assignedTo || null } }); const day = task.dueDate; setTask(null); setSel(day); if (day.slice(0, 7) !== ym) setYm(day.slice(0, 7)); reload(); window.dispatchEvent(new Event("mz-tasks")); }, "أُضيفت المهمة")}>حفظ</button></>}>
        <div className="grid" data-cal-task>
          <Field label="المهمة"><Input autoFocus data-cal-task-title value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} placeholder="مثال: متابعة تجديد السجل التجاري" /></Field>
          <Field label="التاريخ"><Input type="date" data-cal-task-date value={task.dueDate} onChange={(e) => setTask({ ...task, dueDate: e.target.value })} /></Field>
          <Field label="المسؤول"><Select value={task.assignedTo} onChange={(e) => setTask({ ...task, assignedTo: e.target.value })}><option value="">أنا ({me.user.fullName})</option>{(members.data?.members || []).filter((x: any) => x.id !== me.user.id).map((x: any) => <option key={x.id} value={x.id}>{x.fullName}</option>)}</Select></Field>
          <Field label="الأولوية"><Select value={task.priority} onChange={(e) => setTask({ ...task, priority: e.target.value })}><option value="NORMAL">عادية</option><option value="HIGH">عاجلة</option><option value="LOW">منخفضة</option></Select></Field>
        </div>
      </Modal>}
    </div>
  );
}
