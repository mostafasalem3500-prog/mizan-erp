import React, { useEffect, useState } from "react";
import { Routes, Route, NavLink, Link, useNavigate, useLocation, Navigate } from "react-router-dom";
import { api, session, AppCtx, useToast, Input, Field, useAction, Modal, Select, useFetch, DEMO_MODE } from "./lib";
import { GlobalSearch } from "./pages/Search";
const CharityApp = React.lazy(() => import("./charity/CharityApp").then((m) => ({ default: m.CharityApp })));
const charityDefault = async () => (CFG.charity ? (await import("./charity/CharityApp")).charityDefault() : false);
import { CFG, BASE_TITLE } from "./shared/country";
import { SideNav, useNav, navAccess, screenHidden } from "./nav";
import { Dashboard } from "./pages/Dashboard"; // the landing screen ships with the shell
import { setSheetMeta } from "./shared/sheet";
import { ThemeToggle } from "./pages/Round28";
import { LangToggle } from "./i18n/LangToggle";
import { ScreenGuard } from "./monitor";
import { LearnPage, TasksPage, HelpButton, TasksBadge, FavStar, NetBar, OfflineNote, useShortcuts } from "./pages/Learn";
import { DEFAULT_LOGO, DEFAULT_NAME, DEFAULT_LICENSE } from "./charity/ctx";

/** Each screen is its own chunk, fetched the first time it is opened — the shell stays small. */
const LOADERS = new Set<() => Promise<any>>();
/** Once the shell is up, fetch the other screens one by one while the browser is idle — opening a screen then never waits. */
function warmScreens() {
  if ((navigator as any).connection?.saveData) return;
  const list = [...LOADERS]; LOADERS.clear();
  const idle: (f: () => void) => void = (window as any).requestIdleCallback ? (f) => (window as any).requestIdleCallback(f, { timeout: 3000 }) : (f) => setTimeout(f, 300);
  const next = () => { const l = list.shift(); if (l) idle(() => l().catch(() => undefined).finally(next)); };
  setTimeout(next, 1500);
}
const lz = <M extends Record<string, any>>(load: () => Promise<M>, name: keyof M & string) => (LOADERS.add(load), React.lazy(() => load().then((m) => ({ default: m[name] as React.ComponentType<any> })).catch((e) => {
  // a new version was deployed while this tab was open: its old chunks are gone — reload once to pick up the new ones
  const k = "mz-chunk-reload"; const last = Number(sessionStorage.getItem(k) || 0);
  if (Date.now() - last > 30000) { sessionStorage.setItem(k, String(Date.now())); window.location.reload(); return new Promise<never>(() => undefined); }
  throw e;
})));
const Wait = <div className="empty" style={{ paddingTop: 80 }}><span className="spinner" /></div>;
const ModifiersPage = lz(() => import("./pages/Round338"), "ModifiersPage");
const PaymentRunsPage = lz(() => import("./pages/Round338"), "PaymentRunsPage");
const CashForecastPage = lz(() => import("./pages/Round338"), "CashForecastPage");
const AuditorPage = lz(() => import("./pages/Round338"), "AuditorPage");
const ClearingPage = lz(() => import("./pages/Round340"), "ClearingPage");
const SetoffPage = lz(() => import("./pages/Round343"), "SetoffPage");
const CategoriesPage = lz(() => import("./pages/Categories"), "CategoriesPage");
const RecipesPage = lz(() => import("./pages/Round343"), "RecipesPage");
const EstoreProfitPage = lz(() => import("./pages/Round340"), "EstoreProfitPage");
const RemittancesPage = lz(() => import("./pages/Round339"), "RemittancesPage");
const EgCompliancePage = lz(() => import("./pages/Round339"), "EgCompliancePage");
const SalaryTaxReportPage = lz(() => import("./pages/Round339"), "SalaryTaxReportPage");
const DocumentsPage = lz(() => import("./pages/Documents"), "DocumentsPage");
const DocumentView = lz(() => import("./pages/Documents"), "DocumentView");
const PublicInvoice = lz(() => import("./pages/Documents"), "PublicInvoice");
const PosPage = lz(() => import("./pages/Pos"), "PosPage");
const PartnersPage = lz(() => import("./pages/Master"), "PartnersPage");
const BackupsCore = lz(() => import("./pages/Backups"), "BackupsPage");
const DonationVerify = lz(() => import("./charity/verify"), "DonationVerify");
const ProductsPage = lz(() => import("./pages/Master"), "ProductsPage");
const InventoryPage = lz(() => import("./pages/Master"), "InventoryPage");
const PaymentsPage = lz(() => import("./pages/Money"), "PaymentsPage");
const ExpensesPage = lz(() => import("./pages/Money"), "ExpensesPage");
const AssetsPage = lz(() => import("./pages/Money"), "AssetsPage");
const AmortizationPage = lz(() => import("./pages/Amortization"), "AmortizationPage");
const EclPage = lz(() => import("./pages/Ecl"), "EclPage");
const LeasesPage = lz(() => import("./pages/Leases"), "LeasesPage");
const AccountsPage = lz(() => import("./pages/Accounting"), "AccountsPage");
const JournalsPage = lz(() => import("./pages/Accounting"), "JournalsPage");
const PeriodsPage = lz(() => import("./pages/Accounting"), "PeriodsPage");
const BankPage = lz(() => import("./pages/Bank"), "BankPage");
const ChequesPage = lz(() => import("./pages/Round3"), "ChequesPage");
const RecurringPage = lz(() => import("./pages/Round3"), "RecurringPage");
const PayrollPage = lz(() => import("./pages/Payroll"), "PayrollPage");
const HrDashboard = lz(() => import("./pages/HrCenter"), "HrDashboard");
const EmployeeProfile = lz(() => import("./pages/HrCenter"), "EmployeeProfile");
const LetterPage = lz(() => import("./pages/HrCenter"), "LetterPage");
const LeavesCenter = lz(() => import("./pages/HrCenter"), "LeavesCenter");
const DocumentsCenter = lz(() => import("./pages/HrCenter"), "DocumentsCenter");
const GosiPage = lz(() => import("./pages/HrCenter"), "GosiPage");
const BudgetsPage = lz(() => import("./pages/Budgets"), "BudgetsPage");
const PriceListsPage = lz(() => import("./pages/Pricing"), "PriceListsPage");
const LabelsPage = lz(() => import("./pages/Stock"), "LabelsPage");
const ReorderPage = lz(() => import("./pages/Stock"), "ReorderPage");
const CollectionsPage = lz(() => import("./pages/Collections"), "CollectionsPage");
const CustomerPortal = lz(() => import("./pages/Integrations"), "CustomerPortal");
const EmployeePortal = lz(() => import("./pages/EmpPortal"), "EmployeePortal");
const SectorsPage = lz(() => import("./pages/Sectors"), "SectorsPage");
const WhatsNewPage = lz(() => import("./pages/WhatsNew"), "WhatsNewPage");
const LotsPage = lz(() => import("./pages/Lots"), "LotsPage");
const ReportsPage = lz(() => import("./pages/Reports"), "ReportsPage");
const VatPage = lz(() => import("./pages/Reports"), "VatPage");
const SettingsPage = lz(() => import("./pages/Settings"), "SettingsPage");
const ProjectsPage = lz(() => import("./pages/Projects"), "ProjectsPage");
const QuickPage = lz(() => import("./pages/Quick"), "QuickPage");
const NotesPage = lz(() => import("./pages/Notes"), "NotesPage");
const CombinedPage = lz(() => import("./pages/Notes"), "CombinedPage");
const AccountPage = lz(() => import("./pages/Account"), "AccountPage");
const LegalPage = lz(() => import("./pages/Account"), "LegalPage");
const DailyPage = lz(() => import("./pages/Quick"), "DailyPage");
const ProjectDetailPage = lz(() => import("./pages/Projects"), "ProjectDetailPage");
const KitchenPage = lz(() => import("./pages/Restaurant"), "KitchenPage");
const PosSetupPage = lz(() => import("./pages/Restaurant"), "PosSetupPage");
const MfgDashboard = lz(() => import("./pages/Manufacturing"), "MfgDashboard");
const MfgOrdersPage = lz(() => import("./pages/Manufacturing"), "MfgOrdersPage");
const MfgOrderPage = lz(() => import("./pages/Manufacturing"), "MfgOrderPage");
const MfgBomsPage = lz(() => import("./pages/Manufacturing"), "MfgBomsPage");
const MfgWorkCentersPage = lz(() => import("./pages/Manufacturing"), "MfgWorkCentersPage");
const MfgFloorPage = lz(() => import("./pages/Manufacturing"), "MfgFloorPage");
const MfgPlanPage = lz(() => import("./pages/Manufacturing"), "MfgPlanPage");
const MfgSchedulePage = lz(() => import("./pages/Manufacturing"), "MfgSchedulePage");
const MfgUnbuildPage = lz(() => import("./pages/Manufacturing"), "MfgUnbuildPage");
const MfgReportsPage = lz(() => import("./pages/Manufacturing"), "MfgReportsPage");
const MfgTracePage = lz(() => import("./pages/Manufacturing"), "MfgTracePage");
const RentalsDashboard = lz(() => import("./pages/Rentals"), "RentalsDashboard");
const RentalAssetsPage = lz(() => import("./pages/Rentals"), "RentalAssetsPage");
const RentalContractsPage = lz(() => import("./pages/Rentals"), "RentalContractsPage");
const RentalContractPage = lz(() => import("./pages/Rentals"), "RentalContractPage");
const RentalCalendarPage = lz(() => import("./pages/Rentals"), "RentalCalendarPage");
const RentalReportsPage = lz(() => import("./pages/Rentals"), "RentalReportsPage");
const SubsDashboard = lz(() => import("./pages/Subscriptions"), "SubsDashboard");
const SubPlansPage = lz(() => import("./pages/Subscriptions"), "SubPlansPage");
const SubsListPage = lz(() => import("./pages/Subscriptions"), "SubsListPage");
const SubPage = lz(() => import("./pages/Subscriptions"), "SubPage");
const SubCheckinPage = lz(() => import("./pages/Subscriptions"), "SubCheckinPage");
const SubUsagePage = lz(() => import("./pages/Subscriptions"), "SubUsagePage");
const PrintTemplatesPage = lz(() => import("./pages/PrintTemplates"), "PrintTemplatesPage");
const ZatcaPage = lz(() => import("./pages/Settings"), "ZatcaPage");
const AdminPage = lz(() => import("./pages/Settings"), "AdminPage");
const ReportCenterPage = lz(() => import("./pages/ReportCenter"), "ReportCenterPage");
const PartnerProfilePage = lz(() => import("./pages/PartnerProfile"), "PartnerProfilePage");
const ProductProfilePage = lz(() => import("./pages/Round20"), "ProductProfilePage");
const TreasuryPage = lz(() => import("./pages/Round20"), "TreasuryPage");
const JournalView = lz(() => import("./pages/Round20"), "JournalView");
const CountSheetPage = lz(() => import("./pages/Round20"), "CountSheetPage");
const ZakatPage = lz(() => import("./pages/Round23"), "ZakatPage");
const WhtPage = lz(() => import("./pages/Round23"), "WhtPage");
const FinancialAnalysisPage = lz(() => import("./pages/Round25"), "FinancialAnalysisPage");
const FinancialReportPage = lz(() => import("./pages/FinancialReport"), "FinancialReportPage");
const PeriodicReportsPage = lz(() => import("./pages/FinancialReport"), "PeriodicReportsPage");
const PeriodicReportPage = lz(() => import("./pages/FinancialReport"), "PeriodicReportPage");
const FinalAccountsPage = lz(() => import("./pages/Round27"), "FinalAccountsPage");
const EtaPage = lz(() => import("./pages/Egypt"), "EtaPage");
const Form41Page = lz(() => import("./pages/Egypt"), "Form41Page");
const IncomeTaxPage = lz(() => import("./pages/Egypt"), "IncomeTaxPage");
const AiAssistantPage = lz(() => import("./pages/Ai"), "AiAssistantPage");
const InsightsPage = lz(() => import("./pages/Insights"), "InsightsPage");
const DigestPage = lz(() => import("./pages/DigestArchive"), "DigestPage");
const ArchivePage = lz(() => import("./pages/DigestArchive"), "ArchivePage");
const ClosingPage = lz(() => import("./pages/Round31"), "ClosingPage");
const JournalApprovalsPage = lz(() => import("./pages/Round31"), "JournalApprovalsPage");
const CostAllocationsPage = lz(() => import("./pages/Round31"), "CostAllocationsPage");
const CvpPage = lz(() => import("./pages/Round31"), "CvpPage");
const PromotionsPage = lz(() => import("./pages/Round28"), "PromotionsPage");
const LoyaltyPage = lz(() => import("./pages/Round28"), "LoyaltyPage");

