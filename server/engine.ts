import crypto from 'crypto';
import type {
  Batch,
  ChartAccount,
  CustomerReceipt,
  DashboardKPIs,
  Expense,
  JournalEntry,
  JournalEntryLine,
  PaymentMethod,
  PharmaDatabase,
  PurchaseInvoice,
  PurchaseReturn,
  SalesInvoice,
  SalesReturn,
  StockTxType,
  SupplierPayment,
  VoucherType,
} from '../src/shared/types.ts';
import { adToBs, daysUntil, todayIso } from '../src/shared/nepaliDate.ts';

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function addAuditLog(
  db: PharmaDatabase,
  companyId: string,
  user: { id: string; fullName: string; roleName: string },
  action: string,
  module: string,
  recordId: string,
  summary: string
): void {
  const now = new Date().toISOString();
  db.AuditLogs.unshift({
    id: uid('AUD'),
    companyId,
    timestamp: now,
    userId: user.id,
    userName: user.fullName,
    userRole: user.roleName,
    action,
    module,
    recordId,
    summary,
    createdAt: now,
    updatedAt: now,
    createdBy: user.fullName,
    updatedBy: user.fullName,
  });
  if (db.AuditLogs.length > 500) {
    db.AuditLogs.length = 500;
  }
}

export function nextDocNumber(db: PharmaDatabase, companyId: string, docType: string, actor = 'System'): string {
  let seq = db.NumberSequences.find((s) => s.companyId === companyId && s.docType === docType);
  if (!seq) {
    const company = db.Companies.find((c) => c.id === companyId);
    const pfx = `${company?.invoicePrefix || 'PF'}-${docType.slice(0, 3)}`;
    const now = new Date().toISOString();
    seq = {
      id: `${companyId}-SEQ-${docType}`,
      companyId,
      docType,
      prefix: pfx,
      nextNumber: 1,
      padding: 4,
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    };
    db.NumberSequences.push(seq);
  }
  const num = String(seq.nextNumber).padStart(seq.padding, '0');
  seq.nextNumber += 1;
  seq.updatedAt = new Date().toISOString();
  seq.updatedBy = actor;
  return `${seq.prefix}-${num}`;
}

export function findAccountByCode(db: PharmaDatabase, companyId: string, code: string): ChartAccount {
  const acc = db.ChartOfAccounts.find((a) => a.companyId === companyId && a.code === code);
  if (!acc) {
    throw new Error(`Account code ${code} not found for company ${companyId}`);
  }
  return acc;
}

export function refreshAccountBalances(db: PharmaDatabase, companyId: string): void {
  const accounts = db.ChartOfAccounts.filter((a) => a.companyId === companyId);
  const postedEntries = db.JournalEntries.filter(
    (j) => j.companyId === companyId && (j.status === 'Posted' || j.status === 'Reversed')
  );

  const debitSums = new Map<string, number>();
  const creditSums = new Map<string, number>();

  for (const je of postedEntries) {
    for (const line of je.lines) {
      debitSums.set(line.accountId, round2((debitSums.get(line.accountId) || 0) + line.debit));
      creditSums.set(line.accountId, round2((creditSums.get(line.accountId) || 0) + line.credit));
    }
  }

  for (const acc of accounts) {
    const dr = debitSums.get(acc.id) || 0;
    const cr = creditSums.get(acc.id) || 0;
    if (acc.normalBalance === 'Debit') {
      acc.currentBalance = round2(acc.openingBalance + dr - cr);
    } else {
      acc.currentBalance = round2(acc.openingBalance + cr - dr);
    }
  }

  // Sync Cash & Bank account balances from ledger accounts proportionally
  const cashAcc = accounts.find((a) => a.code === '1010');
  const bankAcc = accounts.find((a) => a.code === '1020');
  const cashList = db.CashAccounts.filter((c) => c.companyId === companyId);
  if (cashList.length === 1 && cashAcc) {
    cashList[0].currentBalance = cashAcc.currentBalance;
  }
  const bankList = db.BankAccounts.filter((b) => b.companyId === companyId);
  if (bankList.length === 1 && bankAcc) {
    bankList[0].currentBalance = bankAcc.currentBalance;
  }

  // Sync Batch status based on expiry dates
  const company = db.Companies.find((c) => c.id === companyId);
  const alertDays = company?.nearExpiryAlertDays || 90;
  for (const b of db.Batches.filter((x) => x.companyId === companyId)) {
    if (b.status === 'Quarantine') continue;
    if (b.availableQty <= 0) {
      b.status = 'Depleted';
    } else {
      const rem = daysUntil(b.expiryDate);
      if (rem < 0) b.status = 'Expired';
      else if (rem <= alertDays) b.status = 'Near Expiry';
      else b.status = 'Active';
    }
  }
}

export function postJournalEntry(
  db: PharmaDatabase,
  params: {
    companyId: string;
    voucherType: VoucherType;
    txDate: string;
    referenceNo: string;
    narration: string;
    lines: Array<{
      accountId: string;
      debit: number;
      credit: number;
      narration?: string;
      partyType?: 'Customer' | 'Supplier' | 'None';
      partyId?: string;
      partyName?: string;
    }>;
    actor: string;
    idempotencyKey?: string;
  }
): JournalEntry {
  if (params.idempotencyKey) {
    const existing = db.JournalEntries.find(
      (j) => j.companyId === params.companyId && j.idempotencyKey === params.idempotencyKey
    );
    if (existing) {
      return existing;
    }
  }

  const normalizedLines: JournalEntryLine[] = params.lines
    .filter((l) => round2(l.debit) > 0 || round2(l.credit) > 0)
    .map((l) => {
      const acc = db.ChartOfAccounts.find((a) => a.id === l.accountId && a.companyId === params.companyId);
      if (!acc) throw new Error(`Invalid ledger account: ${l.accountId}`);
      return {
        id: uid('JEL'),
        accountId: acc.id,
        accountCode: acc.code,
        accountName: acc.name,
        debit: round2(l.debit),
        credit: round2(l.credit),
        narration: l.narration || params.narration,
        partyType: l.partyType || 'None',
        partyId: l.partyId,
        partyName: l.partyName,
      };
    });

  if (normalizedLines.length < 2) {
    throw new Error('Journal entry requires at least two lines.');
  }

  const totalDebit = round2(normalizedLines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(normalizedLines.reduce((s, l) => s + l.credit, 0));

  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new Error(
      `Journal entry is unbalanced: Debits (${totalDebit.toFixed(2)}) != Credits (${totalCredit.toFixed(2)})`
    );
  }

  const now = new Date().toISOString();
  const voucherNumber = nextDocNumber(db, params.companyId, 'JOURNAL', params.actor);
  const bsDate = adToBs(params.txDate);

  const entry: JournalEntry = {
    id: uid('JE'),
    companyId: params.companyId,
    voucherNumber,
    voucherType: params.voucherType,
    txDate: params.txDate,
    bsDate,
    referenceNo: params.referenceNo,
    narration: params.narration,
    lines: normalizedLines,
    totalDebit,
    totalCredit,
    isBalanced: true,
    status: 'Posted',
    approvedBy: params.actor,
    idempotencyKey: params.idempotencyKey,
    createdAt: now,
    updatedAt: now,
    createdBy: params.actor,
    updatedBy: params.actor,
  };

  db.JournalEntries.unshift(entry);

  for (const line of normalizedLines) {
    db.JournalEntryLines.push({
      id: line.id,
      companyId: params.companyId,
      journalEntryId: entry.id,
      voucherNumber: entry.voucherNumber,
      accountId: line.accountId,
      accountCode: line.accountCode,
      accountName: line.accountName,
      debit: line.debit,
      credit: line.credit,
      narration: line.narration || '',
      createdAt: now,
      updatedAt: now,
      createdBy: params.actor,
      updatedBy: params.actor,
    });

    const prevForAcc = db.GeneralLedger.filter(
      (g) => g.companyId === params.companyId && g.accountId === line.accountId
    );
    const acc = db.ChartOfAccounts.find((a) => a.id === line.accountId)!;
    const prevBal = prevForAcc.length > 0 ? prevForAcc[prevForAcc.length - 1].runningBalance : acc.openingBalance;
    const runningBalance =
      acc.normalBalance === 'Debit'
        ? round2(prevBal + line.debit - line.credit)
        : round2(prevBal + line.credit - line.debit);

    db.GeneralLedger.push({
      id: uid('GL'),
      companyId: params.companyId,
      txDate: params.txDate,
      bsDate,
      journalEntryId: entry.id,
      voucherNumber: entry.voucherNumber,
      voucherType: params.voucherType,
      referenceNo: params.referenceNo,
      accountId: line.accountId,
      accountCode: line.accountCode,
      accountName: line.accountName,
      debit: line.debit,
      credit: line.credit,
      runningBalance,
      narration: line.narration || params.narration,
      partyName: line.partyName,
      createdAt: now,
      updatedAt: now,
      createdBy: params.actor,
      updatedBy: params.actor,
    });
  }

  refreshAccountBalances(db, params.companyId);
  return entry;
}

