import React, { useMemo, useState } from 'react';
import { Plus, RotateCcw, ArrowLeftRight } from 'lucide-react';
import type {
  AccountCategory,
  BankAccount,
  CashAccount,
  ChartAccount,
  Company,
  ContraVoucher,
  Expense,
  GeneralLedgerEntry,
  JournalEntry,
  PaymentMethod,
} from '../../shared/types';
import { formatCurrency, todayIso } from '../../shared/nepaliDate';
import { apiRequest } from '../../lib/api';
import {
  Field,
  Modal,
  PageHeader,
  StatusText,
  TabBar,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  tableCardCls,
  tdCls,
  thCls,
} from '../ui/Primitives';

interface Props {
  company: Company;
  chartOfAccounts: ChartAccount[];
  journalEntries: JournalEntry[];
  generalLedger: GeneralLedgerEntry[];
  cashAccounts: CashAccount[];
  bankAccounts: BankAccount[];
  contraVouchers: ContraVoucher[];
  expenses: Expense[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
  defaultTab?: 'coa' | 'journals' | 'ledger' | 'cashbank' | 'expenses';
}

export function AccountingView({
  company,
  chartOfAccounts,
  journalEntries,
  generalLedger,
  cashAccounts,
  bankAccounts,
  contraVouchers,
  expenses,
  onRefresh,
  onToast,
  defaultTab = 'journals',
}: Props) {
  const [tab, setTab] = useState<string>(defaultTab);
  const [glFilterAcc, setGlFilterAcc] = useState<string>('all');
  const [showAddAcc, setShowAddAcc] = useState(false);
  const [showNewJe, setShowNewJe] = useState(false);
  const [showContra, setShowContra] = useState(false);
  const [showExpense, setShowExpense] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<JournalEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [saving, setSaving] = useState(false);

  // Add Account
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accCat, setAccCat] = useState<AccountCategory>('Expenses');
  const [accSub, setAccSub] = useState('Operating Expenses');

  // Manual Journal
  const [jeType, setJeType] = useState('Manual Journal');
  const [jeDate, setJeDate] = useState(todayIso());
  const [jeRef, setJeRef] = useState('');
  const [jeNarration, setJeNarration] = useState('');
  const [jeLines, setJeLines] = useState<Array<{ accountId: string; debit: number; credit: number }>>([
    { accountId: chartOfAccounts[0]?.id || '', debit: 0, credit: 0 },
    { accountId: chartOfAccounts[1]?.id || '', debit: 0, credit: 0 },
  ]);

  // Contra
  const cashBankLedgers = chartOfAccounts.filter((a) => a.code === '1010' || a.code === '1020');
  const [cType, setCType] = useState<'Cash to Bank' | 'Bank to Cash' | 'Bank to Bank' | 'Cash to Cash'>('Cash to Bank');
  const [cFrom, setCFrom] = useState(cashBankLedgers[0]?.id || '');
  const [cTo, setCTo] = useState(cashBankLedgers[1]?.id || '');
  const [cAmt, setCAmt] = useState(0);
  const [cNote, setCNote] = useState('');

  // Expense
  const expenseLedgers = chartOfAccounts.filter((a) => a.category === 'Expenses' && a.code !== '5010');
  const [expCat, setExpCat] = useState('Rent');
  const [expAccId, setExpAccId] = useState(expenseLedgers[0]?.id || '');
  const [expVendor, setExpVendor] = useState('');
  const [expPaidFrom, setExpPaidFrom] = useState(cashBankLedgers[0]?.id || '');
  const [expMethod, setExpMethod] = useState<PaymentMethod>('Cash');
  const [expAmt, setExpAmt] = useState(0);
  const [expVat, setExpVat] = useState(0);
  const [expNote, setExpNote] = useState('');

  const jeDebitTotal = jeLines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const jeCreditTotal = jeLines.reduce((s, l) => s + Number(l.credit || 0), 0);
  const jeBalanced = jeDebitTotal > 0 && Math.abs(jeDebitTotal - jeCreditTotal) < 0.01;