const RolesPage = lz(() => import("./pages/Roles"), "RolesPage");
const AssetPolicyPage = lz(() => import("./pages/Round368"), "AssetPolicyPage");
const AssetMovementPage = lz(() => import("./pages/Round368"), "AssetMovementPage");
const AssetPage = lz(() => import("./pages/Round368"), "AssetPage");
const WarehouseSettingsPage = lz(() => import("./pages/Round368"), "WarehouseSettingsPage");
const MaintDashboard = lz(() => import("./pages/Maintenance"), "MaintDashboard");
const MaintAssetsPage = lz(() => import("./pages/Maintenance"), "MaintAssetsPage");
const MaintAssetPage = lz(() => import("./pages/Maintenance"), "MaintAssetPage");
const MaintOrdersPage = lz(() => import("./pages/Maintenance"), "MaintOrdersPage");
const MaintPlansPage = lz(() => import("./pages/Maintenance"), "MaintPlansPage");
// 3.69.0 — customer relationship management, incentive schemes and targets, cost and margin of items
const CrmDashboard = lz(() => import("./pages/Crm"), "CrmDashboard");
const LeadsPage = lz(() => import("./pages/Crm"), "LeadsPage");
const PipelinePage = lz(() => import("./pages/Crm"), "PipelinePage");
const OpportunityPage = lz(() => import("./pages/Crm"), "OpportunityPage");
const CrmSettingsPage = lz(() => import("./pages/Crm"), "CrmSettingsPage");
const LeadFormPublic = lz(() => import("./pages/Crm"), "LeadFormPublic");
const ContractsPage = lz(() => import("./pages/Contracts"), "ContractsPage");
const ContractPage = lz(() => import("./pages/Contracts"), "ContractPage");
const CertificatePage = lz(() => import("./pages/Contracts"), "CertificatePage");
const PurchaseRequestsPage = lz(() => import("./pages/PurchaseRequests"), "PurchaseRequestsPage");
const PurchaseRequestPage = lz(() => import("./pages/PurchaseRequests"), "PurchaseRequestPage");
const FxRevaluationPage = lz(() => import("./pages/Round370"), "FxRevaluationPage");
const ShiftsPage = lz(() => import("./pages/Round370"), "ShiftsPage");
const IncentivesPage = lz(() => import("./pages/Incentives"), "IncentivesPage");
const SchemePage = lz(() => import("./pages/Incentives"), "SchemePage");
const MyTargetsPage = lz(() => import("./pages/Incentives"), "MyTargetsPage");
const CostsPage = lz(() => import("./pages/Costs"), "CostsPage");
const WhatIfPage = lz(() => import("./pages/Round373"), "WhatIfPage");
const SupplierScorecardPage = lz(() => import("./pages/Round373"), "SupplierScorecardPage");
const CustomersDuePage = lz(() => import("./pages/Round373"), "CustomersDuePage");
const StaffForecastPage = lz(() => import("./pages/Round373"), "StaffForecastPage");
const CreditScorePage = lz(() => import("./pages/Round374"), "CreditScorePage");
const YearEndPage = lz(() => import("./pages/Round374"), "YearEndPage");
const BasketPage = lz(() => import("./pages/Round374"), "BasketPage");
const FleetDashboard = lz(() => import("./pages/Fleet"), "FleetDashboard");
const VehiclesPage = lz(() => import("./pages/Fleet"), "VehiclesPage");
const VehiclePage = lz(() => import("./pages/Fleet"), "VehiclePage");
const FuelPage = lz(() => import("./pages/Fleet"), "FuelPage");
const TripsPage = lz(() => import("./pages/Fleet"), "TripsPage");
const IncidentsPage = lz(() => import("./pages/Fleet"), "IncidentsPage");
const FleetDocumentsPage = lz(() => import("./pages/Fleet"), "FleetDocumentsPage");
const KpiPage = lz(() => import("./pages/Round367"), "KpiPage");
const MfgKpiPage = lz(() => import("./pages/Round367"), "MfgKpiPage");
const SubsKpiPage = lz(() => import("./pages/Round367"), "SubsKpiPage");
const SubsRenewalsPage = lz(() => import("./pages/Round367"), "SubsRenewalsPage");
const RentalsKpiPage = lz(() => import("./pages/Round367"), "RentalsKpiPage");
const UsersMatrixPage = lz(() => import("./pages/Round367"), "UsersMatrixPage");
const CompaniesPage = lz(() => import("./pages/Roles"), "CompaniesPage");
const TerminalsPage = lz(() => import("./pages/Terminals"), "TerminalsPage");
const ForgotPage = lz(() => import("./pages/Round363"), "ForgotPage");
const ResetPage = lz(() => import("./pages/Round363"), "ResetPage");
const ApprovalsPage = lz(() => import("./pages/Round363"), "ApprovalsPage");
const SalesRepsPage = lz(() => import("./pages/Round363"), "SalesRepsPage");
const RepStatementPage = lz(() => import("./pages/Round363"), "RepStatementPage");
const MyCommissionPage = lz(() => import("./pages/Round363"), "MyCommissionPage");
const CommissionsPage = lz(() => import("./pages/Round363"), "CommissionsPage");
const CommissionPlansPage = lz(() => import("./pages/Commission365"), "CommissionPlansPage");
const CalendarPage = lz(() => import("./pages/Calendar366"), "CalendarPage");
const OperationsPage = lz(() => import("./pages/OpsBoard"), "OperationsPage");
const NetworkPage = lz(() => import("./pages/OpsBoard"), "NetworkPage");