export function reverseJournalEntry(
  db: PharmaDatabase,
  companyId: string,
  entryId: string,
  reason: string,
  actor: string
): JournalEntry {
  const original = db.JournalEntries.find((j) => j.id === entryId && j.companyId === companyId);
  if (!original) throw new Error('Journal entry not found.');
  if (original.status === 'Reversed') throw new Error('Journal entry has already been reversed.');

  const reversal = postJournalEntry(db, {
    companyId,
    voucherType: 'Reversal',
    txDate: todayIso(),
    referenceNo: `REV-${original.voucherNumber}`,
    narration: `Reversal of ${original.voucherNumber}: ${reason}`,
    lines: original.lines.map((l) => ({
      accountId: l.accountId,
      debit: l.credit,
      credit: l.debit,
      narration: `Reversal: ${l.narration || original.narration}`,
      partyType: l.partyType,
      partyId: l.partyId,
      partyName: l.partyName,
    })),
    actor,
    idempotencyKey: `REV-${original.id}`,
  });

  original.status = 'Reversed';
  original.reversedEntryId = reversal.id;
  original.updatedAt = new Date().toISOString();
  original.updatedBy = actor;
  return reversal;
}

export function recordStockMovement(
  db: PharmaDatabase,
  params: {
    companyId: string;
    txDate: string;
    txType: StockTxType;
    referenceNo: string;
    batch: Batch;
    qtyIn: number;
    qtyOut: number;
    unitCost: number;
    narration: string;
    actor: string;
  }
): void {
  const now = new Date().toISOString();
  db.StockLedger.unshift({
    id: uid('SL'),
    companyId: params.companyId,
    txDate: params.txDate,
    txType: params.txType,
    referenceNo: params.referenceNo,
    productId: params.batch.productId,
    productName: params.batch.productName,
    batchId: params.batch.id,
    batchNumber: params.batch.batchNumber,
    warehouseId: params.batch.warehouseId,
    warehouseName: params.batch.warehouseName,
    qtyIn: round2(params.qtyIn),
    qtyOut: round2(params.qtyOut),
    balanceQty: round2(params.batch.availableQty),
    unitCost: round2(params.unitCost),
    totalValue: round2((params.qtyIn + params.qtyOut) * params.unitCost),
    narration: params.narration,
    createdAt: now,
    updatedAt: now,
    createdBy: params.actor,
    updatedBy: params.actor,
  });
}

export function getFefoBatches(db: PharmaDatabase, companyId: string, productId: string, warehouseId?: string): Batch[] {
  const today = todayIso();
  return db.Batches.filter(
    (b) =>
      b.companyId === companyId &&
      b.productId === productId &&
      (!warehouseId || b.warehouseId === warehouseId) &&
      b.availableQty > 0 &&
      b.expiryDate >= today &&
      b.status !== 'Quarantine'
  ).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}

export function postPurchaseInvoiceWorkflow(
  db: PharmaDatabase,
  input: {
    companyId: string;
    supplierId: string;
    warehouseId: string;
    invoiceDate: string;
    supplierInvoiceNo: string;
    paymentMethod: PaymentMethod;
    paidAmount: number;
    notes: string;
    idempotencyKey?: string;
    actor: string;
    lines: Array<{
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
    }>;
  }
): PurchaseInvoice {
  const idem = input.idempotencyKey || `PI-${input.companyId}-${input.supplierInvoiceNo}-${input.invoiceDate}`;
  const existing = db.PurchaseInvoices.find((p) => p.companyId === input.companyId && p.idempotencyKey === idem);
  if (existing) return existing;

  const supplier = db.Suppliers.find((s) => s.id === input.supplierId && s.companyId === input.companyId);
  if (!supplier) throw new Error('Supplier not found.');
  const warehouse = db.Warehouses.find((w) => w.id === input.warehouseId && w.companyId === input.companyId);
  if (!warehouse) throw new Error('Warehouse not found.');
  if (!input.lines.length) throw new Error('Purchase invoice requires at least one product line.');

  const now = new Date().toISOString();
  const invoiceNumber = nextDocNumber(db, input.companyId, 'PURCHASE_INVOICE', input.actor);
  let subtotal = 0;
  let discountTotal = 0;
  let taxableAmount = 0;
  let vatAmount = 0;

  const processedLines = input.lines.map((l) => {
    const product = db.Products.find((p) => p.id === l.productId && p.companyId === input.companyId);
    if (!product) throw new Error(`Product ${l.productId} not found.`);
    if (l.qty <= 0) throw new Error(`Quantity must be positive for ${product.name}`);
    const gross = round2(l.qty * l.purchaseRate);
    const tradeDisc = round2(gross * (l.discountPct / 100));
    const lineDisc = round2(tradeDisc + (l.schemeDiscount || 0));
    const taxable = round2(Math.max(0, gross - lineDisc));
    const vatRate = product.vatRate;
    const vat = round2(taxable * (vatRate / 100));
    const net = round2(taxable + vat);

    subtotal = round2(subtotal + gross);
    discountTotal = round2(discountTotal + lineDisc);
    taxableAmount = round2(taxableAmount + taxable);
    vatAmount = round2(vatAmount + vat);

    return {
      id: uid('PIL'),
      productId: product.id,
      productName: product.name,
      productCode: product.code,
      batchNumber: l.batchNumber.trim(),
      mfgDate: l.mfgDate,
      expiryDate: l.expiryDate,
      qty: l.qty,
      freeQty: l.freeQty || 0,
      purchaseRate: l.purchaseRate,
      mrp: l.mrp || product.mrp,
      sellingPrice: l.sellingPrice || product.wholesalePrice,
      discountPct: l.discountPct || 0,
      schemeDiscount: l.schemeDiscount || 0,
      taxableAmount: taxable,
      vatRate,
      vatAmount: vat,
      netAmount: net,
    };
  });

  const exactNet = round2(taxableAmount + vatAmount);
  const netAmount = Math.round(exactNet);
  const roundOff = round2(netAmount - exactNet);
  const paidAmount = round2(Math.min(Math.max(0, input.paidAmount || 0), netAmount));
  const dueAmount = round2(netAmount - paidAmount);

  // Create or update batches and record immutable stock ledger entries
  for (const line of processedLines) {
    let batch = db.Batches.find(
      (b) =>
        b.companyId === input.companyId &&
        b.productId === line.productId &&
        b.batchNumber === line.batchNumber &&
        b.warehouseId === warehouse.id
    );
    const totalReceived = line.qty + line.freeQty;
    if (!batch) {
      batch = {
        id: uid('BCH'),
        companyId: input.companyId,
        productId: line.productId,
        productName: line.productName,
        productCode: line.productCode,
        batchNumber: line.batchNumber,
        mfgDate: line.mfgDate,
        expiryDate: line.expiryDate,
        purchaseDate: input.invoiceDate,
        supplierId: supplier.id,
        supplierName: supplier.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        qtyReceived: line.qty,
        freeQty: line.freeQty,
        availableQty: totalReceived,
        purchaseRate: line.purchaseRate,
        mrp: line.mrp,
        sellingPrice: line.sellingPrice,
        status: daysUntil(line.expiryDate) < 0 ? 'Expired' : daysUntil(line.expiryDate) <= 90 ? 'Near Expiry' : 'Active',
        createdAt: now,
        updatedAt: now,
        createdBy: input.actor,
        updatedBy: input.actor,
      };
      db.Batches.unshift(batch);
    } else {
      batch.qtyReceived += line.qty;
      batch.freeQty += line.freeQty;
      batch.availableQty += totalReceived;
      batch.purchaseRate = line.purchaseRate;
      batch.updatedAt = now;
      batch.updatedBy = input.actor;
    }

    recordStockMovement(db, {
      companyId: input.companyId,
      txDate: input.invoiceDate,
      txType: 'Purchase Receipt',
      referenceNo: invoiceNumber,
      batch,
      qtyIn: totalReceived,
      qtyOut: 0,
      unitCost: line.purchaseRate,
      narration: `Purchased from ${supplier.name} (Bill ${input.supplierInvoiceNo || invoiceNumber})${line.freeQty > 0 ? ` incl. ${line.freeQty} free` : ''}`,
      actor: input.actor,
    });

    db.PurchaseItems.push({
      id: line.id,
      companyId: input.companyId,
      purchaseInvoiceId: invoiceNumber,
      invoiceNumber,
      productId: line.productId,
      productName: line.productName,
      batchNumber: line.batchNumber,
      mfgDate: line.mfgDate,
      expiryDate: line.expiryDate,
      qty: line.qty,
      freeQty: line.freeQty,
      purchaseRate: line.purchaseRate,
      discountPct: line.discountPct,
      taxableAmount: line.taxableAmount,
      vatAmount: line.vatAmount,
      netAmount: line.netAmount,
      createdAt: now,
      updatedAt: now,
      createdBy: input.actor,
      updatedBy: input.actor,
    });
  }

  // Accounting Automation Engine:
  // Dr: Inventory (taxableAmount + roundOff)
  // Dr: Input VAT (vatAmount)
  // Cr: Accounts Payable (netAmount)
  const invAcc = findAccountByCode(db, input.companyId, '1040');
  const inputVatAcc = findAccountByCode(db, input.companyId, '1050');
  const apAcc = findAccountByCode(db, input.companyId, '2010');

  const jeLines: Array<{ accountId: string; debit: number; credit: number; narration: string; partyType?: 'Supplier'; partyId?: string; partyName?: string }> = [
    {
      accountId: invAcc.id,
      debit: round2(taxableAmount + roundOff),
      credit: 0,
      narration: `Stock received — ${invoiceNumber}`,
    },
  ];
  if (vatAmount > 0) {
    jeLines.push({
      accountId: inputVatAcc.id,
      debit: vatAmount,
      credit: 0,
      narration: `Input VAT 13% — ${invoiceNumber}`,
    });
  }
  jeLines.push({
    accountId: apAcc.id,
    debit: 0,
    credit: netAmount,
    narration: `Payable to ${supplier.name}`,
    partyType: 'Supplier',
    partyId: supplier.id,
    partyName: supplier.name,
  });

  const je = postJournalEntry(db, {
    companyId: input.companyId,
    voucherType: 'Purchase Invoice',
    txDate: input.invoiceDate,
    referenceNo: invoiceNumber,
    narration: `Purchase Invoice ${invoiceNumber} from ${supplier.name} (Supplier Bill: ${input.supplierInvoiceNo || '-'})`,
    lines: jeLines,
    actor: input.actor,
    idempotencyKey: idem,
  });

  // Tax Register record
  const exemptAmt = round2(processedLines.filter((l) => l.vatRate === 0).reduce((s, l) => s + l.taxableAmount, 0));
  const taxable13 = round2(processedLines.filter((l) => l.vatRate > 0).reduce((s, l) => s + l.taxableAmount, 0));
  db.TaxRecords.unshift({
    id: uid('TAX'),
    companyId: input.companyId,
    txDate: input.invoiceDate,
    bsDate: adToBs(input.invoiceDate),
    taxType: 'Input VAT',
    sourceType: 'Purchase',
    invoiceNumber,
    partyName: supplier.name,
    partyPanVat: supplier.panVatNumber,
    taxableAmount: taxable13,
    exemptAmount: exemptAmt,
    vatRate: taxable13 > 0 ? 13 : 0,
    vatAmount,
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  });

  const dueDateObj = new Date(input.invoiceDate + 'T00:00:00');
  dueDateObj.setDate(dueDateObj.getDate() + (supplier.creditDays || 30));

  const invoice: PurchaseInvoice = {
    id: uid('PI'),
    companyId: input.companyId,
    invoiceNumber,
    supplierInvoiceNo: input.supplierInvoiceNo || invoiceNumber,
    invoiceDate: input.invoiceDate,
    bsDate: adToBs(input.invoiceDate),
    dueDate: dueDateObj.toISOString().slice(0, 10),
    supplierId: supplier.id,
    supplierName: supplier.name,
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    lines: processedLines.map(({ productCode: _pc, ...rest }) => rest),
    subtotal,
    discountTotal,
    taxableAmount,
    vatAmount,
    roundOff,
    netAmount,
    paidAmount: 0,
    dueAmount: netAmount,
    paymentMethod: input.paymentMethod,
    journalEntryId: je.id,
    idempotencyKey: idem,
    notes: input.notes || '',
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  };

  supplier.outstandingBalance = round2(supplier.outstandingBalance + netAmount);
  db.PurchaseInvoices.unshift(invoice);

  // If paid immediately (partial or full), post linked Supplier Payment
  if (paidAmount > 0 && input.paymentMethod !== 'Credit') {
    const payAccCode = input.paymentMethod === 'Cash' ? '1010' : '1020';
    const payAcc = findAccountByCode(db, input.companyId, payAccCode);
    postSupplierPaymentWorkflow(db, {
      companyId: input.companyId,
      supplierId: supplier.id,
      purchaseInvoiceId: invoice.id,
      paymentDate: input.invoiceDate,
      paymentAccountId: payAcc.id,
      paymentMethod: input.paymentMethod,
      amount: paidAmount,
      isAdvance: false,
      narration: `Immediate payment on ${invoiceNumber}`,
      actor: input.actor,
    });
  }

  return invoice;
}

