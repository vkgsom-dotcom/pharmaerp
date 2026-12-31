import React from 'react';
import { Printer, X } from 'lucide-react';
import type { Company, PurchaseInvoice, SalesInvoice } from '../shared/types';
import { formatCurrency } from '../shared/nepaliDate';

export function InvoicePrintModal({
  company,
  salesInvoice,
  purchaseInvoice,
  onClose,
}: {
  company: Company;
  salesInvoice?: SalesInvoice | null;
  purchaseInvoice?: PurchaseInvoice | null;
  onClose: () => void;
}) {
  if (!salesInvoice && !purchaseInvoice) return null;
  const isSales = Boolean(salesInvoice);
  const inv = salesInvoice || purchaseInvoice!;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]">
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
        <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
            {isSales ? 'Tax Invoice Preview' : 'Purchase Bill Preview'} · {inv.invoiceNumber}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              aria-label="Close invoice preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6 sm:p-8 bg-white text-slate-900 print-surface">
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between gap-4 pb-5 border-b border-slate-300">
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">{company.legalName}</h2>
              <p className="text-xs text-slate-600 mt-1">{company.address}, {company.city}, {company.country}</p>
              <p className="text-xs text-slate-600 mt-0.5 font-mono">
                PAN/VAT: {company.panVatNumber} · DDA Lic: {company.ddaLicenseNo || 'N/A'}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">{company.phone} · {company.email}</p>
            </div>
            <div className="sm:text-right">
              <div className="text-sm font-semibold tracking-tight text-slate-900">
                {isSales ? 'TAX INVOICE' : 'PURCHASE INVOICE (GRN)'}
              </div>
              <div className="font-mono text-sm font-semibold text-teal-800 mt-1">{inv.invoiceNumber}</div>
              <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">Date (AD): {inv.invoiceDate}</div>
              <div className="text-xs text-slate-600 font-mono tabular-nums">Date (BS): {inv.bsDate}</div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">FY: {company.fiscalYearLabel}</div>
            </div>
          </div>

          {/* Party Info */}
          <div className="grid sm:grid-cols-2 gap-4 py-4 border-b border-slate-200 text-xs">
            <div>
              <div className="text-slate-500 mb-1">{isSales ? 'Billed To (Customer)' : 'Supplied By (Vendor)'}</div>
              <div className="font-semibold text-slate-900 text-sm">
                {salesInvoice ? salesInvoice.customerName : purchaseInvoice!.supplierName}
              </div>
              <div className="text-slate-600 mt-0.5">
                {salesInvoice ? `${salesInvoice.customerType} · ${salesInvoice.channel}` : `Supplier Bill: ${purchaseInvoice!.supplierInvoiceNo}`}
              </div>
            </div>
            <div className="sm:text-right">
              <div className="text-slate-500 mb-1">Warehouse &amp; Settlement</div>
              <div className="text-slate-800 font-medium">{inv.warehouseName}</div>
              <div className="text-slate-600 mt-0.5">
                Payment: {inv.paymentMethod} · Due: {inv.dueDate}
              </div>
            </div>
          </div>

          {/* Line Items Table */}
          <table className="w-full mt-4 text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-300 text-slate-600">
                <th className="py-2 text-left font-medium">#</th>
                <th className="py-2 text-left font-medium">Product</th>
                <th className="py-2 text-left font-medium">Batch / Expiry</th>
                <th className="py-2 text-right font-medium">Qty (Free)</th>
                <th className="py-2 text-right font-medium">Rate</th>
                <th className="py-2 text-right font-medium">Disc</th>
                <th className="py-2 text-right font-medium">VAT</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {salesInvoice &&
                salesInvoice.lines.map((l, idx) => (
                  <tr key={l.id} className="border-b border-slate-200">
                    <td className="py-2 font-mono text-slate-500">{idx + 1}</td>
                    <td className="py-2 font-medium text-slate-900">{l.productName}</td>
                    <td className="py-2 font-mono text-slate-600">
                      {l.batchNumber} · {l.expiryDate}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {l.qty} {l.unitName}{l.freeQty > 0 ? ` (+${l.freeQty})` : ''}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">{l.unitPrice.toFixed(2)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{l.discountPct}%</td>
                    <td className="py-2 text-right font-mono tabular-nums">{l.vatRate}%</td>
                    <td className="py-2 text-right font-mono tabular-nums font-medium">{l.netAmount.toFixed(2)}</td>
                  </tr>
                ))}
              {purchaseInvoice &&
                purchaseInvoice.lines.map((l, idx) => (
                  <tr key={l.id} className="border-b border-slate-200">
                    <td className="py-2 font-mono text-slate-500">{idx + 1}</td>
                    <td className="py-2 font-medium text-slate-900">{l.productName}</td>
                    <td className="py-2 font-mono text-slate-600">
                      {l.batchNumber} · {l.expiryDate}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {l.qty}{l.freeQty > 0 ? ` (+${l.freeQty})` : ''}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">{l.purchaseRate.toFixed(2)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{l.discountPct}%</td>
                    <td className="py-2 text-right font-mono tabular-nums">{l.vatRate}%</td>
                    <td className="py-2 text-right font-mono tabular-nums font-medium">{l.netAmount.toFixed(2)}</td>
                  </tr>
                ))}
            </tbody>
          </table>

          {/* Totals */}
          <div className="mt-5 flex justify-end">
            <div className="w-full max-w-xs space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatCurrency(inv.subtotal, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span className="font-mono tabular-nums">-{formatCurrency(inv.discountTotal, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Taxable Amount</span>
                <span className="font-mono tabular-nums">{formatCurrency(inv.taxableAmount, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>VAT ({company.vatRate}%)</span>
                <span className="font-mono tabular-nums">{formatCurrency(inv.vatAmount, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Round Off</span>
                <span className="font-mono tabular-nums">{inv.roundOff.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-slate-900 pt-2 border-t border-slate-300">
                <span>Net Payable</span>
                <span className="font-mono tabular-nums">{formatCurrency(inv.netAmount, company.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-600 pt-1">
                <span>Paid</span>
                <span className="font-mono tabular-nums">{formatCurrency(inv.paidAmount, company.currency)}</span>
              </div>
              <div className="flex justify-between font-medium text-slate-900">
                <span>Balance Due</span>
                <span className="font-mono tabular-nums">{formatCurrency(inv.dueAmount, company.currency)}</span>
              </div>
            </div>
          </div>

          {inv.notes && (
            <div className="mt-5 pt-3 border-t border-slate-200 text-xs text-slate-600">
              <span className="font-medium text-slate-700">Remarks:</span> {inv.notes}
            </div>
          )}

          <div className="mt-10 grid grid-cols-2 gap-8 text-xs text-slate-500 pt-4">
            <div className="border-t border-slate-300 pt-2">Prepared By ({inv.createdBy})</div>
            <div className="border-t border-slate-300 pt-2 text-right">Authorized Signatory · {company.name}</div>
          </div>
          <p className="mt-6 text-[10px] text-slate-400 text-center">
            Computer-generated pharmaceutical invoice designed for configurable Nepal IRD &amp; DDA record-keeping. Verify applicable tax rules against current regulations.
          </p>
        </div>
      </div>
    </div>
  );
}