const ROLE_PERMS: Record<string, string[]> = {
  OWNER: ["*"], ADMIN: ["*"],
  ACCOUNTANT: ["*.read", "sales.write", "purchases.write", "payments.write", "expenses.write", "accounting.write", "inventory.write", "assets.write", "vat.write", "pos.use", "partners.write", "products.write", "mfg.write", "maint.write"],
  SALES: ["sales.read", "sales.write", "partners.read", "partners.write", "products.read", "inventory.read", "payments.read", "payments.write", "dashboard.read", "reports.sales"],
  CASHIER: ["pos.use", "products.read", "partners.read", "partners.write", "sales.read", "dashboard.read"],
  STOREKEEPER: ["products.read", "products.write", "inventory.read", "inventory.write", "purchases.read", "partners.read", "dashboard.read", "mfg.read", "mfg.write", "maint.read"],
  PRODUCTION: ["mfg.read", "mfg.write", "products.read", "inventory.read", "inventory.write", "purchases.read", "partners.read", "dashboard.read", "maint.read", "maint.write"],
  MAINTENANCE: ["maint.read", "maint.write", "assets.read", "products.read", "inventory.read", "inventory.write", "partners.read", "dashboard.read"],
  HR: ["hr.read", "hr.write", "dashboard.read"],
  VIEWER: ["*.read"],
};
function canRole(role: string | null, perm: string, superAdmin = false, perms?: string[] | null) {
  if (superAdmin) return true;
  // 3.61.0: the server sends the role's permissions (built-in or defined by the establishment); the table above is the fallback
  const ps = perms && perms.length ? perms : ROLE_PERMS[role || ""] || [];
  return ps.includes("*") || ps.includes(perm) || (perm.endsWith(".read") && ps.includes("*.read")) || (perm === "hr.read" && ps.includes("accounting.read")) || (perm === "hr.write" && ps.includes("accounting.write"));
}

function PageTitle({ can, lockedBranch }: { can: (p: string) => boolean; lockedBranch: boolean }) {
  const { active } = useNav(can, lockedBranch);
  const loc = useLocation();
  useShortcuts(active?.g.items?.find((i) => i.action)?.to || null);
  const label = active?.i?.label || active?.g.label || "";
  // the menu entry itself when it is a plain screen; otherwise the open address (a profile, a report…)
  const to = active?.i && !active.i.action && active.s >= 1000 ? active.i.to : active?.g.to && active.s >= 1000 ? active.g.to : null;
  // the browser tab and history carry the screen's name
  useEffect(() => { if (label) document.title = `${label} — ${BASE_TITLE() || "ميزان ERP"}`; }, [label]);
  return <><h1 className="title">{active?.i ? <><span className="crumb">{active.g.label}<span aria-hidden="true"> ‹ </span></span>{active.i.label}</> : label}</h1><FavStar to={to} label={label} /></>;
}

/** Associations edition: the accounting program carries the association's seal, with the way back to the association system. */
function AssocBrand() {
  const st = useFetch<any>("/charity/settings");
  const b = CFG.assocBrand;
  const name = st.data?.associationName || b?.name || DEFAULT_NAME;
  return <div className="brand assoc-brand"><img src={st.data?.logoUrl || b?.logo || DEFAULT_LOGO} alt="" /><span><b>{name}</b><small>النظام المحاسبي</small></span></div>;
}

/** The version under the menu opens «ما الجديد»; a dot shows while the newest release has not been looked at. */
function VersionLink() {
  const [unseen, setUnseen] = useState(false);
  useEffect(() => {
    const check = () => { try { setUnseen(localStorage.getItem("mz_seen_version") !== String((window as any).MIZAN_VERSION)); } catch { setUnseen(false); } };
    check(); window.addEventListener("mz-seen-version", check); return () => window.removeEventListener("mz-seen-version", check);
  }, []);
  return <Link to="/whats-new" className="small" data-version-link style={{ opacity: .75, color: "inherit", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }} title="ما الجديد في هذا الإصدار">الإصدار {(window as any).MIZAN_VERSION}{unseen && <span data-version-dot style={{ width: 7, height: 7, borderRadius: 7, background: "var(--accent)", display: "inline-block" }} />}<span style={{ textDecoration: "underline" }}>ما الجديد</span></Link>;
}

