import React, { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { Company, TaxRecord } from '../../shared/types';
import { formatCurrency } from '../../shared/nepaliDate';
import { downloadCsv } from '../../lib/api';
import { PageHeader, StatusText, TabBar, btnSecondaryCls, tableCardCls, tdCls, thCls } from '../ui/Primitives';

interface FinancialStatements {
  trialBalance: Array<{ code: string; name: string; category: string; debit: number; credit: number }>;
  tbDebitTotal: number;
  tbCreditTotal: number;
  isBalanced: boolean;
  profitAndLoss: {
    incomeRows: Array<{ code: string; name: string; amount: number }>;
    expenseRows: Array<{ code: string; name: string; amount: number }>;
    revenueTotal: number;
    cogsTotal: number;
    grossProfit: number;
    operatingExpenses: number;
    netProfit: number;
  };
  balanceSheet: {
    assetRows: Array<{ code: string; name: string; subCategory: string; amount: number }>;
    liabilityRows: Array<{ code: string; name: string; subCategory: string; amount: number }>;
    equityRows: Array<{ code: string; name: string; amount: number }>;
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    totalLiabilitiesAndEquity: number;
  };
  cashFlow: {
    operatingIn: number;
    operatingOut: number;
    netOperating: number;
    investingOut: number;
    financingIn: number;
    netChange: number;
    endingCashAndBank: number;
  };
}

interface Props {
  company: Company;
  financials: FinancialStatements;
  taxRecords: TaxRecord[];
  defaultTab?: 'tb' | 'pnl' | 'bs' | 'cf' | 'vat';
}

export function ReportsTaxView({ company, financials, taxRecords, defaultTab = 'tb' }: Props) {
  const [tab, setTab] = useState<string>(defaultTab);

  const inputVatTotal = taxRecords
    .filter((t) => t.taxType === 'Input VAT' || t.taxType === 'Input Adjustment')
    .reduce((s, t) => s + t.vatAmount, 0);
  const outputVatTotal = taxRecords
    .filter((t) => t.taxType === 'Output VAT' || t.taxType === 'Output Adjustment')
    .reduce((s, t) => s + t.vatAmount, 0);
  const netVatPayable = outputVatTotal - inputVatTotal;

  const handleExport = () => {
    if (tab === 'tb') {
      downloadCsv(
        `trial_balance_${company.code}.csv`,
        ['Code', 'Account', 'Category', 'Debit', 'Credit'],
        financials.trialBalance.map((r) => [r.code, r.name, r.category, r.debit, r.credit])
      );
    } else if (tab === 'vat') {
      downloadCsv(
        `nepal_vat_register_${company.code}.csv`,
        ['AD Date', 'BS Date', 'Type', 'Source', 'Invoice', 'Party', 'PAN/VAT', 'Taxable', 'Exempt', 'VAT'],
        taxRecords.map((t) => [t.txDate, t.bsDate, t.taxType, t.sourceType, t.invoiceNumber, t.partyName, t.partyPanVat, t.taxableAmount, t.exemptAmount, t.vatAmount])
      );
    } else if (tab === 'pnl') {
      downloadCsv(
        `profit_and_loss_${company.code}.csv`,
        ['Section', 'Code', 'Account', 'Amount'],
        [
          ...financials.profitAndLoss.incomeRows.map((r) => ['Income', r.code, r.name, r.amount]),
          ...financials.profitAndLoss.expenseRows.map((r) => ['Expense', r.code, r.name, r.amount]),
        ]
      );
    } else {
      downloadCsv(
        `balance_sheet_${company.code}.csv`,
        ['Section', 'Code', 'Account', 'Amount'],
        [
          ...financials.balanceSheet.assetRows.map((r) => ['Asset', r.code, r.name, r.amount]),
          ...financials.balanceSheet.liabilityRows.map((r) => ['Liability', r.code, r.name, r.amount]),
          ...financials.balanceSheet.equityRows.map((r) => ['Equity', r.code, r.name, r.amount]),
        ]
      );
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial Statements & Nepal VAT"
        subtitle={`${company.legalName} · Fiscal Year ${company.fiscalYearLabel} · Double-entry verified`}
        actions={
          <>
            <button onClick={handleExport} className={btnSecondaryCls}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button onClick={() => window.print()} className={btnSecondaryCls}>
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>
          </>
        }
      />

      <div className="no-print">
        <TabBar
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'tb', label: 'Trial Balance' },
            { id: 'pnl', label: 'Profit & Loss' },
            { id: 'bs', label: 'Balance Sheet' },
            { id: 'cf', label: 'Cash Flow' },
            { id: 'vat', label: 'Nepal VAT Register' },
          ]}
        />
      </div>

      {tab === 'tb' && (
        <div className={`${tableCardCls} print-surface`}>
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-sm font-semibold">Trial Balance</span>
            <StatusText status={financials.isBalanced ? 'Balanced' : 'Fail'} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Code</th>
                  <th className={thCls}>Account Name</th>
                  <th className={thCls}>Category</th>
                  <th className={`${thCls} text-right`}>Debit ({company.currency})</th>
                  <th className={`${thCls} text-right`}>Credit ({company.currency})</th>
                </tr>
              </thead>
              <tbody>
                {financials.trialBalance
                  .filter((r) => r.debit > 0 || r.credit > 0)
                  .map((r) => (
                    <tr key={r.code}>
                      <td className={`${tdCls} font-mono text-xs`}>{r.code}</td>
                      <td className={`${tdCls} font-medium`}>{r.name}</td>
                      <td className={`${tdCls} text-xs text-slate-500`}>{r.category}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{r.debit > 0 ? r.debit.toFixed(2) : '-'}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{r.credit > 0 ? r.credit.toFixed(2) : '-'}</td>
                    </tr>
                  ))}
                <tr className="bg-slate-50 dark:bg-slate-950/60 font-semibold">
                  <td colSpan={3} className={tdCls}>Total</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.tbDebitTotal, company.currency)}</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.tbCreditTotal, company.currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'pnl' && (
        <div className="grid lg:grid-cols-2 gap-4 print-surface">
          <div className={tableCardCls}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">Income &amp; Revenue</div>
            <table className="w-full">
              <tbody>
                {financials.profitAndLoss.incomeRows.filter((r) => r.amount !== 0).map((r) => (
                  <tr key={r.code}>
                    <td className={`${tdCls} font-mono text-xs w-16`}>{r.code}</td>
                    <td className={tdCls}>{r.name}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(r.amount, company.currency)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 dark:bg-slate-950/60 font-semibold">
                  <td colSpan={2} className={tdCls}>Total Revenue</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.profitAndLoss.revenueTotal, company.currency)}</td>
                </tr>
                <tr>
                  <td colSpan={2} className={`${tdCls} text-slate-600 dark:text-slate-400`}>Less: Cost of Goods Sold</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.profitAndLoss.cogsTotal, company.currency)}</td>
                </tr>
                <tr className="font-semibold text-teal-800 dark:text-teal-300">
                  <td colSpan={2} className={tdCls}>Gross Profit</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.profitAndLoss.grossProfit, company.currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className={tableCardCls}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">Operating Expenses</div>
            <table className="w-full">
              <tbody>
                {financials.profitAndLoss.expenseRows.filter((r) => r.code !== '5010' && r.amount !== 0).map((r) => (
                  <tr key={r.code}>
                    <td className={`${tdCls} font-mono text-xs w-16`}>{r.code}</td>
                    <td className={tdCls}>{r.name}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(r.amount, company.currency)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 dark:bg-slate-950/60 font-semibold">
                  <td colSpan={2} className={tdCls}>Total Operating Expenses</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.profitAndLoss.operatingExpenses, company.currency)}</td>
                </tr>
                <tr className="font-semibold text-base">
                  <td colSpan={2} className={tdCls}>Net Profit / (Loss)</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums ${financials.profitAndLoss.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                    {formatCurrency(financials.profitAndLoss.netProfit, company.currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'bs' && (
        <div className="grid lg:grid-cols-2 gap-4 print-surface">
          <div className={tableCardCls}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">Assets</div>
            <table className="w-full">
              <tbody>
                {financials.balanceSheet.assetRows.filter((r) => r.amount !== 0).map((r) => (
                  <tr key={r.code}>
                    <td className={`${tdCls} font-mono text-xs w-16`}>{r.code}</td>
                    <td className={tdCls}>
                      <div>{r.name}</div>
                      <div className="text-[11px] text-slate-400">{r.subCategory}</div>
                    </td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(r.amount, company.currency)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 dark:bg-slate-950/60 font-semibold">
                  <td colSpan={2} className={tdCls}>Total Assets</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.balanceSheet.totalAssets, company.currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className={tableCardCls}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">Liabilities &amp; Equity</div>
            <table className="w-full">
              <tbody>
                {financials.balanceSheet.liabilityRows.filter((r) => r.amount !== 0).map((r) => (
                  <tr key={r.code}>
                    <td className={`${tdCls} font-mono text-xs w-16`}>{r.code}</td>
                    <td className={tdCls}>{r.name}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(r.amount, company.currency)}</td>
                  </tr>
                ))}
                {financials.balanceSheet.equityRows.filter((r) => r.amount !== 0).map((r) => (
                  <tr key={r.code}>
                    <td className={`${tdCls} font-mono text-xs w-16`}>{r.code}</td>
                    <td className={tdCls}>{r.name}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(r.amount, company.currency)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 dark:bg-slate-950/60 font-semibold">
                  <td colSpan={2} className={tdCls}>Total Liabilities &amp; Equity</td>
                  <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.balanceSheet.totalLiabilitiesAndEquity, company.currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'cf' && (
        <div className={`${tableCardCls} max-w-2xl print-surface`}>
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">Cash Flow Statement Summary</div>
          <table className="w-full">
            <tbody>
              <tr><td className={tdCls}>Cash Inflows from Operations</td><td className={`${tdCls} text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400`}>{formatCurrency(financials.cashFlow.operatingIn, company.currency)}</td></tr>
              <tr><td className={tdCls}>Cash Outflows for Operations</td><td className={`${tdCls} text-right font-mono tabular-nums text-red-700 dark:text-red-400`}>-{formatCurrency(financials.cashFlow.operatingOut, company.currency)}</td></tr>
              <tr className="font-medium bg-slate-50/70 dark:bg-slate-950/40"><td className={tdCls}>Net Cash from Operating Activities</td><td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.cashFlow.netOperating, company.currency)}</td></tr>
              <tr><td className={tdCls}>Capital &amp; Investing Outflows</td><td className={`${tdCls} text-right font-mono tabular-nums`}>-{formatCurrency(financials.cashFlow.investingOut, company.currency)}</td></tr>
              <tr><td className={tdCls}>Equity / Financing Inflows</td><td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.cashFlow.financingIn, company.currency)}</td></tr>
              <tr className="font-semibold text-base bg-slate-50 dark:bg-slate-950/60"><td className={tdCls}>Closing Cash &amp; Bank Balance</td><td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(financials.cashFlow.endingCashAndBank, company.currency)}</td></tr>
            </tbody>
          </table>
        </div>
      )}

      {tab === 'vat' && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3.5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Input VAT (Purchases &amp; Expenses)</div>
              <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums">{formatCurrency(inputVatTotal, company.currency)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Output VAT (Sales &amp; Returns)</div>
              <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums">{formatCurrency(outputVatTotal, company.currency)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">{netVatPayable >= 0 ? 'Net VAT Payable (IRD)' : 'VAT Credit Carryforward'}</div>
              <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {formatCurrency(Math.abs(netVatPayable), company.currency)}
              </div>
            </div>
          </div>

          <div className={tableCardCls}>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Date (AD / BS)</th>
                    <th className={thCls}>Tax Type</th>
                    <th className={thCls}>Source / Invoice</th>
                    <th className={thCls}>Party &amp; PAN/VAT</th>
                    <th className={`${thCls} text-right`}>Exempt</th>
                    <th className={`${thCls} text-right`}>Taxable (13%)</th>
                    <th className={`${thCls} text-right`}>VAT Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {taxRecords.map((t) => (
                    <tr key={t.id}>
                      <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>
                        <div>{t.txDate}</div>
                        <div className="text-[11px] text-slate-500">{t.bsDate}</div>
                      </td>
                      <td className={`${tdCls} text-xs`}>{t.taxType}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{t.sourceType} · {t.invoiceNumber}</td>
                      <td className={`${tdCls} text-xs`}>
                        <div>{t.partyName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{t.partyPanVat || 'Unregistered'}</div>
                      </td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{t.exemptAmount.toFixed(2)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{t.taxableAmount.toFixed(2)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{t.vatAmount.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            Tax calculations are configurable (default 13% VAT / 0% essential medicines exempt). Verify filing thresholds and formats against current Nepal IRD regulations.
          </p>
        </div>
      )}
    </div>
  );
}
