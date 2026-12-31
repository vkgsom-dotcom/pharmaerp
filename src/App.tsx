import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  Boxes,
  ShoppingCart,
  Store,
  Users,
  BookOpen,
  Landmark,
  Receipt,
  FileBarChart2,
  Percent,
  Building2,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  RefreshCw,
} from 'lucide-react';
import { apiRequest, setActiveCompanyHeader, setSessionToken } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { InvoicePrintModal } from './components/InvoicePrintModal';
import { DashboardView } from './components/views/DashboardView';
import { ProductsInventoryView } from './components/views/ProductsInventoryView';
import { PurchasesView } from './components/views/PurchasesView';
import { SalesPosView } from './components/views/SalesPosView';
import { PartiesView } from './components/views/PartiesView';
import { AccountingView } from './components/views/AccountingView';
import { ReportsTaxView } from './components/views/ReportsTaxView';
import { AdminSettingsView } from './components/views/AdminSettingsView';
import { ToastStack, type ToastItem } from './components/ui/Primitives';
import type { PurchaseInvoice, SafeUser, SalesInvoice } from './shared/types';
import { adToBs, todayIso } from './shared/nepaliDate';

type NavId =
  | 'dashboard'
  | 'products'
  | 'inventory'
  | 'purchases'
  | 'sales'
  | 'parties'
  | 'accounting'
  | 'cashbank'
  | 'expenses'
  | 'reports'
  | 'tax'
  | 'admin';

