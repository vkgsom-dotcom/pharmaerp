import React, { useState } from 'react';
import { Plus, Trash2, Printer, RotateCcw, Download } from 'lucide-react';
import type {
  Company,
  PaymentMethod,
  Product,
  PurchaseInvoice,
  PurchaseReturn,
  Supplier,
  Warehouse,
} from '../../shared/types';
import { formatCurrency, todayIso } from '../../shared/nepaliDate';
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

interface LineDraft {
  productId: string;
  batchNumber: string;
  mfgDate: string;
  expiryDate: string;
  qty: number;
  freeQty: number;
  purchaseRate: number;
  mrp: number;
  sellingPrice: number;
  discountPct: number;
  schemeDiscount: number;
}

interface Props {
  company: Company;
  suppliers: Supplier[];
  warehouses: Warehouse[];
  products: Product[];
  purchaseInvoices: PurchaseInvoice[];
  purchaseReturns: PurchaseReturn[];
  onRefresh: () => Promise<void>;
  onPrint: (inv: PurchaseInvoice) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function PurchasesView({
  company,
  suppliers,
  warehouses,
  products,
  purchaseInvoices,
  purchaseReturns,
  onRefresh,
  onPrint,
  onToast,
}: Props) {
  const [tab, setTab] = useState('invoices');
  const [showNew, setShowNew] = useState(false);
  const [returnTarget, setReturnTarget] = useState<PurchaseInvoice | null>(null);
  const [saving, setSaving] = useState(false);

  const defaultExpiry = () => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 2);
    return d.toISOString().slice(0, 10);
  };

  // New Purchase Invoice form state
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id || '');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [invoiceDate, setInvoiceDate] = useState(todayIso());
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Credit');
  const [paidAmount, setPaidAmount] = useState(0);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>(() => [
    {
      productId: products[0]?.id || '',
      batchNumber: '',
      mfgDate: todayIso(),
      expiryDate: defaultExpiry(),
      qty: 50,
      freeQty: 0,
      purchaseRate: products[0]?.purchasePrice || 0,
      mrp: products[0]?.mrp || 0,
      sellingPrice: products[0]?.wholesalePrice || 0,
      discountPct: 0,
      schemeDiscount: 0,
    },
  ]);

  // Return form
  const [retBatchNo, setRetBatchNo] = useState('');
  const [retQty, setRetQty] = useState(1);
  const [retReason, setRetReason] = useState('');

  const addLine = () => {
    const p = products[0];
    setLines((prev) => [
      ...prev,
      {
        productId: p?.id || '',
        batchNumber: '',
        mfgDate: todayIso(),
        expiryDate: defaultExpiry(),
        qty: 10,
        freeQty: 0,
        purchaseRate: p?.purchasePrice || 0,
        mrp: p?.mrp || 0,
        sellingPrice: p?.wholesalePrice || 0,
        discountPct: 0,
        schemeDiscount: 0,
      },
    ]);
  };

  const updateLine = (idx: number, patch: Partial<LineDraft>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.productId) {
          const p = products.find((x) => x.id === patch.productId);
          if (p) {
            next.purchaseRate = p.purchasePrice;
            next.mrp = p.mrp;
            next.sellingPrice = p.wholesalePrice;
          }
        }
        return next;
      })
    );
  };

  const summary = lines.reduce(
    (acc, l) => {
      const p = products.find((x) => x.id === l.productId);
      const gross = l.qty * l.purchaseRate;
      const disc = gross * (l.discountPct / 100) + (l.schemeDiscount || 0);
      const taxable = Math.max(0, gross - disc);
      const vat = taxable * ((p?.vatRate || 0) / 100);
      acc.taxable += taxable;
      acc.vat += vat;
      acc.total += taxable + vat;
      return acc;
    },
    { taxable: 0, vat: 0, total: 0 }
  );

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await apiRequest<PurchaseInvoice>('/api/purchases/invoices', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: supplierId || suppliers[0]?.id,
          warehouseId: warehouseId || warehouses[0]?.id,
          invoiceDate,
          supplierInvoiceNo: supplierInvoiceNo || `BILL-${Date.now().toString().slice(-5)}`,
          paymentMethod,
          paidAmount: paymentMethod === 'Credit' ? 0 : Number(paidAmount),
          notes,
          lines,
        }),
      });
      onToast('success', `Posted ${created.invoiceNumber}. Stock batches, AP ledger, Input VAT & GL updated.`);
      setShowNew(false);
      setSupplierInvoiceNo('');
      setNotes('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to post purchase invoice.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget) return;
    setSaving(true);
    try {
      await apiRequest('/api/purchases/returns', {
        method: 'POST',
        body: JSON.stringify({
          purchaseInvoiceId: returnTarget.id,
          batchNumber: retBatchNo,
          qty: Number(retQty),
          returnDate: todayIso(),
          reason: retReason,
        }),
      });
      onToast('success', 'Purchase return posted and Debit Note generated.');
      setReturnTarget(null);
      setRetReason('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Purchase return failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase & Procurement"
        subtitle="Batch-wise GRN intake · Auto-updates Inventory, Supplier AP, Input VAT & General Ledger"
        actions={
          <>
            <button
              onClick={() =>
                downloadCsv(
                  `pharmaflow_purchases_${company.code}.csv`,
                  ['Invoice No', 'Supplier Bill', 'Date', 'BS Date', 'Supplier', 'Taxable', 'VAT', 'Net', 'Paid', 'Due'],
                  purchaseInvoices.map((i) => [
                    i.invoiceNumber, i.supplierInvoiceNo, i.invoiceDate, i.bsDate, i.supplierName,
                    i.taxableAmount, i.vatAmount, i.netAmount, i.paidAmount, i.dueAmount,
                  ])
                )
              }
              className={btnSecondaryCls}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={() => {
                setSupplierId(suppliers[0]?.id || '');
                setWarehouseId(warehouses[0]?.id || '');
                setShowNew(true);
              }}
              className={btnPrimaryCls}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Purchase Invoice</span>
            </button>
          </>
        }
      />

      <TabBar
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'invoices', label: `Purchase Register (${purchaseInvoices.length})` },
          { id: 'returns', label: `Purchase Returns (${purchaseReturns.length})` },
        ]}
      />

      {tab === 'invoices' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Invoice / Bill</th>
                  <th className={thCls}>Date (AD / BS)</th>
                  <th className={thCls}>Supplier</th>
                  <th className={thCls}>Warehouse</th>
                  <th className={`${thCls} text-right`}>Taxable</th>
                  <th className={`${thCls} text-right`}>VAT</th>
                  <th className={`${thCls} text-right`}>Net Amount</th>
                  <th className={`${thCls} text-right`}>Due</th>
                  <th className={thCls}>Status</th>
                  <th className={`${thCls} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {purchaseInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={10} className={`${tdCls} text-center text-slate-400 py-8`}>
                      No purchase invoices posted yet.
                    </td>
                  </tr>
                ) : (
                  purchaseInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className={tdCls}>
                        <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">{inv.invoiceNumber}</div>
                        <div className="text-[11px] text-slate-500 font-mono">Bill: {inv.supplierInvoiceNo}</div>
                      </td>
                      <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>
                        <div>{inv.invoiceDate}</div>
                        <div className="text-[11px] text-slate-500">{inv.bsDate}</div>
                      </td>
                      <td className={`${tdCls} text-sm font-medium text-slate-900 dark:text-slate-100`}>{inv.supplierName}</td>
                      <td className={`${tdCls} text-xs`}>{inv.warehouseName}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{inv.taxableAmount.toFixed(2)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{inv.vatAmount.toFixed(2)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{formatCurrency(inv.netAmount, company.currency)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums ${inv.dueAmount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'}`}>
                        {inv.dueAmount.toFixed(2)}
                      </td>
                      <td className={tdCls}><StatusText status={inv.status} /></td>
                      <td className={`${tdCls} text-right`}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => onPrint(inv)}
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Print GRN / Purchase Bill"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setReturnTarget(inv);
                              setRetBatchNo(inv.lines[0]?.batchNumber || '');
                              setRetQty(1);
                            }}
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Return to supplier"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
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
                  <th className={thCls}>Against Bill</th>
                  <th className={thCls}>Date</th>
                  <th className={thCls}>Supplier</th>
                  <th className={thCls}>Product / Batch</th>
                  <th className={`${thCls} text-right`}>Qty</th>
                  <th className={`${thCls} text-right`}>Net Debit</th>
                  <th className={thCls}>Reason</th>
                </tr>
              </thead>
              <tbody>
                {purchaseReturns.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={`${tdCls} text-center text-slate-400 py-8`}>
                      No purchase returns recorded.
                    </td>
                  </tr>
                ) : (
                  purchaseReturns.map((r) => (
                    <tr key={r.id}>
                      <td className={`${tdCls} font-mono text-xs`}>{r.returnNumber}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{r.invoiceNumber}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{r.returnDate}</td>
                      <td className={`${tdCls} text-xs`}>{r.supplierName}</td>
                      <td className={`${tdCls} text-xs`}>{r.productName} · <span className="font-mono">{r.batchNumber}</span></td>
                      <td className={`${tdCls} text-right font-mono`}>{r.qty}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{formatCurrency(r.netAmount, company.currency)}</td>
                      <td className={`${tdCls} text-xs text-slate-500`}>{r.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Purchase Invoice Modal */}
      <Modal
        open={showNew}
        onClose={() => setShowNew(false)}
        title="Post Batch-Wise Purchase Invoice"
        subtitle="Automatically creates batches, updates Stock Ledger, posts Dr Inventory / Dr Input VAT / Cr Accounts Payable."
        maxWidth="max-w-5xl"
      >
        <form onSubmit={handleSubmitPurchase} className="space-y-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="Supplier">
              <select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputCls}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Receiving Warehouse">
              <select required value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={inputCls}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
            <Field label="Supplier Bill No">
              <input required value={supplierInvoiceNo} onChange={(e) => setSupplierInvoiceNo(e.target.value)} className={inputCls} placeholder="e.g. DJPL-9012" />
            </Field>
            <Field label="Invoice Date">
              <input type="date" required value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className={inputCls} />
            </Field>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="p-2 text-left">Product</th>
                  <th className="p-2 text-left">Batch No</th>
                  <th className="p-2 text-left">Expiry</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Free</th>
                  <th className="p-2 text-right">Rate</th>
                  <th className="p-2 text-right">Disc%</th>
                  <th className="p-2 text-right">MRP</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => (
                  <tr key={idx} className="border-b border-slate-100 dark:border-slate-800/70">
                    <td className="p-1.5 min-w-[180px]">
                      <select
                        value={l.productId}
                        onChange={(e) => updateLine(idx, { productId: e.target.value })}
                        className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>{p.name} ({p.vatRate}% VAT)</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1.5 w-28">
                      <input
                        required
                        value={l.batchNumber}
                        onChange={(e) => updateLine(idx, { batchNumber: e.target.value })}
                        placeholder="BCH-01"
                        className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono text-xs"
                      />
                    </td>
                    <td className="p-1.5 w-32">
                      <input
                        type="date"
                        required
                        value={l.expiryDate}
                        onChange={(e) => updateLine(idx, { expiryDate: e.target.value })}
                        className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
                      />
                    </td>
                    <td className="p-1.5 w-20">
                      <input type="number" min={1} value={l.qty} onChange={(e) => updateLine(idx, { qty: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                    </td>
                    <td className="p-1.5 w-16">
                      <input type="number" min={0} value={l.freeQty} onChange={(e) => updateLine(idx, { freeQty: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                    </td>
                    <td className="p-1.5 w-24">
                      <input type="number" step="0.01" min={0.01} value={l.purchaseRate} onChange={(e) => updateLine(idx, { purchaseRate: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                    </td>
                    <td className="p-1.5 w-16">
                      <input type="number" min={0} max={100} value={l.discountPct} onChange={(e) => updateLine(idx, { discountPct: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                    </td>
                    <td className="p-1.5 w-24">
                      <input type="number" step="0.01" min={0} value={l.mrp} onChange={(e) => updateLine(idx, { mrp: Number(e.target.value) })} className="w-full text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono" />
                    </td>
                    <td className="p-1.5 text-center">
                      {lines.length > 1 && (
                        <button type="button" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-red-600 p-1">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="p-2 bg-slate-50/60 dark:bg-slate-950/30">
              <button type="button" onClick={addLine} className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline px-2 py-1">
                <Plus className="w-3.5 h-3.5" /> Add Another Product Batch
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Payment Mode">
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)} className={inputCls}>
                  <option value="Credit">Credit (Pay Later)</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </Field>
              <Field label="Paid Now">
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  disabled={paymentMethod === 'Credit'}
                  value={paymentMethod === 'Credit' ? 0 : paidAmount}
                  onChange={(e) => setPaidAmount(Number(e.target.value))}
                  className={inputCls}
                />
              </Field>
              <div className="col-span-2">
                <Field label="Remarks">
                  <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} placeholder="Optional GRN notes" />
                </Field>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Taxable Total</span>
                <span className="font-mono tabular-nums">{formatCurrency(summary.taxable, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Input VAT (13%)</span>
                <span className="font-mono tabular-nums">{formatCurrency(summary.vat, company.currency)}</span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-slate-900 dark:text-slate-100 pt-2 border-t border-slate-200 dark:border-slate-800">
                <span>Estimated Net Total</span>
                <span className="font-mono tabular-nums">{formatCurrency(Math.round(summary.total), company.currency)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setShowNew(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Posting Invoice...' : 'Post Purchase Invoice'}</button>
          </div>
        </form>
      </Modal>

      {/* Purchase Return Modal */}
      <Modal
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        title={`Purchase Return · ${returnTarget?.invoiceNumber || ''}`}
        subtitle="Deducts batch stock, generates a Debit Note, and posts reversal journal entries."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSubmitReturn} className="space-y-4">
          <Field label="Batch to Return">
            <select value={retBatchNo} onChange={(e) => setRetBatchNo(e.target.value)} className={inputCls}>
              {returnTarget?.lines.map((l) => (
                <option key={l.id} value={l.batchNumber}>{l.productName} ({l.batchNumber})</option>
              ))}
            </select>
          </Field>
          <Field label="Return Quantity">
            <input type="number" required min={1} value={retQty} onChange={(e) => setRetQty(Number(e.target.value))} className={inputCls} />
          </Field>
          <Field label="Reason">
            <input required value={retReason} onChange={(e) => setRetReason(e.target.value)} className={inputCls} placeholder="e.g. Damaged cartons / short expiry" />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReturnTarget(null)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Posting...' : 'Post Purchase Return'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
