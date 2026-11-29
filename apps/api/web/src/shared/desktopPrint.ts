/**
 * 3.63.0: kitchen tickets on the station's own printer. The browser can only open the print dialog; the desktop program
 * can print to a named printer without one. Which printer serves which station is a setting of the device (the printers
 * are that PC's), kept in the browser storage of that device.
 */
export type PrinterMap = { auto: boolean; widthMm: number; fallback: string; stations: Record<string, string> };
const KEY = "mz_printers";
type Bridge = { printers: () => Promise<{ name: string; displayName: string; isDefault: boolean }[]>; printHtml: (html: string, opts: { deviceName?: string; widthMm?: number; copies?: number }) => Promise<{ ok: boolean; error?: string }> };
export function printBridge(): Bridge | null {
  const b = (window as any).mizanDesktop;
  return b && typeof b.printHtml === "function" && typeof b.printers === "function" ? (b as Bridge) : null;
}
export function loadPrinterMap(): PrinterMap {
  try { const x = JSON.parse(localStorage.getItem(KEY) || "null"); if (x && typeof x === "object") return { auto: !!x.auto, widthMm: Number(x.widthMm) || 80, fallback: String(x.fallback || ""), stations: x.stations && typeof x.stations === "object" ? x.stations : {} }; } catch { /* blocked storage */ }
  return { auto: false, widthMm: 80, fallback: "", stations: {} };
}
export function savePrinterMap(m: PrinterMap) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* blocked storage */ } }

const esc = (s: any) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);
const TYPE: Record<string, string> = { DINE_IN: "محلي", TAKEAWAY: "سفري", DELIVERY: "توصيل" };
/** One station's ticket as a page of its own (no styles from the program reach the printing window). */
export function ticketHtml(ticket: any, group: { station?: string | null; icon?: string; items: any[] }, widthMm = 80) {
  const at = ticket.at ? new Date(ticket.at).toLocaleString("ar-SA-u-nu-latn-ca-gregory", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "";
  const rows = group.items.map((i: any) => `<tr class="${i.cancel ? "x" : ""}"><td class="q">${i.cancel ? "✕" : ""}${esc(i.qty)}</td><td class="n">${i.cancel ? "إلغاء: " : ""}${esc(i.name)}${i.mods ? `<div class="m">+ ${esc(i.mods)}</div>` : ""}${i.note ? `<div class="m">← ${esc(i.note)}</div>` : ""}</td></tr>`).join("");
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>
@page{margin:0}html,body{margin:0;padding:0}body{width:${widthMm - 6}mm;padding:3mm;font-family:Tahoma,"Segoe UI",Arial,sans-serif;color:#000;font-size:13px}
.c{text-align:center}.st{font-size:17px;font-weight:800;border:2px solid #000;padding:2px 6px;margin:4px 0;text-align:center}.t{font-size:21px;font-weight:800}.o{font-size:15px;font-weight:700}
table{width:100%;border-collapse:collapse;margin-top:6px}td{padding:3px 0;vertical-align:top;border-bottom:1px dashed #000}.q{width:13mm;font-size:19px;font-weight:800}.n{font-size:16px;font-weight:700}.m{font-size:13px;font-weight:400}
.x td{text-decoration:line-through}.f{display:flex;justify-content:space-between;margin-top:3px}.nt{margin-top:6px;font-weight:700}
</style></head><body>${group.station ? `<div class="st">${esc(group.station)}</div>` : ""}<div class="c t">${esc(ticket.tableName || TYPE[ticket.type] || "")}</div><div class="c o">طلب #${esc(ticket.number)} · ${esc(TYPE[ticket.type] || "")}</div><div class="f"><span>${esc(at)}</span><span>${esc(ticket.waiter || "")}</span></div><table>${rows}</table>${ticket.notes ? `<div class="nt">ملاحظة: ${esc(ticket.notes)}</div>` : ""}</body></html>`;
}
/**
 * Sends each station's part of a ticket to its printer. Returns what went where; `handled` is false when this device
 * is not set up for it (no desktop program, or automatic printing is off) and the caller shows the ticket instead.
 */
export async function printKitchenTicket(ticket: any, force = false): Promise<{ handled: boolean; printed: { station: string; printer: string }[]; failed: { station: string; error: string }[] }> {
  const b = printBridge(); const m = loadPrinterMap();
  if (!b || (!m.auto && !force)) return { handled: false, printed: [], failed: [] };
  const groups: any[] = ticket.stations?.length ? ticket.stations : [{ station: null, stationId: null, items: ticket.items || [] }];
  const printed: { station: string; printer: string }[] = [], failed: { station: string; error: string }[] = [];
  for (const g of groups) {
    if (!g.items?.length) continue;
    const printer = (g.stationId && m.stations[g.stationId]) || m.fallback;
    const name = g.station || "المطبخ";
    if (!printer) { failed.push({ station: name, error: "لم تُحدَّد طابعة" }); continue; }
    try { const r = await b.printHtml(ticketHtml(ticket, g, m.widthMm), { deviceName: printer, widthMm: m.widthMm }); if (r?.ok) printed.push({ station: name, printer }); else failed.push({ station: name, error: r?.error || "تعذّرت الطباعة" }); }
    catch (e: any) { failed.push({ station: name, error: e?.message || "تعذّرت الطباعة" }); }
  }
  return { handled: printed.length > 0 || failed.length > 0, printed, failed };
}