const NAV_GROUPS: Array<{ title: string; items: Array<{ id: NavId; label: string; icon: React.ComponentType<{ className?: string }> }> }> = [
  {
    title: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Operations',
    items: [
      { id: 'products', label: 'Products', icon: Package },
      { id: 'inventory', label: 'Batches & FEFO', icon: Boxes },
      { id: 'purchases', label: 'Purchases', icon: ShoppingCart },
      { id: 'sales', label: 'Sales & POS', icon: Store },
      { id: 'parties', label: 'Customers & AP', icon: Users },
    ],
  },
  {
    title: 'Finance',
    items: [
      { id: 'accounting', label: 'Accounting', icon: BookOpen },
      { id: 'cashbank', label: 'Cash & Bank', icon: Landmark },
      { id: 'expenses', label: 'Expenses', icon: Receipt },
      { id: 'reports', label: 'Statements', icon: FileBarChart2 },
      { id: 'tax', label: 'Nepal VAT', icon: Percent },
    ],
  },
  {
    title: 'System',
    items: [{ id: 'admin', label: 'Sheets & Admin', icon: Building2 }],
  },
];

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [defaultAdminEmail, setDefaultAdminEmail] = useState('admin@pharmaflow.erp');
  const [worksheetCount, setWorksheetCount] = useState(44);
  const [user, setUser] = useState<SafeUser | null>(null);

  const [bootstrap, setBootstrap] = useState<any | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [activeNav, setActiveNav] = useState<NavId>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [printSales, setPrintSales] = useState<SalesInvoice | null>(null);
  const [printPurchase, setPrintPurchase] = useState<PurchaseInvoice | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Initial auth status check
  useEffect(() => {
    apiRequest<{ needsSetup: boolean; adminEmail: string; worksheetCount: number }>('/api/auth/status')
      .then((res) => {
        setNeedsSetup(res.needsSetup);
        setDefaultAdminEmail(res.adminEmail);
        setWorksheetCount(res.worksheetCount);
      })
      .catch(() => {})
      .finally(() => setCheckingAuth(false));
  }, []);

  const loadWorkspace = useCallback(async (companyOverride?: string) => {
    if (companyOverride) setActiveCompanyHeader(companyOverride);
    setLoadingData(true);
    try {
      const data = await apiRequest('/api/bootstrap');
      setBootstrap(data);
      if (data.activeCompanyId) setActiveCompanyHeader(data.activeCompanyId);
    } catch (err: any) {
      if (err?.status === 401) {
        setSessionToken(null);
        setUser(null);
        setBootstrap(null);
      } else {
        pushToast('error', err instanceof Error ? err.message : 'Failed to load workspace data.');
      }
    } finally {
      setLoadingData(false);
    }
  }, [pushToast]);

  const handleAuthenticated = async (token: string, authedUser: SafeUser) => {
    setSessionToken(token);
    setActiveCompanyHeader(authedUser.companyId);
    setUser(authedUser);
    setNeedsSetup(false);
    await loadWorkspace(authedUser.companyId);
  };

  const handleSwitchCompany = async (companyId: string) => {
    setActiveCompanyHeader(companyId);
    await loadWorkspace(companyId);
    pushToast('info', 'Switched active company workspace.');
  };

  const handleLogout = () => {
    setSessionToken(null);
    setActiveCompanyHeader(null);
    setUser(null);
    setBootstrap(null);
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-500 text-sm">
        Loading PharmaFlow ERP...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          needsSetup={needsSetup}
          defaultAdminEmail={defaultAdminEmail}
          worksheetCount={worksheetCount}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onAuthenticated={handleAuthenticated}
        />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  const activeCompany = bootstrap?.companies?.find((c: any) => c.id === bootstrap.activeCompanyId) || bootstrap?.companies?.[0];
  const currentNavLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeNav)?.label || 'Dashboard';

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Brand */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <svg width="24" height="24" viewBox="0 0 28 28" fill="none" className="shrink-0" aria-hidden="true">
            <rect width="28" height="28" rx="6" fill="#0F766E" />
            <path d="M14 7v14M7 14h14" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          {(!sidebarCollapsed || isMobile) && (
            <span className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
              PharmaFlow ERP
            </span>
          )}
        </div>
        {isMobile ? (
          <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden lg:inline-flex p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Collapse sidebar"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Nav Items */}
      <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {group.title}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    title={sidebarCollapsed && !isMobile ? item.label : undefined}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {(!sidebarCollapsed || isMobile) && <span className="whitespace-nowrap truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User Profile */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5">
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.fullName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {user.fullName.slice(0, 2).toUpperCase()}
            </div>
          )}
          {(!sidebarCollapsed || isMobile) && (
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">{user.fullName}</div>
              <div className="text-[11px] text-slate-500 truncate">{user.roleName}</div>
            </div>
          )}
          {(!sidebarCollapsed || isMobile) && (
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className={`no-print hidden lg:block shrink-0 transition-[width] duration-150 ${sidebarCollapsed ? 'w-16' : 'w-60'}`}>
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full shadow-xl">{renderSidebarContent(true)}</div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-20 h-14 px-4 sm:px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 min-w-0 whitespace-nowrap">
              <span className="hidden sm:inline font-medium text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                {activeCompany?.name || 'PharmaFlow'}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <span className="text-slate-600 dark:text-slate-300">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {adToBs(todayIso())}
            </span>

            {bootstrap?.companies?.length > 0 && (
              <select
                value={bootstrap.activeCompanyId}
                onChange={(e) => handleSwitchCompany(e.target.value)}
                aria-label="Switch company"
                className="max-w-[175px] truncate rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {bootstrap.companies.map((c: any) => (
                  <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                ))}
              </select>
            )}

            <button
              onClick={() => loadWorkspace()}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              title="Refresh data"
              aria-label="Refresh data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>

        {/* Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {!bootstrap || !activeCompany ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
              Synchronizing company ledger &amp; batch inventory...
            </div>
          ) : (
            <>
              {activeNav === 'dashboard' && (
                <DashboardView
                  company={activeCompany}
                  kpis={bootstrap.kpis}
                  monthlySeries={bootstrap.monthlySeries}
                  topProducts={bootstrap.topProducts}
                  topCustomers={bootstrap.topCustomers}
                  topSuppliers={bootstrap.topSuppliers}
                  batches={bootstrap.batches}
                  products={bootstrap.products}
                  consolidated={bootstrap.consolidated}
                  onNavigate={(v) => setActiveNav(v as NavId)}
                />
              )}
              {(activeNav === 'products' || activeNav === 'inventory') && (
                <ProductsInventoryView
                  key={activeNav}
                  company={activeCompany}
                  products={bootstrap.products}
                  batches={bootstrap.batches}
                  warehouses={bootstrap.warehouses}
                  stockLedger={bootstrap.stockLedger}
                  defaultTab={activeNav === 'products' ? 'products' : 'batches'}
                  onRefresh={() => loadWorkspace()}
                  onToast={pushToast}
                />
              )}
              {activeNav === 'purchases' && (
                <PurchasesView
                  company={activeCompany}
                  suppliers={bootstrap.suppliers}
                  warehouses={bootstrap.warehouses}
                  products={bootstrap.products}
                  purchaseInvoices={bootstrap.purchaseInvoices}
                  purchaseReturns={bootstrap.purchaseReturns}
                  onRefresh={() => loadWorkspace()}
                  onPrint={(inv) => setPrintPurchase(inv)}
                  onToast={pushToast}
                />
              )}
              {activeNav === 'sales' && (
                <SalesPosView
                  company={activeCompany}
                  customers={bootstrap.customers}
                  warehouses={bootstrap.warehouses}
                  products={bootstrap.products}
                  batches={bootstrap.batches}
                  salesInvoices={bootstrap.salesInvoices}
                  salesReturns={bootstrap.salesReturns}
                  onRefresh={() => loadWorkspace()}
                  onPrint={(inv) => setPrintSales(inv)}
                  onToast={pushToast}
                />
              )}
              {activeNav === 'parties' && (
                <PartiesView
                  company={activeCompany}
                  customers={bootstrap.customers}
                  suppliers={bootstrap.suppliers}
                  salesInvoices={bootstrap.salesInvoices}
                  purchaseInvoices={bootstrap.purchaseInvoices}
                  customerReceipts={bootstrap.customerReceipts}
                  supplierPayments={bootstrap.supplierPayments}
                  chartOfAccounts={bootstrap.chartOfAccounts}
                  arAging={bootstrap.arAging}
                  apAging={bootstrap.apAging}
                  onRefresh={() => loadWorkspace()}
                  onToast={pushToast}
                />
              )}
              {(activeNav === 'accounting' || activeNav === 'cashbank' || activeNav === 'expenses') && (
                <AccountingView
                  key={activeNav}
                  company={activeCompany}
                  chartOfAccounts={bootstrap.chartOfAccounts}
                  journalEntries={bootstrap.journalEntries}
                  generalLedger={bootstrap.generalLedger}
                  cashAccounts={bootstrap.cashAccounts}
                  bankAccounts={bootstrap.bankAccounts}
                  contraVouchers={bootstrap.contraVouchers}
                  expenses={bootstrap.expenses}
                  defaultTab={activeNav === 'cashbank' ? 'cashbank' : activeNav === 'expenses' ? 'expenses' : 'journals'}
                  onRefresh={() => loadWorkspace()}
                  onToast={pushToast}
                />
              )}
              {(activeNav === 'reports' || activeNav === 'tax') && (
                <ReportsTaxView
                  key={activeNav}
                  company={activeCompany}
                  financials={bootstrap.financials}
                  taxRecords={bootstrap.taxRecords}
                  defaultTab={activeNav === 'tax' ? 'vat' : 'tb'}
                />
              )}
              {activeNav === 'admin' && (
                <AdminSettingsView
                  company={activeCompany}
                  companies={bootstrap.companies}
                  users={bootstrap.users}
                  roles={bootstrap.roles}
                  auditLogs={bootstrap.auditLogs}
                  appSettings={bootstrap.appSettings}
                  worksheetNames={bootstrap.worksheetNames}
                  onSwitchCompany={handleSwitchCompany}
                  onRefresh={() => loadWorkspace()}
                  onToast={pushToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Printable Invoice Modal */}
      {activeCompany && (printSales || printPurchase) && (
        <InvoicePrintModal
          company={activeCompany}
          salesInvoice={printSales}
          purchaseInvoice={printPurchase}
          onClose={() => {
            setPrintSales(null);
            setPrintPurchase(null);
          }}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </div>
  );
}