/**
 * 3.67.0 — the demo edition. /demo asks the server for a view-only token on the showcase establishment and opens the
 * program with it: no account, no sign-in, and nothing can be added or changed. The token lasts a few hours; when it
 * ends this page simply asks for another.
 */
function DemoEntry({ onDone }: { onDone: () => void }) {
  const nav = useNavigate(); const loc = useLocation();
  const [err, setErr] = useState<{ status: number; message: string } | null>(null);
  const start = () => { setErr(null); api("/public/demo", { body: {} }).then((r: any) => { session.token = r.token; if (loc.pathname === "/login") nav("/", { replace: true }); onDone(); }).catch((e: any) => setErr({ status: e?.status || 0, message: e?.message || "" })); };
  useEffect(start, []);
  return (
    <div className="empty" style={{ paddingTop: 110, maxWidth: 520, margin: "0 auto" }} data-demo-entry>
      <img src="/favicon.svg" alt="" width={56} height={56} />
      <h2 style={{ margin: "14px 0 6px" }}>نسخة الديمو — {CFG.appName}</h2>
      {!err ? <><span className="spinner" /><div className="muted" style={{ marginTop: 12 }}>نفتح لك نسخة للاطلاع ببيانات وهمية…</div></> : err.status === 404 ? <>
        <p data-demo-off>نسخة الديمو غير مفعّلة على هذا الخادم.</p>
        <a className="btn primary" href="/login">الانتقال إلى صفحة الدخول</a>
      </> : <>
        <p data-demo-error>{err.message || "تعذّر فتح نسخة الديمو الآن"}</p>
        <button className="btn primary" onClick={start}>إعادة المحاولة</button> <a className="btn" href="/login">صفحة الدخول</a>
      </>}
    </div>
  );
}
/** The strip that tells a demo visitor what he is looking at, with the way to an account of his own. */
function DemoBar() {
  const toast = useToast();
  const link = window.location.origin + "/demo";
  const copy = () => { navigator.clipboard?.writeText(link).then(() => toast("نُسخ رابط نسخة الديمو"), () => toast(link)); };
  return (
    <div className="demo-bar" data-demo-bar role="note">
      <span><b>👁 نسخة الديمو</b> — للاطلاع فقط<span className="demo-more">: البيانات وهمية، ولا يمكن الإضافة أو التعديل هنا.</span></span>
      <span className="demo-bar-act">
        <button className="btn sm" onClick={copy} data-demo-copy title={link}>نسخ رابط الديمو</button>
        <a className="btn sm primary" href="/register" data-demo-register>أنشئ حسابك لتجربة الإدخال</a>
      </span>
    </div>
  );
}
/** A member whose temporary access ended, or who came outside his hours: what happened, and the way out. */
function AccessBlocked({ me, onSwitched }: { me: any; onSwitched: () => void }) {
  const others = (me.companies || []).filter((c: any) => c.id !== me.company.id);
  const out = () => { api("/auth/logout", { body: {} }).catch(() => undefined).finally(() => { session.token = null; window.location.href = "/login"; }); };
  const go = async (id: string) => { const r = await api("/auth/switch", { body: { companyId: id } }); session.token = r.token; onSwitched(); };
  return (
    <div className="empty" style={{ paddingTop: 110, maxWidth: 560, margin: "0 auto" }} data-access-blocked>
      <div style={{ fontSize: 44 }} aria-hidden>🔒</div>
      <h2 style={{ margin: "10px 0 6px" }}>{me.company.nameAr}</h2>
      <p>{me.blocked}</p>
      {others.length > 0 && <div className="mb">{others.map((c: any) => <button key={c.id} className="btn" style={{ margin: 4 }} onClick={() => go(c.id).catch(() => undefined)}>الانتقال إلى {c.nameAr}</button>)}</div>}
      <button className="btn primary" onClick={out}>تسجيل الخروج</button>
    </div>
  );
}

