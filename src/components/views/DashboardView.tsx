import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  LineChart,
  Line,
} from 'recharts';
import { ArrowUpRight, Plus, ShoppingCart, Receipt } from 'lucide-react';
import type { Batch, Company, DashboardKPIs, Product } from '../../shared/types';
import { daysUntil, formatCurrency, formatShortCurrency } from '../../shared/nepaliDate';
import { PageHeader, StatusText, btnPrimaryCls, btnSecondaryCls, tableCardCls, tdCls, thCls } from '../ui/Primitives';

interface DashboardViewProps {
  company: Company;
  kpis: DashboardKPIs;
  monthlySeries: Array<{ month: string; sales: number; purchases: number; expenses: number; profit: number }>;
  topProducts: Array<{ name: string; qty: number; revenue: number }>;
  topCustomers: Array<{ name: string; total: number; outstanding: number }>;
  topSuppliers: Array<{ name: string; total: number; outstanding: number }>;
  batches: Batch[];
  products: Product[];
  consolidated: Array<{ companyId: string; companyName: string; code: string } & DashboardKPIs>;
  onNavigate: (view: string) => void;
}

export function DashboardView({
  company,
  kpis,
  monthlySeries,
  topProducts,
  topCustomers,
  topSuppliers,
  batches,
  products,
  consolidated,
  onNavigate,
}: DashboardViewProps) {
  const alertDays = company.nearExpiryAlertDays || 90;
  const expiryWatch = batches
    .filter((b) => b.availableQty > 0 && daysUntil(b.expiryDate) <= alertDays)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
    .slice(0, 6);

  const lowStockList = products
    .map((p) => {
      const avail = batches
        .filter((b) => b.productId === p.id && daysUntil(b.expiryDate) >= 0)
        .reduce((s, b) => s + b.availableQty, 0);
      return { ...p, avail };
    })
    .filter((p) => p.avail <= p.reorderLevel)
    .slice(0, 5);

  const primaryMetrics = [
    { label: 'Sales Today', value: kpis.totalSalesToday, sub: `Collections ${formatShortCurrency(kpis.todayCollections)}` },
    { label: 'Monthly Sales', value: kpis.monthlySales, sub: `FY ${company.fiscalYearLabel}` },
    { label: 'Total Purchases', value: kpis.totalPurchases, sub: `${kpis.outstandingSupplierCount} unpaid supplier(s)` },
    { label: 'Gross Profit', value: kpis.grossProfit, sub: `Net profit ${formatShortCurrency(kpis.netProfit)}` },
    { label: 'Cash & Bank', value: kpis.cashInHand + kpis.totalBankBalance, sub: `Cash ${formatShortCurrency(kpis.cashInHand)} · Bank ${formatShortCurrency(kpis.totalBankBalance)}` },
    { label: 'Inventory Value', value: kpis.totalInventoryValue, sub: `${kpis.lowStockCount} low · ${kpis.expiringSoonCount} near-exp` },
    { label: 'Receivables (AR)', value: kpis.totalReceivables, sub: `${kpis.outstandingCustomerCount} active customer(s)` },
    { label: 'Payables (AP)', value: kpis.totalPayables, sub: `Net VAT payable ${formatShortCurrency(kpis.vatPayable)}` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Executive Overview"
        subtitle={`${company.legalName} · PAN/VAT ${company.panVatNumber} · Fiscal Year ${company.fiscalYearLabel}`}
        actions={
          <>
            <button onClick={() => onNavigate('purchases')} className={btnSecondaryCls}>
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>New Purchase</span>
            </button>
            <button onClick={() => onNavigate('expenses')} className={btnSecondaryCls}>
              <Receipt className="w-3.5 h-3.5" />
              <span>Log Expense</span>
            </button>
            <button onClick={() => onNavigate('sales')} className={btnPrimaryCls}>
              <Plus className="w-3.5 h-3.5" />
              <span>New Invoice / POS</span>
            </button>
          </>
        }
      />

      {/* Primary KPI Grid — clean flat hairline panels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {primaryMetrics.map((m) => (
          <div
            key={m.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{m.label}</div>
            <div className="mt-2 font-mono text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {formatCurrency(m.value, company.currency)}
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
              {m.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Attention Strip */}
      {(kpis.expiredCount > 0 || kpis.expiringSoonCount > 0 || kpis.lowStockCount > 0 || kpis.todayExpenses > 0) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
            <span>
              <strong className="font-mono text-red-700 dark:text-red-400">{kpis.expiredCount}</strong> expired batch(es) blocked from sale
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              <strong className="font-mono text-amber-700 dark:text-amber-400">{kpis.expiringSoonCount}</strong> expiring within {alertDays} days
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              <strong className="font-mono text-slate-900 dark:text-slate-100">{kpis.lowStockCount}</strong> below reorder level
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              Expenses today: <strong className="font-mono tabular-nums">{formatCurrency(kpis.todayExpenses, company.currency)}</strong>
            </span>
          </div>
          <button
            onClick={() => onNavigate('inventory')}
            className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
          >
            <span>Open Batch Watchlist</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Monthly Sales vs Purchases</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Calculated directly from posted invoices and expenses</p>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">NPR</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={formatShortCurrency} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip
                  formatter={(val: unknown) => formatCurrency(Number(val), company.currency)}
                  contentStyle={{
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    border: 'none',
                    borderRadius: 8,
                    color: '#f8fafc',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="sales" name="Sales" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={38} />
                <Bar dataKey="purchases" name="Purchases" fill="#64748b" radius={[4, 4, 0, 0]} maxBarSize={38} />
                <Bar dataKey="expenses" name="Expenses" fill="#d97706" radius={[4, 4, 0, 0]} maxBarSize={38} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Net Profit Trend</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Operating performance across active months</p>
            </div>
            <span className="text-xs font-mono font-medium text-teal-700 dark:text-teal-400 tabular-nums">
              {formatShortCurrency(kpis.netProfit)}
            </span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlySeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={formatShortCurrency} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip
                  formatter={(val: unknown) => formatCurrency(Number(val), company.currency)}
                  contentStyle={{
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    border: 'none',
                    borderRadius: 8,
                    color: '#f8fafc',
                    fontSize: 12,
                  }}
                />
                <Line type="monotone" dataKey="profit" name="Est. Net Profit" stroke="#0d9488" strokeWidth={2.5} dot={{ r: 3.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Tables Row: Top Products & Expiry Watchlist */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className={`lg:col-span-6 ${tableCardCls}`}>
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Top-Selling Products</h3>
            <button onClick={() => onNavigate('sales')} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">
              View Sales
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Product</th>
                  <th className={`${thCls} text-right`}>Units</th>
                  <th className={`${thCls} text-right`}>Revenue</th>
                </tr>
              </thead>
              <tbody>
                {topProducts.length === 0 ? (
                  <tr>
                    <td colSpan={3} className={`${tdCls} text-center text-slate-400 py-8`}>
                      No posted sales yet.
                    </td>
                  </tr>
                ) : (
                  topProducts.map((p) => (
                    <tr key={p.name} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className={`${tdCls} font-medium text-slate-900 dark:text-slate-100`}>{p.name}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{p.qty}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(p.revenue, company.currency)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className={`lg:col-span-6 ${tableCardCls}`}>
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">FEFO Expiry Watchlist</h3>
            <button onClick={() => onNavigate('inventory')} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">
              Manage Batches
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Product / Batch</th>
                  <th className={thCls}>Expiry</th>
                  <th className={`${thCls} text-right`}>Avail.</th>
                  <th className={thCls}>Status</th>
                </tr>
              </thead>
              <tbody>
                {expiryWatch.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={`${tdCls} text-center text-slate-400 py-8`}>
                      All batches are beyond the {alertDays}-day alert window.
                    </td>
                  </tr>
                ) : (
                  expiryWatch.map((b) => {
                    const rem = daysUntil(b.expiryDate);
                    return (
                      <tr key={b.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className={tdCls}>
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[200px]">{b.productName}</div>
                          <div className="text-[11px] font-mono text-slate-500">{b.batchNumber}</div>
                        </td>
                        <td className={`${tdCls} font-mono text-xs tabular-nums`}>
                          {b.expiryDate}
                          <div className="text-[11px] text-slate-500">{rem < 0 ? `${Math.abs(rem)}d ago` : `${rem}d left`}</div>
                        </td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{b.availableQty}</td>
                        <td className={tdCls}>
                          <StatusText status={rem < 0 ? 'Expired' : 'Near Expiry'} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Customers, Suppliers & Low Stock */}
      <div className="grid lg:grid-cols-3 gap-4">
        <div className={tableCardCls}>
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Top Customers</h3>
            <button onClick={() => onNavigate('parties')} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">AR Ledger</button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {topCustomers.length === 0 ? (
              <div className="p-4 text-xs text-slate-400 text-center">No customer invoices yet.</div>
            ) : (
              topCustomers.map((c) => (
                <div key={c.name} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{c.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">Due: {formatShortCurrency(c.outstanding)}</div>
                  </div>
                  <div className="font-mono tabular-nums text-slate-800 dark:text-slate-200 shrink-0">{formatShortCurrency(c.total)}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className={tableCardCls}>
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Top Suppliers</h3>
            <button onClick={() => onNavigate('parties')} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">AP Ledger</button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {topSuppliers.length === 0 ? (
              <div className="p-4 text-xs text-slate-400 text-center">No supplier invoices yet.</div>
            ) : (
              topSuppliers.map((s) => (
                <div key={s.name} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">Payable: {formatShortCurrency(s.outstanding)}</div>
                  </div>
                  <div className="font-mono tabular-nums text-slate-800 dark:text-slate-200 shrink-0">{formatShortCurrency(s.total)}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className={tableCardCls}>
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Low Stock Reorder</h3>
            <button onClick={() => onNavigate('purchases')} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">Replenish</button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {lowStockList.length === 0 ? (
              <div className="p-4 text-xs text-slate-400 text-center">All products are above reorder levels.</div>
            ) : (
              lowStockList.map((p) => (
                <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{p.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">Reorder: {p.reorderLevel} {p.baseUnit}</div>
                  </div>
                  <div className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium shrink-0">
                    {p.avail} left
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Consolidated Multi-Company Overview */}
      {consolidated.length > 1 && (
        <div className={tableCardCls}>
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Consolidated Multi-Company Position</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Company-isolated ledgers aggregated for group visibility</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Company</th>
                  <th className={`${thCls} text-right`}>Sales Today</th>
                  <th className={`${thCls} text-right`}>Inventory Value</th>
                  <th className={`${thCls} text-right`}>Cash &amp; Bank</th>
                  <th className={`${thCls} text-right`}>Receivables</th>
                  <th className={`${thCls} text-right`}>Payables</th>
                  <th className={`${thCls} text-right`}>Net Profit</th>
                </tr>
              </thead>
              <tbody>
                {consolidated.map((row) => (
                  <tr key={row.companyId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className={`${tdCls} font-medium text-slate-900 dark:text-slate-100`}>
                      {row.companyName}
                      <span className="ml-2 text-xs font-mono text-slate-400">{row.code}</span>
                    </td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(row.totalSalesToday)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(row.totalInventoryValue)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(row.cashInHand + row.totalBankBalance)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(row.totalReceivables)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(row.totalPayables)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{formatCurrency(row.netProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
