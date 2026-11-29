/**
 * 3.64.0: paying the card part of a sale on a linked terminal. Which terminal a till uses is a setting of the device.
 * A provider on the internet is called by the server; a provider's program on this PC is called by the desktop program
 * (a page in a browser may only call its own server) and its answer is sent to the server to be read.
 */
import { api } from "../lib";

const KEY = "mz_terminal";
export const deviceTerminal = (): string => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
export const setDeviceTerminal = (id: string) => { try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* blocked storage */ } };
type Bridge = { terminalRequest: (req: any) => Promise<{ ok: boolean; status?: number; body?: string; error?: string }> };
export function terminalBridge(): Bridge | null { const b = (window as any).mizanDesktop; return b && typeof b.terminalRequest === "function" ? (b as Bridge) : null; }

/** Sends the amount to the terminal and resolves with the finished payment (approved, declined, error). */
export async function chargeOnTerminal(terminalId: string, amount: number, test = false): Promise<any> {
  const r = test ? await api(`/pos/terminals/${terminalId}/test`, { body: { amount } }) : await api("/pos/terminal-payments", { body: { terminalId, amount } });
  if (!r.request) return r.payment;
  const b = terminalBridge();
  if (!b) { await api(`/pos/terminal-payments/${r.payment.id}/cancel`, { body: {} }).catch(() => undefined); return { ...r.payment, status: "ERROR", message: "هذا الجهاز مربوط ببرنامج على حاسب الكاشير: استخدم برنامج ميزان على ويندوز لا المتصفح" }; }
  let res: any;
  try { res = await b.terminalRequest(r.request); } catch (e: any) { res = { ok: false, error: e?.message || "تعذّر الاتصال ببرنامج الجهاز" }; }
  return (await api(`/pos/terminal-payments/${r.payment.id}/result`, { body: { ok: !!res.ok && !res.error, body: res.body ?? null, error: res.error || null } })).payment;
}
/** Cancels a payment that is still waiting; for a local program the cancel request is passed to it too. */
export async function cancelOnTerminal(paymentId: string) {
  const r = await api(`/pos/terminal-payments/${paymentId}/cancel`, { body: {} }).catch(() => null);
  const b = terminalBridge();
  if (r?.request && b) b.terminalRequest(r.request).catch(() => undefined);
}