export function App() {
  const [me, setMe] = useState<any>(null);
  const [loading, setLoading] = useState(!!session.token);
  const [menu, setMenu] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  const [down, setDown] = useState(false);
  const tries = React.useRef(0);
  // Only a refused session (401 — the request helper clears the token itself) signs the user out. A server that does not
  // answer (a restart during an update, a weak connection, a page reload cutting the request short) leaves the session
  // as it is and tries again: signing out here used to send people to the login page for nothing.
  const reload = (): Promise<void> => api("/auth/me").then((m) => { tries.current = 0; setDown(false); setMe(m); setLoading(false); }).catch(() => {
    if (!session.token) { setDown(false); setMe(null); setLoading(false); return; }
    setDown(true); setLoading(false);
    if (tries.current++ < 40) setTimeout(reload, Math.min(15000, 1500 * tries.current));
  });
  useEffect(() => { if (session.token) reload(); const h = () => { setMe(null); nav("/login"); }; window.addEventListener("mz-logout", h); return () => window.removeEventListener("mz-logout", h); }, []);
  useEffect(() => setMenu(false), [loc.pathname]);
  useEffect(() => { if (me?.company) warmScreens(); }, [!!me?.company]);
  // 3.61.0: the role's own first screen, once after signing in or opening the program
  useEffect(() => { const l = !me?.superAdmin && me?.access?.landing; if (me?.company && l && l !== "/" && loc.pathname === "/") nav(l, { replace: true }); }, [me?.user?.id, me?.company?.id]);
  if (loc.pathname.startsWith("/p/")) return <React.Suspense fallback={Wait}><Routes><Route path="/p/:token" element={<PublicInvoice />} /></Routes></React.Suspense>;
  if (loc.pathname.startsWith("/v/")) return <React.Suspense fallback={Wait}><Routes><Route path="/v/:token" element={<DonationVerify />} /></Routes></React.Suspense>;
  if (loc.pathname.startsWith("/l/")) return <React.Suspense fallback={Wait}><Routes><Route path="/l/:token" element={<LeadFormPublic />} /></Routes></React.Suspense>;
  if (loc.pathname.startsWith("/c/")) return <React.Suspense fallback={Wait}><Routes><Route path="/c/:token" element={<CustomerPortal />} /></Routes></React.Suspense>;
  if (loc.pathname.startsWith("/e/")) return <React.Suspense fallback={Wait}><Routes><Route path="/e/:token" element={<EmployeePortal />} /></Routes></React.Suspense>;
  // 3.63.0: a password link opens its own page, signed in or not
  if (loc.pathname.startsWith("/reset/")) return <React.Suspense fallback={Wait}><Routes><Route path="/reset/:token" element={<ResetPage />} /></Routes></React.Suspense>;
  if (loading) return <div className="empty" style={{ paddingTop: 120 }}><span className="spinner" /></div>;
  if (!me && down && session.token) return <div className="empty" style={{ paddingTop: 120 }} data-server-wait><span className="spinner" /><div style={{ marginTop: 14 }}>تعذّر الوصول إلى الخادم الآن — نعيد المحاولة تلقائياً، وجلستك محفوظة.</div><button className="btn mt" onClick={() => { tries.current = 0; reload(); }}>إعادة المحاولة الآن</button></div>;
  if (!me && DEMO_MODE) return <DemoEntry onDone={reload} />;
  if (!me) return <React.Suspense fallback={null}><Routes><Route path="/privacy" element={<LegalPage kind="privacy" />} /><Route path="/terms" element={<LegalPage kind="terms" />} /><Route path="/register" element={<AuthPage mode="register" onDone={reload} />} /><Route path="/forgot" element={<ForgotPage />} /><Route path="*" element={<AuthPage mode="login" onDone={reload} />} /></Routes></React.Suspense>;
  const can = (p: string) => canRole(me.role, p, me.superAdmin, me.access?.perms);
  const access = me.superAdmin ? null : me.access;
  navAccess.hidden = access?.hidden || [];
  navAccess.rep = !!me.salesRep;
  setSheetMeta(me.company ? { company: me.company.nameAr, taxId: me.company.vatNumber, taxLabel: CFG.taxIdLabel } : {});
  if (!me.company) return <AppCtx.Provider value={{ me, reload, can }}><NoCompany /></AppCtx.Provider>;
  // 3.67.0: temporary access that ended, or a visit outside the member's hours
  if (me.blocked) return <AccessBlocked me={me} onSwitched={reload} />;
  const leaveDemo = () => { session.token = null; window.location.href = "/login"; };
  const logout = () => { if (me.demo) return leaveDemo(); if (session.token) api("/auth/logout", { body: {} }).catch(() => undefined); session.token = null; setMe(null); nav(loc.pathname.startsWith("/charity") || CFG.assoc ? "/charity" : "/login"); };
  if (loc.pathname === "/charity" || loc.pathname.startsWith("/charity/")) return CFG.charity ? <AppCtx.Provider value={{ me, reload, can }}><React.Suspense fallback={<div className="empty" style={{ paddingTop: 120 }}><span className="spinner" /></div>}><CharityApp onLogout={logout} /></React.Suspense></AppCtx.Provider> : <Navigate to="/" replace />;
  const isPos = loc.pathname === "/pos";
  // 3.61.0: a cashier whose role is «the selling screen only» sees the point of sale and nothing else
  if (access?.posOnly && !isPos) return <Navigate to="/pos" replace />;
  const blocked = !isPos && screenHidden(loc.pathname, loc.search);
  return (
    <AppCtx.Provider value={{ me, reload, can }}>
      {isPos ? (
        <React.Suspense fallback={Wait}><PosPage /></React.Suspense>
      ) : (
        <div className="app">
          <a className="skip-link" href="#content">تخطَّ إلى المحتوى</a>
          <aside className={"sidebar" + (menu ? " open" : "")}>
            {CFG.assoc ? <AssocBrand /> : <div className="brand"><img src="/favicon.svg" alt="" /> {CFG.appName}{CFG.desktop && <span className="badge" title="قاعدة البيانات على هذا الجهاز" style={{ marginInlineStart: 6, fontSize: 11 }}>💻 محلي</span>}</div>}
            <div className="company"><b>{me.company.nameAr}</b><span>{me.demo ? "نسخة الديمو — للاطلاع فقط" : <>{me.roles?.[me.role] || me.role} · {me.user.fullName}</>}</span>{me.branch && <span title={me.lockedBranch ? "صلاحيتك مقيدة بهذا الفرع" : "الفرع الافتراضي"}>{me.lockedBranch ? "🔒 " : "🏬 "}{me.branch.name}</span>}</div>
            <SideNav can={can} lockedBranch={!!me.lockedBranch} extra={<>
              {CFG.charity && can("payments.read") && <NavLink to="/charity" className="nav-top" style={{ marginTop: 10, background: "rgba(183,134,43,.18)", color: "#f3e3bd" }}><span className="ic">💚</span>{CFG.assoc ? "↩ نظام الجمعية" : "واجهة الجمعيات الخيرية"}</NavLink>}
              {me.superAdmin && <NavLink to="/admin" className="nav-top"><span className="ic">🛡</span>إدارة النظام والتراخيص</NavLink>}
            </>} />
            <div className="foot">
              {!me.demo && <SubscriptionLine me={me} />}
              <VersionLink />
              <button className="btn sm ghost" style={{ color: "#fff", marginTop: 6 }} onClick={logout} data-logout>{me.demo ? "الخروج من نسخة الديمو" : "تسجيل الخروج"}</button>
            </div>
          </aside>
          <div className="main">
            <div className="topbar" role="banner">
              <button className="btn sm burger" aria-label="القائمة الرئيسية" onClick={() => setMenu((m) => !m)}>☰</button>
              <NavLink to="/" end className="btn sm home-btn" title="الرجوع إلى الشاشة الرئيسية (Alt + D)"><span aria-hidden>🏠</span><span className="home-t"> الرئيسية</span></NavLink>
              <PageTitle can={can} lockedBranch={!!me.lockedBranch} />
              <div className="grow" />
              <GlobalSearch />
              <HelpButton />
              {!me.demo && <TasksBadge />}
              <ThemeToggle />
              <LangToggle />
              {!me.demo && <CompanySwitcher me={me} onSwitched={reload} />}
              {!me.demo && <NavLink to="/quick" className="btn sm quick-btn" title="سجّل عملية بكلماتك دون معرفة المدين والدائن" aria-label="سجّل عملية">⚡<span className="quick-t"> سجّل عملية</span></NavLink>}
              {can("pos.use") && <NavLink to="/pos" className="btn primary sm" title="نقطة البيع" aria-label="نقطة البيع">🛒<span className="pos-t"> نقطة البيع</span></NavLink>}
            </div>
            <NetBar /><OfflineNote />
            {me.demo && <DemoBar />}
            <div className="content" id="content" role="main" tabIndex={-1}>
              <ScreenGuard resetKey={loc.pathname}>{blocked ? <div className="card" data-screen-hidden><div className="card-b"><h3>هذه الشاشة غير متاحة لدورك</h3><p className="muted">دورك «{me.roles?.[me.role] || me.role}» لا يعرض هذه الشاشة. إن احتجتها فاطلبها من مالك المنشأة أو مدير النظام.</p><NavLink to="/" className="btn primary sm">الرجوع إلى الرئيسية</NavLink></div></div> : <React.Suspense fallback={Wait}><Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/sectors" element={<SectorsPage />} />
                <Route path="/whats-new" element={<WhatsNewPage />} />
                <Route path="/sales/invoices" element={<DocumentsPage direction="SALE" kinds={["INVOICE"]} title="فواتير المبيعات" />} />
                <Route path="/sales/quotations" element={<DocumentsPage direction="SALE" kinds={["QUOTATION", "ORDER"]} title="عروض الأسعار وأوامر البيع" />} />
                <Route path="/sales/credit-notes" element={<DocumentsPage direction="SALE" kinds={["CREDIT_NOTE", "DEBIT_NOTE"]} title="الإشعارات الدائنة والمدينة" />} />
                <Route path="/purchases/invoices" element={<DocumentsPage direction="PURCHASE" kinds={["INVOICE"]} title="فواتير المشتريات" />} />
                <Route path="/purchases/orders" element={<DocumentsPage direction="PURCHASE" kinds={["QUOTATION", "ORDER"]} title="أوامر الشراء" />} />
                <Route path="/purchases/returns" element={<DocumentsPage direction="PURCHASE" kinds={["CREDIT_NOTE", "DEBIT_NOTE"]} title="مرتجعات المشتريات" />} />
                <Route path="/doc/:id" element={<DocumentView />} />
                <Route path="/customers" element={<PartnersPage role="CUSTOMER" />} />
                <Route path="/suppliers" element={<PartnersPage role="SUPPLIER" />} />
                <Route path="/customers/:id" element={<PartnerProfilePage role="CUSTOMER" />} />
                <Route path="/suppliers/:id" element={<PartnerProfilePage role="SUPPLIER" />} />
                <Route path="/receipts" element={<PaymentsPage direction="IN" />} />
                <Route path="/vouchers" element={<PaymentsPage direction="OUT" />} />
                <Route path="/expenses" element={<ExpensesPage />} />
                <Route path="/products" element={<ProductsPage />} />
                <Route path="/products/:id" element={<ProductProfilePage />} />
                <Route path="/treasury" element={<TreasuryPage />} />
                <Route path="/journals/:id" element={<JournalView />} />
                <Route path="/inventory/count-sheet" element={<CountSheetPage />} />
                <Route path="/inventory" element={<InventoryPage />} />
                <Route path="/lots" element={<LotsPage />} />
                <Route path="/reorder" element={<ReorderPage />} />
                <Route path="/labels" element={<LabelsPage />} />
                <Route path="/accounts" element={<AccountsPage />} />
                <Route path="/journals" element={<JournalsPage />} />
                <Route path="/assets" element={<AssetsPage />} />
                <Route path="/fixed-assets/policy" element={<AssetPolicyPage />} />
                <Route path="/fixed-assets/movement" element={<AssetMovementPage />} />
                <Route path="/fixed-assets/:id" element={<AssetPage />} />
                <Route path="/inventory/settings" element={<WarehouseSettingsPage />} />
                <Route path="/maintenance" element={<MaintDashboard />} />
                <Route path="/maintenance/assets" element={<MaintAssetsPage />} />
                <Route path="/maintenance/assets/:id" element={<MaintAssetPage />} />
                <Route path="/maintenance/orders" element={<MaintOrdersPage />} />
                <Route path="/maintenance/plans" element={<MaintPlansPage />} />
                <Route path="/crm" element={<CrmDashboard />} />
                <Route path="/crm/leads" element={<LeadsPage />} />
                <Route path="/crm/pipeline" element={<PipelinePage />} />
                <Route path="/crm/opportunities/:id" element={<OpportunityPage />} />
                <Route path="/crm/settings" element={<CrmSettingsPage />} />
                <Route path="/incentives" element={<IncentivesPage />} />
                <Route path="/incentives/s/:id" element={<SchemePage />} />
                <Route path="/my-targets" element={<MyTargetsPage />} />
                <Route path="/costs" element={<CostsPage />} />
                <Route path="/what-if" element={<WhatIfPage />} />
                <Route path="/suppliers/scorecard" element={<SupplierScorecardPage />} />
                <Route path="/customers/due" element={<CustomersDuePage />} />
                <Route path="/hr/cost-forecast" element={<StaffForecastPage />} />
                <Route path="/customers/credit-score" element={<CreditScorePage />} />
                <Route path="/year-end-forecast" element={<YearEndPage />} />
                <Route path="/sales/basket" element={<BasketPage />} />
                <Route path="/contracts" element={<ContractsPage />} />
                <Route path="/contracts/:id" element={<ContractPage />} />
                <Route path="/contract-certificates/:id" element={<CertificatePage />} />
                <Route path="/purchase-requests" element={<PurchaseRequestsPage />} />
                <Route path="/purchase-requests/:id" element={<PurchaseRequestPage />} />
                <Route path="/fx-revaluation" element={<FxRevaluationPage />} />
                <Route path="/hr/shifts" element={<ShiftsPage />} />
                <Route path="/fleet" element={<FleetDashboard />} />
                <Route path="/fleet/vehicles" element={<VehiclesPage />} />
                <Route path="/fleet/vehicles/:id" element={<VehiclePage />} />
                <Route path="/fleet/fuel" element={<FuelPage />} />
                <Route path="/fleet/trips" element={<TripsPage />} />
                <Route path="/fleet/incidents" element={<IncidentsPage />} />
                <Route path="/fleet/documents" element={<FleetDocumentsPage />} />
                <Route path="/amortizations" element={<AmortizationPage />} />
                <Route path="/ecl" element={<EclPage />} />
                <Route path="/leases" element={<LeasesPage />} />
                <Route path="/bank" element={<BankPage />} />
                <Route path="/cheques" element={<ChequesPage />} />
                <Route path="/recurring" element={<RecurringPage />} />
                <Route path="/payroll" element={<PayrollPage />} />
                <Route path="/hr" element={<HrDashboard />} />
                <Route path="/hr/employees/:id" element={<EmployeeProfile />} />
                <Route path="/hr/letters/:id" element={<LetterPage />} />
                <Route path="/hr/leaves" element={<LeavesCenter />} />
                <Route path="/hr/documents" element={<DocumentsCenter />} />
                <Route path="/hr/gosi" element={<GosiPage />} />
                <Route path="/payroll/remittances" element={<RemittancesPage />} />
                <Route path="/payroll/:tab" element={<PayrollPage />} />
                <Route path="/periods" element={<PeriodsPage />} />
                <Route path="/vat" element={<VatPage />} />
                <Route path="/tax/wht" element={<WhtPage />} />
                <Route path="/zakat" element={<ZakatPage />} />
                <Route path="/eta" element={<EtaPage />} />
                <Route path="/tax/form41" element={<Form41Page />} />
                <Route path="/tax/income-tax" element={<IncomeTaxPage />} />
                <Route path="/tax/eg-compliance" element={<EgCompliancePage />} />
                <Route path="/bank/card-settlement" element={<ClearingPage fixed="CARD" />} />
                <Route path="/estore/settlement" element={<ClearingPage />} />
                <Route path="/estore/profit" element={<EstoreProfitPage />} />
                <Route path="/tax/salary-tax-report" element={<SalaryTaxReportPage />} />
                <Route path="/analysis" element={<FinancialAnalysisPage />} />
                <Route path="/financial-report" element={<FinancialReportPage />} />
                <Route path="/periodic-reports" element={<PeriodicReportsPage />} />
                <Route path="/periodic-reports/:id" element={<PeriodicReportPage />} />
                <Route path="/final-accounts" element={<FinalAccountsPage />} />
                <Route path="/price-lists" element={<PriceListsPage />} />
                <Route path="/promotions" element={<PromotionsPage />} />
                <Route path="/ai" element={<AiAssistantPage />} />
                <Route path="/insights" element={<InsightsPage />} />
                <Route path="/digest" element={<DigestPage />} />
                <Route path="/archive" element={<ArchivePage />} />
                <Route path="/learn" element={<LearnPage />} />
                <Route path="/closing" element={<ClosingPage />} />
                <Route path="/journal-approvals" element={<JournalApprovalsPage />} />
                <Route path="/pos/modifiers" element={<ModifiersPage />} />
                <Route path="/payment-runs" element={<PaymentRunsPage />} />
                <Route path="/setoffs" element={<SetoffPage />} />
                <Route path="/categories" element={<CategoriesPage />} />
                <Route path="/recipes" element={<RecipesPage />} />
                <Route path="/cash-forecast" element={<CashForecastPage />} />
                <Route path="/auditor" element={<AuditorPage />} />
                <Route path="/cost-allocations" element={<CostAllocationsPage />} />
                <Route path="/cvp" element={<CvpPage />} />
                <Route path="/tasks" element={<TasksPage />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/loyalty" element={<LoyaltyPage />} />
                <Route path="/collections" element={<CollectionsPage />} />
                <Route path="/budgets" element={<BudgetsPage />} />
                <Route path="/budgets/:id" element={<BudgetsPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/reports/:tab" element={<ReportsPage />} />
                <Route path="/reports-center" element={<ReportCenterPage />} />
                <Route path="/reports-center/:key" element={<ReportCenterPage />} />
                <Route path="/zatca" element={<ZatcaPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/settings/templates" element={<PrintTemplatesPage />} />
                <Route path="/backups" element={<BackupsCore />} />
                <Route path="/projects" element={<ProjectsPage />} />
                <Route path="/quick" element={<QuickPage />} />
                <Route path="/notes" element={<NotesPage />} />
                <Route path="/combined" element={<CombinedPage />} />
                <Route path="/account" element={<AccountPage />} />
                <Route path="/roles" element={<RolesPage />} />
                <Route path="/users/matrix" element={<UsersMatrixPage />} />
                <Route path="/kpi" element={<KpiPage />} />
                <Route path="/mfg/kpi" element={<MfgKpiPage />} />
                <Route path="/subs/kpi" element={<SubsKpiPage />} />
                <Route path="/subs/renewals" element={<SubsRenewalsPage />} />
                <Route path="/rentals/kpi" element={<RentalsKpiPage />} />
                <Route path="/companies" element={<CompaniesPage />} />
                <Route path="/operations" element={<OperationsPage />} />
                <Route path="/approvals" element={<ApprovalsPage />} />
                <Route path="/pos/terminals" element={<TerminalsPage />} />
                <Route path="/sales-reps" element={<SalesRepsPage />} />
                <Route path="/sales-reps/:id" element={<RepStatementPage />} />
                <Route path="/my-commission" element={<MyCommissionPage />} />
                <Route path="/commissions" element={<CommissionsPage />} />
                <Route path="/commission-plans" element={<CommissionPlansPage />} />
                <Route path="/network" element={<NetworkPage />} />
                <Route path="/daily" element={<DailyPage />} />
                <Route path="/projects/:id" element={<ProjectDetailPage />} />
                <Route path="/pos/kitchen" element={<KitchenPage />} />
                <Route path="/pos/setup" element={<PosSetupPage />} />
                <Route path="/mfg" element={<MfgDashboard />} />
                <Route path="/mfg/orders" element={<MfgOrdersPage />} />
                <Route path="/mfg/orders/:id" element={<MfgOrderPage />} />
                <Route path="/mfg/boms" element={<MfgBomsPage />} />
                <Route path="/mfg/work-centers" element={<MfgWorkCentersPage />} />
                <Route path="/mfg/floor" element={<MfgFloorPage />} />
                <Route path="/mfg/plan" element={<MfgPlanPage />} />
                <Route path="/mfg/schedule" element={<MfgSchedulePage />} />
                <Route path="/mfg/unbuild" element={<MfgUnbuildPage />} />
                <Route path="/mfg/reports" element={<MfgReportsPage />} />
                <Route path="/mfg/trace" element={<MfgTracePage />} />
                <Route path="/rentals" element={<RentalsDashboard />} />
                <Route path="/subs" element={<SubsDashboard />} />
                <Route path="/subs/plans" element={<SubPlansPage />} />
                <Route path="/subs/list" element={<SubsListPage />} />
                <Route path="/subs/checkin" element={<SubCheckinPage />} />
                <Route path="/subs/usage" element={<SubUsagePage />} />
                <Route path="/subs/:id" element={<SubPage />} />
                <Route path="/rentals/assets" element={<RentalAssetsPage />} />
                <Route path="/rentals/contracts" element={<RentalContractsPage />} />
                <Route path="/rentals/contracts/:id" element={<RentalContractPage />} />
                <Route path="/rentals/calendar" element={<RentalCalendarPage />} />
                <Route path="/rentals/reports" element={<RentalReportsPage />} />
                <Route path="/settings/:tab" element={<SettingsPage />} />
                <Route path="/admin" element={me.superAdmin ? <AdminPage /> : <Navigate to="/" />} />
                <Route path="*" element={<Navigate to="/" />} />
              </Routes></React.Suspense>}</ScreenGuard>
            </div>
          </div>
        </div>
      )}
    </AppCtx.Provider>
  );
}

function SubscriptionLine({ me }: { me: any }) {
  const s = me.subscription;
  if (!s) return null;
  if (s.readOnly) return <div style={{ color: "#fca5a5" }}>⚠ {s.reason === "SUSPENDED" ? "الحساب موقوف" : s.reason === "DEVICE" ? "الترخيص لجهاز آخر — قراءة فقط" : s.reason === "LICENSE" ? "لا يوجد مفتاح ترخيص صالح — قراءة فقط" : "انتهى الاشتراك — قراءة فقط"}</div>;
  if (s.daysLeft !== null && s.daysLeft <= 30) return <div style={{ color: "#fcd34d" }}>{me.company.plan === "TRIAL" ? "تجريبي" : me.company.plan} · متبقٍ {s.daysLeft} يوم</div>;
  return <div>الخطة: {me.company.plan === "TRIAL" ? "تجريبية" : me.company.plan}</div>;
}

function CompanySwitcher({ me, onSwitched }: { me: any; onSwitched: () => void }) {
  const toast = useToast();
  const nav = useNavigate();
  if (!me.companies || me.companies.length < 2) return null;
  return (
    <Select value={me.company.id} style={{ width: 200 }} aria-label="المنشأة" onChange={async (e) => { if (e.target.value === "+") { nav("/companies"); return; } try { const r = await api("/auth/switch", { body: { companyId: e.target.value } }); session.token = r.token; onSwitched(); } catch (er: any) { toast(er.message, "err"); } }}>
      {me.companies.map((c: any) => <option key={c.id} value={c.id}>{c.nameAr}</option>)}
      <option value="+">＋ منشآتي ومنشأة جديدة…</option>
    </Select>
  );
}

function NoCompany() {
  const { reload } = React.useContext(AppCtx);
  const { run, busy } = useAction();
  const [name, setName] = useState("");
  return (
    <div className="auth"><div className="form"><div className="box card"><div className="card-b">
      <h2>أنشئ منشأتك</h2>
      <p className="muted">لا توجد منشأة مرتبطة بحسابك بعد.</p>
      <Field label="اسم المنشأة"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <button className="btn primary block mt" disabled={busy} onClick={() => run(async () => { const r = await api("/auth/companies", { body: { nameAr: name } }); session.token = r.token; reload(); })}>إنشاء</button>
    </div></div></div></div>
  );
}

function AuthPage({ mode, onDone }: { mode: "login" | "register"; onDone: () => void }) {
  const nav = useNavigate();
  const { run, busy } = useAction();
  const [f, setF] = useState<any>({ email: "", password: "", fullName: "", companyName: "", vatNumber: "", phone: "" });
  const [demo, setDemo] = useState<any>(null);
  useEffect(() => { api("/auth/demo-credentials").then(setDemo).catch(() => undefined); }, []);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const loc = useLocation();
  const charity = !!CFG.charity && (loc.pathname.startsWith("/charity") || !!CFG.assoc);
  useEffect(() => { if (!charity) return; document.title = DEFAULT_NAME; const l = document.querySelector<HTMLLinkElement>('link[rel~="icon"]'); const h = l?.href, ty = l?.type; if (l) { l.href = DEFAULT_LOGO; l.type = "image/png"; } return () => { document.title = BASE_TITLE(); if (l && h) { l.href = h; l.type = ty || ""; } }; }, [charity]);
  const [needOtp, setNeedOtp] = useState(false);
  const submit = (e: React.FormEvent) => { e.preventDefault(); run(async () => { let r: any; try { r = await api(mode === "login" ? "/auth/login" : "/auth/register", { body: f }); } catch (err: any) { if (err?.code === "OTP_REQUIRED") { setNeedOtp(true); return; } throw err; } session.token = r.token; const target = CFG.assoc ? (loc.pathname.startsWith("/charity") || loc.pathname === "/" || loc.pathname === "/login" ? "/charity" : loc.pathname) : charity ? loc.pathname : (await charityDefault()) ? "/charity" : "/"; onDone(); nav(target); }); };
  return (
    <div className={"auth" + (charity ? " ch-auth" : "")}>
      {charity ? <div className="art">
        <div className="ch-auth-id"><img src={DEFAULT_LOGO} alt={DEFAULT_NAME} /><h1>{DEFAULT_NAME}</h1><div style={{ opacity: .85 }}>ترخيص رقم {DEFAULT_LICENSE}</div></div>
        <ul>
          <li>✔ سندات القبض والصرف والتبرعات والكفالات</li>
          <li>✔ المستفيدون والمتطوعون والمشاريع والميزانية</li>
          <li>✔ العهد والمشتريات وطلبات الصرف والمسيّرات</li>
          <li>✔ نماذج A4 رسمية بشعار الجمعية — مطبوعة أو فارغة</li>
          <li>✔ قيود محاسبية آلية وقائمة الأنشطة</li>
          {CFG.assoc && <><li>✔ الأعضاء والاشتراكات، والأسهم وتوزيع الفائض للجمعيات التعاونية</li><li>✔ النظام المحاسبي الكامل بداخله: فواتير ضريبية، نقطة بيع، مخزون، رواتب، قوائم ختامية</li></>}
        </ul>
      </div> : <div className="art">
        <div className="row"><img src="/favicon.svg" width={54} alt="" /><h1>{CFG.appName}</h1></div>
        {CFG.country === "EG" ? <p style={{ fontSize: 17, opacity: .95 }}>نظام محاسبي سحابي متكامل للشركات المصرية: محاسبة عامة، مبيعات ومشتريات، نقاط بيع، مخزون، رواتب وتأمينات، وتقارير مالية — متوافق مع ضريبة القيمة المضافة 14% ومنظومة الفاتورة والإيصال الإلكتروني.</p> : CFG.desktop ? <p style={{ fontSize: 17, opacity: .95 }}>نسخة سطح المكتب — تعمل على هذا الجهاز دون إنترنت، وبياناتك محفوظة عليه فقط. محاسبة عامة، مبيعات ومشتريات، نقاط بيع، مخزون، أصول، وتقارير مالية — متوافقة مع ضريبة القيمة المضافة والفوترة الإلكترونية (المرحلتان الأولى والثانية).</p> : <p style={{ fontSize: 17, opacity: .95 }}>نظام محاسبي سحابي متكامل للمنشآت السعودية: محاسبة عامة، مبيعات ومشتريات، نقاط بيع، مخزون، أصول، وتقارير مالية — متوافق مع ضريبة القيمة المضافة والفوترة الإلكترونية (المرحلتان الأولى والثانية).</p>}
        <ul>
          {CFG.country === "EG" ? <><li>✔ دليل حسابات مصري جاهز وقيود آلية لكل عملية</li><li>✔ الفاتورة والإيصال الإلكتروني (مصلحة الضرائب) والخصم تحت حساب الضريبة (نموذج 41)</li><li>✔ رواتب بالتأمينات (قانون 148) وضريبة كسب العمل</li></> : <><li>✔ دليل حسابات سعودي جاهز وقيود آلية لكل عملية</li>
          <li>✔ فواتير ضريبية مع QR وربط مع منصة فاتورة (ZATCA)</li></>}
          <li>✔ نقطة بيع سريعة بالورديات ومتعددة طرق الدفع</li>
          <li>✔ مخزون بالمتوسط المرجح وكرت صنف وجرد</li>
          <li>✔ ميزان مراجعة، قائمة دخل، ميزانية، تدفقات نقدية، أعمار ديون، إقرار ضريبي</li>
          <li>✔ متعدد الشركات والمستخدمين مع صلاحيات وسجل تدقيق</li>
        </ul>
      </div>}
      <div className="form">
        <form className="box card" onSubmit={submit}>
          <div className="card-b">
            {charity && <div className="ch-auth-m"><img src={DEFAULT_LOGO} alt="" /><b>{DEFAULT_NAME}</b></div>}<h2 className="mb">{mode === "login" ? "تسجيل الدخول" : "إنشاء حساب جديد"}</h2>
            {CFG.desktop && !charity && <div className="alert info small">💻 <b>الوضع المحلي:</b> قاعدة البيانات على هذا الجهاز — الحسابات هنا مستقلة عن حسابات السحابة. {mode === "login" ? "أول مرة؟ أنشئ حساب منشأتك من «إنشاء حساب جديد»." : ""}</div>}
            {charity && <div className="alert info small">{CFG.assoc ? <>الدخول إلى نظام الجمعية والنظام المحاسبي — حساب واحد للاثنين</> : <>الدخول إلى منصة {DEFAULT_NAME} — بحساب ميزان ERP نفسه</>}</div>}
            <div className="grid">
              {mode === "register" && <>
                <Field label="الاسم الكامل"><Input required value={f.fullName} onChange={set("fullName")} /></Field>
                <Field label="اسم المنشأة"><Input required value={f.companyName} onChange={set("companyName")} /></Field>
                <Field label={`${CFG.taxIdLabel} (اختياري)`}><Input value={f.vatNumber} onChange={set("vatNumber")} placeholder={CFG.country === "EG" ? "9 أرقام" : "3xxxxxxxxxxxxx3"} dir="ltr" /></Field>
                <Field label="الجوال"><Input value={f.phone} onChange={set("phone")} dir="ltr" /></Field>
              </>}
              <Field label="البريد الإلكتروني"><Input required type="email" value={f.email} onChange={set("email")} dir="ltr" autoFocus /></Field>
              <Field label="كلمة المرور"><Input required type="password" value={f.password} onChange={set("password")} dir="ltr" /></Field>
              {needOtp && mode === "login" && <Field label="رمز التحقق من تطبيق المصادقة" hint="6 أرقام — أو أحد رموز الاسترداد"><Input required autoFocus dir="ltr" inputMode="numeric" autoComplete="one-time-code" value={f.otp || ""} onChange={set("otp")} placeholder="000000" /></Field>}
              <button className="btn primary lg" disabled={busy}>{mode === "login" ? "دخول" : "إنشاء الحساب وبدء التجربة المجانية"}</button>
              {mode === "login" && <div className="small" style={{ textAlign: "center" }}><a href="/forgot" data-forgot-link onClick={(e) => { e.preventDefault(); nav("/forgot"); }}>نسيت كلمة المرور؟</a></div>}
              {demo?.email && mode === "login" && <button type="button" className="btn" onClick={() => setF({ ...f, email: demo.email, password: demo.password })}>تعبئة بيانات الحساب التجريبي</button>}
              {CFG.demoView && !charity && <a className="btn" href="/demo" data-demo-link title="تصفّح البرنامج ببيانات وهمية دون تسجيل دخول — للاطلاع فقط">👁 نسخة الديمو (بدون تسجيل)</a>}
              <div className="muted small" style={{ textAlign: "center" }}><a href="/privacy">سياسة الخصوصية</a> · <a href="/terms">شروط الاستخدام</a> <LangToggle className="btn sm" /></div>
              <div className="muted small" style={{ textAlign: "center" }}>
                {mode === "login" ? <>ليس لديك حساب؟ <a href="/register" onClick={(e) => { e.preventDefault(); nav("/register"); }}>سجّل منشأتك مجاناً</a></> : <>لديك حساب؟ <a href="/login" onClick={(e) => { e.preventDefault(); nav("/login"); }}>سجّل الدخول</a></>}
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