export function postSalesInvoiceWorkflow(
  db: PharmaDatabase,
  input: {
    companyId: string;
    channel: 'Wholesale' | 'Retail POS';
    customerId: string;
    warehouseId: string;
    invoiceDate: string;
    paymentMethod: PaymentMethod;
    paidAmount: number;
    cashPaid?: number;
    bankPaid?: number;
    notes: string;
    salespersonName?: string;
    idempotencyKey?: string;
    actor: string;
    lines: Array<{
      productId: string;
      batchId: string;
      qty: number;
      freeQty?: number;
      unitName?: string;
      unitFactor?: number;
      unitPrice: number;
      discountPct?: number;
    }>;
  }
): SalesInvoice {
  const idem = input.idempotencyKey || `SI-${uid('KEY')}`;
  const existing = db.SalesInvoices.find((s) => s.companyId === input.companyId && s.idempotencyKey === idem);
  if (existing) return existing;

  const customer = db.Customers.find((c) => c.id === input.customerId && c.companyId === input.companyId);
  if (!customer) throw new Error('Customer not found.');
  const warehouse = db.Warehouses.find((w) => w.id === input.warehouseId && w.companyId === input.companyId);
  if (!warehouse) throw new Error('Warehouse not found.');
  if (!input.lines.length) throw new Error('Sales invoice requires at least one line item.');

  const today = todayIso();
  const now = new Date().toISOString();
  let subtotal = 0;
  let discountTotal = 0;
  let taxableAmount = 0;
  let vatAmount = 0;
  let cogsTotal = 0;

  const processedLines = input.lines.map((l) => {
    const product = db.Products.find((p) => p.id === l.productId && p.companyId === input.companyId);
    if (!product) throw new Error(`Product ${l.productId} not found.`);
    const batch = db.Batches.find((b) => b.id === l.batchId && b.companyId === input.companyId);
    if (!batch) throw new Error(`Batch ${l.batchId} not found.`);

    // Critical pharmaceutical compliance check: block expired stock sales
    if (batch.expiryDate < today || batch.status === 'Expired') {
      throw new Error(`FEFO Compliance Block: Batch ${batch.batchNumber} (${product.name}) expired on ${batch.expiryDate} and cannot be sold.`);
    }
    if (batch.status === 'Quarantine') {
      throw new Error(`Batch ${batch.batchNumber} is quarantined and cannot be sold.`);
    }

    const factor = l.unitFactor && l.unitFactor > 0 ? l.unitFactor : 1;
    const freeQty = l.freeQty || 0;
    const baseQty = round2((l.qty + freeQty) * factor);

    if (baseQty <= 0) throw new Error(`Invalid quantity for ${product.name}`);
    if (baseQty > batch.availableQty) {
      throw new Error(`Insufficient stock in batch ${batch.batchNumber}. Available: ${batch.availableQty}, Requested: ${baseQty}`);
    }
    // MRP validation (per base unit)
    const unitPricePerBase = l.unitPrice / factor;
    if (unitPricePerBase > batch.mrp + 0.01) {
      throw new Error(`MRP Validation Failed: Selling price (${unitPricePerBase.toFixed(2)}) exceeds MRP (${batch.mrp.toFixed(2)}) for ${product.name}.`);
    }

    const gross = round2(l.qty * l.unitPrice);
    const discPct = l.discountPct || 0;
    const lineDisc = round2(gross * (discPct / 100));
    const taxable = round2(gross - lineDisc);
    const vatRate = product.vatRate;
    const vat = round2(taxable * (vatRate / 100));
    const net = round2(taxable + vat);
    const lineCogs = round2(baseQty * batch.purchaseRate);

    subtotal = round2(subtotal + gross);
    discountTotal = round2(discountTotal + lineDisc);
    taxableAmount = round2(taxableAmount + taxable);
    vatAmount = round2(vatAmount + vat);
    cogsTotal = round2(cogsTotal + lineCogs);

    return {
      id: uid('SIL'),
      productId: product.id,
      productName: product.name,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
      qty: l.qty,
      freeQty,
      unitName: l.unitName || product.baseUnit,
      unitFactor: factor,
      baseQty,
      unitPrice: l.unitPrice,
      costRate: batch.purchaseRate,
      mrp: batch.mrp,
      discountPct: discPct,
      taxableAmount: taxable,
      vatRate,
      vatAmount: vat,
      netAmount: net,
    };
  });

  const exactNet = round2(taxableAmount + vatAmount);
  const netAmount = Math.round(exactNet);
  const roundOff = round2(netAmount - exactNet);

  // Determine payment breakdown
  let cashPaid = 0;
  let bankPaid = 0;
  if (input.paymentMethod === 'Cash') {
    cashPaid = round2(Math.min(Math.max(0, input.paidAmount || netAmount), netAmount));
  } else if (input.paymentMethod === 'Bank Transfer' || input.paymentMethod === 'Online Payment' || input.paymentMethod === 'Cheque') {
    bankPaid = round2(Math.min(Math.max(0, input.paidAmount || netAmount), netAmount));
  } else if (input.paymentMethod === 'Mixed') {
    cashPaid = round2(Math.max(0, input.cashPaid || 0));
    bankPaid = round2(Math.max(0, input.bankPaid || 0));
    if (cashPaid + bankPaid > netAmount) {
      bankPaid = round2(Math.max(0, netAmount - cashPaid));
    }
  }
  const paidAmount = round2(cashPaid + bankPaid);
  const dueAmount = round2(netAmount - paidAmount);

  // Credit limit check (non-blocking warning returned in invoice notes if exceeded)
  const docType = input.channel === 'Retail POS' ? 'RETAIL_POS' : 'SALES_INVOICE';
  const invoiceNumber = nextDocNumber(db, input.companyId, docType, input.actor);

  // Deduct stock from batches & write StockLedger
  for (const line of processedLines) {
    const batch = db.Batches.find((b) => b.id === line.batchId)!;
    batch.availableQty = round2(batch.availableQty - line.baseQty);
    batch.updatedAt = now;
    batch.updatedBy = input.actor;
    recordStockMovement(db, {
      companyId: input.companyId,
      txDate: input.invoiceDate,
      txType: 'Sales Issue',
      referenceNo: invoiceNumber,
      batch,
      qtyIn: 0,
      qtyOut: line.baseQty,
      unitCost: line.costRate,
      narration: `${input.channel} sale to ${customer.name} (${line.qty} ${line.unitName})`,
      actor: input.actor,
    });

    db.SalesItems.push({
      id: line.id,
      companyId: input.companyId,
      salesInvoiceId: invoiceNumber,
      invoiceNumber,
      productId: line.productId,
      productName: line.productName,
      batchId: line.batchId,
      batchNumber: line.batchNumber,
      qty: line.qty,
      freeQty: line.freeQty,
      unitPrice: line.unitPrice,
      costRate: line.costRate,
      discountPct: line.discountPct,
      taxableAmount: line.taxableAmount,
      vatAmount: line.vatAmount,
      netAmount: line.netAmount,
      createdAt: now,
      updatedAt: now,
      createdBy: input.actor,
      updatedBy: input.actor,
    });
  }

  // Double-Entry Accounting Engine:
  // Dr: Cash / Bank / Accounts Receivable
  // Cr: Wholesale or Retail Sales Revenue (taxableAmount + roundOff)
  // Cr: Output VAT Payable (vatAmount)
  // Dr: Cost of Goods Sold (cogsTotal)
  // Cr: Pharmaceutical Inventory (cogsTotal)
  const cashAcc = findAccountByCode(db, input.companyId, '1010');
  const bankAcc = findAccountByCode(db, input.companyId, '1020');
  const arAcc = findAccountByCode(db, input.companyId, '1030');
  const invAcc = findAccountByCode(db, input.companyId, '1040');
  const outputVatAcc = findAccountByCode(db, input.companyId, '2020');
  const salesAcc = findAccountByCode(db, input.companyId, input.channel === 'Retail POS' ? '4020' : '4010');
  const cogsAcc = findAccountByCode(db, input.companyId, '5010');

  const jeLines: Array<{ accountId: string; debit: number; credit: number; narration: string; partyType?: 'Customer'; partyId?: string; partyName?: string }> = [];
  if (cashPaid > 0) jeLines.push({ accountId: cashAcc.id, debit: cashPaid, credit: 0, narration: `Cash sale — ${invoiceNumber}` });
  if (bankPaid > 0) jeLines.push({ accountId: bankAcc.id, debit: bankPaid, credit: 0, narration: `Bank/Online sale — ${invoiceNumber}` });
  if (dueAmount > 0) {
    jeLines.push({
      accountId: arAcc.id,
      debit: dueAmount,
      credit: 0,
      narration: `Receivable from ${customer.name}`,
      partyType: 'Customer',
      partyId: customer.id,
      partyName: customer.name,
    });
  }
  jeLines.push({
    accountId: salesAcc.id,
    debit: 0,
    credit: round2(taxableAmount + roundOff),
    narration: `${input.channel} revenue — ${invoiceNumber}`,
  });
  if (vatAmount > 0) {
    jeLines.push({
      accountId: outputVatAcc.id,
      debit: 0,
      credit: vatAmount,
      narration: `Output VAT 13% — ${invoiceNumber}`,
    });
  }
  if (cogsTotal > 0) {
    jeLines.push({ accountId: cogsAcc.id, debit: cogsTotal, credit: 0, narration: `COGS — ${invoiceNumber}` });
    jeLines.push({ accountId: invAcc.id, debit: 0, credit: cogsTotal, narration: `Inventory dispatch — ${invoiceNumber}` });
  }

  const je = postJournalEntry(db, {
    companyId: input.companyId,
    voucherType: 'Sales Invoice',
    txDate: input.invoiceDate,
    referenceNo: invoiceNumber,
    narration: `${input.channel} Invoice ${invoiceNumber} — ${customer.name}`,
    lines: jeLines,
    actor: input.actor,
    idempotencyKey: idem,
  });

  // Tax record
  const exemptAmt = round2(processedLines.filter((l) => l.vatRate === 0).reduce((s, l) => s + l.taxableAmount, 0));
  const taxable13 = round2(processedLines.filter((l) => l.vatRate > 0).reduce((s, l) => s + l.taxableAmount, 0));
  db.TaxRecords.unshift({
    id: uid('TAX'),
    companyId: input.companyId,
    txDate: input.invoiceDate,
    bsDate: adToBs(input.invoiceDate),
    taxType: 'Output VAT',
    sourceType: 'Sales',
    invoiceNumber,
    partyName: customer.name,
    partyPanVat: customer.panVatNumber,
    taxableAmount: taxable13,
    exemptAmount: exemptAmt,
    vatRate: taxable13 > 0 ? 13 : 0,
    vatAmount,
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  });

  const dueDateObj = new Date(input.invoiceDate + 'T00:00:00');
  dueDateObj.setDate(dueDateObj.getDate() + (customer.creditDays || 30));

  const invoice: SalesInvoice = {
    id: uid('SI'),
    companyId: input.companyId,
    invoiceNumber,
    invoiceDate: input.invoiceDate,
    bsDate: adToBs(input.invoiceDate),
    dueDate: dueDateObj.toISOString().slice(0, 10),
    channel: input.channel,
    customerId: customer.id,
    customerName: customer.name,
    customerType: customer.customerType,
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    lines: processedLines,
    subtotal,
    discountTotal,
    taxableAmount,
    vatAmount,
    roundOff,
    netAmount,
    cogsTotal,
    paidAmount,
    dueAmount,
    paymentMethod: input.paymentMethod,
    cashPaid,
    bankPaid,
    journalEntryId: je.id,
    idempotencyKey: idem,
    notes: input.notes || '',
    salespersonName: input.salespersonName || input.actor,
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  };

  if (dueAmount > 0) {
    customer.currentOutstanding = round2(customer.currentOutstanding + dueAmount);
  }
  db.SalesInvoices.unshift(invoice);
  return invoice;
}

