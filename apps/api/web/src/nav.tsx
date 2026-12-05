/**
 * Main menu: a few top-level modules, each opening to its screens — the layout accountants know from Qoyod, Daftra,
 * Odoo, Zoho Books and QuickBooks (sales · purchases · expenses · inventory · cash & banks · accounting · payroll ·
 * taxes · final accounts · reports · settings), with direct «＋ new» shortcuts and a menu filter.
 */
import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { CFG } from "./shared/country";
import { useFavs } from "./pages/Learn";

export type NavItem = { to: string; label: string; perm: string; sa?: boolean; eg?: boolean; company?: boolean; action?: boolean; /** only for a user who is a sales representative */ rep?: boolean };
export type NavGroup = { key: string; ic: string; label: string; to?: string; perm?: string; items?: NavItem[] };
/** 3.54.0: the activity-specific sections sit in their own menu tab, so the accounting menu stays short. */
export const SECTOR_KEYS = ["sectors", "resto", "mfg", "rent", "subs", "estore", "maint", "fleet", "contract"];
const tabOf = (key?: string) => (key && SECTOR_KEYS.includes(key) ? "sector" : "main");

export const NAV_TREE: NavGroup[] = [
  { key: "home", ic: "▦", label: "لوحة المؤشرات", to: "/", perm: "dashboard.read" },
  { key: "ops", ic: "🗂", label: "لوحة العمليات (كل الأقسام)", to: "/operations", perm: "dashboard.read" },
  { key: "quick", ic: "⚡", label: "سجّل عملية", to: "/quick", perm: "dashboard.read" },
  { key: "daily", ic: "🗓", label: "التقرير اليومي", to: "/daily", perm: "reports.read" },
  { key: "insights", ic: "📈", label: "لوحة الإدارة والتحليل", to: "/insights", perm: "reports.read" },
  { key: "ai", ic: "✨", label: "المساعد الذكي", to: "/ai", perm: "dashboard.read" },
  { key: "pos", ic: "🛒", label: "نقطة البيع", to: "/pos", perm: "pos.use" },
  { key: "sectors", ic: "🧭", label: "دليل الأنشطة المتخصصة", to: "/sectors", perm: "dashboard.read" },
  { key: "resto", ic: "🍽", label: "المطاعم والمقاهي", items: [
    { to: "/recipes", label: "الوصفات وتكلفة الأطباق", perm: "products.read", company: true },
    { to: "/recipes?tab=preps", label: "التحضيرات (وصفة أولية ونهائية)", perm: "products.read", company: true },
    { to: "/recipes?tab=batches", label: "الطبخات (التصنيع)", perm: "products.read", company: true },
    { to: "/recipes?tab=close", label: "إقفال اليوم وإهلاك المتبقي", perm: "inventory.read", company: true },
    { to: "/recipes?tab=cost", label: "تقرير تكاليف الطعام", perm: "reports.read", company: true },
    { to: "/recipes?tab=buy", label: "خطة شراء المكونات", perm: "inventory.read", company: true },
    { to: "/recipes?tab=kitchen", label: "أداء المطبخ (أوقات التجهيز)", perm: "reports.read", company: true },
    { to: "/recipes?tab=eng", label: "هندسة القائمة", perm: "products.read", company: true },
    { to: "/recipes?tab=import", label: "إدخال الخلطات من Excel", perm: "products.write", company: true },
    { to: "/recipes?tab=impact", label: "أثر سعر المكوّن على الأطباق", perm: "products.read", company: true },
    { to: "/recipes?tab=guide", label: "كيف تُحسب التكلفة؟ (مثال الشاورما)", perm: "products.read", company: true },
    { to: "/reports-center?m=resto", label: "تقارير المطاعم التفصيلية", perm: "reports.read", company: true },
    { to: "/pos/modifiers", label: "الإضافات ورسوم الخدمة", perm: "products.read", company: true },
    { to: "/pos/setup", label: "النشاط والطاولات ومحطات المطبخ", perm: "settings.read", company: true },
    { to: "/pos/kitchen", label: "شاشة المطبخ", perm: "pos.use", company: true },
  ] },
  { key: "mfg", ic: "🏭", label: "التصنيع", items: [
    { to: "/mfg/orders?new=1", label: "أمر تصنيع جديد", perm: "mfg.write", action: true },
    { to: "/mfg/boms?new=1", label: "قائمة مواد جديدة", perm: "mfg.write", action: true },
    { to: "/mfg", label: "لوحة التصنيع", perm: "mfg.read", company: true },
    { to: "/mfg/orders", label: "أوامر التصنيع", perm: "mfg.read", company: true },
    { to: "/mfg/floor", label: "شاشة الورشة (تنفيذ المراحل)", perm: "mfg.read", company: true },
    { to: "/mfg/boms", label: "قوائم المواد والخلطات والمراحل", perm: "mfg.read", company: true },
    { to: "/mfg/work-centers", label: "مراكز العمل وتكلفة الساعة", perm: "mfg.read", company: true },
    { to: "/mfg/plan", label: "تخطيط احتياجات المواد", perm: "mfg.read", company: true },
    { to: "/mfg/schedule", label: "جدولة وأحمال مراكز العمل", perm: "mfg.read", company: true },
    { to: "/mfg/unbuild", label: "الفك والتفكيك", perm: "mfg.read", company: true },
    { to: "/mfg/trace", label: "تتبّع الدفعات والأرقام التسلسلية", perm: "mfg.read", company: true },
    { to: "/mfg/reports", label: "تقارير التصنيع والانحرافات", perm: "mfg.read", company: true },
    { to: "/mfg/kpi", label: "مؤشرات التصنيع والتوقفات (OEE)", perm: "mfg.read", company: true },
    { to: "/reports-center?m=mfg", label: "تقارير التصنيع التفصيلية", perm: "reports.read", company: true },
  ] },
  { key: "contract", ic: "🏗️", label: "المقاولات والمستخلصات", items: [
    { to: "/contracts?new=1", label: "عقد جديد", perm: "sales.write", action: true, company: true },
    { to: "/contracts", label: "عقود المالكين ومستخلصاتها", perm: "sales.read", company: true },
    { to: "/contracts?tab=SUBCONTRACT", label: "عقود مقاولي الباطن", perm: "purchases.read", company: true },
    { to: "/projects", label: "المشاريع وربحيتها", perm: "reports.read", company: true },
    { to: "/purchase-requests", label: "طلبات الشراء للمشاريع", perm: "purchases.read", company: true },
    { to: "/reports-center?m=contract", label: "تقارير المقاولات التفصيلية", perm: "reports.read", company: true },
  ] },
  { key: "rent", ic: "🔑", label: "التأجير", items: [
    { to: "/rentals/contracts?new=1", label: "عقد إيجار جديد", perm: "sales.write", action: true },
    { to: "/rentals", label: "لوحة التأجير", perm: "sales.read", company: true },
    { to: "/rentals/contracts", label: "عقود الإيجار والحجوزات", perm: "sales.read", company: true },
    { to: "/rentals/assets", label: "أصول التأجير وأسعارها", perm: "sales.read", company: true },
    { to: "/rentals/calendar", label: "تقويم الإشغال", perm: "sales.read", company: true },
    { to: "/rentals/reports", label: "تقارير التأجير والعائد", perm: "sales.read", company: true },
    { to: "/rentals/kpi", label: "مؤشرات التأجير والإشغال", perm: "sales.read", company: true },
    { to: "/reports-center?m=rental", label: "تقارير التأجير التفصيلية", perm: "reports.read", company: true },
  ] },
  { key: "subs", ic: "🔁", label: "الاشتراكات", items: [
    { to: "/subs/list?new=1", label: "مشترك جديد", perm: "sales.write", action: true },
    { to: "/subs", label: "لوحة الاشتراكات", perm: "sales.read", company: true },
    { to: "/subs/list", label: "المشتركون", perm: "sales.read", company: true },
    { to: "/subs/plans", label: "خطط الاشتراك", perm: "sales.read", company: true },
    { to: "/subs/checkin", label: "تسجيل الحضور", perm: "sales.read", company: true },
    { to: "/subs/usage", label: "تقرير الحضور والاستخدام", perm: "sales.read", company: true },
    { to: "/subs/kpi", label: "مؤشرات الاشتراكات والإلغاء", perm: "sales.read", company: true },
    { to: "/subs/renewals", label: "تذكير التجديد", perm: "sales.read", company: true },
    { to: "/reports-center?m=subs", label: "تقارير الاشتراكات التفصيلية", perm: "reports.read", company: true },
  ] },
  { key: "tasks", ic: "☑", label: "المهام والمتابعات", to: "/tasks", perm: "dashboard.read" },
  { key: "calendar", ic: "📅", label: "تقويم الأعمال", to: "/calendar", perm: "dashboard.read" },
  { key: "approvals", ic: "✅", label: "طلبات الاعتماد", to: "/approvals", perm: "dashboard.read" },
  { key: "crm", ic: "🤝", label: "علاقات العملاء (CRM)", items: [
    { to: "/crm/leads?new=1", label: "عميل محتمل جديد", perm: "sales.write", action: true },
    { to: "/crm/pipeline?new=1", label: "فرصة بيع جديدة", perm: "sales.write", action: true },
    { to: "/crm", label: "لوحة علاقات العملاء", perm: "sales.read" },
    { to: "/crm/leads", label: "العملاء المحتملون", perm: "sales.read" },
    { to: "/crm/pipeline", label: "مسار الفرص", perm: "sales.read" },
    { to: "/crm/settings", label: "مراحل الفرص ونموذج الموقع", perm: "settings.read", company: true },
    { to: "/reports-center?m=crm", label: "تقارير علاقات العملاء", perm: "reports.read" },
  ] },
  { key: "sales", ic: "🧾", label: "المبيعات", items: [
    { to: "/sales/invoices?new=INVOICE", label: "فاتورة مبيعات جديدة", perm: "sales.write", action: true },
    { to: "/customers?new=1", label: "عميل جديد", perm: "partners.write", action: true },
    { to: "/sales/invoices", label: "فواتير المبيعات", perm: "sales.read" },
    { to: "/sales/quotations", label: "عروض الأسعار وأوامر البيع", perm: "sales.read" },
    { to: "/sales/credit-notes", label: "الإشعارات الدائنة والمرتجعات", perm: "sales.read" },
    { to: "/customers", label: "العملاء", perm: "partners.read" },
    { to: "/customers/due", label: "عملاء حان موعد شرائهم", perm: "sales.read", company: true },
    { to: "/customers/credit-score", label: "التقييم الائتماني للعملاء وحدودهم", perm: "sales.read", company: true },
    { to: "/sales/basket", label: "الأصناف التي تُشترى معاً", perm: "reports.read", company: true },
    { to: "/receipts", label: "سندات القبض", perm: "payments.read" },
    { to: "/collections", label: "التحصيل والمتابعة", perm: "sales.read" },
    { to: "/my-commission", label: "حسابي كمندوب وعمولتي", perm: "sales.read", rep: true },
    { to: "/my-targets", label: "أهدافي وحافزي", perm: "dashboard.read", rep: true },
    { to: "/sales-reps", label: "المندوبون", perm: "sales.read", company: true },
    { to: "/commissions", label: "عمولات المندوبين وتسويتها", perm: "reports.read", company: true },
    { to: "/commission-plans", label: "خطط العمولات والشرائح", perm: "reports.read", company: true },
    { to: "/price-lists", label: "قوائم الأسعار", perm: "products.read" },
    { to: "/promotions", label: "العروض والخصومات", perm: "sales.read" },
    { to: "/loyalty", label: "نقاط الولاء", perm: "sales.read" },
    { to: "/insights?tab=sales", label: "تحليل المبيعات والأكثر مبيعاً", perm: "reports.read" },
    { to: "/reports-center?m=sales", label: "تقارير المبيعات التفصيلية", perm: "reports.read" },
  ] },
  { key: "purchases", ic: "📦", label: "المشتريات", items: [
    { to: "/purchases/invoices?new=INVOICE", label: "فاتورة مشتريات جديدة", perm: "purchases.write", action: true },
    { to: "/suppliers?new=1", label: "مورد جديد", perm: "partners.write", action: true },
    { to: "/purchase-requests?new=1", label: "طلب شراء جديد", perm: "purchases.read", action: true, company: true },
    { to: "/purchase-requests", label: "طلبات الشراء ومقارنة العروض", perm: "purchases.read", company: true },
    { to: "/purchases/invoices", label: "فواتير المشتريات", perm: "purchases.read" },
    { to: "/purchases/orders", label: "أوامر الشراء", perm: "purchases.read" },
    { to: "/suppliers/scorecard", label: "تقييم الموردين وفرص التوفير", perm: "purchases.read", company: true },
    { to: "/purchases/returns", label: "مرتجعات المشتريات", perm: "purchases.read" },
    { to: "/suppliers", label: "الموردون", perm: "partners.read" },
    { to: "/vouchers", label: "سندات الصرف", perm: "payments.read" },
    { to: "/payment-runs", label: "مقترح سداد الموردين", perm: "accounting.write", company: true },
    { to: "/setoffs", label: "مقاصة عميل/مورد", perm: "payments.read", company: true },
    { to: "/insights?tab=purchases", label: "تحليل المشتريات والموردين", perm: "reports.read" },
    { to: "/reports-center?m=purchases", label: "تقارير المشتريات التفصيلية", perm: "reports.read" },
  ] },
  { key: "expenses", ic: "🧮", label: "المصروفات", items: [
    { to: "/expenses?new=1", label: "تسجيل مصروف", perm: "expenses.write", action: true },
    { to: "/recurring?new=rent", label: "إيجار دوري", perm: "accounting.write", action: true, company: true },
    { to: "/recurring?new=expense", label: "مصروف دوري", perm: "accounting.write", action: true, company: true },
    { to: "/expenses", label: "سجل المصروفات", perm: "expenses.read" },
    { to: "/recurring", label: "المصروفات والقيود الدورية", perm: "accounting.read", company: true },
    { to: "/reports/expenses", label: "تحليل المصروفات", perm: "reports.read", company: true },
    { to: "/projects", label: "مراكز التكلفة والمشاريع", perm: "reports.read", company: true },
    { to: "/reports/cost-centers", label: "ربحية مراكز التكلفة (ملخص)", perm: "reports.read", company: true },
    { to: "/cost-allocations", label: "توزيع التكاليف المشتركة", perm: "accounting.read", company: true },
    { to: "/cvp", label: "نقطة التعادل وهامش المساهمة", perm: "reports.read", company: true },
    { to: "/reports-center?m=expenses", label: "تقارير المصروفات التفصيلية", perm: "reports.read" },
  ] },
  { key: "maint", ic: "🛠", label: "الصيانة", items: [
    { to: "/maintenance/orders?new=1", label: "بلاغ عطل / أمر عمل", perm: "maint.read", action: true },
    { to: "/maintenance", label: "لوحة الصيانة", perm: "maint.read", company: true },
    { to: "/maintenance/orders", label: "أوامر العمل والأعطال", perm: "maint.read", company: true },
    { to: "/maintenance/plans", label: "الصيانة الوقائية والدورية", perm: "maint.read", company: true },
    { to: "/maintenance/assets", label: "المعدات والمباني والأجهزة", perm: "maint.read", company: true },
  ] },
  { key: "fleet", ic: "🚗", label: "الأسطول والسيارات", items: [
    { to: "/fleet/fuel?new=1", label: "تعبئة وقود", perm: "maint.write", action: true },
    { to: "/fleet", label: "لوحة الأسطول", perm: "maint.read", company: true },
    { to: "/fleet/vehicles", label: "السيارات والمركبات", perm: "maint.read", company: true },
    { to: "/fleet/documents", label: "رخص السير والتأمين والفحص", perm: "maint.read", company: true },
    { to: "/fleet/fuel", label: "الوقود والاستهلاك", perm: "maint.read", company: true },
    { to: "/fleet/trips", label: "الرحلات وأوامر الحركة", perm: "maint.read", company: true },
    { to: "/fleet/incidents", label: "المخالفات والحوادث", perm: "maint.read", company: true },
  ] },
  { key: "estore", ic: "🛍", label: "المتاجر الإلكترونية", items: [
    { to: "/estore/profit", label: "ربحية الطلبات (لكل طلب ووحدة)", perm: "accounting.read", sa: true, company: true },
    { to: "/estore/settlement", label: "تسوية المنصات مع البنك والعمولات", perm: "payments.read", sa: true, company: true },
    { to: "/settings/salla", label: "ربط متجر سلة", perm: "settings.read", sa: true, company: true },
    { to: "/settings/zid", label: "ربط متجر زد", perm: "settings.read", sa: true, company: true },
    { to: "/reports-center?m=estore", label: "تقارير المتاجر التفصيلية", perm: "reports.read", sa: true, company: true },
  ] },
  { key: "inventory", ic: "🏬", label: "المخزون", items: [
    { to: "/products", label: "الأصناف والخدمات", perm: "products.read" },
    { to: "/categories", label: "التصنيفات (رئيسية وفرعية)", perm: "products.read" },
    { to: "/inventory", label: "تقييم المخزون", perm: "inventory.read" },
    { to: "/inventory?tab=adj", label: "الجرد والتسويات والتحويلات", perm: "inventory.read" },
    { to: "/inventory?tab=wh", label: "المستودعات", perm: "inventory.read" },
    { to: "/inventory/settings", label: "إعدادات المخازن وحدود الأصناف", perm: "inventory.read" },
    { to: "/inventory/count-sheet", label: "ورقة الجرد وملخص العمليات", perm: "inventory.read" },
    { to: "/lots", label: "الدفعات والصلاحية", perm: "inventory.read" },
    { to: "/reorder", label: "إعادة الطلب", perm: "inventory.read" },
    { to: "/costs", label: "تكاليف وهوامش الأصناف", perm: "reports.read" },
    { to: "/labels", label: "ملصقات الباركود", perm: "products.read" },
    { to: "/insights?tab=stock", label: "تنبيهات المخزون وتحليل الأصناف", perm: "reports.read" },
    { to: "/reports-center?m=inventory", label: "تقارير المخزون التفصيلية", perm: "reports.read" },
  ] },
  { key: "cash", ic: "🏦", label: "النقدية والبنوك", items: [
    { to: "/treasury", label: "الخزائن والحسابات البنكية", perm: "payments.read" },
    { to: "/cheques", label: "الشيكات", perm: "payments.read", company: true },
    { to: "/bank", label: "التسوية البنكية", perm: "accounting.read", company: true },
    { to: "/bank/card-settlement", label: "تسوية أجهزة الشبكة والبطاقات", perm: "payments.read", company: true },
    { to: "/cash-forecast", label: "توقع التدفق النقدي (13 أسبوعاً)", perm: "accounting.read", company: true },
    { to: "/payment-runs", label: "مقترح سداد الموردين", perm: "accounting.write", company: true },
    { to: "/setoffs", label: "مقاصة عميل/مورد", perm: "payments.read", company: true },
    { to: "/insights?tab=money", label: "الذمم والسيولة المتوقعة", perm: "reports.read" },
    { to: "/reports-center?m=treasury", label: "تقارير الخزينة التفصيلية", perm: "reports.read" },
  ] },
  { key: "gl", ic: "📒", label: "المحاسبة العامة", items: [
    { to: "/journals?new=manual", label: "قيد يومية جديد", perm: "accounting.write", action: true },
    { to: "/journals", label: "القيود اليومية", perm: "accounting.read" },
    { to: "/journal-approvals", label: "قيود بانتظار الاعتماد", perm: "accounting.read", company: true },
    { to: "/accounts", label: "دليل الحسابات", perm: "accounting.read", company: true },
    { to: "/assets", label: "الأصول الثابتة والإهلاك", perm: "assets.read", company: true },
    { to: "/fixed-assets/policy", label: "سياسة الإهلاك وفئات الأصول", perm: "assets.read", company: true },
    { to: "/fixed-assets/movement", label: "حركة الأصول وفحص الاحتساب", perm: "assets.read", company: true },
    { to: "/fx-revaluation", label: "إعادة تقييم أرصدة العملات الأجنبية", perm: "accounting.read", company: true },
    { to: "/amortizations", label: "المدفوع مقدماً والإيرادات المؤجلة", perm: "accounting.read", company: true },
    { to: "/ecl", label: "مخصص الديون المشكوك فيها", perm: "accounting.read", company: true },
    { to: "/leases", label: "عقود الإيجار (حق الاستخدام)", perm: "accounting.read", company: true },
    { to: "/budgets", label: "الموازنات التقديرية", perm: "reports.read", company: true },
    { to: "/auditor", label: "المدقق الذكي للقيود", perm: "accounting.read", company: true },
    { to: "/closing", label: "إقفال الشهر (قائمة التحقق)", perm: "accounting.read", company: true },
    { to: "/periods", label: "السنوات والفترات المالية", perm: "accounting.read", company: true },
  ] },
  { key: "payroll", ic: "👔", label: "الموارد البشرية والرواتب", items: [
    { to: "/hr/leaves?new=1", label: "طلب إجازة", perm: "hr.write", action: true },
    { to: "/hr", label: "لوحة الموارد البشرية", perm: "hr.read", company: true },
    { to: "/hr/leaves", label: "الإجازات وطلباتها", perm: "hr.read", company: true },
    { to: "/hr/documents", label: "وثائق الموظفين وانتهاؤها", perm: "hr.read", company: true },
    { to: "/payroll", label: "مسيرات الرواتب", perm: "hr.read", company: true },
    { to: "/payroll/attendance", label: "الحضور والانصراف", perm: "hr.read", company: true },
    { to: "/hr/shifts", label: "الورديات ومواعيدها", perm: "hr.read", company: true },
    { to: "/payroll/items", label: "الإضافي والحسميات والجزاءات", perm: "hr.read", company: true },
    { to: "/payroll/employees", label: "الموظفون", perm: "hr.read", company: true },
    { to: "/incentives", label: "الحوافز والأهداف", perm: "hr.read", company: true },
    { to: "/payroll/loans", label: "السلف", perm: "hr.read", company: true },
    { to: "/payroll/provisions", label: "مخصصات نهاية الخدمة والإجازات", perm: "hr.read", company: true },
    { to: "/hr/cost-forecast", label: "توقع تكلفة الموظفين (12 شهراً)", perm: "hr.read", company: true },
    { to: "/payroll/settlements", label: "التصفية النهائية", perm: "hr.read", company: true },
    { to: "/payroll/remittances", label: "توريد التأمينات واستقطاعات الرواتب", perm: "accounting.read", company: true },
    { to: "/hr/gosi", label: "نسب التأمينات وسياسة المسير", perm: "hr.read", sa: true, company: true },
    { to: "/hr/gosi", label: "سياسة اعتماد المسير", perm: "hr.read", eg: true, company: true },
    { to: "/tax/salary-tax-report", label: "تقرير ضريبة المرتبات (نموذج 4 والتسوية)", perm: "accounting.read", eg: true, company: true },
    { to: "/reports-center?m=hr", label: "تقارير الموارد البشرية والرواتب", perm: "reports.read", company: true },
  ] },
  { key: "tax", ic: "٪", label: "الضرائب والزكاة", items: [
    { to: "/vat", label: "ضريبة القيمة المضافة والإقرار", perm: "vat.read", company: true },
    { to: "/zatca", label: "الفوترة الإلكترونية (ZATCA)", perm: "settings.read", sa: true, company: true },
    { to: "/eta", label: "الفاتورة والإيصال الإلكتروني", perm: "settings.read", eg: true, company: true },
    { to: "/tax/wht", label: "ضريبة الاستقطاع (غير المقيمين)", perm: "vat.read", sa: true, company: true },
    { to: "/tax/form41", label: "الخصم تحت حساب الضريبة (نموذج 41)", perm: "vat.read", eg: true, company: true },
    { to: "/zakat", label: "احتساب الزكاة الشرعية", perm: "accounting.read", sa: true, company: true },
    { to: "/tax/income-tax", label: "ضريبة الدخل (22.5%)", perm: "accounting.read", eg: true, company: true },
    { to: "/tax/eg-compliance", label: "الالتزامات السنوية (مبسط · تكافلية · احتياطي)", perm: "accounting.read", eg: true, company: true },
  ] },
  { key: "final", ic: "📚", label: "الحسابات الختامية", items: [
    { to: "/final-accounts", label: "كل القوائم", perm: "reports.read", company: true },
    { to: "/final-accounts?tab=bs", label: "قائمة المركز المالي (الميزانية)", perm: "reports.read", company: true },
    { to: "/final-accounts?tab=is", label: "قائمة الدخل", perm: "reports.read", company: true },
    { to: "/final-accounts?tab=eq", label: "التغيرات في حقوق الملكية", perm: "reports.read", company: true },
    { to: "/notes", label: "إيضاحات القوائم المالية", perm: "reports.read", company: true },
    { to: "/combined", label: "القوائم المجمّعة لعدة منشآت", perm: "reports.read", company: true },
    { to: "/final-accounts?tab=cf", label: "التدفقات النقدية", perm: "reports.read", company: true },
    { to: "/final-accounts?tab=chk", label: "ترابط القوائم", perm: "reports.read", company: true },
    { to: "/closing", label: "إقفال الشهر (قائمة التحقق)", perm: "accounting.read", company: true },
    { to: "/periods?tab=close", label: "فحص وإقفال السنة", perm: "accounting.read", company: true },
  ] },
  { key: "reports", ic: "📊", label: "التقارير", items: [
    { to: "/insights", label: "لوحة الإدارة والتحليل", perm: "reports.read" },
    { to: "/financial-report", label: "التقرير المالي المكتوب", perm: "reports.read" },
    { to: "/periodic-reports", label: "التقارير المالية الدورية", perm: "reports.read", company: true },
    { to: "/insights?tab=alerts", label: "التنبيهات والملاحظات", perm: "reports.read" },
    { to: "/reports-center", label: "مركز التقارير (كل التقارير)", perm: "reports.read" },
    { to: "/digest", label: "تقارير الإدارة بالبريد", perm: "settings.read", company: true },
    { to: "/reports/trial-balance", label: "ميزان المراجعة", perm: "reports.read" },
    { to: "/reports/income", label: "قائمة الدخل لفترة", perm: "reports.read" },
    { to: "/reports/income-compare", label: "قائمة دخل مقارنة", perm: "reports.read" },
    { to: "/reports/balance-sheet", label: "الميزانية العمومية بتاريخ", perm: "reports.read" },
    { to: "/reports/cash-flow", label: "التدفقات النقدية", perm: "reports.read" },
    { to: "/reports/statements", label: "كشوف الحسابات", perm: "reports.read" },
    { to: "/reports/aging", label: "أعمار الديون", perm: "reports.read" },
    { to: "/reports/sales", label: "تحليل المبيعات", perm: "reports.read" },
    { to: "/reports/salespersons", label: "المبيعات حسب المندوب / الكاشير", perm: "reports.read", company: true },
    { to: "/reports/branches", label: "مقارنة الفروع", perm: "reports.read" },
    { to: "/reports/budget", label: "الموازنة مقابل الفعلي", perm: "reports.read", company: true },
    { to: "/analysis", label: "التحليل المالي والمؤشرات", perm: "reports.read", company: true },
    { to: "/what-if", label: "محاكي القرارات (ماذا لو؟)", perm: "reports.read", company: true },
    { to: "/year-end-forecast", label: "توقع نتيجة نهاية السنة", perm: "reports.read", company: true },
    { to: "/kpi", label: "بطاقة مؤشرات الأداء (KPI) والأهداف", perm: "reports.read", company: true },
    { to: "/kpi?tab=customers", label: "تحليل العملاء (الشرائح والاحتفاظ)", perm: "reports.read", company: true },
    { to: "/reports/integrity", label: "فحص التطابق", perm: "reports.read", company: true },
  ] },
  { key: "archive", ic: "🗄", label: "الأرشيف والمستندات", items: [
    { to: "/archive", label: "كل المستندات", perm: "reports.read" },
    { to: "/archive?tab=general", label: "مستندات المنشأة (سجل، رخص، عقود)", perm: "reports.read" },
    { to: "/archive?tab=expiring", label: "مستندات تنتهي قريباً", perm: "reports.read" },
    { to: "/archive?tab=missing", label: "فواتير ومصروفات بلا مرفق", perm: "reports.read" },
  ] },
  { key: "learn", ic: "🎓", label: "مركز التعلّم والشروحات", to: "/learn", perm: "dashboard.read" },
  { key: "settings", ic: "⚙", label: "الإعدادات", items: [
    { to: "/settings", label: "بيانات المنشأة", perm: "settings.read", company: true },
    { to: "/settings/invoice", label: "الفاتورة والطباعة", perm: "settings.read", company: true },
    { to: "/settings/templates", label: "قوالب الفواتير والإيصالات", perm: "settings.read", company: true },
    { to: "/backups", label: "الحفظ اليومي (النسخ الاحتياطية)", perm: "settings.read", company: true },
    { to: "/pos/setup", label: "نقطة البيع: النشاط والطاولات", perm: "settings.read", company: true },
    { to: "/pos/terminals", label: "نقطة البيع: أجهزة الشبكة (مدى)", perm: "settings.read", company: true },
    { to: "/pos/modifiers", label: "نقطة البيع: الإضافات ورسوم الخدمة", perm: "products.read", company: true },
    { to: "/recipes", label: "تكاليف المطاعم: الوصفات والتحضيرات", perm: "products.read", company: true },
    { to: "/pos/kitchen", label: "شاشة المطبخ", perm: "pos.use", company: true },
    { to: "/settings/branches", label: "الفروع والمستودعات", perm: "settings.read", company: true },
    { to: "/account", label: "حسابي والأمان", perm: "dashboard.read" },
    { to: "/settings/users", label: "المستخدمون والصلاحيات", perm: "settings.read", company: true },
    { to: "/roles", label: "الأدوار وصلاحياتها", perm: "users.read", company: true },
    { to: "/users/matrix", label: "مصفوفة الصلاحيات ومدة الدخول", perm: "users.read", company: true },
    { to: "/companies", label: "منشآتي (أكثر من شركة)", perm: "dashboard.read" },
    { to: "/network", label: "الشبكة والأجهزة المتصلة", perm: "users.read", company: true },
    { to: "/settings/currencies", label: "العملات", perm: "settings.read", company: true },
    { to: "/settings/integrations", label: "التكامل والربط (API)", perm: "settings.read", company: true },
    { to: "/settings/salla", label: "متجر سلة", perm: "settings.read", sa: true, company: true },
    { to: "/settings/zid", label: "متجر زد", perm: "settings.read", sa: true, company: true },
    { to: "/settings/license", label: "الاشتراك والترخيص", perm: "settings.read", company: true },
    { to: "/settings/backup", label: "النسخ الاحتياطي", perm: "settings.read", company: true },
    { to: "/settings/audit", label: "سجل التدقيق", perm: "settings.read", company: true },
    { to: "/settings/demo", label: "البيانات التجريبية", perm: "settings.read", company: true },
  ] },
];