  const filteredGl = useMemo(
    () => generalLedger.filter((g) => glFilterAcc === 'all' || g.accountId === glFilterAcc),
    [generalLedger, glFilterAcc]
  );

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/accounting/accounts', {
        method: 'POST',
        body: JSON.stringify({ code: accCode, name: accName, category: accCat, subCategory: accSub }),
      });
      onToast('success', `Account ${accCode} ${accName} created.`);
      setShowAddAcc(false);
      setAccCode('');
      setAccName('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setSaving(false);
    }
  };

  const handlePostJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jeBalanced) {
      onToast('error', 'Total Debits must equal Total Credits before posting.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/accounting/journals', {
        method: 'POST',
        body: JSON.stringify({
          voucherType: jeType,
          txDate: jeDate,
          referenceNo: jeRef || 'MANUAL',
          narration: jeNarration,
          lines: jeLines,
        }),
      });
      onToast('success', 'Balanced journal voucher posted to General Ledger.');
      setShowNewJe(false);
      setJeNarration('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Journal posting failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setSaving(true);
    try {
      await apiRequest(`/api/accounting/journals/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason }),
      });
      onToast('success', `Created reversal voucher for ${reverseTarget.voucherNumber}.`);
      setReverseTarget(null);
      setReverseReason('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Reversal failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleContra = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/cashbank/contra', {
        method: 'POST',
        body: JSON.stringify({
          txDate: todayIso(),
          transferType: cType,
          fromAccountId: cFrom || cashBankLedgers[0]?.id,
          toAccountId: cTo || cashBankLedgers[1]?.id,
          amount: Number(cAmt),
          narration: cNote || cType,
        }),
      });
      onToast('success', `Posted ${cType} contra transfer.`);
      setShowContra(false);
      setCAmt(0);
      setCNote('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          expenseDate: todayIso(),
          category: expCat,
          expenseAccountId: expAccId || expenseLedgers[0]?.id,
          vendorName: expVendor,
          paidFromAccountId: expPaidFrom || cashBankLedgers[0]?.id,
          paymentMethod: expMethod,
          taxableAmount: Number(expAmt),
          vatRate: Number(expVat),
          narration: expNote,
        }),
      });
      onToast('success', `Expense voucher posted to ${expCat}.`);
      setShowExpense(false);
      setExpVendor('');
      setExpAmt(0);
      setExpNote('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Expense posting failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounting, Cash & Expenses"
        subtitle="Double-entry Chart of Accounts · Immutable General Ledger · Reversal-only corrections"
        actions={
          <>
            <button onClick={() => setShowContra(true)} className={btnSecondaryCls}>
              <ArrowLeftRight className="w-3.5 h-3.5" /> Contra Transfer
            </button>
            <button onClick={() => setShowExpense(true)} className={btnSecondaryCls}>
              <Plus className="w-3.5 h-3.5" /> Log Expense
            </button>
            <button onClick={() => setShowNewJe(true)} className={btnPrimaryCls}>
              <Plus className="w-3.5 h-3.5" /> Journal Voucher
            </button>
          </>
        }
      />

      <TabBar
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'journals', label: `Journal Register (${journalEntries.length})` },
          { id: 'ledger', label: 'General Ledger' },
          { id: 'coa', label: `Chart of Accounts (${chartOfAccounts.length})` },
          { id: 'cashbank', label: 'Cash & Bank' },
          { id: 'expenses', label: `Expenses (${expenses.length})` },
        ]}
      />

      {tab === 'journals' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Voucher No</th>
                  <th className={thCls}>Type</th>
                  <th className={thCls}>Date (AD / BS)</th>
                  <th className={thCls}>Ref &amp; Narration</th>
                  <th className={`${thCls} text-right`}>Debit</th>
                  <th className={`${thCls} text-right`}>Credit</th>
                  <th className={thCls}>Status</th>
                  <th className={`${thCls} text-right`}>Reverse</th>
                </tr>
              </thead>
              <tbody>
                {journalEntries.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className={`${tdCls} font-mono text-xs font-medium`}>{j.voucherNumber}</td>
                    <td className={`${tdCls} text-xs whitespace-nowrap`}>{j.voucherType}</td>
                    <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>
                      <div>{j.txDate}</div>
                      <div className="text-[11px] text-slate-500">{j.bsDate}</div>
                    </td>
                    <td className={`${tdCls} text-xs max-w-md`}>
                      <div className="text-slate-900 dark:text-slate-100 truncate">{j.narration}</div>
                      <div className="text-[11px] font-mono text-slate-500">Ref: {j.referenceNo} · {j.lines.length} lines</div>
                    </td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(j.totalDebit, company.currency)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(j.totalCredit, company.currency)}</td>
                    <td className={tdCls}><StatusText status={j.status} /></td>
                    <td className={`${tdCls} text-right`}>
                      {j.status === 'Posted' && j.voucherType !== 'Reversal' && (
                        <button
                          onClick={() => setReverseTarget(j)}
                          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Post reversal entry"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <select
              value={glFilterAcc}
              onChange={(e) => setGlFilterAcc(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">All Accounts (Recent Ledger Entries)</option>
              {chartOfAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.code} — {a.name} ({formatCurrency(a.currentBalance)})</option>
              ))}
            </select>
          </div>
          <div className={tableCardCls}>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Date</th>
                    <th className={thCls}>Voucher</th>
                    <th className={thCls}>Account</th>
                    <th className={thCls}>Narration</th>
                    <th className={`${thCls} text-right`}>Debit</th>
                    <th className={`${thCls} text-right`}>Credit</th>
                    <th className={`${thCls} text-right`}>Running Bal</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGl.map((g) => (
                    <tr key={g.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>{g.txDate}</td>
                      <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>{g.voucherNumber}</td>
                      <td className={`${tdCls} text-xs`}>
                        <span className="font-mono text-slate-500 mr-1.5">{g.accountCode}</span>
                        {g.accountName}
                      </td>
                      <td className={`${tdCls} text-xs text-slate-500 max-w-xs truncate`}>{g.narration}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{g.debit > 0 ? g.debit.toFixed(2) : '-'}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{g.credit > 0 ? g.credit.toFixed(2) : '-'}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{g.runningBalance.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'coa' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => setShowAddAcc(true)} className={btnSecondaryCls}>
              <Plus className="w-3.5 h-3.5" /> Add Ledger Account
            </button>
          </div>
          <div className={tableCardCls}>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Code</th>
                    <th className={thCls}>Account Name</th>
                    <th className={thCls}>Category</th>
                    <th className={thCls}>Sub-Category</th>
                    <th className={thCls}>Normal</th>
                    <th className={`${thCls} text-right`}>Current Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {chartOfAccounts.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className={`${tdCls} font-mono text-xs font-medium`}>{a.code}</td>
                      <td className={`${tdCls} font-medium text-slate-900 dark:text-slate-100`}>{a.name}</td>
                      <td className={`${tdCls} text-xs`}>{a.category}</td>
                      <td className={`${tdCls} text-xs text-slate-500`}>{a.subCategory}</td>
                      <td className={`${tdCls} text-xs font-mono`}>{a.normalBalance}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{formatCurrency(a.currentBalance, company.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'cashbank' && (
        <div className="space-y-5">
          <div className="grid md:grid-cols-2 gap-4">
            {cashAccounts.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="text-xs text-slate-500">Cash Account · {c.code}</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">{c.name}</div>
                <div className="font-mono text-2xl font-semibold tabular-nums mt-3 text-teal-700 dark:text-teal-400">
                  {formatCurrency(c.currentBalance, company.currency)}
                </div>
                <div className="text-xs text-slate-500 mt-1">Custodian: {c.custodian}</div>
              </div>
            ))}
            {bankAccounts.map((b) => (
              <div key={b.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="text-xs text-slate-500">{b.bankName} · {b.branchName}</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">{b.accountName}</div>
                <div className="font-mono text-2xl font-semibold tabular-nums mt-3 text-slate-900 dark:text-slate-100">
                  {formatCurrency(b.currentBalance, company.currency)}
                </div>
                <div className="text-xs text-slate-500 font-mono mt-1">A/C {b.accountNumber}</div>
              </div>
            ))}
          </div>

          <div className={tableCardCls}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
              Contra Fund Transfers ({contraVouchers.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Voucher</th>
                    <th className={thCls}>Date</th>
                    <th className={thCls}>Type</th>
                    <th className={thCls}>From</th>
                    <th className={thCls}>To</th>
                    <th className={`${thCls} text-right`}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {contraVouchers.length === 0 ? (
                    <tr><td colSpan={6} className={`${tdCls} text-center text-slate-400 py-6`}>No contra transfers recorded yet.</td></tr>
                  ) : (
                    contraVouchers.map((cv) => (
                      <tr key={cv.id}>
                        <td className={`${tdCls} font-mono text-xs`}>{cv.voucherNumber}</td>
                        <td className={`${tdCls} font-mono text-xs`}>{cv.txDate}</td>
                        <td className={`${tdCls} text-xs`}>{cv.transferType}</td>
                        <td className={`${tdCls} text-xs`}>{cv.fromAccountName}</td>
                        <td className={`${tdCls} text-xs`}>{cv.toAccountName}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(cv.amount, company.currency)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'expenses' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Voucher</th>
                  <th className={thCls}>Date (AD / BS)</th>
                  <th className={thCls}>Category</th>
                  <th className={thCls}>Vendor</th>
                  <th className={thCls}>Paid From</th>
                  <th className={`${thCls} text-right`}>Taxable</th>
                  <th className={`${thCls} text-right`}>VAT</th>
                  <th className={`${thCls} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody>
                {expenses.length === 0 ? (
                  <tr><td colSpan={8} className={`${tdCls} text-center text-slate-400 py-6`}>No expenses recorded yet.</td></tr>
                ) : (
                  expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className={`${tdCls} font-mono text-xs`}>{ex.voucherNumber}</td>
                      <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>
                        <div>{ex.expenseDate}</div>
                        <div className="text-[11px] text-slate-500">{ex.bsDate}</div>
                      </td>
                      <td className={`${tdCls} text-xs font-medium`}>{ex.category}</td>
                      <td className={`${tdCls} text-xs`}>{ex.vendorName}</td>
                      <td className={`${tdCls} text-xs`}>{ex.paidFromAccountName}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{ex.taxableAmount.toFixed(2)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{ex.vatAmount.toFixed(2)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{formatCurrency(ex.totalAmount, company.currency)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual Journal Modal */}
      <Modal open={showNewJe} onClose={() => setShowNewJe(false)} title="Post Journal Voucher" subtitle="Double-entry equality enforced: Total Debits must equal Total Credits." maxWidth="max-w-2xl">
        <form onSubmit={handlePostJournal} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Voucher Type">
              <select value={jeType} onChange={(e) => setJeType(e.target.value)} className={inputCls}>
                <option>Manual Journal</option><option>Opening Journal</option><option>Adjustment Journal</option>
                <option>Depreciation Journal</option><option>Closing Journal</option><option>Payment Voucher</option><option>Receipt Voucher</option>
              </select>
            </Field>
            <Field label="Date"><input type="date" required value={jeDate} onChange={(e) => setJeDate(e.target.value)} className={inputCls} /></Field>
            <Field label="Reference No"><input value={jeRef} onChange={(e) => setJeRef(e.target.value)} className={inputCls} placeholder="REF-001" /></Field>
          </div>
          <Field label="Narration"><input required value={jeNarration} onChange={(e) => setJeNarration(e.target.value)} className={inputCls} placeholder="Purpose of adjustment or journal entry" /></Field>

          <div className="space-y-2">
            {jeLines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-6">
                  <select
                    value={l.accountId}
                    onChange={(e) => setJeLines((prev) => prev.map((x, i) => (i === idx ? { ...x, accountId: e.target.value } : x)))}
                    className={inputCls}
                  >
                    {chartOfAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
                  </select>
                </div>
                <div className="col-span-3">
                  <input type="number" step="0.01" min={0} placeholder="Debit" value={l.debit || ''} onChange={(e) => setJeLines((prev) => prev.map((x, i) => (i === idx ? { ...x, debit: Number(e.target.value) } : x)))} className={`${inputCls} text-right font-mono`} />
                </div>
                <div className="col-span-3">
                  <input type="number" step="0.01" min={0} placeholder="Credit" value={l.credit || ''} onChange={(e) => setJeLines((prev) => prev.map((x, i) => (i === idx ? { ...x, credit: Number(e.target.value) } : x)))} className={`${inputCls} text-right font-mono`} />
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setJeLines((p) => [...p, { accountId: chartOfAccounts[0]?.id || '', debit: 0, credit: 0 }])} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline">
              + Add Line
            </button>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs font-mono">
            <span>Debits: {jeDebitTotal.toFixed(2)} · Credits: {jeCreditTotal.toFixed(2)}</span>
            <StatusText status={jeBalanced ? 'Balanced' : 'Warn'} />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewJe(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving || !jeBalanced} className={btnPrimaryCls}>{saving ? 'Posting...' : 'Post Balanced Entry'}</button>
          </div>
        </form>
      </Modal>

      {/* Reverse Modal */}
      <Modal open={Boolean(reverseTarget)} onClose={() => setReverseTarget(null)} title={`Reverse Voucher · ${reverseTarget?.voucherNumber || ''}`} subtitle="Posted entries are never deleted; an equal opposite reversal voucher is posted instead." maxWidth="max-w-md">
        <form onSubmit={handleReverse} className="space-y-4">
          <Field label="Reason for Reversal">
            <input required value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} className={inputCls} placeholder="e.g. Duplicate entry / wrong ledger selected" />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReverseTarget(null)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Reversing...' : 'Post Reversal'}</button>
          </div>
        </form>
      </Modal>

      {/* Add Account Modal */}
      <Modal open={showAddAcc} onClose={() => setShowAddAcc(false)} title="Add Chart of Accounts Ledger" maxWidth="max-w-md">
        <form onSubmit={handleAddAccount} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Account Code"><input required value={accCode} onChange={(e) => setAccCode(e.target.value)} className={inputCls} placeholder="5250" /></Field>
            <Field label="Category">
              <select value={accCat} onChange={(e) => setAccCat(e.target.value as AccountCategory)} className={inputCls}>
                <option>Assets</option><option>Liabilities</option><option>Equity</option><option>Income</option><option>Expenses</option>
              </select>
            </Field>
          </div>
          <Field label="Account Name"><input required value={accName} onChange={(e) => setAccName(e.target.value)} className={inputCls} placeholder="Audit & Legal Fees" /></Field>
          <Field label="Sub-Category"><input required value={accSub} onChange={(e) => setAccSub(e.target.value)} className={inputCls} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddAcc(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Saving...' : 'Create Account'}</button>
          </div>
        </form>
      </Modal>

      {/* Contra Modal */}
      <Modal open={showContra} onClose={() => setShowContra(false)} title="Contra Fund Transfer" maxWidth="max-w-md">
        <form onSubmit={handleContra} className="space-y-3.5">
          <Field label="Transfer Type">
            <select value={cType} onChange={(e) => setCType(e.target.value as any)} className={inputCls}>
              <option>Cash to Bank</option><option>Bank to Cash</option><option>Bank to Bank</option><option>Cash to Cash</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From Account">
              <select value={cFrom} onChange={(e) => setCFrom(e.target.value)} className={inputCls}>
                {cashBankLedgers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
            <Field label="To Account">
              <select value={cTo} onChange={(e) => setCTo(e.target.value)} className={inputCls}>
                {cashBankLedgers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Amount"><input type="number" step="0.01" min={0.01} required value={cAmt} onChange={(e) => setCAmt(Number(e.target.value))} className={inputCls} /></Field>
          <Field label="Narration"><input required value={cNote} onChange={(e) => setCNote(e.target.value)} className={inputCls} placeholder="Cash deposit slip #..." /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowContra(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Posting...' : 'Post Transfer'}</button>
          </div>
        </form>
      </Modal>

      {/* Expense Modal */}
      <Modal open={showExpense} onClose={() => setShowExpense(false)} title="Record Expense Voucher" maxWidth="max-w-md">
        <form onSubmit={handleExpense} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <select value={expCat} onChange={(e) => setExpCat(e.target.value)} className={inputCls}>
                <option>Rent</option><option>Salary</option><option>Transportation</option><option>Fuel</option>
                <option>Electricity</option><option>Internet</option><option>Office Expenses</option><option>Marketing</option><option>Maintenance</option><option>Other</option>
              </select>
            </Field>
            <Field label="Expense Ledger">
              <select value={expAccId} onChange={(e) => setExpAccId(e.target.value)} className={inputCls}>
                {expenseLedgers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Vendor / Payee"><input required value={expVendor} onChange={(e) => setExpVendor(e.target.value)} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Paid From">
              <select value={expPaidFrom} onChange={(e) => setExpPaidFrom(e.target.value)} className={inputCls}>
                {cashBankLedgers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
            <Field label="Method">
              <select value={expMethod} onChange={(e) => setExpMethod(e.target.value as PaymentMethod)} className={inputCls}>
                <option value="Cash">Cash</option><option value="Bank Transfer">Bank Transfer</option><option value="Cheque">Cheque</option><option value="Online Payment">Online Payment</option>
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (Before VAT)"><input type="number" step="0.01" min={0.01} required value={expAmt} onChange={(e) => setExpAmt(Number(e.target.value))} className={inputCls} /></Field>
            <Field label="VAT %">
              <select value={expVat} onChange={(e) => setExpVat(Number(e.target.value))} className={inputCls}>
                <option value={0}>0% (Non-VAT)</option><option value={13}>13% (Taxable)</option>
              </select>
            </Field>
          </div>
          <Field label="Description"><input value={expNote} onChange={(e) => setExpNote(e.target.value)} className={inputCls} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowExpense(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Posting...' : 'Post Expense'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