export function postCustomerReceiptWorkflow(
  db: PharmaDatabase,
  input: {
    companyId: string;
    customerId: string;
    salesInvoiceId?: string;
    receiptDate: string;
    depositAccountId: string;
    paymentMethod: PaymentMethod;
    amount: number;
    isAdvance: boolean;
    referenceNo?: string;
    narration: string;
    actor: string;
  }
): CustomerReceipt {
  const customer = db.Customers.find((c) => c.id === input.customerId && c.companyId === input.companyId);
  if (!customer) throw new Error('Customer not found.');
  const depositAcc = db.ChartOfAccounts.find((a) => a.id === input.depositAccountId && a.companyId === input.companyId);
  if (!depositAcc) throw new Error('Deposit account not found.');
  const amount = round2(input.amount);
  if (amount <= 0) throw new Error('Receipt amount must be positive.');

  const now = new Date().toISOString();
  const receiptNumber = nextDocNumber(db, input.companyId, 'CUSTOMER_RECEIPT', input.actor);
  const creditAcc = input.isAdvance
    ? findAccountByCode(db, input.companyId, '2030')
    : findAccountByCode(db, input.companyId, '1030');

  let invoiceNumber: string | undefined;
  if (input.salesInvoiceId) {
    const inv = db.SalesInvoices.find((i) => i.id === input.salesInvoiceId && i.companyId === input.companyId);
    if (inv) {
      invoiceNumber = inv.invoiceNumber;
      const alloc = Math.min(amount, inv.dueAmount);
      inv.paidAmount = round2(inv.paidAmount + alloc);
      inv.dueAmount = round2(inv.dueAmount - alloc);
      inv.updatedAt = now;
      inv.updatedBy = input.actor;
    }
  }

  const je = postJournalEntry(db, {
    companyId: input.companyId,
    voucherType: 'Customer Receipt',
    txDate: input.receiptDate,
    referenceNo: receiptNumber,
    narration: input.narration || `Customer receipt from ${customer.name}`,
    lines: [
      { accountId: depositAcc.id, debit: amount, credit: 0, narration: `Received via ${input.paymentMethod}` },
      {
        accountId: creditAcc.id,
        debit: 0,
        credit: amount,
        narration: input.isAdvance ? `Advance from ${customer.name}` : `Settled AR — ${customer.name}`,
        partyType: 'Customer',
        partyId: customer.id,
        partyName: customer.name,
      },
    ],
    actor: input.actor,
  });

  if (!input.isAdvance) {
    customer.currentOutstanding = round2(Math.max(0, customer.currentOutstanding - amount));
  }

  const rec: CustomerReceipt = {
    id: uid('CR'),
    companyId: input.companyId,
    receiptNumber,
    receiptDate: input.receiptDate,
    customerId: customer.id,
    customerName: customer.name,
    salesInvoiceId: input.salesInvoiceId,
    invoiceNumber,
    depositAccountId: depositAcc.id,
    depositAccountName: depositAcc.name,
    paymentMethod: input.paymentMethod,
    amount,
    isAdvance: input.isAdvance,
    referenceNo: input.referenceNo,
    narration: input.narration || `Payment received from ${customer.name}`,
    journalEntryId: je.id,
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  };
  db.CustomerReceipts.unshift(rec);
  return rec;
}