const split = (to: string) => { const [path, qs = ""] = to.split("?"); return { path, params: new URLSearchParams(qs) }; };
const norm = (s: string) => s.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();

/** How well a menu entry matches the open page: exact path + its ?tab wins, then the longest parent path. −1 = no match. */
function score(to: string, pathname: string, search: string) {
  const { path, params } = split(to);
  if (params.has("new")) return -1;
  const cur = new URLSearchParams(search);
  if (path === pathname) {
    for (const [k, v] of params) if (cur.get(k) !== v) return -1;
    if ((!params.has("tab") && cur.get("tab")) || (!params.has("m") && cur.get("m"))) return 500; // another entry owns this tab
    return 1000 + [...params].length;
  }
  if (path !== "/" && pathname.startsWith(path + "/") && ![...params].length) return path.length;
  return -1;
}

/** Visible tree for this user, and the entry that matches the current page. */
/** 3.61.0: screens the member's role hides (menu entries by address, whole groups as `g:key`). Set by the shell on every render. */
export const navAccess: { hidden: string[]; rep?: boolean } = { hidden: [] };
/** Whether an open address is one of the hidden screens: the same path, and the entry's own query when it has one. */
export function screenHidden(pathname: string, search = "") {
  if (!navAccess.hidden.length) return false;
  const sp = new URLSearchParams(search);
  const hit = (to: string) => { const [p, qs] = to.split("?"); if (p !== pathname) return false; if (!qs) return true; return [...new URLSearchParams(qs)].every(([k, v]) => sp.get(k) === v); };
  if (navAccess.hidden.some((h) => !h.startsWith("g:") && hit(h))) return true;
  // a hidden group hides the screens under it
  return NAV_TREE.some((g) => navAccess.hidden.includes("g:" + g.key) && (g.to ? hit(g.to) : g.items!.some((i) => !i.to.includes("?") && hit(i.to))));
}

