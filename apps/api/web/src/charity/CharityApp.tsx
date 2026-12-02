/** Separate interface for charities / non-profit associations, served at /charity on the same ledger. */
import { FinalAccountsPage } from "../pages/Round27";
import React, { createContext, useContext, useEffect, useState } from "react";
import { Routes, Route, NavLink, Navigate, useLocation, useNavigate } from "react-router-dom";
import { api, AppCtx, BaseCtx, useFetch } from "../lib";
import { DocumentsPage, DocumentView } from "../pages/Documents";
import { PayrollPage } from "../pages/Payroll";
import { CollectionsPage } from "../pages/Collections";
import { CharityDashboard, ReceiptsPage, DisbursementsPage, RequestsPage, BatchesPage, DailyPage, ArchivePage, ProjectsPage, PeoplePage, BudgetPage, ActivitiesPage } from "./pages";
import { TemplatesCenter, CharitySettingsPage, BlankFormsPage } from "./TemplatesCenter";
import { CustodyPage, PurchasesPage, RefundsPage } from "./pages2";
import { SponsorshipsPage, InkindPage, VolunteersPage } from "./pages3";
import { TreasuryPage, JournalView } from "../pages/Round20";
import { ZakatFundPage } from "./pages4";
import { CharityIndicatorsPage } from "../pages/Round25";
import { MembersPage, SharesPage, VouchersPage } from "./pages5";
import { ClosingPage, ClosingBell, DailyArchivePage, BackupsPage } from "./pages6";
import { GovernancePage, GrantsPage, NpoStatementsPage, DonationStorePage, IntegrationAuditPage } from "./pages7";
import { AnnualReportPage, DonorRetentionPage, HijriSeasonsPage } from "./pages8";
import { CFG, BASE_TITLE } from "../shared/country";
import { DEFAULT_LOGO, DEFAULT_NAME, DEFAULT_LICENSE } from "./templates";
import "./charity.css";

/** The association's logo becomes the tab icon while inside /charity; the Mizan icon comes back on leave. */
function swapFavicon(href: string) {
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]'));
  const prev = links.map((l) => [l, l.href, l.type] as const);
  links.forEach((l) => { l.href = href; l.type = "image/png"; });
  return () => prev.forEach(([l, h, t]) => { l.href = h; l.type = t; });
}

import { ChCtx, useCharity } from "./ctx";
export { ChCtx, useCharity };

