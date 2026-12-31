import React, { useState } from 'react';
import { Plus, Wallet, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import type {
  ChartAccount,
  Company,
  Customer,
  CustomerReceipt,
  PaymentMethod,
  PurchaseInvoice,
  SalesInvoice,
  Supplier,
  SupplierPayment,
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

interface AgingData {
  buckets: { current: number; d1_30: number; d31_60: number; d61_90: number; over90: number; total: number };
  rows: Array<{ id: string; partyId: string; partyName: string; invoiceNumber: string; invoiceDate: string; dueDate: string; dueAmount: number; overdueDays: number; bucket: string }>;
}

interface Props {
  company: Company;
  customers: Customer[];
  suppliers: Supplier[];
  salesInvoices: SalesInvoice[];
  purchaseInvoices: PurchaseInvoice[];
  customerReceipts: CustomerReceipt[];
  supplierPayments: SupplierPayment[];
  chartOfAccounts: ChartAccount[];
  arAging: AgingData;
  apAging: AgingData;
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function PartiesView({
  company,
  customers,
  suppliers,
  salesInvoices,
  purchaseInvoices,
  customerReceipts,
  supplierPayments,
  chartOfAccounts,
  arAging,
  apAging,
  onRefresh,
  onToast,
}: Props) {
  const [tab, setTab] = useState<'customers' | 'suppliers' | 'ar-aging' | 'ap-aging'>('customers');
  const [showAddCust, setShowAddCust] = useState(false);
  const [showAddSup, setShowAddSup] = useState(false);
  const [collectCust, setCollectCust] = useState<Customer | null>(null);
  const [paySup, setPaySup] = useState<Supplier | null>(null);
  const [saving, setSaving] = useState(false);

  const cashBankAccounts = chartOfAccounts.filter((a) => a.code === '1010' || a.code === '1020');

  // Add Customer
  const [cName, setCName] = useState('');
  const [cType, setCType] = useState('Retail Pharmacy');
  const [cPan, setCPan] = useState('');
  const [cAddr, setCAddr] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cLimit, setCLimit] = useState(200000);
  const [cDays, setCDays] = useState(30);

  // Add Supplier
  const [sName, setSName] = useState('');
  const [sPan, setSPan] = useState('');
  const [sAddr, setSAddr] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sBank, setSBank] = useState('');
  const [sDays, setSDays] = useState(30);

  // Receipt / Payment forms
  const [txAmount, setTxAmount] = useState(0);
  const [txAccountId, setTxAccountId] = useState(cashBankAccounts[1]?.id || cashBankAccounts[0]?.id || '');
  const [txMethod, setTxMethod] = useState<PaymentMethod>('Bank Transfer');
  const [txInvoiceId, setTxInvoiceId] = useState('');
  const [txRef, setTxRef] = useState('');
  const [txAdvance, setTxAdvance] = useState(false);

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: cName,
          customerType: cType,
          panVatNumber: cPan,
          address: cAddr,
          mobile: cPhone,
          creditLimit: Number(cLimit),
          creditDays: Number(cDays),
        }),
      });
      onToast('success', `Customer ${cName} added.`);
      setShowAddCust(false);
      setCName('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create customer.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: sName,
          panVatNumber: sPan,
          address: sAddr,
          phone: sPhone,
          bankDetails: sBank,
          creditDays: Number(sDays),
        }),
      });
      onToast('success', `Supplier ${sName} added.`);
      setShowAddSup(false);
      setSName('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create supplier.');
    } finally {
      setSaving(false);
    }
  };

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectCust) return;
    setSaving(true);
    try {
      await apiRequest('/api/ar/receipts', {
        method: 'POST',
        body: JSON.stringify({
          customerId: collectCust.id,
          salesInvoiceId: txInvoiceId || undefined,
          receiptDate: todayIso(),
          depositAccountId: txAccountId || cashBankAccounts[0]?.id,
          paymentMethod: txMethod,
          amount: Number(txAmount),
          isAdvance: txAdvance,
          referenceNo: txRef,
          narration: `Receipt from ${collectCust.name}`,
        }),
      });
      onToast('success', `Collected ${formatCurrency(txAmount, company.currency)} from ${collectCust.name}.`);
      setCollectCust(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Collection failed.');
    } finally {
      setSaving(false);
    }
  };

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paySup) return;
    setSaving(true);
    try {
      await apiRequest('/api/ap/payments', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: paySup.id,
          purchaseInvoiceId: txInvoiceId || undefined,
          paymentDate: todayIso(),
          paymentAccountId: txAccountId || cashBankAccounts[0]?.id,
          paymentMethod: txMethod,
          amount: Number(txAmount),
          isAdvance: txAdvance,
          referenceNo: txRef,
          narration: `Payment to ${paySup.name}`,
        }),
      });
      onToast('success', `Paid ${formatCurrency(txAmount, company.currency)} to ${paySup.name}.`);
      setPaySup(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Payment failed.');
    } finally {
      setSaving(false);
    }
  };

  const activeAging = tab === 'ar-aging' ? arAging : apAging;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers (AR) & Suppliers (AP)"
        subtitle="Receivables, payables, invoice settlement allocation, credit limits, and aging analysis"
        actions={
          <>
            <button onClick={() => setShowAddSup(true)} className={btnSecondaryCls}>
              <Plus className="w-3.5 h-3.5" /> Add Supplier
            </button>
            <button onClick={() => setShowAddCust(true)} className={btnPrimaryCls}>
              <Plus className="w-3.5 h-3.5" /> Add Customer
            </button>
          </>
        }
      />

      <TabBar
        active={tab}
        onChange={(v) => setTab(v as any)}
        tabs={[
          { id: 'customers', label: `Customers / AR (${customers.length})` },
          { id: 'suppliers', label: `Suppliers / AP (${suppliers.length})` },
          { id: 'ar-aging', label: 'AR Aging Report' },
          { id: 'ap-aging', label: 'AP Aging Report' },
        ]}
      />

      {tab === 'customers' && (
        <div className="space-y-5">
          <div className={tableCardCls}>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Customer</th>
                    <th className={thCls}>Type</th>
                    <th className={thCls}>PAN / VAT</th>
                    <th className={thCls}>Contact</th>
                    <th className={`${thCls} text-right`}>Credit Limit</th>
                    <th className={`${thCls} text-right`}>Outstanding</th>
                    <th className={`${thCls} text-right`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className={tdCls}>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{c.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{c.code} · {c.address}</div>
                      </td>
                      <td className={`${tdCls} text-xs`}>{c.customerType}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{c.panVatNumber || '-'}</td>
                      <td className={`${tdCls} text-xs`}>
                        <div>{c.contactPerson}</div>
                        <div className="text-[11px] font-mono text-slate-500">{c.mobile}</div>
                      </td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{c.creditLimit.toLocaleString()}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums font-medium ${c.currentOutstanding > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'}`}>
                        {formatCurrency(c.currentOutstanding, company.currency)}
                      </td>
                      <td className={`${tdCls} text-right`}>
                        <button
                          onClick={() => {
                            setCollectCust(c);
                            setTxAmount(c.currentOutstanding > 0 ? c.currentOutstanding : 0);
                            setTxInvoiceId('');
                            setTxAdvance(false);
                            setTxAccountId(cashBankAccounts[1]?.id || cashBankAccounts[0]?.id || '');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors"
                        >
                          <ArrowDownLeft className="w-3.5 h-3.5" /> Collect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={tableCardCls}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Customer Collections ({customerReceipts.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Receipt No</th>
                    <th className={thCls}>Date</th>
                    <th className={thCls}>Customer</th>
                    <th className={thCls}>Invoice / Mode</th>
                    <th className={`${thCls} text-right`}>Amount</th>
                    <th className={thCls}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {customerReceipts.length === 0 ? (
                    <tr><td colSpan={6} className={`${tdCls} text-center text-slate-400 py-6`}>No receipts posted yet.</td></tr>
                  ) : (
                    customerReceipts.map((r) => (
                      <tr key={r.id}>
                        <td className={`${tdCls} font-mono text-xs`}>{r.receiptNumber}</td>
                        <td className={`${tdCls} font-mono text-xs`}>{r.receiptDate}</td>
                        <td className={`${tdCls} text-xs font-medium`}>{r.customerName}</td>
                        <td className={`${tdCls} text-xs`}>{r.invoiceNumber || (r.isAdvance ? 'Advance' : 'On Account')} · {r.paymentMethod}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(r.amount, company.currency)}</td>
                        <td className={tdCls}><StatusText status={r.status} /></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="space-y-5">
          <div className={tableCardCls}>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Supplier</th>
                    <th className={thCls}>PAN / VAT</th>
                    <th className={thCls}>Bank Details</th>
                    <th className={`${thCls} text-right`}>Terms</th>
                    <th className={`${thCls} text-right`}>Payable</th>
                    <th className={`${thCls} text-right`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className={tdCls}>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{s.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{s.code} · {s.contactPerson}</div>
                      </td>
                      <td className={`${tdCls} font-mono text-xs`}>{s.panVatNumber || '-'}</td>
                      <td className={`${tdCls} text-xs text-slate-500`}>{s.bankDetails || '-'}</td>
                      <td className={`${tdCls} text-right font-mono text-xs`}>{s.creditDays}d</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums font-medium ${s.outstandingBalance > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'}`}>
                        {formatCurrency(s.outstandingBalance, company.currency)}
                      </td>
                      <td className={`${tdCls} text-right`}>
                        <button
                          onClick={() => {
                            setPaySup(s);
                            setTxAmount(s.outstandingBalance > 0 ? s.outstandingBalance : 0);
                            setTxInvoiceId('');
                            setTxAdvance(false);
                            setTxAccountId(cashBankAccounts[1]?.id || cashBankAccounts[0]?.id || '');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" /> Pay
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={tableCardCls}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Supplier Payments ({supplierPayments.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Payment No</th>
                    <th className={thCls}>Date</th>
                    <th className={thCls}>Supplier</th>
                    <th className={thCls}>Invoice / Mode</th>
                    <th className={`${thCls} text-right`}>Amount</th>
                    <th className={thCls}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {supplierPayments.length === 0 ? (
                    <tr><td colSpan={6} className={`${tdCls} text-center text-slate-400 py-6`}>No supplier payments posted yet.</td></tr>
                  ) : (
                    supplierPayments.map((p) => (
                      <tr key={p.id}>
                        <td className={`${tdCls} font-mono text-xs`}>{p.paymentNumber}</td>
                        <td className={`${tdCls} font-mono text-xs`}>{p.paymentDate}</td>
                        <td className={`${tdCls} text-xs font-medium`}>{p.supplierName}</td>
                        <td className={`${tdCls} text-xs`}>{p.invoiceNumber || (p.isAdvance ? 'Advance' : 'On Account')} · {p.paymentMethod}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(p.amount, company.currency)}</td>
                        <td className={tdCls}><StatusText status={p.status} /></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {(tab === 'ar-aging' || tab === 'ap-aging') && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              ['Current', activeAging.buckets.current],
              ['1–30 Days', activeAging.buckets.d1_30],
              ['31–60 Days', activeAging.buckets.d31_60],
              ['61–90 Days', activeAging.buckets.d61_90],
              ['Above 90 Days', activeAging.buckets.over90],
              ['Total Due', activeAging.buckets.total],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{label}</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCurrency(Number(val), company.currency)}
                </div>
              </div>
            ))}
          </div>

          <div className={tableCardCls}>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Party</th>
                    <th className={thCls}>Invoice</th>
                    <th className={thCls}>Invoice Date</th>
                    <th className={thCls}>Due Date</th>
                    <th className={`${thCls} text-right`}>Overdue</th>
                    <th className={thCls}>Bucket</th>
                    <th className={`${thCls} text-right`}>Balance Due</th>
                  </tr>
                </thead>
                <tbody>
                  {activeAging.rows.length === 0 ? (
                    <tr><td colSpan={7} className={`${tdCls} text-center text-slate-400 py-8`}>Zero overdue or open invoices.</td></tr>
                  ) : (
                    activeAging.rows.map((r) => (
                      <tr key={r.id}>
                        <td className={`${tdCls} font-medium`}>{r.partyName}</td>
                        <td className={`${tdCls} font-mono text-xs`}>{r.invoiceNumber}</td>
                        <td className={`${tdCls} font-mono text-xs`}>{r.invoiceDate}</td>
                        <td className={`${tdCls} font-mono text-xs`}>{r.dueDate}</td>
                        <td className={`${tdCls} text-right font-mono text-xs`}>{r.overdueDays}d</td>
                        <td className={`${tdCls} text-xs`}>{r.bucket}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{formatCurrency(r.dueAmount, company.currency)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <Modal open={showAddCust} onClose={() => setShowAddCust(false)} title="Add Customer" maxWidth="max-w-lg">
        <form onSubmit={handleAddCustomer} className="space-y-3.5">
          <Field label="Customer Name"><input required value={cName} onChange={(e) => setCName(e.target.value)} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <select value={cType} onChange={(e) => setCType(e.target.value)} className={inputCls}>
                <option>Retail Pharmacy</option><option>Hospital</option><option>Clinic</option>
                <option>Medical Institution</option><option>Wholesale Customer</option><option>Distributor</option><option>Individual Customer</option>
              </select>
            </Field>
            <Field label="PAN / VAT Number"><input value={cPan} onChange={(e) => setCPan(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Address"><input required value={cAddr} onChange={(e) => setCAddr(e.target.value)} className={inputCls} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Mobile"><input value={cPhone} onChange={(e) => setCPhone(e.target.value)} className={inputCls} /></Field>
            <Field label="Credit Limit"><input type="number" min={0} value={cLimit} onChange={(e) => setCLimit(Number(e.target.value))} className={inputCls} /></Field>
            <Field label="Credit Days"><input type="number" min={0} value={cDays} onChange={(e) => setCDays(Number(e.target.value))} className={inputCls} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddCust(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Saving...' : 'Save Customer'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={showAddSup} onClose={() => setShowAddSup(false)} title="Add Supplier" maxWidth="max-w-lg">
        <form onSubmit={handleAddSupplier} className="space-y-3.5">
          <Field label="Supplier Name"><input required value={sName} onChange={(e) => setSName(e.target.value)} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="PAN / VAT Number"><input value={sPan} onChange={(e) => setSPan(e.target.value)} className={inputCls} /></Field>
            <Field label="Phone"><input value={sPhone} onChange={(e) => setSPhone(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Address"><input required value={sAddr} onChange={(e) => setSAddr(e.target.value)} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bank Details"><input value={sBank} onChange={(e) => setSBank(e.target.value)} className={inputCls} /></Field>
            <Field label="Credit Days"><input type="number" min={0} value={sDays} onChange={(e) => setSDays(Number(e.target.value))} className={inputCls} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddSup(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Saving...' : 'Save Supplier'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(collectCust)} onClose={() => setCollectCust(null)} title={`Collect Payment · ${collectCust?.name || ''}`} maxWidth="max-w-md">
        <form onSubmit={handleCollect} className="space-y-3.5">
          <Field label="Allocate to Open Invoice (optional)">
            <select value={txInvoiceId} onChange={(e) => setTxInvoiceId(e.target.value)} className={inputCls}>
              <option value="">General Account Settlement</option>
              {salesInvoices
                .filter((i) => i.customerId === collectCust?.id && i.dueAmount > 0)
                .map((i) => (
                  <option key={i.id} value={i.id}>{i.invoiceNumber} — Due {formatCurrency(i.dueAmount)}</option>
                ))}
            </select>
          </Field>
          <Field label="Amount Received"><input type="number" step="0.01" min={0.01} required value={txAmount} onChange={(e) => setTxAmount(Number(e.target.value))} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Deposit Account">
              <select value={txAccountId} onChange={(e) => setTxAccountId(e.target.value)} className={inputCls}>
                {cashBankAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
            <Field label="Method">
              <select value={txMethod} onChange={(e) => setTxMethod(e.target.value as PaymentMethod)} className={inputCls}>
                <option value="Bank Transfer">Bank Transfer</option><option value="Cash">Cash</option><option value="Cheque">Cheque</option><option value="Online Payment">Online Payment</option>
              </select>
            </Field>
          </div>
          <Field label="Reference / Cheque No"><input value={txRef} onChange={(e) => setTxRef(e.target.value)} className={inputCls} /></Field>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={txAdvance} onChange={(e) => setTxAdvance(e.target.checked)} />
            Record as Customer Advance Receipt (Liability)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCollectCust(null)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}><Wallet className="w-3.5 h-3.5" /> {saving ? 'Posting...' : 'Post Receipt'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(paySup)} onClose={() => setPaySup(null)} title={`Pay Supplier · ${paySup?.name || ''}`} maxWidth="max-w-md">
        <form onSubmit={handlePaySupplier} className="space-y-3.5">
          <Field label="Allocate to Open Bill (optional)">
            <select value={txInvoiceId} onChange={(e) => setTxInvoiceId(e.target.value)} className={inputCls}>
              <option value="">General Payable Settlement</option>
              {purchaseInvoices
                .filter((i) => i.supplierId === paySup?.id && i.dueAmount > 0)
                .map((i) => (
                  <option key={i.id} value={i.id}>{i.invoiceNumber} — Due {formatCurrency(i.dueAmount)}</option>
                ))}
            </select>
          </Field>
          <Field label="Payment Amount"><input type="number" step="0.01" min={0.01} required value={txAmount} onChange={(e) => setTxAmount(Number(e.target.value))} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Paid From">
              <select value={txAccountId} onChange={(e) => setTxAccountId(e.target.value)} className={inputCls}>
                {cashBankAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
            <Field label="Method">
              <select value={txMethod} onChange={(e) => setTxMethod(e.target.value as PaymentMethod)} className={inputCls}>
                <option value="Bank Transfer">Bank Transfer</option><option value="Cash">Cash</option><option value="Cheque">Cheque</option><option value="Online Payment">Online Payment</option>
              </select>
            </Field>
          </div>
          <Field label="Reference / Cheque No"><input value={txRef} onChange={(e) => setTxRef(e.target.value)} className={inputCls} /></Field>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={txAdvance} onChange={(e) => setTxAdvance(e.target.checked)} />
            Record as Advance Payment to Supplier (Asset)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPaySup(null)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Posting...' : 'Post Payment'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