export function useNav(can: (p: string) => boolean, lockedBranch: boolean) {
  const loc = useLocation();
  const hid = navAccess.hidden;
  const tree = NAV_TREE.map((g) => {
    if (hid.includes("g:" + g.key)) return null;
    // the operations board is the whole establishment's: not for a member limited to one branch
    if (g.to) return can(g.perm!) && !hid.includes(g.to) && !(lockedBranch && g.key === "ops") ? g : null;
    const items = g.items!.filter((i) => !hid.includes(i.to) && !(i.rep && !navAccess.rep) && !(i.sa && CFG.country !== "SA") && !(i.eg && CFG.country !== "EG") && can(i.perm) && !(lockedBranch && i.company));
    return items.some((i) => !i.action) ? { ...g, items } : null;
  }).filter(Boolean) as NavGroup[];
  const active = (() => {
    let best: { g: NavGroup; i?: NavItem; s: number } | null = null;
    for (const g of tree) {
      if (g.to) { const s = score(g.to, loc.pathname, loc.search); if (s > (best?.s ?? -1)) best = { g, s }; continue; }
      for (const i of g.items!) { const s = score(i.to, loc.pathname, loc.search); if (s > (best?.s ?? -1)) best = { g, i, s }; }
    }
    return best;
  })();
  return { tree, active };
}