export const CH_NAV: any[] = [
  { group: "الرئيسية" },
  { to: "/charity", ic: "▦", label: "لوحة المؤشرات", perm: "payments.read" },
  { group: "الإيرادات والتبرعات" },
  { to: "/charity/receipts", ic: "💚", label: "سندات القبض والتبرعات", coopLabel: "سندات القبض", perm: "payments.read" },
  { to: "/charity/donors", ic: "🤝", label: "العملاء المتبرعون", coopLabel: "المتبرعون والداعمون", perm: "partners.read" },
  { to: "/charity/collections", ic: "📞", label: "التحصيل", perm: "sales.read" },
  { to: "/charity/sponsorships", ic: "🤲", label: "الكفالات", perm: "payments.read", nonProfit: true },
  { to: "/charity/inkind", ic: "📦", label: "التبرعات العينية", perm: "payments.read", nonProfit: true },
  { to: "/charity/store", ic: "🛒", label: "متجر التبرعات (سلة)", perm: "payments.read", nonProfit: true },
  { to: "/charity/daily", ic: "📥", label: "تحصيل دخول الأموال اليومية", perm: "payments.read" },
  { to: "/charity/quotations", ic: "📝", label: "عروض الأسعار", perm: "sales.read" },
  { group: "الأعضاء والجمعية العمومية" },
  { to: "/charity/members", ic: "👥", label: "الأعضاء والاشتراكات", coopLabel: "الأعضاء والمساهمون", perm: "partners.read" },
  { to: "/charity/shares", ic: "📈", label: "الأسهم وتوزيع الفائض", perm: "payments.read", coopOnly: true },
  { to: "/charity/governance", ic: "🏛", label: "الحوكمة: الاجتماعات والقرارات والصلاحيات", perm: "payments.read" },
  { to: "/charity/grants", ic: "🤝", label: "المنح واتفاقيات الجهات المانحة", perm: "payments.read" },
  { group: "المصروفات" },
  { to: "/charity/expenses", ic: "💸", label: "المصروفات (سندات الصرف)", perm: "payments.read" },
  { to: "/charity/requests", ic: "📋", label: "طلبات الصرف", perm: "payments.read" },
  { to: "/charity/batches", ic: "🧾", label: "مسير المصروفات", perm: "payments.read" },
  { to: "/charity/beneficiaries", ic: "👪", label: "المستفيدون", perm: "partners.read" },
  { to: "/charity/zakat", ic: "🕌", label: "صندوق الزكاة ومصارفها", perm: "reports.read", nonProfit: true },
  { to: "/charity/indicators", ic: "📊", label: "مؤشرات الأداء والحوكمة", perm: "reports.read" },
  { to: "/charity/final-accounts", ic: "📚", label: "القوائم المالية الختامية", perm: "reports.read" },
  { to: "/charity/annual-report", ic: "📘", label: "التقرير السنوي للجمعية", perm: "reports.read" },
  { to: "/charity/donor-retention", ic: "🤝", label: "الاحتفاظ بالمتبرعين واستعادتهم", perm: "reports.read" },
  { to: "/charity/hijri-seasons", ic: "🌙", label: "مواسم التبرع الهجرية (رمضان وذو الحجة)", perm: "reports.read" },
  { to: "/charity/npo-statements", ic: "⚖", label: "قائمة الأنشطة وصافي الأصول (المقيدة وغير المقيدة)", perm: "reports.read", nonProfit: true },
  { to: "/charity/volunteers", ic: "🙋", label: "المتطوعون وساعات التطوع", perm: "payments.read" },
  { to: "/charity/payroll", ic: "👔", label: "الرواتب", perm: "accounting.read", companyOnly: true },
  { group: "المشتريات والعهد" },
  { to: "/charity/purchases", ic: "🛍", label: "طلبات الشراء ومحاضر الاستلام", perm: "payments.read" },
  { to: "/charity/custody", ic: "💼", label: "العهد المالية", perm: "payments.read" },
  { to: "/charity/refunds", ic: "↩", label: "طلبات الاسترداد", perm: "payments.read" },
  { group: "التخطيط والرقابة" },
  { to: "/charity/treasury", ic: "🏦", label: "الحسابات البنكية والخزائن", perm: "payments.read" },
  { to: "/charity/vouchers", ic: "🔗", label: "سجل السندات الموحّد", perm: "payments.read" },
  { to: "/charity/integration", ic: "🩺", label: "فحص الربط المحاسبي", perm: "reports.read" },
  { to: "/charity/closing", ic: "🔒", label: "التقفيل اليومي والأسبوعي والشهري", perm: "payments.read" },
  { to: "/charity/daily-archive", ic: "🗂", label: "الأرشيف اليومي", perm: "payments.read" },
  { to: "/charity/backups", ic: "💾", label: "الحفظ اليومي (النسخ الاحتياطية)", perm: "settings.read", companyOnly: true },
  { to: "/charity/projects", ic: "🎯", label: "المشاريع والبرامج", perm: "payments.read" },
  { to: "/charity/budget", ic: "📊", label: "الموازنة التقديرية", perm: "reports.read", companyOnly: true },
  { to: "/charity/reports", ic: "📈", label: "قائمة الأنشطة والتقارير", perm: "reports.read" },
  { to: "/charity/archive", ic: "🗄", label: "أرشيف الفواتير والمستندات", perm: "payments.read" },
  { group: "النماذج والإعدادات" },
  { to: "/charity/templates", ic: "🖨", label: "القوالب الجاهزة A4", perm: "payments.read" },
  { to: "/charity/blank-forms", ic: "📄", label: "النماذج الفارغة للطباعة", perm: "payments.read" },
  { to: "/charity/settings", ic: "⚙", label: "إعدادات الجمعية", perm: "settings.read", companyOnly: true },
];