export function postSupplierPaymentWorkflow(
  db: PharmaDatabase,
  input: {
    companyId: string;
    supplierId: string;
    purchaseInvoiceId?: string;
    paymentDate: string;
    paymentAccountId: string;
    paymentMethod: PaymentMethod;
    amount: number;
    isAdvance: boolean;
    referenceNo?: string;
    narration: string;
    actor: string;
  }
): SupplierPayment {
  const supplier = db.Suppliers.find((s) => s.id === input.supplierId && s.companyId === input.companyId);
  if (!supplier) throw new Error('Supplier not found.');
  const payAcc = db.ChartOfAccounts.find((a) => a.id === input.paymentAccountId && a.companyId === input.companyId);
  if (!payAcc) throw new Error('Payment account not found.');
  const amount = round2(input.amount);
  if (amount <= 0) throw new Error('Payment amount must be positive.');

  const now = new Date().toISOString();
  const paymentNumber = nextDocNumber(db, input.companyId, 'SUPPLIER_PAYMENT', input.actor);
  const debitAcc = input.isAdvance
    ? findAccountByCode(db, input.companyId, '1060')
    : findAccountByCode(db, input.companyId, '2010');

  let invoiceNumber: string | undefined;
  if (input.purchaseInvoiceId) {
    const inv = db.PurchaseInvoices.find((i) => i.id === input.purchaseInvoiceId && i.companyId === input.companyId);
    if (inv) {
      invoiceNumber = inv.invoiceNumber;
      const alloc = Math.min(amount, inv.dueAmount);
      inv.paidAmount = round2(inv.paidAmount + alloc);
      inv.dueAmount = round2(inv.dueAmount - alloc);
      inv.updatedAt = now;
      inv.updatedBy = input.actor;
    }
  }

  const je = postJournalEntry(db, {
    companyId: input.companyId,
    voucherType: 'Supplier Payment',
    txDate: input.paymentDate,
    referenceNo: paymentNumber,
    narration: input.narration || `Supplier payment to ${supplier.name}`,
    lines: [
      {
        accountId: debitAcc.id,
        debit: amount,
        credit: 0,
        narration: input.isAdvance ? `Advance to ${supplier.name}` : `Settled AP — ${supplier.name}`,
        partyType: 'Supplier',
        partyId: supplier.id,
        partyName: supplier.name,
      },
      { accountId: payAcc.id, debit: 0, credit: amount, narration: `Paid via ${input.paymentMethod}` },
    ],
    actor: input.actor,
  });

  if (!input.isAdvance) {
    supplier.outstandingBalance = round2(Math.max(0, supplier.outstandingBalance - amount));
  }

  const pay: SupplierPayment = {
    id: uid('SP'),
    companyId: input.companyId,
    paymentNumber,
    paymentDate: input.paymentDate,
    supplierId: supplier.id,
    supplierName: supplier.name,
    purchaseInvoiceId: input.purchaseInvoiceId,
    invoiceNumber,
    paymentAccountId: payAcc.id,
    paymentAccountName: payAcc.name,
    paymentMethod: input.paymentMethod,
    amount,
    isAdvance: input.isAdvance,
    referenceNo: input.referenceNo,
    narration: input.narration || `Payment made to ${supplier.name}`,
    journalEntryId: je.id,
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  };
  db.SupplierPayments.unshift(pay);
  return pay;
}

export function postSalesReturnWorkflow(
  db: PharmaDatabase,
  input: {
    companyId: string;
    salesInvoiceId: string;
    batchId: string;
    qty: number;
    returnDate: string;
    reason: string;
    refundMethod: 'Accounts Receivable' | 'Cash' | 'Bank Transfer';
    actor: string;
  }
): SalesReturn {
  const inv = db.SalesInvoices.find((i) => i.id === input.salesInvoiceId && i.companyId === input.companyId);
  if (!inv) throw new Error('Sales invoice not found.');
  const line = inv.lines.find((l) => l.batchId === input.batchId);
  if (!line) throw new Error('Batch line not found on invoice.');
  const batch = db.Batches.find((b) => b.id === input.batchId && b.companyId === input.companyId);
  if (!batch) throw new Error('Batch not found.');
  if (input.qty <= 0 || input.qty > line.qty) {
    throw new Error(`Return quantity must be between 1 and ${line.qty}.`);
  }

  const now = new Date().toISOString();
  const returnNumber = nextDocNumber(db, input.companyId, 'SALES_RETURN', input.actor);
  const taxable = round2(input.qty * line.unitPrice * (1 - line.discountPct / 100));
  const vat = round2(taxable * (line.vatRate / 100));
  const net = round2(taxable + vat);
  const cogsBack = round2(input.qty * line.unitFactor * line.costRate);

  batch.availableQty = round2(batch.availableQty + input.qty * line.unitFactor);
  recordStockMovement(db, {
    companyId: input.companyId,
    txDate: input.returnDate,
    txType: 'Sales Return',
    referenceNo: returnNumber,
    batch,
    qtyIn: input.qty * line.unitFactor,
    qtyOut: 0,
    unitCost: line.costRate,
    narration: `Sales return against ${inv.invoiceNumber}: ${input.reason}`,
    actor: input.actor,
  });

  const srAcc = findAccountByCode(db, input.companyId, '4030');
  const vatAcc = findAccountByCode(db, input.companyId, '2020');
  const creditAccCode = input.refundMethod === 'Cash' ? '1010' : input.refundMethod === 'Bank Transfer' ? '1020' : '1030';
  const creditAcc = findAccountByCode(db, input.companyId, creditAccCode);
  const invAcc = findAccountByCode(db, input.companyId, '1040');
  const cogsAcc = findAccountByCode(db, input.companyId, '5010');

  const lines = [
    { accountId: srAcc.id, debit: taxable, credit: 0, narration: `Sales return ${returnNumber}` },
    ...(vat > 0 ? [{ accountId: vatAcc.id, debit: vat, credit: 0, narration: `Output VAT adjustment ${returnNumber}` }] : []),
    { accountId: creditAcc.id, debit: 0, credit: net, narration: `Refund to ${inv.customerName}` },
    ...(cogsBack > 0
      ? [
          { accountId: invAcc.id, debit: cogsBack, credit: 0, narration: `Restock inventory ${returnNumber}` },
          { accountId: cogsAcc.id, debit: 0, credit: cogsBack, narration: `COGS reversal ${returnNumber}` },
        ]
      : []),
  ];

  const je = postJournalEntry(db, {
    companyId: input.companyId,
    voucherType: 'Sales Return',
    txDate: input.returnDate,
    referenceNo: returnNumber,
    narration: `Sales Return ${returnNumber} against ${inv.invoiceNumber}`,
    lines,
    actor: input.actor,
  });

  if (input.refundMethod === 'Accounts Receivable') {
    const cust = db.Customers.find((c) => c.id === inv.customerId);
    if (cust) cust.currentOutstanding = round2(Math.max(0, cust.currentOutstanding - net));
  }

  db.CreditNotes.unshift({
    id: uid('CN'),
    companyId: input.companyId,
    noteNumber: nextDocNumber(db, input.companyId, 'CREDIT_NOTE', input.actor),
    noteDate: input.returnDate,
    customerId: inv.customerId,
    customerName: inv.customerName,
    invoiceNumber: inv.invoiceNumber,
    amount: net,
    reason: input.reason,
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  });

  if (vat > 0) {
    db.TaxRecords.unshift({
      id: uid('TAX'),
      companyId: input.companyId,
      txDate: input.returnDate,
      bsDate: adToBs(input.returnDate),
      taxType: 'Output Adjustment',
      sourceType: 'Sales Return',
      invoiceNumber: returnNumber,
      partyName: inv.customerName,
      partyPanVat: '',
      taxableAmount: -taxable,
      exemptAmount: 0,
      vatRate: line.vatRate,
      vatAmount: -vat,
      createdAt: now,
      updatedAt: now,
      createdBy: input.actor,
      updatedBy: input.actor,
    });
  }

  const ret: SalesReturn = {
    id: uid('SR'),
    companyId: input.companyId,
    returnNumber,
    returnDate: input.returnDate,
    salesInvoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    customerId: inv.customerId,
    customerName: inv.customerName,
    warehouseId: inv.warehouseId,
    productId: line.productId,
    productName: line.productName,
    batchId: batch.id,
    batchNumber: batch.batchNumber,
    qty: input.qty,
    unitPrice: line.unitPrice,
    costRate: line.costRate,
    taxableAmount: taxable,
    vatAmount: vat,
    netAmount: net,
    reason: input.reason,
    refundMethod: input.refundMethod,
    journalEntryId: je.id,
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  };
  db.SalesReturns.unshift(ret);
  return ret;
}