export function SideNav({ can, lockedBranch, extra }: { can: (p: string) => boolean; lockedBranch: boolean; extra?: React.ReactNode }) {
  const { tree, active } = useNav(can, lockedBranch);
  const [open, setOpen] = useState<string | null>(active?.g.key || null);
  const [q, setQ] = useState("");
  useEffect(() => { if (active?.g.items) setOpen(active.g.key); }, [active?.g.key]);
  const nq = norm(q.trim());
  const hasSector = tree.some((g) => SECTOR_KEYS.includes(g.key));
  const [tab, setTabRaw] = useState<string>(() => { try { return active ? tabOf(active.g.key) : localStorage.getItem("mz_nav_tab") || "main"; } catch { return "main"; } });
  const setTab = (t: string) => { setTabRaw(t); try { localStorage.setItem("mz_nav_tab", t); } catch { /* private window */ } };
  // opening a screen from a link or the search shows the tab it lives in
  useEffect(() => { if (active && (active.g.items || active.g.key === "sectors") && tabOf(active.g.key) !== tab) setTabRaw(tabOf(active.g.key)); }, [active?.g.key]);
  const shown = (g: NavGroup) => !!nq || !hasSector || tabOf(g.key) === tab;
  const [favs, toggleFav] = useFavs();
  const loc = useLocation();
  const here = loc.pathname + loc.search;
  return (
    <nav>
      <div className="nav-search"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث في القائمة…" aria-label="بحث في القائمة" />{q && <button onClick={() => setQ("")} aria-label="مسح">✕</button>}</div>
      {hasSector && !nq && <div className="nav-tabs" role="tablist" aria-label="أقسام القائمة">
        <button role="tab" aria-selected={tab === "main"} className={tab === "main" ? "on" : ""} onClick={() => setTab("main")} data-nav-tab="main">الأساسي</button>
        <button role="tab" aria-selected={tab === "sector"} className={tab === "sector" ? "on" : ""} onClick={() => setTab("sector")} data-nav-tab="sector">الأنشطة المتخصصة</button>
      </div>}
      {!nq && favs.length > 0 && tab === "main" && <div className="nav-group open nav-favs">
        <div className="nav-top"><span className="ic">★</span><span className="grow">المفضلة</span></div>
        <div className="nav-sub">{favs.map((f) => <span key={f.to} className="fav-row"><Link to={f.to} className={here === f.to ? "active" : ""}>{f.label}</Link><button onClick={() => toggleFav(f)} aria-label={"إزالة " + f.label + " من المفضلة"} title="إزالة">✕</button></span>)}</div>
      </div>}
      {tree.map((g) => {
        if (g.to) return nq && !norm(g.label).includes(nq) ? null : <Link key={g.key} to={g.to} hidden={!shown(g)} className={"nav-top" + (active?.g.key === g.key ? " active" : "")}><span className="ic">{g.ic}</span>{g.label}</Link>;
        // matching screens; a hit on the module name alone lists the whole module
        const hits = nq ? g.items!.filter((i) => norm(i.label).includes(nq)) : g.items!;
        const items = nq && !hits.length && norm(g.label).includes(nq) ? g.items! : hits;
        if (nq && !items.length) return null;
        const isOpen = nq ? true : open === g.key;
        return (
          <div key={g.key} hidden={!shown(g)} data-nav-group={g.key} className={"nav-group" + (isOpen ? " open" : "") + (active?.g.key === g.key ? " current" : "")}>
            <button className="nav-top" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.key)}><span className="ic">{g.ic}</span><span className="grow">{g.label}</span><span className="chev">‹</span></button>
            <div className="nav-sub">{items.map((i) => <Link key={i.to} to={i.to} className={(i.action ? "action" : "") + (active?.i?.to === i.to ? " active" : "")}>{i.action ? "＋ " : ""}{i.label}</Link>)}</div>
          </div>);
      })}
      {hasSector && !nq && tab === "sector" && <div className="nav-hint">أقسام الأنشطة: المطاعم، التصنيع، التأجير، الاشتراكات{CFG.country === "SA" ? "، المتاجر الإلكترونية" : ""}. كلها مرتبطة بالمبيعات والمخزون والحسابات.</div>}
      {extra}
    </nav>
  );
}