const norm = (v: string) => String(v || "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ًٌٍَُِّْـ]/g, "").toLowerCase();

export function CharityApp({ onLogout }: { onLogout: () => void }) {
  const { me, can } = useContext(AppCtx);
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const st = useFetch("/charity/settings");
  const pr = useFetch<any[]>("/charity/projects");
  useEffect(() => setMenu(false), [loc.pathname]);
  useEffect(() => { document.title = st.data?.associationName || DEFAULT_NAME; return () => { document.title = BASE_TITLE(); }; }, [st.data?.associationName]);
  useEffect(() => swapFavicon(st.data?.logoUrl || DEFAULT_LOGO), [st.data?.logoUrl]);
  const s = st.data;
  const labels: Record<string, string> = s?.theme?.labels || {};
  const coop = s?.assocType === "COOPERATIVE";
  const items = CH_NAV.filter((n) => n.group || (can(n.perm) && !(me.lockedBranch && n.companyOnly) && !(coop && n.nonProfit) && !(!coop && n.coopOnly))).map((n) => (coop && n.coopLabel ? { ...n, label: n.coopLabel } : n));
  // the menu: searchable, and each group can be folded (remembered on this device; the open screen's group stays open)
  const [navQ, setNavQ] = useState("");
  const [closed, setClosed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("mz-ch-closed") || "[]"); } catch { return []; } });
  const toggle = (g: string) => setClosed((c) => { const n = c.includes(g) ? c.filter((x) => x !== g) : [...c, g]; try { localStorage.setItem("mz-ch-closed", JSON.stringify(n)); } catch { /* private mode */ } return n; });
  const sections = items.reduce((acc: { title: string | null; items: any[] }[], n) => { if (n.group) acc.push({ title: n.group, items: [] }); else (acc[acc.length - 1] || acc[acc.push({ title: null, items: [] }) - 1]).items.push(n); return acc; }, []).filter((x) => x.items.length);
  const cur = items.find((n) => n.to === loc.pathname) || items.find((n) => n.to && n.to !== "/charity" && loc.pathname.startsWith(n.to + "/"));
  return (
    <BaseCtx.Provider value="/charity">
      <ChCtx.Provider value={{ settings: s, reload: st.reload, projects: pr.data || [], reloadProjects: pr.reload }}>
        <div className="app charity-app">
          <aside className={"sidebar" + (menu ? " open" : "")}>
            <div className="brand">
              <div className="ch-logo"><img src={s?.logoUrl || DEFAULT_LOGO} alt={s?.associationName || DEFAULT_NAME} /></div>
              <span className="ch-name">{s?.associationName || DEFAULT_NAME}</span>
              <small>{`ترخيص رقم ${s?.licenseNo || DEFAULT_LICENSE}`}{s?.assocTypes?.[s.assocType] ? ` · ${s.assocTypes[s.assocType].ar.replace(/ \(.*\)$/, "")}` : ""}</small>
            </div>
            <div className="ch-navsearch"><input className="input" type="search" placeholder="بحث في القائمة…" aria-label="بحث في القائمة" value={navQ} onChange={(e) => setNavQ(e.target.value)} /></div>
            <nav>
              {navQ.trim() ? items.filter((n) => n.to && norm(labels[n.to] || n.label).includes(norm(navQ))).map((n) => <NavLink key={n.to} to={n.to} end={n.to === "/charity"} onClick={() => setNavQ("")}><span className="ic">{n.ic}</span>{labels[n.to] || n.label}</NavLink>)
                : sections.map((sec, i) => {
                  const isOpen = !sec.title || !closed.includes(sec.title) || sec.items.some((n: any) => n.to === cur?.to);
                  return <React.Fragment key={i}>{sec.title && <button type="button" className="group ch-group" aria-expanded={isOpen} onClick={() => toggle(sec.title)}>{sec.title}<span aria-hidden>{isOpen ? "▾" : "◂"}</span></button>}
                    {isOpen && sec.items.map((n: any) => <NavLink key={n.to} to={n.to} end={n.to === "/charity"}><span className="ic">{n.ic}</span>{labels[n.to] || n.label}</NavLink>)}</React.Fragment>;
                })}
            </nav>
            <div className="foot">
              <div>{me.user.fullName} · {me.roles?.[me.role] || me.role}</div>
              <a className="ch-switch" href="/" onClick={(e) => { e.preventDefault(); nav("/"); }}>⇄ {CFG.assoc ? "النظام المحاسبي الكامل" : "البرنامج المحاسبي الأساسي"}</a>
              <button className="btn sm ghost" style={{ color: "#fff" }} onClick={onLogout}>تسجيل الخروج</button>
            </div>
          </aside>
          <div className="main">
            <div className="topbar">
              <button className="btn sm burger" onClick={() => setMenu((m) => !m)}>☰</button>
              <div className="title">{cur ? labels[cur.to] || cur.label : loc.pathname.startsWith("/charity/doc/") ? "عرض المستند" : ""}</div>
              <div className="grow" />
              <ClosingBell />
              {can("payments.write") && <><NavLink className="btn sm" to="/charity/receipts?new=1">＋ سند قبض</NavLink><NavLink className="btn sm primary" to="/charity/expenses?new=1">＋ سند صرف</NavLink></>}
            </div>
            <div className="content">
              {!s ? <div className="empty"><span className="spinner" /></div> : (
                <Routes>
                  <Route path="/charity" element={<CharityDashboard />} />
                  <Route path="/charity/receipts" element={<ReceiptsPage />} />
                  <Route path="/charity/donors" element={<PeoplePage role="DONOR" />} />
                  <Route path="/charity/beneficiaries" element={<PeoplePage role="BENEFICIARY" />} />
                  <Route path="/charity/collections" element={<CollectionsPage />} />
                  <Route path="/charity/daily" element={<DailyPage />} />
                  <Route path="/charity/quotations" element={<DocumentsPage direction="SALE" kinds={["QUOTATION", "ORDER"]} title="عروض الأسعار" />} />
                  <Route path="/charity/doc/:id" element={<DocumentView />} />
                  <Route path="/charity/expenses" element={<DisbursementsPage />} />
                  <Route path="/charity/requests" element={<RequestsPage />} />
                  <Route path="/charity/batches" element={<BatchesPage />} />
                  <Route path="/charity/payroll" element={<PayrollPage />} />
                  <Route path="/charity/payroll/:tab" element={<PayrollPage />} />
                  <Route path="/charity/sponsorships" element={<SponsorshipsPage />} />
                  <Route path="/charity/inkind" element={<InkindPage />} />
                  <Route path="/charity/volunteers" element={<VolunteersPage />} />
                  <Route path="/charity/purchases" element={<PurchasesPage />} />
                  <Route path="/charity/custody" element={<CustodyPage />} />
                  <Route path="/charity/refunds" element={<RefundsPage />} />
                  <Route path="/charity/treasury" element={<TreasuryPage />} />
                  <Route path="/charity/zakat" element={<ZakatFundPage />} />
                  <Route path="/charity/indicators" element={<CharityIndicatorsPage settings={s} />} />
                  <Route path="/charity/final-accounts" element={<FinalAccountsPage charity />} />
                  <Route path="/charity/journals/:id" element={<JournalView />} />
                  <Route path="/charity/projects" element={<ProjectsPage />} />
                  <Route path="/charity/budget" element={<BudgetPage />} />
                  <Route path="/charity/reports" element={<ActivitiesPage />} />
                  <Route path="/charity/archive" element={<ArchivePage />} />
                  <Route path="/charity/templates" element={<TemplatesCenter />} />
                  <Route path="/charity/blank-forms" element={<BlankFormsPage />} />
                  <Route path="/charity/settings" element={<CharitySettingsPage />} />
                  <Route path="/charity/members" element={<MembersPage />} />
                  <Route path="/charity/shares" element={<SharesPage />} />
                  <Route path="/charity/vouchers" element={<VouchersPage />} />
                  <Route path="/charity/integration" element={<IntegrationAuditPage />} />
                  <Route path="/charity/closing" element={<ClosingPage />} />
                  <Route path="/charity/governance" element={<GovernancePage />} />
                  <Route path="/charity/grants" element={<GrantsPage />} />
                  <Route path="/charity/store" element={<DonationStorePage />} />
                  <Route path="/charity/npo-statements" element={<NpoStatementsPage />} />
                  <Route path="/charity/annual-report" element={<AnnualReportPage />} />
                  <Route path="/charity/donor-retention" element={<DonorRetentionPage />} />
                  <Route path="/charity/hijri-seasons" element={<HijriSeasonsPage />} />
                  <Route path="/charity/daily-archive" element={<DailyArchivePage />} />
                  <Route path="/charity/backups" element={<BackupsPage />} />
                  <Route path="*" element={<Navigate to="/charity" />} />
                </Routes>
              )}
            </div>
          </div>
        </div>
      </ChCtx.Provider>
    </BaseCtx.Provider>
  );
}

/** Opens the charity interface on login when the association chose it as default. */
export async function charityDefault(): Promise<boolean> {
  try { const s = await api("/charity/settings"); return !!s.defaultUi; } catch { return false; }
}
