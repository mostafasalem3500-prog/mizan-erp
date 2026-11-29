/**
 * 3.66.0 — one calendar for every date field in the program.
 *
 * The fields stay what they are (<input type="date"> and type="month"): typing a date, the keyboard, forms and
 * validation keep working. This host listens for a click on any of them, anywhere, and opens one calendar beside the
 * field: a month grid with the Hijri day under each date (Saudi edition), a month and a year view to jump far, «today»
 * and «clear», the field's own min and max respected, and the arrow keys.
 *
 * Two fields wrapped in an element marked data-date-range (the period filters of lists and reports) open as a range:
 * the days between them are shaded, ready-made periods sit beside the calendar, and choosing the start moves on to the end.
 *
 * On a phone or tablet (coarse pointer) the device's own date wheel is left alone — it is the better tool there.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CFG } from "./shared/country";
import { isEn } from "./i18n";
import { today } from "./lib";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => { const x = new Date(Date.UTC(y, m, d)); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; };
const parts = (s: string) => ({ y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)) - 1, d: Number(s.slice(8, 10)) });
const shift = (s: string, days: number) => { const p = parts(s); return iso(p.y, p.m, p.d + days); };
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
// read when used, not when this file loads: the edition is known only after the configuration arrives
const weekStart = () => (CFG.country === "EG" ? 6 : 0); // Saturday in Egypt, Sunday in Saudi Arabia
const dow = (s: string) => new Date(s + "T00:00:00Z").getUTCDay();
const weekStartOf = (s: string) => shift(s, -((dow(s) - weekStart() + 7) % 7));

// ── names from the browser's own calendar data (no dictionary needed, both languages) ──
const F = new Map<string, Intl.DateTimeFormat | null>();
function fmt(key: string, make: () => Intl.DateTimeFormat) { if (!F.has(key)) { try { F.set(key, make()); } catch { F.set(key, null); } } return F.get(key)!; }
const loc = () => (isEn() ? "en-GB" : "ar-EG-u-nu-latn");
const monthName = (m: number) => fmt("m" + loc(), () => new Intl.DateTimeFormat(loc(), { month: "long", timeZone: "UTC" }))?.format(new Date(Date.UTC(2024, m, 1))) || String(m + 1);
const weekdayName = (d: number) => fmt("w" + loc(), () => new Intl.DateTimeFormat(loc(), { weekday: isEn() ? "short" : "narrow", timeZone: "UTC" }))?.format(new Date(Date.UTC(2024, 8, 1 + d))) || ""; // 1 Sep 2024 is a Sunday
const fullName = (s: string) => fmt("f" + loc(), () => new Intl.DateTimeFormat(loc(), { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }))?.format(new Date(s + "T00:00:00Z")) || s;
function hijriOf(s: string): { d: string; m: string; y: string } | null {
  if (CFG.country !== "SA") return null;
  const f = fmt("h" + (isEn() ? "en" : "ar"), () => { const x = new Intl.DateTimeFormat(isEn() ? "en-GB-u-ca-islamic-umalqura" : "ar-SA-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }); if (x.resolvedOptions().calendar !== "islamic-umalqura") throw new Error("no calendar"); return x; });
  if (!f) return null;
  const p = f.formatToParts(new Date(s + "T12:00:00Z")); const g = (t: string) => p.find((x) => x.type === t)?.value || "";
  return { d: g("day"), m: g("month"), y: g("year") };
}

/** Writes a value into a field React controls, the way typing would. */
export function setFieldValue(el: HTMLInputElement, v: string) {
  if (el.value === v) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Ready-made periods of the range calendar. */
export function presetRange(key: string, td = today()): [string, string] {
  const p = parts(td); const q = Math.floor(p.m / 3) * 3;
  switch (key) {
    case "today": return [td, td];
    case "yesterday": return [shift(td, -1), shift(td, -1)];
    case "week": return [weekStartOf(td), td];
    case "last7": return [shift(td, -6), td];
    case "last30": return [shift(td, -29), td];
    case "month": return [iso(p.y, p.m, 1), td];
    case "prevMonth": return [iso(p.y, p.m - 1, 1), iso(p.y, p.m, 0)];
    case "quarter": return [iso(p.y, q, 1), td];
    case "prevQuarter": return [iso(p.y, q - 3, 1), iso(p.y, q, 0)];
    case "year": return [iso(p.y, 0, 1), td];
    case "prevYear": return [iso(p.y - 1, 0, 1), iso(p.y - 1, 11, 31)];
    default: return ["", ""];
  }
}
const PRESETS: [string, string][] = [["today", "اليوم"], ["yesterday", "أمس"], ["week", "هذا الأسبوع"], ["last7", "آخر 7 أيام"], ["month", "هذا الشهر"], ["prevMonth", "الشهر الماضي"], ["last30", "آخر 30 يوماً"], ["quarter", "هذا الربع"], ["prevQuarter", "الربع الماضي"], ["year", "هذه السنة"], ["prevYear", "السنة الماضية"]];

type Mode = "days" | "months" | "years";
type St = { el: HTMLInputElement; month: boolean; y: number; m: number; mode: Mode; cursor: string; wrap: HTMLElement | null; side: "from" | "to" | null; kbd: boolean };

const fine = () => !window.matchMedia || !window.matchMedia("(pointer: coarse)").matches;
const isField = (t: any): t is HTMLInputElement => t instanceof HTMLInputElement && (t.type === "date" || t.type === "month") && !t.disabled && !t.readOnly && t.dataset.nativePicker === undefined;

export function DatePickerHost() {
  const [st, setSt] = useState<St | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [tick, setTick] = useState(0); // the fields changed under us: draw again
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<St | null>(null); ref.current = st;

  const rangeOf = (wrap: HTMLElement | null) => (wrap ? { from: wrap.querySelector<HTMLInputElement>("[data-range-from]"), to: wrap.querySelector<HTMLInputElement>("[data-range-to]") } : { from: null, to: null });
  const openFor = (el: HTMLInputElement, kbd: boolean) => {
    const month = el.type === "month";
    const td = today();
    const wrap = month ? null : el.closest<HTMLElement>("[data-date-range]");
    const r = rangeOf(wrap);
    const side = wrap && r.from && r.to ? (el === r.to ? "to" : el === r.from ? "from" : null) : null;
    const v = month ? (/^\d{4}-\d{2}$/.test(el.value) ? el.value + "-01" : td) : isDay(el.value) ? el.value : side === "to" && r.from && isDay(r.from.value) ? r.from.value : td;
    const p = parts(v);
    setPos(null);
    setSt({ el, month, y: p.y, m: p.m, mode: month ? "months" : "days", cursor: v, wrap: side ? wrap : null, side, kbd });
  };
  const close = (refocus?: boolean) => { const cur = ref.current; setSt(null); if (refocus && cur) cur.el.focus(); };

  useEffect(() => {
    const click = (e: MouseEvent) => {
      const t = e.target;
      if (!isField(t) || !fine() || e.button !== 0) return;
      e.preventDefault(); // the browser's own picker stays shut
      if (ref.current?.el === t) return;
      openFor(t, false);
    };
    const down = (e: MouseEvent) => {
      const cur = ref.current; if (!cur) return;
      const t = e.target as Node;
      if (box.current?.contains(t) || t === cur.el) return;
      if (isField(t) && fine()) return; // another date field: its own click moves the calendar there
      setSt(null);
    };
    const key = (e: KeyboardEvent) => {
      const cur = ref.current;
      if (cur && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(true); return; }
      const t = e.target;
      if (!isField(t) || !fine()) return;
      if (e.key === "F4" || (e.altKey && e.key === "ArrowDown")) { e.preventDefault(); openFor(t, true); }
      else if (cur && cur.el === t && e.key === "Enter") setSt(null);
    };
    const typed = (e: Event) => { const cur = ref.current; if (!cur) return; if (e.target === cur.el && !cur.month && isDay(cur.el.value)) { const p = parts(cur.el.value); setSt({ ...cur, y: p.y, m: p.m, cursor: cur.el.value }); } else setTick((x) => x + 1); };
    const focus = (e: FocusEvent) => { const cur = ref.current; if (!cur) return; const t = e.target as Node; if (box.current?.contains(t) || t === cur.el) return; const r = rangeOf(cur.wrap); if (t === r.from || t === r.to) return; setSt(null); };
    const moved = () => { if (ref.current) setTick((x) => x + 1); };
    document.addEventListener("click", click, true);
    document.addEventListener("mousedown", down, true);
    window.addEventListener("keydown", key, true);
    document.addEventListener("input", typed, true);
    document.addEventListener("focusin", focus, true);
    window.addEventListener("scroll", moved, true);
    window.addEventListener("resize", moved);
    return () => { document.removeEventListener("click", click, true); document.removeEventListener("mousedown", down, true); window.removeEventListener("keydown", key, true); document.removeEventListener("input", typed, true); document.removeEventListener("focusin", focus, true); window.removeEventListener("scroll", moved, true); window.removeEventListener("resize", moved); };
  }, []);

  // beside the field: under it when there is room, above it otherwise; never off the screen
  useLayoutEffect(() => {
    if (!st || !box.current) return;
    if (!st.el.isConnected) { setSt(null); return; }
    const r = st.el.getBoundingClientRect(), b = box.current.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) { setSt(null); return; }
    const rtl = getComputedStyle(st.el).direction === "rtl" || document.documentElement.dir === "rtl";
    let top = r.bottom + 6; if (top + b.height > window.innerHeight - 8) top = Math.max(8, r.top - b.height - 6);
    let left = rtl ? r.right - b.width : r.left; left = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - b.width - 8));
    if (!pos || Math.abs(pos.top - top) > 0.5 || Math.abs(pos.left - left) > 0.5) setPos({ top, left });
  }, [st, tick, pos]);
  useEffect(() => { if (st?.kbd && pos) box.current?.querySelector<HTMLElement>("[data-dp-cursor]")?.focus(); }, [st?.cursor, st?.kbd, st?.mode, !!pos]);

  if (!st) return null;
  const td = today();
  const r = rangeOf(st.wrap);
  const from = r.from && isDay(r.from.value) ? r.from.value : "", to = r.to && isDay(r.to.value) ? r.to.value : "";
  const value = st.month ? st.el.value : isDay(st.el.value) ? st.el.value : "";
  const min = st.el.min || "", max = st.el.max || "";
  const off = (d: string) => (!!min && d < min.slice(0, d.length)) || (!!max && d > max.slice(0, d.length));

  /** Both ends of a range at once: the wrapper takes them in one step when it listens, else the two fields in turn. */
  const emit = (f: string, t: string) => {
    if (!st.wrap || !r.from || !r.to) return;
    if (st.wrap.dataset.dateRange === "event") st.wrap.dispatchEvent(new CustomEvent("mz-range", { detail: { from: f, to: t } }));
    else { setFieldValue(r.from, f); const toEl = r.to; requestAnimationFrame(() => setFieldValue(toEl, t)); }
  };
  const pick = (d: string) => {
    if (off(d)) return;
    if (st.side && r.from && r.to) {
      if (st.side === "from") { emit(d, to && to < d ? d : to); setSt({ ...st, el: r.to, side: "to", cursor: d }); setTick((x) => x + 1); }
      else { emit(from && from > d ? d : from, d); close(true); }
      return;
    }
    setFieldValue(st.el, d); close(true);
  };
  const pickMonth = (m: number) => { if (st.month) { const v = `${st.y}-${pad(m + 1)}`; if (off(v)) return; setFieldValue(st.el, v); close(true); } else setSt({ ...st, m, mode: "days", cursor: iso(st.y, m, Math.min(parts(st.cursor).d, new Date(Date.UTC(st.y, m + 1, 0)).getUTCDate())) }); };
  const go = (dy: number, dm: number) => { const x = new Date(Date.UTC(st.y + dy, st.m + dm, 1)); setSt({ ...st, y: x.getUTCFullYear(), m: x.getUTCMonth() }); };
  const move = (d: string) => { const p = parts(d); setSt({ ...st, cursor: d, y: p.y, m: p.m, kbd: true }); };
  const keys = (e: React.KeyboardEvent) => {
    if (st.mode !== "days") return;
    const rtl = document.documentElement.dir === "rtl";
    const step: Record<string, number> = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1, ArrowUp: -7, ArrowDown: 7 };
    if (step[e.key] !== undefined) { e.preventDefault(); move(shift(st.cursor, step[e.key])); }
    else if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); const p = parts(st.cursor); const n = e.key === "PageUp" ? -1 : 1; const last = new Date(Date.UTC(p.y, p.m + n + 1, 0)).getUTCDate(); move(iso(p.y, p.m + n, Math.min(p.d, last))); }
    else if (e.key === "Home") { e.preventDefault(); move(weekStartOf(st.cursor)); }
    else if (e.key === "End") { e.preventDefault(); move(shift(weekStartOf(st.cursor), 6)); }
  };

  const first = iso(st.y, st.m, 1), gridStart = weekStartOf(first);
  const days = Array.from({ length: 42 }, (_, i) => shift(gridStart, i));
  const hFirst = hijriOf(first), hLast = hijriOf(iso(st.y, st.m + 1, 0));
  const hTitle = hFirst && hLast ? (hFirst.m === hLast.m ? `${hFirst.m} ${hFirst.y}` : `${hFirst.m} – ${hLast.m} ${hLast.y}`) : "";
  const y0 = Math.floor(st.y / 12) * 12;
  const chosen = st.side ? (st.side === "from" ? from : to) : value;
  const optional = !st.el.required && st.el.dataset.dateRequired === undefined;

  return createPortal(
    <div ref={box} className={"dp" + (st.side ? " dp-range" : "")} role="dialog" aria-label="اختيار التاريخ" data-datepicker={st.side || (st.month ? "month" : "day")} style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, visibility: pos ? "visible" : "hidden" }} onKeyDown={keys} onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== "BUTTON") e.preventDefault(); }}>
      {st.side && <div className="dp-presets" data-dp-presets>
        {PRESETS.map(([k, l]) => { const [f, t] = presetRange(k, td); return <button type="button" key={k} data-dp-preset={k} className={from === f && to === t ? "on" : ""} onClick={() => { emit(f, t); close(true); }}>{l}</button>; })}
        {st.wrap?.dataset.rangeOptional !== undefined && <button type="button" data-dp-preset="all" className={!from && !to ? "on" : ""} onClick={() => { emit("", ""); close(true); }}>كل التواريخ</button>}
      </div>}
      <div className="dp-cal">
        {st.side && <div className="dp-sides"><button type="button" className={st.side === "from" ? "on" : ""} data-dp-side="from" onClick={() => r.from && setSt({ ...st, el: r.from, side: "from" })}><span>من</span><b dir="ltr">{from || "—"}</b></button><button type="button" className={st.side === "to" ? "on" : ""} data-dp-side="to" onClick={() => r.to && setSt({ ...st, el: r.to, side: "to" })}><span>إلى</span><b dir="ltr">{to || "—"}</b></button></div>}
        <div className="dp-head">
          <button type="button" className="dp-nav" aria-label="السابق" data-dp-prev onClick={() => (st.mode === "days" ? go(0, -1) : st.mode === "months" ? go(-1, 0) : go(-12, 0))}>‹</button>
          <button type="button" className="dp-title" data-dp-title onClick={() => setSt({ ...st, mode: st.mode === "days" ? "months" : st.mode === "months" ? "years" : st.month ? "months" : "days" })}>
            {st.mode === "days" ? <>{monthName(st.m)} {st.y}</> : st.mode === "months" ? <>{st.y}</> : <>{y0} – {y0 + 11}</>}<span className="dp-caret">▾</span>
          </button>
          <button type="button" className="dp-nav" aria-label="التالي" data-dp-next onClick={() => (st.mode === "days" ? go(0, 1) : st.mode === "months" ? go(1, 0) : go(12, 0))}>›</button>
        </div>
        {st.mode === "days" && <>
          {hTitle && <div className="dp-hijri" data-dp-hijri>{hTitle}</div>}
          <div className="dp-grid dp-week" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <span key={i}>{weekdayName((weekStart() + i) % 7)}</span>)}</div>
          <div className="dp-grid" data-dp-days>
            {days.map((d) => { const p = parts(d); const h = hijriOf(d); const w = dow(d);
              const inR = st.side && from && to && d > from && d < to;
              const cls = ["dp-day", p.m !== st.m && "out", d === td && "today", (st.side ? d === from || d === to : d === value) && "sel", inR && "in", st.side && d === from && to && from !== to && "start", st.side && d === to && from && from !== to && "end", (w === 5 || w === 6) && "we"].filter(Boolean).join(" ");
              return <button type="button" key={d} className={cls} disabled={off(d)} data-dp-day={d} {...(d === st.cursor ? { "data-dp-cursor": "" } : {})} tabIndex={d === st.cursor ? 0 : -1} aria-label={fullName(d)} aria-pressed={d === chosen} onClick={() => pick(d)}><span>{p.d}</span>{h && <small>{h.d}</small>}</button>; })}
          </div>
        </>}
        {st.mode === "months" && <div className="dp-grid dp-12" data-dp-months>{Array.from({ length: 12 }, (_, m) => { const v = `${st.y}-${pad(m + 1)}`; return <button type="button" key={m} data-dp-month={v} className={"dp-cell" + ((st.month ? value === v : value.slice(0, 7) === v) ? " sel" : "") + (td.slice(0, 7) === v ? " today" : "")} disabled={st.month && off(v)} onClick={() => pickMonth(m)}>{monthName(m)}</button>; })}</div>}
        {st.mode === "years" && <div className="dp-grid dp-12" data-dp-years>{Array.from({ length: 12 }, (_, i) => y0 + i).map((y) => <button type="button" key={y} data-dp-year={y} className={"dp-cell" + (value.slice(0, 4) === String(y) ? " sel" : "") + (td.slice(0, 4) === String(y) ? " today" : "")} onClick={() => setSt({ ...st, y, mode: "months" })}>{y}</button>)}</div>}
        <div className="dp-foot">
          <span className="dp-chosen" data-dp-chosen>{!st.month && chosen ? fullName(chosen) : ""}</span>
          <span className="dp-acts">
            {!st.month && <button type="button" className="btn sm ghost" data-dp-today disabled={off(td)} onClick={() => pick(td)}>اليوم</button>}
            {st.month && <button type="button" className="btn sm ghost" data-dp-today onClick={() => { setFieldValue(st.el, td.slice(0, 7)); close(true); }}>هذا الشهر</button>}
            {optional && !!st.el.value && <button type="button" className="btn sm ghost" data-dp-clear onClick={() => { if (st.side) emit(st.side === "from" ? "" : from, st.side === "to" ? "" : to); else setFieldValue(st.el, ""); close(true); }}>مسح</button>}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
