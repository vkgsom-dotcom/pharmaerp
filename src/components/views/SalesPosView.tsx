import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Printer, RotateCcw, Download, AlertTriangle } from 'lucide-react';
import type {
  Batch,
  Company,
  Customer,
  PaymentMethod,
  Product,
  SalesInvoice,
  SalesReturn,
  Warehouse,
} from '../../shared/types';
import { daysUntil, formatCurrency, todayIso } from '../../shared/nepaliDate';
import { apiRequest, downloadCsv } from '../../lib/api';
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

interface SaleDraftLine {
  productId: string;
  batchId: string;
  unitName: string;
  unitFactor: number;
  qty: number;
  freeQty: number;
  unitPrice: number;
  discountPct: number;
}

interface Props {
  company: Company;
  customers: Customer[];
  warehouses: Warehouse[];
  products: Product[];
  batches: Batch[];
  salesInvoices: SalesInvoice[];
  salesReturns: SalesReturn[];
  onRefresh: () => Promise<void>;
  onPrint: (inv: SalesInvoice) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function SalesPosView({
  company,
  customers,
  warehouses,
  products,
  batches,
  salesInvoices,
  salesReturns,
  onRefresh,
  onPrint,
  onToast,
}: Props) {
  const [tab, setTab] = useState<'new' | 'register' | 'returns'>('new');
  const [channel, setChannel] = useState<'Wholesale' | 'Retail POS'>('Wholesale');
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [invoiceDate, setInvoiceDate] = useState(todayIso());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Credit');
  const [paidAmount, setPaidAmount] = useState(0);
  const [cashPaid, setCashPaid] = useState(0);
  const [bankPaid, setBankPaid] = useState(0);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Return modal
  const [returnInv, setReturnInv] = useState<SalesInvoice | null>(null);
  const [retBatchId, setRetBatchId] = useState('');
  const [retQty, setRetQty] = useState(1);
  const [retReason, setRetReason] = useState('');
  const [retRefund, setRetRefund] = useState<'Accounts Receivable' | 'Cash' | 'Bank Transfer'>('Accounts Receivable');

  const getFefoForProduct = (productId: string) => {
    const today = todayIso();
    return batches
      .filter((b) => b.productId === productId && (!warehouseId || b.warehouseId === warehouseId) && b.availableQty > 0 && b.expiryDate >= today && b.status !== 'Quarantine')
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  };

  const makeDefaultLine = (productId?: string): SaleDraftLine => {
    const p = products.find((x) => x.id === productId) || products[0];
    const fefo = p ? getFefoForProduct(p.id) : [];
    const firstBatch = fefo[0];
    return {
      productId: p?.id || '',
      batchId: firstBatch?.id || '',
      unitName: p?.baseUnit || 'Unit',
      unitFactor: 1,
      qty: 1,
      freeQty: 0,
      unitPrice: channel === 'Retail POS' ? p?.retailPrice || 0 : p?.wholesalePrice || 0,
      discountPct: 0,
    };
  };

  const [lines, setLines] = useState<SaleDraftLine[]>(() => [makeDefaultLine()]);

  const updateLine = (idx: number, patch: Partial<SaleDraftLine>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.productId) {
          const p = products.find((x) => x.id === patch.productId);
          const fefo = getFefoForProduct(patch.productId);
          next.batchId = fefo[0]?.id || '';
          next.unitName = p?.baseUnit || 'Unit';
          next.unitFactor = 1;
          next.unitPrice = channel === 'Retail POS' ? p?.retailPrice || 0 : p?.wholesalePrice || 0;
        }
        if (patch.unitName) {
          const p = products.find((x) => x.id === next.productId);
          const conv = p?.unitConversions.find((u) => u.unitName === patch.unitName);
          if (conv && p) {
            next.unitFactor = conv.factorToBase;
            const baseRate = channel === 'Retail POS' ? p.retailPrice : p.wholesalePrice;
            next.unitPrice = Number((baseRate * conv.factorToBase).toFixed(2));
          }
        }
        return next;
      })
    );
  };

  const totals = useMemo(() => {
    return lines.reduce(
      (acc, l) => {
        const p = products.find((x) => x.id === l.productId);
        const gross = l.qty * l.unitPrice;
        const disc = gross * (l.discountPct / 100);
        const taxable = gross - disc;
        const vat = taxable * ((p?.vatRate || 0) / 100);
        acc.subtotal += gross;
        acc.discount += disc;
        acc.taxable += taxable;
        acc.vat += vat;
        acc.net += taxable + vat;
        return acc;
      },
      { subtotal: 0, discount: 0, taxable: 0, vat: 0, net: 0 }
    );
  }, [lines, products]);

  const activeCustomer = customers.find((c) => c.id === customerId);
  const roundedNet = Math.round(totals.net);
  const creditExceeded =
    activeCustomer &&
    activeCustomer.creditLimit > 0 &&
    paymentMethod === 'Credit' &&
    activeCustomer.currentOutstanding + roundedNet > activeCustomer.creditLimit;

  const handlePostSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await apiRequest<SalesInvoice>('/api/sales/invoices', {
        method: 'POST',
        body: JSON.stringify({
          channel,
          customerId: customerId || customers[0]?.id,
          warehouseId: warehouseId || warehouses[0]?.id,
          invoiceDate,
          paymentMethod,
          paidAmount: paymentMethod === 'Cash' || paymentMethod === 'Bank Transfer' || paymentMethod === 'Online Payment' ? (paidAmount || roundedNet) : 0,
          cashPaid: paymentMethod === 'Mixed' ? Number(cashPaid) : undefined,
          bankPaid: paymentMethod === 'Mixed' ? Number(bankPaid) : undefined,
          notes,
          lines,
        }),
      });
      onToast('success', `Posted ${created.channel} ${created.invoiceNumber}. FEFO stock deducted & GL balanced.`);
      setLines([makeDefaultLine()]);
      setNotes('');
      setPaidAmount(0);
      await onRefresh();
      onPrint(created);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to post sales invoice.');
    } finally {
      setSaving(false);
    }
  };

  const handleSalesReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnInv) return;
    setSaving(true);
    try {
      await apiRequest('/api/sales/returns', {
        method: 'POST',
        body: JSON.stringify({
          salesInvoiceId: returnInv.id,
          batchId: retBatchId,
          qty: Number(retQty),
          returnDate: todayIso(),
          reason: retReason,
          refundMethod: retRefund,
        }),
      });
      onToast('success', 'Sales return posted, batch restocked, and Credit Note issued.');
      setReturnInv(null);
      setRetReason('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Sales return failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales, Distribution & Retail POS"
        subtitle="FEFO batch auto-selection · Expired batches strictly blocked · MRP & VAT validated"
        actions={
          <button
            onClick={() =>
              downloadCsv(
                `pharmaflow_sales_${company.code}.csv`,
                ['Invoice No', 'Channel', 'Date', 'BS Date', 'Customer', 'Taxable', 'VAT', 'Net', 'COGS', 'Paid', 'Due'],
                salesInvoices.map((i) => [
                  i.invoiceNumber, i.channel, i.invoiceDate, i.bsDate, i.customerName,
                  i.taxableAmount, i.vatAmount, i.netAmount, i.cogsTotal, i.paidAmount, i.dueAmount,
                ])
              )
            }
            className={btnSecondaryCls}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Sales CSV</span>
          </button>
        }
      />

      <TabBar
        active={tab}
        onChange={(v) => setTab(v as any)}
        tabs={[
          { id: 'new', label: 'New Invoice / POS' },
          { id: 'register', label: `Sales Register (${salesInvoices.length})` },
          { id: 'returns', label: `Sales Returns (${salesReturns.length})` },
        ]}
      />

      {tab === 'new' && (
        <form onSubmit={handlePostSale} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          {/* Channel & Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['Wholesale', 'Retail POS'] as const).map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => {
                    setChannel(c);
                    if (c === 'Retail POS') setPaymentMethod('Cash');
                    else setPaymentMethod('Credit');
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    channel === c ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              FEFO active · Expired stock cannot be dispatched
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3.5">
            <Field label="Customer" hint={activeCustomer ? `Due: ${formatCurrency(activeCustomer.currentOutstanding)}` : ''}>
              <select required value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputCls}>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.customerType})</option>
                ))}
              </select>
            </Field>
            <Field label="Dispatch Warehouse">
              <select required value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={inputCls}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
            <Field label="Invoice Date">
              <input type="date" required value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className={inputCls} />
            </Field>
          </div>

          {creditExceeded && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Credit limit warning: {activeCustomer?.name} limit is {formatCurrency(activeCustomer?.creditLimit || 0)}. This invoice will bring outstanding balance to {formatCurrency((activeCustomer?.currentOutstanding || 0) + roundedNet)}.
              </span>
            </div>
          )}

          {/* Invoice Lines */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="p-2.5 text-left">Product</th>
                  <th className="p-2.5 text-left">FEFO Batch (Expiry · Avail)</th>
                  <th className="p-2.5 text-left">Unit</th>
                  <th className="p-2.5 text-right">Qty</th>
                  <th className="p-2.5 text-right">Free</th>
                  <th className="p-2.5 text-right">Rate</th>
                  <th className="p-2.5 text-right">Disc%</th>
                  <th className="p-2.5 text-right">Line Total</th>
                  <th className="p-2.5"></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const p = products.find((x) => x.id === l.productId);
                  const allBatchesForProd = batches.filter((b) => b.productId === l.productId && (!warehouseId || b.warehouseId === warehouseId) && b.availableQty > 0);
                  const gross = l.qty * l.unitPrice;
                  const tax = gross * (1 - l.discountPct / 100) * ((p?.vatRate || 0) / 100);
                  const lineTotal = gross * (1 - l.discountPct / 100) + tax;
                  return (
                    <tr key={idx} className="border-b border-slate-100 dark:border-slate-800/70">
                      <td className="p-2 min-w-[200px]">
                        <select value={l.productId} onChange={(e) => updateLine(idx, { productId: e.target.value })} className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs">
                          {products.map((prod) => (
                            <option key={prod.id} value={prod.id}>{prod.name} (MRP {prod.mrp})</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2 min-w-[210px]">
                        <select required value={l.batchId} onChange={(e) => updateLine(idx, { batchId: e.target.value })} className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono text-xs">
                          <option value="">Select batch...</option>
                          {allBatchesForProd
                            .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
                            .map((b) => {
                              const exp = daysUntil(b.expiryDate) < 0;
                              return (
                                <option key={b.id} value={b.id} disabled={exp}>
                                  {b.batchNumber} · {b.expiryDate} ({b.availableQty} avail){exp ? ' [EXPIRED BLOCKED]' : ''}
                                </option>
                              );
                            })}
                        </select>
                      </td>
                      <td className="p-2 w-24">
                        <select value={l.unitName} onChange={(e) => updateLine(idx, { unitName: e.target.value })} className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs">
                          {(p?.unitConversions || [{ unitName: p?.baseUnit || 'Unit', factorToBase: 1 }]).map((u) => (
                            <option key={u.unitName} value={u.unitName}>{u.unitName}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2 w-20">
                        <input type="number" min={1} value={l.qty} onChange={(e) => updateLine(idx, { qty: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                      </td>
                      <td className="p-2 w-16">
                        <input type="number" min={0} value={l.freeQty} onChange={(e) => updateLine(idx, { freeQty: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                      </td>
                      <td className="p-2 w-24">
                        <input type="number" step="0.01" min={0.01} value={l.unitPrice} onChange={(e) => updateLine(idx, { unitPrice: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                      </td>
                      <td className="p-2 w-16">
                        <input type="number" min={0} max={100} value={l.discountPct} onChange={(e) => updateLine(idx, { discountPct: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums font-medium whitespace-nowrap">{lineTotal.toFixed(2)}</td>
                      <td className="p-2">
                        {lines.length > 1 && (
                          <button type="button" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-red-600 p-1">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="p-2.5 bg-slate-50/60 dark:bg-slate-950/30">
              <button type="button" onClick={() => setLines((prev) => [...prev, makeDefaultLine()])} className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline px-2 py-1">
                <Plus className="w-3.5 h-3.5" /> Add Product Line
              </button>
            </div>
          </div>

          {/* Settlement & Totals */}
          <div className="grid md:grid-cols-12 gap-5 pt-2">
            <div className="md:col-span-7 grid sm:grid-cols-2 gap-3">
              <Field label="Payment Method">
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)} className={inputCls}>
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Online Payment">Online Payment</option>
                  <option value="Credit">Credit Sale</option>
                  <option value="Mixed">Mixed (Cash + Bank + Credit)</option>
                </select>
              </Field>
              {paymentMethod === 'Mixed' ? (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Cash Paid"><input type="number" min={0} value={cashPaid} onChange={(e) => setCashPaid(Number(e.target.value))} className={inputCls} /></Field>
                  <Field label="Bank Paid"><input type="number" min={0} value={bankPaid} onChange={(e) => setBankPaid(Number(e.target.value))} className={inputCls} /></Field>
                </div>
              ) : paymentMethod !== 'Credit' ? (
                <Field label="Amount Collected (0 = Full)">
                  <input type="number" step="0.01" min={0} value={paidAmount} onChange={(e) => setPaidAmount(Number(e.target.value))} className={inputCls} />
                </Field>
              ) : (
                <Field label="Credit Days"><input disabled value={`${activeCustomer?.creditDays || 30} days`} className={inputCls} /></Field>
              )}
              <div className="sm:col-span-2">
                <Field label="Delivery / Invoice Remarks">
                  <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} placeholder="Cold-chain box ref, courier, or counter note" />
                </Field>
              </div>
            </div>

            <div className="md:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 space-y-2 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Subtotal</span><span className="font-mono tabular-nums">{formatCurrency(totals.subtotal, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Discount</span><span className="font-mono tabular-nums">-{formatCurrency(totals.discount, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Taxable Amount</span><span className="font-mono tabular-nums">{formatCurrency(totals.taxable, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Output VAT (13%)</span><span className="font-mono tabular-nums">{formatCurrency(totals.vat, company.currency)}</span>
              </div>
              <div className="flex justify-between text-base font-semibold text-slate-900 dark:text-slate-100 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                <span>Net Payable</span><span className="font-mono tabular-nums">{formatCurrency(roundedNet, company.currency)}</span>
              </div>
              <button type="submit" disabled={saving} className={`w-full mt-3 ${btnPrimaryCls} py-2.5`}>
                {saving ? 'Posting Invoice...' : `Post ${channel} Invoice & Print`}
              </button>
            </div>
          </div>
        </form>
      )}

      {tab === 'register' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Invoice / Channel</th>
                  <th className={thCls}>Date (AD / BS)</th>
                  <th className={thCls}>Customer</th>
                  <th className={`${thCls} text-right`}>Taxable</th>
                  <th className={`${thCls} text-right`}>VAT</th>
                  <th className={`${thCls} text-right`}>Net Amount</th>
                  <th className={`${thCls} text-right`}>COGS</th>
                  <th className={`${thCls} text-right`}>Due</th>
                  <th className={thCls}>Status</th>
                  <th className={`${thCls} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {salesInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className={tdCls}>
                      <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">{inv.invoiceNumber}</div>
                      <div className="text-[11px] text-slate-500">{inv.channel} · {inv.paymentMethod}</div>
                    </td>
                    <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>
                      <div>{inv.invoiceDate}</div>
                      <div className="text-[11px] text-slate-500">{inv.bsDate}</div>
                    </td>
                    <td className={`${tdCls} font-medium text-slate-900 dark:text-slate-100`}>{inv.customerName}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{inv.taxableAmount.toFixed(2)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{inv.vatAmount.toFixed(2)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{formatCurrency(inv.netAmount, company.currency)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums text-slate-500`}>{inv.cogsTotal.toFixed(2)}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums ${inv.dueAmount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'}`}>
                      {inv.dueAmount.toFixed(2)}
                    </td>
                    <td className={tdCls}><StatusText status={inv.status} /></td>
                    <td className={`${tdCls} text-right`}>
                      <div className="inline-flex items-center gap-1">
                        <button onClick={() => onPrint(inv)} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Print Tax Invoice">
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            setReturnInv(inv);
                            setRetBatchId(inv.lines[0]?.batchId || '');
                            setRetQty(1);
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Sales Return / Credit Note"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'returns' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Return No</th>
                  <th className={thCls}>Original Invoice</th>
                  <th className={thCls}>Date</th>
                  <th className={thCls}>Customer</th>
                  <th className={thCls}>Product / Batch</th>
                  <th className={`${thCls} text-right`}>Qty</th>
                  <th className={`${thCls} text-right`}>Refund</th>
                  <th className={thCls}>Method</th>
                </tr>
              </thead>
              <tbody>
                {salesReturns.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={`${tdCls} text-center text-slate-400 py-8`}>No sales returns posted.</td>
                  </tr>
                ) : (
                  salesReturns.map((r) => (
                    <tr key={r.id}>
                      <td className={`${tdCls} font-mono text-xs`}>{r.returnNumber}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{r.invoiceNumber}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{r.returnDate}</td>
                      <td className={`${tdCls} text-xs`}>{r.customerName}</td>
                      <td className={`${tdCls} text-xs`}>{r.productName} · <span className="font-mono">{r.batchNumber}</span></td>
                      <td className={`${tdCls} text-right font-mono`}>{r.qty}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(r.netAmount, company.currency)}</td>
                      <td className={`${tdCls} text-xs`}>{r.refundMethod}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(returnInv)}
        onClose={() => setReturnInv(null)}
        title={`Sales Return · ${returnInv?.invoiceNumber || ''}`}
        subtitle="Restocks the batch, adjusts Output VAT, reverses COGS, and issues a Credit Note."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSalesReturn} className="space-y-4">
          <Field label="Batch Line to Return">
            <select value={retBatchId} onChange={(e) => setRetBatchId(e.target.value)} className={inputCls}>
              {returnInv?.lines.map((l) => (
                <option key={l.id} value={l.batchId}>{l.productName} ({l.batchNumber}) · Sold {l.qty}</option>
              ))}
            </select>
          </Field>
          <Field label="Return Quantity">
            <input type="number" required min={1} value={retQty} onChange={(e) => setRetQty(Number(e.target.value))} className={inputCls} />
          </Field>
          <Field label="Settlement Method">
            <select value={retRefund} onChange={(e) => setRetRefund(e.target.value as any)} className={inputCls}>
              <option value="Accounts Receivable">Adjust Customer Receivable</option>
              <option value="Cash">Cash Refund</option>
              <option value="Bank Transfer">Bank Transfer Refund</option>
            </select>
          </Field>
          <Field label="Return Reason">
            <input required value={retReason} onChange={(e) => setRetReason(e.target.value)} className={inputCls} placeholder="e.g. Wrong strength dispensed / unopened return" />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReturnInv(null)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Posting...' : 'Post Sales Return'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
