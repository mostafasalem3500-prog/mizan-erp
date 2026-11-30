import { pool } from "../db/pool";
import { IS_DESKTOP, ASSOC } from "./country";

/**
 * 3.67.0 — the demo edition. A public link opens the showcase establishment (the one behind DEMO_EMAIL) for viewing
 * only, with no sign-in: nothing can be added or changed through it. Off where there is no showcase account, on the
 * desktop edition, on the associations edition (its own front), or with DEMO_VIEW=0.
 */
export const demoViewEnabled = () => !!(process.env.DEMO_EMAIL || "").trim() && process.env.DEMO_VIEW !== "0" && !IS_DESKTOP && !ASSOC;

let cache: { at: number; value: { userId: string; companyId: string; name: string } | null } | null = null;
/** The showcase user and his establishment (looked up at most once a minute). */
export async function showcase(): Promise<{ userId: string; companyId: string; name: string } | null> {
  if (!demoViewEnabled()) return null;
  if (cache && Date.now() - cache.at < 60000) return cache.value;
  const email = (process.env.DEMO_EMAIL || "").trim().toLowerCase();
  const r = (await pool.query(
    `SELECT u.id AS user_id, c.id AS company_id, c.name_ar FROM users u JOIN memberships m ON m.user_id=u.id AND m.is_active JOIN companies c ON c.id=m.company_id
     WHERE lower(u.email)=$1 AND u.is_active IS NOT FALSE ORDER BY m.created_at LIMIT 1`, [email])).rows[0];
  cache = { at: Date.now(), value: r ? { userId: r.user_id, companyId: r.company_id, name: r.name_ar } : null };
  return cache.value;
}
export const forgetShowcase = () => { cache = null; };
