import React, { useMemo, useState } from 'react';
import { Plus, Download, ArrowLeftRight, SlidersHorizontal, Search } from 'lucide-react';
import type { Batch, Company, DosageForm, Product, StockLedgerEntry, Warehouse } from '../../shared/types';
import { daysUntil, formatCurrency } from '../../shared/nepaliDate';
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

interface Props {
  company: Company;
  products: Product[];
  batches: Batch[];
  warehouses: Warehouse[];
  stockLedger: StockLedgerEntry[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
  defaultTab?: 'batches' | 'products' | 'ledger';
}

const DOSAGE_FORMS: DosageForm[] = [
  'Tablet', 'Capsule', 'Syrup', 'Injection', 'Drops', 'Cream', 'Ointment', 'Medical Device', 'Surgical Product', 'General Healthcare',
];

export function ProductsInventoryView({
  company,
  products,
  batches,
  warehouses,
  stockLedger,
  onRefresh,
  onToast,
  defaultTab = 'batches',
}: Props) {
  const [tab, setTab] = useState<string>(defaultTab);
  const [search, setSearch] = useState('');
  const [expiryWindow, setExpiryWindow] = useState<string>('all');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('all');

  // Modals
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [adjustBatch, setAdjustBatch] = useState<Batch | null>(null);
  const [transferBatch, setTransferBatch] = useState<Batch | null>(null);

  // Add Product form
  const [pName, setPName] = useState('');
  const [pGeneric, setPGeneric] = useState('');
  const [pMfg, setPMfg] = useState('');
  const [pCat, setPCat] = useState('Antibiotics');
  const [pDosage, setPDosage] = useState<DosageForm>('Tablet');
  const [pStrength, setPStrength] = useState('');
  const [pPackSize, setPPackSize] = useState('10×10 Tabs');
  const [pBaseUnit, setPBaseUnit] = useState('Strip');
  const [pBoxFactor, setPBoxFactor] = useState(10);
  const [pCartonFactor, setPCartonFactor] = useState(100);
  const [pPurchase, setPPurchase] = useState(50);
  const [pWholesale, setPWholesale] = useState(60);
  const [pRetail, setPRetail] = useState(72);
  const [pMrp, setPMrp] = useState(75);
  const [pVat, setPVat] = useState(0);
  const [pReorder, setPReorder] = useState(50);
  const [pHsn, setPHsn] = useState('30049099');
  const [saving, setSaving] = useState(false);

  // Adjust form
  const [adjType, setAdjType] = useState<'Stock Adjustment' | 'Damage Stock' | 'Expired Stock'>('Expired Stock');
  const [adjQty, setAdjQty] = useState(1);
  const [adjReason, setAdjReason] = useState('');

  // Transfer form
  const [trfTargetWh, setTrfTargetWh] = useState('');
  const [trfQty, setTrfQty] = useState(1);

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...batches]
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)) // FEFO sort
      .filter((b) => {
        if (warehouseFilter !== 'all' && b.warehouseId !== warehouseFilter) return false;
        const rem = daysUntil(b.expiryDate);
        if (expiryWindow === 'expired' && !(rem < 0 && b.availableQty > 0)) return false;
        if (expiryWindow === '30' && !(rem >= 0 && rem <= 30 && b.availableQty > 0)) return false;
        if (expiryWindow === '60' && !(rem >= 0 && rem <= 60 && b.availableQty > 0)) return false;
        if (expiryWindow === '90' && !(rem >= 0 && rem <= 90 && b.availableQty > 0)) return false;
        if (expiryWindow === '180' && !(rem >= 0 && rem <= 180 && b.availableQty > 0)) return false;
        if (q) {
          return (
            b.productName.toLowerCase().includes(q) ||
            b.batchNumber.toLowerCase().includes(q) ||
            b.productCode.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [batches, search, expiryWindow, warehouseFilter]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) =>
      !q || p.name.toLowerCase().includes(q) || p.genericName.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
    );
  }, [products, search]);

  const filteredLedger = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockLedger.filter((s) =>
      !q || s.productName.toLowerCase().includes(q) || s.batchNumber.toLowerCase().includes(q) || s.referenceNo.toLowerCase().includes(q)
    );
  }, [stockLedger, search]);

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/products', {
        method: 'POST',
        body: JSON.stringify({
          name: pName,
          genericName: pGeneric,
          manufacturerName: pMfg || 'General Pharma',
          categoryName: pCat,
          dosageForm: pDosage,
          strength: pStrength,
          packSize: pPackSize,
          baseUnit: pBaseUnit,
          hsnCode: pHsn,
          purchasePrice: Number(pPurchase),
          wholesalePrice: Number(pWholesale),
          retailPrice: Number(pRetail),
          mrp: Number(pMrp),
          vatRate: Number(pVat),
          reorderLevel: Number(pReorder),
          unitConversions: [
            { unitName: pBaseUnit, factorToBase: 1 },
            ...(pBoxFactor > 1 ? [{ unitName: 'Box', factorToBase: Number(pBoxFactor) }] : []),
            ...(pCartonFactor > 1 ? [{ unitName: 'Carton', factorToBase: Number(pCartonFactor) }] : []),
          ],
        }),
      });
      onToast('success', `Added ${pName} to product master.`);
      setShowAddProduct(false);
      setPName('');
      setPGeneric('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create product.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustBatch) return;
    setSaving(true);
    try {
      await apiRequest('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          batchId: adjustBatch.id,
          adjustmentType: adjType,
          qtyDelta: Number(adjQty),
          reason: adjReason,
        }),
      });
      onToast('success', `${adjType} posted for batch ${adjustBatch.batchNumber}.`);
      setAdjustBatch(null);
      setAdjReason('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Stock adjustment failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferBatch) return;
    setSaving(true);
    try {
      await apiRequest('/api/inventory/transfer', {
        method: 'POST',
        body: JSON.stringify({
          batchId: transferBatch.id,
          targetWarehouseId: trfTargetWh,
          qty: Number(trfQty),
        }),
      });
      onToast('success', `Transferred ${trfQty} units of ${transferBatch.batchNumber}.`);
      setTransferBatch(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    if (tab === 'batches') {
      downloadCsv(
        `pharmaflow_batches_${company.code}.csv`,
        ['Product Code', 'Product Name', 'Batch', 'Warehouse', 'Mfg Date', 'Expiry Date', 'Available Qty', 'Cost Rate', 'Valuation', 'MRP', 'Status'],
        filteredBatches.map((b) => [
          b.productCode, b.productName, b.batchNumber, b.warehouseName, b.mfgDate, b.expiryDate,
          b.availableQty, b.purchaseRate, (b.availableQty * b.purchaseRate).toFixed(2), b.mrp, b.status,
        ])
      );
    } else if (tab === 'products') {
      downloadCsv(
        `pharmaflow_products_${company.code}.csv`,
        ['Code', 'Name', 'Generic', 'Dosage Form', 'Strength', 'Base Unit', 'Purchase Price', 'Wholesale', 'MRP', 'VAT %'],
        filteredProducts.map((p) => [p.code, p.name, p.genericName, p.dosageForm, p.strength, p.baseUnit, p.purchasePrice, p.wholesalePrice, p.mrp, p.vatRate])
      );
    } else {
      downloadCsv(
        `pharmaflow_stock_ledger_${company.code}.csv`,
        ['Date', 'Type', 'Reference', 'Product', 'Batch', 'Warehouse', 'In', 'Out', 'Balance', 'Unit Cost'],
        filteredLedger.map((s) => [s.txDate, s.txType, s.referenceNo, s.productName, s.batchNumber, s.warehouseName, s.qtyIn, s.qtyOut, s.balanceQty, s.unitCost])
      );
    }
  };

  const totalValuation = filteredBatches.reduce((sum, b) => sum + b.availableQty * b.purchaseRate, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Products & Batch Inventory"
        subtitle={`FEFO batch tracking · Stock valuation ${formatCurrency(totalValuation, company.currency)} · Alert window ${company.nearExpiryAlertDays} days`}
        actions={
          <>
            <button onClick={handleExport} className={btnSecondaryCls}>
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button onClick={() => setShowAddProduct(true)} className={btnPrimaryCls}>
              <Plus className="w-3.5 h-3.5" />
              <span>Add Product</span>
            </button>
          </>
        }
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <TabBar
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'batches', label: `Batch Inventory (${batches.length})` },
            { id: 'products', label: `Product Master (${products.length})` },
            { id: 'ledger', label: `Stock Ledger (${stockLedger.length})` },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search medicine, batch, ref..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-56"
            />
          </div>
          {tab === 'batches' && (
            <>
              <select
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Warehouses</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
              <select
                value={expiryWindow}
                onChange={(e) => setExpiryWindow(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Expiry Dates</option>
                <option value="expired">Expired Only</option>
                <option value="30">Expiring ≤ 30 Days</option>
                <option value="60">Expiring ≤ 60 Days</option>
                <option value="90">Expiring ≤ 90 Days</option>
                <option value="180">Expiring ≤ 180 Days</option>
              </select>
            </>
          )}
        </div>
      </div>

      {tab === 'batches' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Product</th>
                  <th className={thCls}>Batch No</th>
                  <th className={thCls}>Warehouse</th>
                  <th className={thCls}>Expiry (FEFO)</th>
                  <th className={`${thCls} text-right`}>Available</th>
                  <th className={`${thCls} text-right`}>Cost</th>
                  <th className={`${thCls} text-right`}>Valuation</th>
                  <th className={`${thCls} text-right`}>MRP</th>
                  <th className={thCls}>Status</th>
                  <th className={`${thCls} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBatches.length === 0 ? (
                  <tr>
                    <td colSpan={10} className={`${tdCls} text-center text-slate-400 py-8`}>
                      No batches match the active filters.
                    </td>
                  </tr>
                ) : (
                  filteredBatches.map((b) => {
                    const rem = daysUntil(b.expiryDate);
                    return (
                      <tr key={b.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className={tdCls}>
                          <div className="font-medium text-slate-900 dark:text-slate-100">{b.productName}</div>
                          <div className="text-[11px] font-mono text-slate-500">{b.productCode} · {b.supplierName}</div>
                        </td>
                        <td className={`${tdCls} font-mono text-xs`}>{b.batchNumber}</td>
                        <td className={`${tdCls} text-xs`}>{b.warehouseName}</td>
                        <td className={`${tdCls} font-mono text-xs tabular-nums`}>
                          {b.expiryDate}
                          <div className="text-[11px] text-slate-500">{rem < 0 ? `Expired ${Math.abs(rem)}d` : `${rem}d remaining`}</div>
                        </td>
                        <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{b.availableQty}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{b.purchaseRate.toFixed(2)}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{(b.availableQty * b.purchaseRate).toFixed(2)}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{b.mrp.toFixed(2)}</td>
                        <td className={tdCls}><StatusText status={b.status} /></td>
                        <td className={`${tdCls} text-right`}>
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => {
                                setAdjustBatch(b);
                                setAdjType(rem < 0 ? 'Expired Stock' : 'Stock Adjustment');
                                setAdjQty(rem < 0 ? b.availableQty : 1);
                              }}
                              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                              title="Adjust / Write-off stock"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                            </button>
                            {warehouses.length > 1 && b.availableQty > 0 && (
                              <button
                                onClick={() => {
                                  setTransferBatch(b);
                                  const other = warehouses.find((w) => w.id !== b.warehouseId);
                                  setTrfTargetWh(other?.id || '');
                                  setTrfQty(Math.min(10, b.availableQty));
                                }}
                                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                                title="Transfer to warehouse"
                              >
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'products' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Code / Product</th>
                  <th className={thCls}>Generic / Form</th>
                  <th className={thCls}>Units &amp; Conversions</th>
                  <th className={`${thCls} text-right`}>Stock</th>
                  <th className={`${thCls} text-right`}>Cost</th>
                  <th className={`${thCls} text-right`}>Wholesale</th>
                  <th className={`${thCls} text-right`}>MRP</th>
                  <th className={thCls}>VAT</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((p) => {
                  const totalAvail = batches
                    .filter((b) => b.productId === p.id && daysUntil(b.expiryDate) >= 0)
                    .reduce((s, b) => s + b.availableQty, 0);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className={tdCls}>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{p.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{p.code} · HSN {p.hsnCode}</div>
                      </td>
                      <td className={`${tdCls} text-xs`}>
                        <div>{p.genericName}</div>
                        <div className="text-[11px] text-slate-500">{p.dosageForm} · {p.strength} · {p.packSize}</div>
                      </td>
                      <td className={`${tdCls} text-xs font-mono text-slate-600 dark:text-slate-400`}>
                        {p.unitConversions.map((u) => `${u.unitName}=${u.factorToBase}`).join(' · ')}
                      </td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>
                        <span className={totalAvail <= p.reorderLevel ? 'text-amber-700 dark:text-amber-400 font-semibold' : ''}>
                          {totalAvail}
                        </span>
                        <div className="text-[10px] text-slate-400">Min {p.reorderLevel}</div>
                      </td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{p.purchasePrice.toFixed(2)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{p.wholesalePrice.toFixed(2)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{p.mrp.toFixed(2)}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{p.vatRate}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Date</th>
                  <th className={thCls}>Type</th>
                  <th className={thCls}>Ref</th>
                  <th className={thCls}>Product / Batch</th>
                  <th className={thCls}>Warehouse</th>
                  <th className={`${thCls} text-right`}>In</th>
                  <th className={`${thCls} text-right`}>Out</th>
                  <th className={`${thCls} text-right`}>Balance</th>
                  <th className={`${thCls} text-right`}>Value</th>
                </tr>
              </thead>
              <tbody>
                {filteredLedger.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>{s.txDate}</td>
                    <td className={`${tdCls} text-xs whitespace-nowrap`}>{s.txType}</td>
                    <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>{s.referenceNo}</td>
                    <td className={tdCls}>
                      <div className="font-medium text-xs text-slate-900 dark:text-slate-100">{s.productName}</div>
                      <div className="text-[11px] font-mono text-slate-500">{s.batchNumber}</div>
                    </td>
                    <td className={`${tdCls} text-xs`}>{s.warehouseName}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400`}>
                      {s.qtyIn > 0 ? `+${s.qtyIn}` : '-'}
                    </td>
                    <td className={`${tdCls} text-right font-mono tabular-nums text-red-700 dark:text-red-400`}>
                      {s.qtyOut > 0 ? `-${s.qtyOut}` : '-'}
                    </td>
                    <td className={`${tdCls} text-right font-mono tabular-nums font-medium`}>{s.balanceQty}</td>
                    <td className={`${tdCls} text-right font-mono tabular-nums`}>{s.totalValue.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Product Modal */}
      <Modal open={showAddProduct} onClose={() => setShowAddProduct(false)} title="Add Pharmaceutical Product" subtitle="Configure dosage form, pricing, Nepal VAT category, and unit conversion factors." maxWidth="max-w-3xl">
        <form onSubmit={handleAddProduct} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <Field label="Product / Brand Name">
              <input required value={pName} onChange={(e) => setPName(e.target.value)} className={inputCls} placeholder="e.g. Metformin 500mg ER" />
            </Field>
            <Field label="Generic Name">
              <input required value={pGeneric} onChange={(e) => setPGeneric(e.target.value)} className={inputCls} placeholder="e.g. Metformin Hydrochloride" />
            </Field>
            <Field label="Dosage Form">
              <select value={pDosage} onChange={(e) => setPDosage(e.target.value as DosageForm)} className={inputCls}>
                {DOSAGE_FORMS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </Field>
            <Field label="Manufacturer">
              <input value={pMfg} onChange={(e) => setPMfg(e.target.value)} className={inputCls} placeholder="e.g. Deurali-Janta" />
            </Field>
            <Field label="Category">
              <input value={pCat} onChange={(e) => setPCat(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Strength / Pack Size">
              <div className="grid grid-cols-2 gap-2">
                <input value={pStrength} onChange={(e) => setPStrength(e.target.value)} className={inputCls} placeholder="500mg" />
                <input value={pPackSize} onChange={(e) => setPPackSize(e.target.value)} className={inputCls} placeholder="10×10" />
              </div>
            </Field>
            <Field label="Base Unit / Box / Carton Factor">
              <div className="grid grid-cols-3 gap-2">
                <input value={pBaseUnit} onChange={(e) => setPBaseUnit(e.target.value)} className={inputCls} placeholder="Strip" />
                <input type="number" min={1} value={pBoxFactor} onChange={(e) => setPBoxFactor(Number(e.target.value))} className={inputCls} title="Units per Box" />
                <input type="number" min={1} value={pCartonFactor} onChange={(e) => setPCartonFactor(Number(e.target.value))} className={inputCls} title="Units per Carton" />
              </div>
            </Field>
            <Field label="HSN Code & VAT Rate">
              <div className="grid grid-cols-2 gap-2">
                <input value={pHsn} onChange={(e) => setPHsn(e.target.value)} className={inputCls} />
                <select value={pVat} onChange={(e) => setPVat(Number(e.target.value))} className={inputCls}>
                  <option value={0}>Exempt (0%)</option>
                  <option value={13}>Taxable (13%)</option>
                </select>
              </div>
            </Field>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Field label="Purchase Price"><input type="number" step="0.01" min={0} value={pPurchase} onChange={(e) => setPPurchase(Number(e.target.value))} className={inputCls} /></Field>
            <Field label="Wholesale"><input type="number" step="0.01" min={0} value={pWholesale} onChange={(e) => setPWholesale(Number(e.target.value))} className={inputCls} /></Field>
            <Field label="Retail Price"><input type="number" step="0.01" min={0} value={pRetail} onChange={(e) => setPRetail(Number(e.target.value))} className={inputCls} /></Field>
            <Field label="MRP"><input type="number" step="0.01" min={0} value={pMrp} onChange={(e) => setPMrp(Number(e.target.value))} className={inputCls} /></Field>
            <Field label="Reorder Level"><input type="number" min={0} value={pReorder} onChange={(e) => setPReorder(Number(e.target.value))} className={inputCls} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setShowAddProduct(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Saving...' : 'Save Product'}</button>
          </div>
        </form>
      </Modal>

      {/* Adjust / Write-Off Modal */}
      <Modal
        open={Boolean(adjustBatch)}
        onClose={() => setAdjustBatch(null)}
        title={`Adjust Batch · ${adjustBatch?.batchNumber || ''}`}
        subtitle="Expired or damaged write-offs automatically post an Inventory Loss journal entry."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          <Field label="Adjustment Type">
            <select value={adjType} onChange={(e) => setAdjType(e.target.value as any)} className={inputCls}>
              <option value="Expired Stock">Expired Stock Write-Off</option>
              <option value="Damage Stock">Damage Stock Write-Off</option>
              <option value="Stock Adjustment">Physical Count Adjustment (+/-)</option>
            </select>
          </Field>
          <Field label={`Quantity (Current: ${adjustBatch?.availableQty || 0})`}>
            <input type="number" required value={adjQty} onChange={(e) => setAdjQty(Number(e.target.value))} className={inputCls} />
          </Field>
          <Field label="Reason / Verification Note">
            <input required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className={inputCls} placeholder="e.g. Expired batch quarantine disposal" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdjustBatch(null)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Posting...' : 'Post Adjustment'}</button>
          </div>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal
        open={Boolean(transferBatch)}
        onClose={() => setTransferBatch(null)}
        title={`Transfer Batch · ${transferBatch?.batchNumber || ''}`}
        subtitle={`From ${transferBatch?.warehouseName || ''} (Available: ${transferBatch?.availableQty || 0})`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleTransferSubmit} className="space-y-4">
          <Field label="Destination Warehouse">
            <select required value={trfTargetWh} onChange={(e) => setTrfTargetWh(e.target.value)} className={inputCls}>
              <option value="">Select warehouse...</option>
              {warehouses
                .filter((w) => w.id !== transferBatch?.warehouseId)
                .map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Transfer Quantity">
            <input type="number" required min={1} max={transferBatch?.availableQty || 1} value={trfQty} onChange={(e) => setTrfQty(Number(e.target.value))} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTransferBatch(null)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Transferring...' : 'Transfer Stock'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