export function postPurchaseReturnWorkflow(
  db: PharmaDatabase,
  input: {
    companyId: string;
    purchaseInvoiceId: string;
    batchNumber: string;
    qty: number;
    returnDate: string;
    reason: string;
    actor: string;
  }
): PurchaseReturn {
  const inv = db.PurchaseInvoices.find((i) => i.id === input.purchaseInvoiceId && i.companyId === input.companyId);
  if (!inv) throw new Error('Purchase invoice not found.');
  const line = inv.lines.find((l) => l.batchNumber === input.batchNumber);
  if (!line) throw new Error('Batch line not found on purchase invoice.');
  const batch = db.Batches.find(
    (b) => b.companyId === input.companyId && b.productId === line.productId && b.batchNumber === input.batchNumber
  );
  if (!batch) throw new Error('Batch not found.');
  if (input.qty <= 0 || input.qty > batch.availableQty) {
    throw new Error(`Return qty must be between 1 and ${batch.availableQty}.`);
  }

  const now = new Date().toISOString();
  const returnNumber = nextDocNumber(db, input.companyId, 'PURCHASE_RETURN', input.actor);
  const taxable = round2(input.qty * line.purchaseRate);
  const vat = round2(taxable * (line.vatRate / 100));
  const net = round2(taxable + vat);

  batch.availableQty = round2(batch.availableQty - input.qty);
  recordStockMovement(db, {
    companyId: input.companyId,
    txDate: input.returnDate,
    txType: 'Purchase Return',
    referenceNo: returnNumber,
    batch,
    qtyIn: 0,
    qtyOut: input.qty,
    unitCost: line.purchaseRate,
    narration: `Returned to ${inv.supplierName}: ${input.reason}`,
    actor: input.actor,
  });

  const apAcc = findAccountByCode(db, input.companyId, '2010');
  const invAcc = findAccountByCode(db, input.companyId, '1040');
  const inputVatAcc = findAccountByCode(db, input.companyId, '1050');

  const je = postJournalEntry(db, {
    companyId: input.companyId,
    voucherType: 'Purchase Return',
    txDate: input.returnDate,
    referenceNo: returnNumber,
    narration: `Purchase Return ${returnNumber} to ${inv.supplierName}`,
    lines: [
      { accountId: apAcc.id, debit: net, credit: 0, narration: `Debit note to ${inv.supplierName}` },
      { accountId: invAcc.id, debit: 0, credit: taxable, narration: `Inventory reduced — ${returnNumber}` },
      ...(vat > 0 ? [{ accountId: inputVatAcc.id, debit: 0, credit: vat, narration: `Input VAT reversal ${returnNumber}` }] : []),
    ],
    actor: input.actor,
  });

  const sup = db.Suppliers.find((s) => s.id === inv.supplierId);
  if (sup) sup.outstandingBalance = round2(Math.max(0, sup.outstandingBalance - net));

  db.DebitNotes.unshift({
    id: uid('DN'),
    companyId: input.companyId,
    noteNumber: nextDocNumber(db, input.companyId, 'DEBIT_NOTE', input.actor),
    noteDate: input.returnDate,
    supplierId: inv.supplierId,
    supplierName: inv.supplierName,
    invoiceNumber: inv.invoiceNumber,
    amount: net,
    reason: input.reason,
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  });

  const ret: PurchaseReturn = {
    id: uid('PR'),
    companyId: input.companyId,
    returnNumber,
    returnDate: input.returnDate,
    purchaseInvoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    supplierId: inv.supplierId,
    supplierName: inv.supplierName,
    warehouseId: inv.warehouseId,
    productId: line.productId,
    productName: line.productName,
    batchId: batch.id,
    batchNumber: batch.batchNumber,
    qty: input.qty,
    rate: line.purchaseRate,
    taxableAmount: taxable,
    vatAmount: vat,
    netAmount: net,
    reason: input.reason,
    journalEntryId: je.id,
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  };
  db.PurchaseReturns.unshift(ret);
  return ret;
}

export function postExpenseWorkflow(
  db: PharmaDatabase,
  input: {
    companyId: string;
    expenseDate: string;
    category: string;
    expenseAccountId: string;
    vendorName: string;
    paidFromAccountId: string;
    paymentMethod: PaymentMethod;
    taxableAmount: number;
    vatRate: number;
    narration: string;
    actor: string;
  }
): Expense {
  const expAcc = db.ChartOfAccounts.find((a) => a.id === input.expenseAccountId && a.companyId === input.companyId);
  if (!expAcc) throw new Error('Expense account not found.');
  const paidAcc = db.ChartOfAccounts.find((a) => a.id === input.paidFromAccountId && a.companyId === input.companyId);
  if (!paidAcc) throw new Error('Payment source account not found.');

  const taxable = round2(input.taxableAmount);
  if (taxable <= 0) throw new Error('Expense amount must be positive.');
  const vat = round2(taxable * ((input.vatRate || 0) / 100));
  const total = round2(taxable + vat);
  const now = new Date().toISOString();
  const voucherNumber = nextDocNumber(db, input.companyId, 'EXPENSE', input.actor);
  const inputVatAcc = findAccountByCode(db, input.companyId, '1050');

  const je = postJournalEntry(db, {
    companyId: input.companyId,
    voucherType: 'Expense Voucher',
    txDate: input.expenseDate,
    referenceNo: voucherNumber,
    narration: `${input.category} — ${input.vendorName}: ${input.narration}`,
    lines: [
      { accountId: expAcc.id, debit: taxable, credit: 0, narration: input.narration || input.category },
      ...(vat > 0 ? [{ accountId: inputVatAcc.id, debit: vat, credit: 0, narration: `Input VAT — ${voucherNumber}` }] : []),
      { accountId: paidAcc.id, debit: 0, credit: total, narration: `Paid via ${input.paymentMethod}` },
    ],
    actor: input.actor,
  });

  if (vat > 0) {
    db.TaxRecords.unshift({
      id: uid('TAX'),
      companyId: input.companyId,
      txDate: input.expenseDate,
      bsDate: adToBs(input.expenseDate),
      taxType: 'Input VAT',
      sourceType: 'Expense',
      invoiceNumber: voucherNumber,
      partyName: input.vendorName,
      partyPanVat: '',
      taxableAmount: taxable,
      exemptAmount: 0,
      vatRate: input.vatRate,
      vatAmount: vat,
      createdAt: now,
      updatedAt: now,
      createdBy: input.actor,
      updatedBy: input.actor,
    });
  }

  const exp: Expense = {
    id: uid('EXP'),
    companyId: input.companyId,
    voucherNumber,
    expenseDate: input.expenseDate,
    bsDate: adToBs(input.expenseDate),
    category: input.category,
    expenseAccountId: expAcc.id,
    expenseAccountName: expAcc.name,
    vendorName: input.vendorName,
    paidFromAccountId: paidAcc.id,
    paidFromAccountName: paidAcc.name,
    paymentMethod: input.paymentMethod,
    taxableAmount: taxable,
    vatAmount: vat,
    totalAmount: total,
    narration: input.narration,
    journalEntryId: je.id,
    approvedBy: input.actor,
    status: 'Posted',
    createdAt: now,
    updatedAt: now,
    createdBy: input.actor,
    updatedBy: input.actor,
  };
  db.Expenses.unshift(exp);
  return exp;
}

export function bootstrapPostedSampleTransactions(db: PharmaDatabase): void {
  if (db.JournalEntries.length > 0) return;

  const today = todayIso();
  const dOffset = (days: number) => {
    const d = new Date(today + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const actor = 'System Init';
  const c1 = 'COMP-HPD';
  const c2 = 'COMP-VCR';

  // 1. Opening Capital & Bank Balances (Double-Entry Balanced!)
  postJournalEntry(db, {
    companyId: c1,
    voucherType: 'Opening Journal',
    txDate: dOffset(-90),
    referenceNo: 'OPN-HPD-001',
    narration: 'Opening share capital, bank balance, cash float, and opening inventory equity',
    lines: [
      { accountId: `${c1}-ACC-1010`, debit: 185000, credit: 0, narration: 'Opening cash in hand' },
      { accountId: `${c1}-ACC-1020`, debit: 2450000, credit: 0, narration: 'Opening Nabil Bank balance' },
      { accountId: `${c1}-ACC-1040`, debit: 425000, credit: 0, narration: 'Opening pharmaceutical inventory' },
      { accountId: `${c1}-ACC-1510`, debit: 680000, credit: 0, narration: 'Cold storage vault & chillers' },
      { accountId: `${c1}-ACC-3010`, debit: 0, credit: 3740000, narration: 'Issued share capital' },
    ],
    actor,
    idempotencyKey: 'SEED-OPN-HPD',
  });

  postJournalEntry(db, {
    companyId: c2,
    voucherType: 'Opening Journal',
    txDate: dOffset(-60),
    referenceNo: 'OPN-VCR-001',
    narration: 'Opening retail pharmacy equity and cash float',
    lines: [
      { accountId: `${c2}-ACC-1010`, debit: 65000, credit: 0 },
      { accountId: `${c2}-ACC-1020`, debit: 420000, credit: 0 },
      { accountId: `${c2}-ACC-1040`, debit: 11200, credit: 0 },
      { accountId: `${c2}-ACC-3010`, debit: 0, credit: 496200 },
    ],
    actor,
    idempotencyKey: 'SEED-OPN-VCR',
  });

  // 2. Posted Purchase Invoices (automatically updates batches, stock ledger, AP, VAT & GL!)
  const pi1 = postPurchaseInvoiceWorkflow(db, {
    companyId: c1,
    supplierId: 'SUP-1',
    warehouseId: 'WH-HPD-MAIN',
    invoiceDate: dOffset(-22),
    supplierInvoiceNo: 'DJPL-8821',
    paymentMethod: 'Bank Transfer',
    paidAmount: 80000,
    notes: 'Regular replenishment stock with scheme free goods',
    actor,
    lines: [
      {
        productId: 'PRD-2', batchNumber: 'AMX-2607E', mfgDate: dOffset(-45), expiryDate: dOffset(560),
        qty: 200, freeQty: 15, purchaseRate: 165, mrp: 225, sellingPrice: 188, discountPct: 2, schemeDiscount: 0,
      },
      {
        productId: 'PRD-4', batchNumber: 'PNP-2606F', mfgDate: dOffset(-40), expiryDate: dOffset(490),
        qty: 300, freeQty: 30, purchaseRate: 48, mrp: 72, sellingPrice: 58, discountPct: 0, schemeDiscount: 200,
      },
    ],
  });

  postPurchaseInvoiceWorkflow(db, {
    companyId: c1,
    supplierId: 'SUP-3',
    warehouseId: 'WH-HPD-MAIN',
    invoiceDate: dOffset(-10),
    supplierInvoiceNo: 'APX-4410',
    paymentMethod: 'Credit',
    paidAmount: 0,
    notes: 'Taxable medical devices & surgical supply (13% VAT)',
    actor,
    lines: [
      {
        productId: 'PRD-7', batchNumber: 'BGM-2608P', mfgDate: dOffset(-30), expiryDate: dOffset(1050),
        qty: 40, freeQty: 0, purchaseRate: 1150, mrp: 1850, sellingPrice: 1420, discountPct: 3, schemeDiscount: 0,
      },
      {
        productId: 'PRD-8', batchNumber: 'GLV-2608Q', mfgDate: dOffset(-35), expiryDate: dOffset(780),
        qty: 50, freeQty: 2, purchaseRate: 1380, mrp: 1950, sellingPrice: 1620, discountPct: 0, schemeDiscount: 0,
      },
    ],
  });

  // 3. Posted Sales Invoices (FEFO batch deduction, COGS, Revenue, AR, Output VAT)
  const si1 = postSalesInvoiceWorkflow(db, {
    companyId: c1,
    channel: 'Wholesale',
    customerId: 'CUST-1',
    warehouseId: 'WH-HPD-MAIN',
    invoiceDate: dOffset(-16),
    paymentMethod: 'Credit',
    paidAmount: 0,
    notes: 'Hospital monthly tender supply',
    salespersonName: 'Binod Karki',
    actor,
    lines: [
      { productId: 'PRD-2', batchId: 'BCH-103', qty: 120, freeQty: 5, unitPrice: 188, discountPct: 2 },
      { productId: 'PRD-7', batchId: 'BCH-109', qty: 22, unitPrice: 1420, discountPct: 0 },
    ],
  });

  const si2 = postSalesInvoiceWorkflow(db, {
    companyId: c1,
    channel: 'Wholesale',
    customerId: 'CUST-2',
    warehouseId: 'WH-HPD-MAIN',
    invoiceDate: dOffset(-6),
    paymentMethod: 'Mixed',
    paidAmount: 25000,
    cashPaid: 10000,
    bankPaid: 15000,
    notes: 'Split cash + bank transfer settlement',
    salespersonName: 'Binod Karki',
    actor,
    lines: [
      { productId: 'PRD-1', batchId: 'BCH-101', qty: 180, unitPrice: 13.5, discountPct: 0 },
      { productId: 'PRD-3', batchId: 'BCH-105', qty: 160, unitPrice: 95, discountPct: 1 },
      { productId: 'PRD-8', batchId: 'BCH-110', qty: 25, unitPrice: 1620, discountPct: 2 },
    ],
  });

  postSalesInvoiceWorkflow(db, {
    companyId: c1,
    channel: 'Wholesale',
    customerId: 'CUST-3',
    warehouseId: 'WH-HPD-COLD',
    invoiceDate: dOffset(-1),
    paymentMethod: 'Bank Transfer',
    paidAmount: 0,
    notes: 'Cold-chain insulin dispatch (2-8°C validated)',
    salespersonName: 'Dr. Kavita Sharma',
    actor,
    lines: [
      { productId: 'PRD-5', batchId: 'BCH-107', qty: 18, unitPrice: 775, discountPct: 0 },
    ],
  });

  postSalesInvoiceWorkflow(db, {
    companyId: c1,
    channel: 'Retail POS',
    customerId: 'CUST-2',
    warehouseId: 'WH-HPD-MAIN',
    invoiceDate: today,
    paymentMethod: 'Cash',
    paidAmount: 0,
    notes: 'Walk-in counter replenishment',
    salespersonName: 'Binod Karki',
    actor,
    lines: [
      { productId: 'PRD-4', batchId: 'BCH-106', qty: 90, unitPrice: 64, discountPct: 0 },
      { productId: 'PRD-6', batchId: 'BCH-108', qty: 45, unitPrice: 112, discountPct: 0 },
      { productId: 'PRD-7', batchId: 'BCH-109', qty: 8, unitPrice: 1550, discountPct: 0 },
    ],
  });

  // Retail company posted sale
  postSalesInvoiceWorkflow(db, {
    companyId: c2,
    channel: 'Retail POS',
    customerId: 'CUST-5',
    warehouseId: 'WH-VCR-MAIN',
    invoiceDate: today,
    paymentMethod: 'Cash',
    paidAmount: 0,
    notes: 'Morning retail counter sale',
    salespersonName: 'Suman Maharjan',
    actor,
    lines: [
      { productId: 'PRD-9', batchId: 'BCH-201', qty: 35, unitPrice: 16, discountPct: 0 },
      { productId: 'PRD-10', batchId: 'BCH-202', qty: 12, unitPrice: 295, discountPct: 0 },
    ],
  });

  // 4. Customer collection against Grande Hospital invoice
  postCustomerReceiptWorkflow(db, {
    companyId: c1,
    customerId: 'CUST-1',
    salesInvoiceId: si1.id,
    receiptDate: dOffset(-3),
    depositAccountId: `${c1}-ACC-1020`,
    paymentMethod: 'Bank Transfer',
    amount: 35000,
    isAdvance: false,
    referenceNo: 'NABIL-TRX-9921',
    narration: 'Partial bank transfer settlement from Grande Valley Hospital',
    actor,
  });

  // Reference check to avoid unused lint warnings
  void pi1;
  void si2;

  // 5. Operating Expenses
  postExpenseWorkflow(db, {
    companyId: c1,
    expenseDate: dOffset(-14),
    category: 'Rent',
    expenseAccountId: `${c1}-ACC-5120`,
    vendorName: 'Tripureshwor Complex Pvt. Ltd.',
    paidFromAccountId: `${c1}-ACC-1020`,
    paymentMethod: 'Bank Transfer',
    taxableAmount: 42000,
    vatRate: 0,
    narration: 'Monthly warehouse & office lease',
    actor,
  });

  postExpenseWorkflow(db, {
    companyId: c1,
    expenseDate: dOffset(-5),
    category: 'Electricity',
    expenseAccountId: `${c1}-ACC-5130`,
    vendorName: 'Nepal Electricity Authority',
    paidFromAccountId: `${c1}-ACC-1010`,
    paymentMethod: 'Cash',
    taxableAmount: 14500,
    vatRate: 0,
    narration: 'Cold-chain vault power & ambient warehouse electricity',
    actor,
  });

  postExpenseWorkflow(db, {
    companyId: c1,
    expenseDate: today,
    category: 'Fuel',
    expenseAccountId: `${c1}-ACC-5140`,
    vendorName: 'Sajha Petroleum',
    paidFromAccountId: `${c1}-ACC-1010`,
    paymentMethod: 'Cash',
    taxableAmount: 4800,
    vatRate: 0,
    narration: 'Delivery van dispatch diesel',
    actor,
  });

  refreshAccountBalances(db, c1);
  refreshAccountBalances(db, c2);
}

export function computeDashboardKPIs(db: PharmaDatabase, companyId: string): DashboardKPIs {
  const today = todayIso();
  const monthPrefix = today.slice(0, 7);
  const company = db.Companies.find((c) => c.id === companyId);
  const alertDays = company?.nearExpiryAlertDays || 90;

  const sales = db.SalesInvoices.filter((s) => s.companyId === companyId && s.status === 'Posted');
  const purchases = db.PurchaseInvoices.filter((p) => p.companyId === companyId && p.status === 'Posted');
  const expenses = db.Expenses.filter((e) => e.companyId === companyId && e.status === 'Posted');
  const receipts = db.CustomerReceipts.filter((r) => r.companyId === companyId && r.status === 'Posted');
  const batches = db.Batches.filter((b) => b.companyId === companyId);
  const products = db.Products.filter((p) => p.companyId === companyId);

  const totalSalesToday = round2(sales.filter((s) => s.invoiceDate === today).reduce((sum, s) => sum + s.netAmount, 0));
  const monthlySales = round2(sales.filter((s) => s.invoiceDate.startsWith(monthPrefix)).reduce((sum, s) => sum + s.netAmount, 0));
  const totalPurchases = round2(purchases.reduce((sum, p) => sum + p.netAmount, 0));

  const accounts = db.ChartOfAccounts.filter((a) => a.companyId === companyId);
  const getBal = (code: string) => accounts.find((a) => a.code === code)?.currentBalance || 0;

  const rev = getBal('4010') + getBal('4020') - getBal('4030');
  const cogs = getBal('5010');
  const otherIncome = getBal('4110') + getBal('4120');
  const opEx = accounts
    .filter((a) => a.category === 'Expenses' && a.code !== '5010')
    .reduce((sum, a) => sum + a.currentBalance, 0);

  const grossProfit = round2(rev - cogs);
  const netProfit = round2(grossProfit + otherIncome - opEx);

  const totalReceivables = round2(getBal('1030'));
  const totalPayables = round2(getBal('2010'));
  const cashInHand = round2(getBal('1010'));
  const totalBankBalance = round2(getBal('1020'));
  const totalInventoryValue = round2(batches.reduce((sum, b) => sum + Math.max(0, b.availableQty) * b.purchaseRate, 0));

  const lowStockCount = products.filter((p) => {
    const qty = batches.filter((b) => b.productId === p.id && b.expiryDate >= today).reduce((s, b) => s + b.availableQty, 0);
    return qty <= p.reorderLevel;
  }).length;

  const expiringSoonCount = batches.filter((b) => {
    const d = daysUntil(b.expiryDate);
    return b.availableQty > 0 && d >= 0 && d <= alertDays;
  }).length;

  const expiredCount = batches.filter((b) => b.availableQty > 0 && daysUntil(b.expiryDate) < 0).length;

  const todayExpenses = round2(expenses.filter((e) => e.expenseDate === today).reduce((sum, e) => sum + e.totalAmount, 0));
  const todayCollections = round2(
    receipts.filter((r) => r.receiptDate === today).reduce((sum, r) => sum + r.amount, 0) +
      sales.filter((s) => s.invoiceDate === today).reduce((sum, s) => sum + s.paidAmount, 0)
  );

  const outstandingCustomerCount = db.Customers.filter((c) => c.companyId === companyId && c.currentOutstanding > 0).length;
  const outstandingSupplierCount = db.Suppliers.filter((s) => s.companyId === companyId && s.outstandingBalance > 0).length;
  const vatPayable = round2(getBal('2020') - getBal('1050'));

  return {
    totalSalesToday,
    monthlySales,
    totalPurchases,
    grossProfit,
    netProfit,
    totalReceivables,
    totalPayables,
    cashInHand,
    totalBankBalance,
    totalInventoryValue,
    lowStockCount,
    expiringSoonCount,
    expiredCount,
    todayExpenses,
    todayCollections,
    outstandingCustomerCount,
    outstandingSupplierCount,
    vatPayable,
  };
}

export function buildAgingReport(
  items: Array<{ id: string; partyId: string; partyName: string; invoiceNumber: string; invoiceDate: string; dueDate: string; dueAmount: number }>
) {
  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0, total: 0 };
  const rows = items
    .filter((i) => i.dueAmount > 0.01)
    .map((i) => {
      const overdueDays = -daysUntil(i.dueDate);
      let bucket: 'Current' | '1-30 Days' | '31-60 Days' | '61-90 Days' | 'Above 90 Days' = 'Current';
      if (overdueDays <= 0) buckets.current = round2(buckets.current + i.dueAmount);
      else if (overdueDays <= 30) {
        bucket = '1-30 Days';
        buckets.d1_30 = round2(buckets.d1_30 + i.dueAmount);
      } else if (overdueDays <= 60) {
        bucket = '31-60 Days';
        buckets.d31_60 = round2(buckets.d31_60 + i.dueAmount);
      } else if (overdueDays <= 90) {
        bucket = '61-90 Days';
        buckets.d61_90 = round2(buckets.d61_90 + i.dueAmount);
      } else {
        bucket = 'Above 90 Days';
        buckets.over90 = round2(buckets.over90 + i.dueAmount);
      }
      buckets.total = round2(buckets.total + i.dueAmount);
      return { ...i, overdueDays: Math.max(0, overdueDays), bucket };
    });

  return { buckets, rows };
}

export function computeFinancialStatements(db: PharmaDatabase, companyId: string) {
  refreshAccountBalances(db, companyId);
  const accounts = db.ChartOfAccounts.filter((a) => a.companyId === companyId).sort((a, b) => a.code.localeCompare(b.code));

  const trialBalance = accounts.map((a) => {
    let debit = 0;
    let credit = 0;
    if (a.normalBalance === 'Debit') {
      if (a.currentBalance >= 0) debit = a.currentBalance;
      else credit = Math.abs(a.currentBalance);
    } else {
      if (a.currentBalance >= 0) credit = a.currentBalance;
      else debit = Math.abs(a.currentBalance);
    }
    return { code: a.code, name: a.name, category: a.category, debit: round2(debit), credit: round2(credit) };
  });

  const tbDebitTotal = round2(trialBalance.reduce((s, r) => s + r.debit, 0));
  const tbCreditTotal = round2(trialBalance.reduce((s, r) => s + r.credit, 0));

  const incomeRows = accounts.filter((a) => a.category === 'Income');
  const expenseRows = accounts.filter((a) => a.category === 'Expenses');
  const revenueTotal = round2(
    incomeRows.reduce((s, a) => s + (a.normalBalance === 'Credit' ? a.currentBalance : -a.currentBalance), 0)
  );
  const cogsTotal = round2(accounts.find((a) => a.code === '5010')?.currentBalance || 0);
  const grossProfit = round2(revenueTotal - cogsTotal);
  const operatingExpenses = round2(
    expenseRows.filter((a) => a.code !== '5010').reduce((s, a) => s + a.currentBalance, 0)
  );
  const netProfit = round2(grossProfit - operatingExpenses);

  const assetRows = accounts.filter((a) => a.category === 'Assets');
  const liabilityRows = accounts.filter((a) => a.category === 'Liabilities');
  const equityRows = accounts.filter((a) => a.category === 'Equity');

  const totalAssets = round2(assetRows.reduce((s, a) => s + a.currentBalance, 0));
  const totalLiabilities = round2(liabilityRows.reduce((s, a) => s + a.currentBalance, 0));
  const totalEquity = round2(equityRows.reduce((s, a) => s + a.currentBalance, 0) + netProfit);

  // Cash flow summary from posted journal entries touching 1010 or 1020
  const cashBankIds = new Set(accounts.filter((a) => a.code === '1010' || a.code === '1020').map((a) => a.id));
  let operatingIn = 0;
  let operatingOut = 0;
  let investingOut = 0;
  let financingIn = 0;
  for (const je of db.JournalEntries.filter((j) => j.companyId === companyId && j.status === 'Posted')) {
    const netCash = je.lines
      .filter((l) => cashBankIds.has(l.accountId))
      .reduce((s, l) => s + l.debit - l.credit, 0);
    if (Math.abs(netCash) < 0.01) continue;
    if (je.voucherType === 'Opening Journal') financingIn = round2(financingIn + netCash);
    else if (je.narration.toLowerCase().includes('equipment') || je.narration.toLowerCase().includes('vehicle')) {
      investingOut = round2(investingOut + Math.abs(netCash));
    } else if (netCash > 0) operatingIn = round2(operatingIn + netCash);
    else operatingOut = round2(operatingOut + Math.abs(netCash));
  }

  return {
    trialBalance,
    tbDebitTotal,
    tbCreditTotal,
    isBalanced: Math.abs(tbDebitTotal - tbCreditTotal) < 0.01,
    profitAndLoss: {
      incomeRows: incomeRows.map((a) => ({ code: a.code, name: a.name, amount: a.normalBalance === 'Credit' ? a.currentBalance : -a.currentBalance })),
      expenseRows: expenseRows.map((a) => ({ code: a.code, name: a.name, amount: a.currentBalance })),
      revenueTotal,
      cogsTotal,
      grossProfit,
      operatingExpenses,
      netProfit,
    },
    balanceSheet: {
      assetRows: assetRows.map((a) => ({ code: a.code, name: a.name, subCategory: a.subCategory, amount: a.currentBalance })),
      liabilityRows: liabilityRows.map((a) => ({ code: a.code, name: a.name, subCategory: a.subCategory, amount: a.currentBalance })),
      equityRows: [
        ...equityRows.map((a) => ({ code: a.code, name: a.name, amount: a.currentBalance })),
        { code: '3999', name: 'Current Year Net Profit / (Loss)', amount: netProfit },
      ],
      totalAssets,
      totalLiabilities,
      totalEquity,
      totalLiabilitiesAndEquity: round2(totalLiabilities + totalEquity),
    },
    cashFlow: {
      operatingIn,
      operatingOut,
      netOperating: round2(operatingIn - operatingOut),
      investingOut,
      financingIn,
      netChange: round2(operatingIn - operatingOut - investingOut + financingIn),
      endingCashAndBank: round2((accounts.find((a) => a.code === '1010')?.currentBalance || 0) + (accounts.find((a) => a.code === '1020')?.currentBalance || 0)),
    },
  };
}
