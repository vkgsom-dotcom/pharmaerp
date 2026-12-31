import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  createLocalBackup,
  listLocalBackups,
  loadDatabase,
  restoreLocalBackup,
  runDatabaseHealthCheck,
  withDbLock,
} from './server/database.ts';
import {
  addAuditLog,
  bootstrapPostedSampleTransactions,
  buildAgingReport,
  computeDashboardKPIs,
  computeFinancialStatements,
  findAccountByCode,
  getFefoBatches,
  nextDocNumber,
  postCustomerReceiptWorkflow,
  postExpenseWorkflow,
  postJournalEntry,
  postPurchaseInvoiceWorkflow,
  postPurchaseReturnWorkflow,
  postSalesInvoiceWorkflow,
  postSalesReturnWorkflow,
  postSupplierPaymentWorkflow,
  recordStockMovement,
  refreshAccountBalances,
  reverseJournalEntry,
  round2,
} from './server/engine.ts';
import {
  hasPermission,
  hashPassword,
  signSessionToken,
  toSafeUser,
  verifyPassword,
  verifySessionToken,
} from './server/auth.ts';
import { buildInitialCoa, createNumberSequences } from './server/seed.ts';
import { generateGoogleAppsScript } from './server/gasGenerator.ts';
import { SHEET_NAMES } from './src/shared/types.ts';
import type { PermissionAction, RoleName, SafeUser } from './src/shared/types.ts';

const PORT = Number(process.env.PORT || 3000);

// Initialize centralized database and ensure sample transactions are posted through the accounting engine
const initialDb = loadDatabase();
withDbLock((db) => {
  bootstrapPostedSampleTransactions(db);
}).catch((err) => console.error('Bootstrap warning:', err));

void initialDb;

const app = express();
app.use(express.json({ limit: '5mb' }));

// Attach authenticated user context if valid Bearer token is present
declare global {
  namespace Express {
    interface Request {
      authUser?: SafeUser;
      activeCompanyId?: string;
    }
  }
}

function getBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const token = getBearerToken(req);
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const db = loadDatabase();
  const user = db.Users.find((u) => u.id === payload.userId && u.status === 'Active');
  if (!user) {
    res.status(401).json({ error: 'Session user is inactive or missing.' });
    return;
  }
  req.authUser = toSafeUser(user);

  const requestedCompany =
    (typeof req.headers['x-company-id'] === 'string' && req.headers['x-company-id']) ||
    (typeof req.query.companyId === 'string' && req.query.companyId) ||
    user.companyId;

  const isSuper = user.roleName === 'Super Admin';
  if (!isSuper && !user.allowedCompanyIds.includes(requestedCompany)) {
    res.status(403).json({ error: 'You do not have access to this company.' });
    return;
  }
  req.activeCompanyId = requestedCompany;
  next();
}

function requirePerm(moduleName: string, action: PermissionAction) {
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!hasPermission(req.authUser.roleName, moduleName, action)) {
      res.status(403).json({ error: `Role '${req.authUser.roleName}' cannot perform '${action}' on '${moduleName}'.` });
      return;
    }
    next();
  };
}

function safeError(res: express.Response, err: unknown, status = 400): void {
  const msg = err instanceof Error ? err.message : 'Unexpected server error';
  res.status(status).json({ error: msg });
}

// ============================================================================
// PUBLIC AUTH & SETUP ROUTES
// ============================================================================
app.get('/api/auth/status', (_req, res) => {
  const db = loadDatabase();
  const settings = db.AppSettings[0];
  const envConfigured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
  res.json({
    needsSetup: !settings.adminClaimed && !envConfigured,
    adminEmail: db.Users.find((u) => u.roleName === 'Super Admin')?.email || 'admin@pharmaflow.erp',
    applicationName: settings.applicationName,
    databaseVersion: settings.databaseVersion,
    worksheetCount: SHEET_NAMES.length,
  });
});

app.post('/api/auth/setup', async (req, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      email: z.string().email(),
      password: z.string().min(6).max(128),
    });
    const parsed = schema.parse(req.body);
    const envConfigured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);

    const result = await withDbLock((db) => {
      const settings = db.AppSettings[0];
      if (settings.adminClaimed || envConfigured) {
        throw new Error('Administrator account has already been initialized. Please sign in.');
      }
      const admin = db.Users.find((u) => u.roleName === 'Super Admin');
      if (!admin) throw new Error('Super Admin record missing.');
      const { hash, salt } = hashPassword(parsed.password);
      admin.fullName = parsed.fullName.trim();
      admin.email = parsed.email.trim().toLowerCase();
      admin.passwordHash = hash;
      admin.salt = salt;
      admin.lastLoginAt = new Date().toISOString();
      admin.updatedAt = new Date().toISOString();
      settings.adminClaimed = true;
      settings.updatedAt = new Date().toISOString();

      addAuditLog(db, admin.companyId, admin, 'ADMIN_SETUP', 'Auth', admin.id, `Initialized Super Admin account (${admin.email})`);
      return { token: signSessionToken(admin), user: toSafeUser(admin) };
    });

    res.json(result);
  } catch (err) {
    safeError(res, err, 400);
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    });
    const { email, password } = schema.parse(req.body);
    const normalizedEmail = email.trim().toLowerCase();

    const result = await withDbLock((db) => {
      const user = db.Users.find((u) => u.email.toLowerCase() === normalizedEmail);
      if (!user || user.status !== 'Active') {
        throw new Error('Invalid email or password.');
      }

      // Configured process.env.ADMIN_PASSWORD always overrides Super Admin fallback hash
      const envAdminPass = process.env.ADMIN_PASSWORD;
      let valid = false;
      if (user.roleName === 'Super Admin' && envAdminPass && envAdminPass.trim().length > 0) {
        const a = Buffer.from(password);
        const b = Buffer.from(envAdminPass);
        valid = a.length === b.length && crypto.timingSafeEqual(a, b);
      } else {
        valid = verifyPassword(password, user.passwordHash, user.salt);
      }

      if (!valid) {
        throw new Error('Invalid email or password.');
      }

      user.lastLoginAt = new Date().toISOString();
      addAuditLog(db, user.companyId, user, 'LOGIN', 'Auth', user.id, `Signed in as ${user.roleName}`);
      return { token: signSessionToken(user), user: toSafeUser(user) };
    });

    res.json(result);
  } catch (err) {
    safeError(res, err, 401);
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.authUser, activeCompanyId: req.activeCompanyId });
});

// ============================================================================
// BOOTSTRAP SNAPSHOT (COMPANY-ISOLATED)
// ============================================================================
app.get('/api/bootstrap', requireAuth, (req, res) => {
  const db = loadDatabase();
  const companyId = req.activeCompanyId!;
  const isSuper = req.authUser!.roleName === 'Super Admin';
  const visibleCompanies = isSuper
    ? db.Companies
    : db.Companies.filter((c) => req.authUser!.allowedCompanyIds.includes(c.id));

  refreshAccountBalances(db, companyId);
  const kpis = computeDashboardKPIs(db, companyId);
  const financials = computeFinancialStatements(db, companyId);
  const settings = db.AppSettings[0];

  const today = new Date().toISOString().slice(0, 10);
  const arAging = buildAgingReport(
    db.SalesInvoices.filter((i) => i.companyId === companyId && i.dueAmount > 0).map((i) => ({
      id: i.id,
      partyId: i.customerId,
      partyName: i.customerName,
      invoiceNumber: i.invoiceNumber,
      invoiceDate: i.invoiceDate,
      dueDate: i.dueDate,
      dueAmount: i.dueAmount,
    }))
  );
  const apAging = buildAgingReport(
    db.PurchaseInvoices.filter((i) => i.companyId === companyId && i.dueAmount > 0).map((i) => ({
      id: i.id,
      partyId: i.supplierId,
      partyName: i.supplierName,
      invoiceNumber: i.invoiceNumber,
      invoiceDate: i.invoiceDate,
      dueDate: i.dueDate,
      dueAmount: i.dueAmount,
    }))
  );

  // Build trend charts from actual posted transactions grouped by month
  const salesByMonth = new Map<string, number>();
  const purchasesByMonth = new Map<string, number>();
  const expensesByMonth = new Map<string, number>();
  for (const s of db.SalesInvoices.filter((x) => x.companyId === companyId && x.status === 'Posted')) {
    const m = s.invoiceDate.slice(0, 7);
    salesByMonth.set(m, round2((salesByMonth.get(m) || 0) + s.netAmount));
  }
  for (const p of db.PurchaseInvoices.filter((x) => x.companyId === companyId && x.status === 'Posted')) {
    const m = p.invoiceDate.slice(0, 7);
    purchasesByMonth.set(m, round2((purchasesByMonth.get(m) || 0) + p.netAmount));
  }
  for (const e of db.Expenses.filter((x) => x.companyId === companyId && x.status === 'Posted')) {
    const m = e.expenseDate.slice(0, 7);
    expensesByMonth.set(m, round2((expensesByMonth.get(m) || 0) + e.totalAmount));
  }
  const months = Array.from(new Set([...salesByMonth.keys(), ...purchasesByMonth.keys(), ...expensesByMonth.keys(), today.slice(0, 7)])).sort();
  const monthlySeries = months.map((month) => {
    const sales = salesByMonth.get(month) || 0;
    const purchases = purchasesByMonth.get(month) || 0;
    const expenses = expensesByMonth.get(month) || 0;
    return {
      month,
      sales,
      purchases,
      expenses,
      profit: round2(sales - purchases * 0.72 - expenses),
    };
  });

  // Top-selling products
  const prodTotals = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const si of db.SalesInvoices.filter((x) => x.companyId === companyId && x.status === 'Posted')) {
    for (const line of si.lines) {
      const prev = prodTotals.get(line.productId) || { name: line.productName, qty: 0, revenue: 0 };
      prev.qty += line.qty;
      prev.revenue = round2(prev.revenue + line.netAmount);
      prodTotals.set(line.productId, prev);
    }
  }
  const topProducts = Array.from(prodTotals.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 6);

  // Top customers & suppliers
  const custTotals = new Map<string, { name: string; total: number; outstanding: number }>();
  for (const si of db.SalesInvoices.filter((x) => x.companyId === companyId && x.status === 'Posted')) {
    const prev = custTotals.get(si.customerId) || { name: si.customerName, total: 0, outstanding: 0 };
    prev.total = round2(prev.total + si.netAmount);
    prev.outstanding = round2(prev.outstanding + si.dueAmount);
    custTotals.set(si.customerId, prev);
  }
  const topCustomers = Array.from(custTotals.values()).sort((a, b) => b.total - a.total).slice(0, 5);

  const supTotals = new Map<string, { name: string; total: number; outstanding: number }>();
  for (const pi of db.PurchaseInvoices.filter((x) => x.companyId === companyId && x.status === 'Posted')) {
    const prev = supTotals.get(pi.supplierId) || { name: pi.supplierName, total: 0, outstanding: 0 };
    prev.total = round2(prev.total + pi.netAmount);
    prev.outstanding = round2(prev.outstanding + pi.dueAmount);
    supTotals.set(pi.supplierId, prev);
  }
  const topSuppliers = Array.from(supTotals.values()).sort((a, b) => b.total - a.total).slice(0, 5);

  // Consolidated multi-company snapshot for Super Admin
  const consolidated = isSuper
    ? db.Companies.map((c) => {
        refreshAccountBalances(db, c.id);
        const ck = computeDashboardKPIs(db, c.id);
        return { companyId: c.id, companyName: c.name, code: c.code, ...ck };
      })
    : [];

  res.json({
    activeCompanyId: companyId,
    companies: visibleCompanies,
    branches: db.Branches.filter((b) => b.companyId === companyId),
    warehouses: db.Warehouses.filter((w) => w.companyId === companyId),
    products: db.Products.filter((p) => p.companyId === companyId),
    categories: db.ProductCategories.filter((c) => c.companyId === companyId),
    manufacturers: db.Manufacturers.filter((m) => m.companyId === companyId),
    units: db.Units.filter((u) => u.companyId === companyId),
    batches: db.Batches.filter((b) => b.companyId === companyId),
    stockLedger: db.StockLedger.filter((s) => s.companyId === companyId).slice(0, 250),
    customers: db.Customers.filter((c) => c.companyId === companyId),
    suppliers: db.Suppliers.filter((s) => s.companyId === companyId),
    purchaseOrders: db.PurchaseOrders.filter((p) => p.companyId === companyId),
    purchaseInvoices: db.PurchaseInvoices.filter((p) => p.companyId === companyId),
    purchaseReturns: db.PurchaseReturns.filter((p) => p.companyId === companyId),
    salesOrders: db.SalesOrders.filter((s) => s.companyId === companyId),
    salesInvoices: db.SalesInvoices.filter((s) => s.companyId === companyId),
    salesReturns: db.SalesReturns.filter((s) => s.companyId === companyId),
    chartOfAccounts: db.ChartOfAccounts.filter((a) => a.companyId === companyId).sort((a, b) => a.code.localeCompare(b.code)),
    journalEntries: db.JournalEntries.filter((j) => j.companyId === companyId).slice(0, 200),
    generalLedger: db.GeneralLedger.filter((g) => g.companyId === companyId).slice(-300).reverse(),
    paymentVouchers: db.PaymentVouchers.filter((v) => v.companyId === companyId),
    receiptVouchers: db.ReceiptVouchers.filter((v) => v.companyId === companyId),
    contraVouchers: db.ContraVouchers.filter((v) => v.companyId === companyId),
    cashAccounts: db.CashAccounts.filter((c) => c.companyId === companyId),
    bankAccounts: db.BankAccounts.filter((b) => b.companyId === companyId),
    bankTransactions: db.BankTransactions.filter((t) => t.companyId === companyId),
    expenses: db.Expenses.filter((e) => e.companyId === companyId),
    taxRecords: db.TaxRecords.filter((t) => t.companyId === companyId),
    customerReceipts: db.CustomerReceipts.filter((r) => r.companyId === companyId),
    supplierPayments: db.SupplierPayments.filter((p) => p.companyId === companyId),
    creditNotes: db.CreditNotes.filter((n) => n.companyId === companyId),
    debitNotes: db.DebitNotes.filter((n) => n.companyId === companyId),
    fiscalYears: db.FiscalYears.filter((f) => f.companyId === companyId),
    roles: db.Roles,
    users: isSuper ? db.Users.map(toSafeUser) : db.Users.filter((u) => u.companyId === companyId).map(toSafeUser),
    auditLogs: db.AuditLogs.filter((a) => isSuper || a.companyId === companyId).slice(0, 150),
    appSettings: settings,
    kpis,
    financials,
    arAging,
    apAging,
    monthlySeries,
    topProducts,
    topCustomers,
    topSuppliers,
    consolidated,
    worksheetNames: SHEET_NAMES,
  });
});

// ============================================================================
// COMPANIES
// ============================================================================
app.post('/api/companies', requireAuth, requirePerm('companies', 'Create'), async (req, res) => {
  try {
    const schema = z.object({
      code: z.string().min(2).max(10),
      name: z.string().min(2).max(120),
      legalName: z.string().min(2).max(150).optional(),
      panVatNumber: z.string().min(3).max(30),
      ddaLicenseNo: z.string().optional(),
      address: z.string().min(2),
      city: z.string().min(2),
      email: z.string().email(),
      phone: z.string().min(5),
      website: z.string().optional(),
      vatRate: z.number().min(0).max(30).default(13),
      invoicePrefix: z.string().min(2).max(8),
      nearExpiryAlertDays: z.number().int().min(7).max(365).default(90),
    });
    const parsed = schema.parse(req.body);
    const created = await withDbLock((db) => {
      const now = new Date().toISOString();
      const id = `COMP-${parsed.code.toUpperCase()}`;
      if (db.Companies.some((c) => c.id === id)) throw new Error(`Company code ${parsed.code} already exists.`);
      const company = {
        id,
        code: parsed.code.toUpperCase(),
        name: parsed.name.trim(),
        legalName: parsed.legalName || parsed.name.trim(),
        panVatNumber: parsed.panVatNumber.trim(),
        ddaLicenseNo: parsed.ddaLicenseNo || '',
        address: parsed.address.trim(),
        city: parsed.city.trim(),
        country: 'Nepal',
        email: parsed.email.trim(),
        phone: parsed.phone.trim(),
        website: parsed.website || '',
        logoUrl: '',
        currency: 'NPR',
        fiscalYearLabel: db.Companies[0]?.fiscalYearLabel || '2083/84',
        fiscalStartDate: `${new Date().getFullYear()}-07-16`,
        fiscalEndDate: `${new Date().getFullYear() + 1}-07-15`,
        vatRate: parsed.vatRate,
        invoicePrefix: parsed.invoicePrefix.toUpperCase(),
        nearExpiryAlertDays: parsed.nearExpiryAlertDays,
        status: 'Active' as const,
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      };
      db.Companies.push(company);
      db.ChartOfAccounts.push(...buildInitialCoa(id, now, req.authUser!.fullName));
      db.NumberSequences.push(...createNumberSequences(id, company.invoicePrefix, now, req.authUser!.fullName));
      db.Warehouses.push({
        id: `WH-${company.code}-MAIN`,
        companyId: id,
        code: 'WH-01',
        name: `${company.name} Main Warehouse`,
        branchId: `BR-${company.code}-01`,
        location: company.address,
        coldChain: false,
        status: 'Active',
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      });
      db.CashAccounts.push({
        id: `CASH-${company.code}-01`,
        companyId: id,
        code: 'CSH-01',
        name: 'Main Cash Box',
        ledgerAccountId: `${id}-ACC-1010`,
        custodian: req.authUser!.fullName,
        openingBalance: 0,
        currentBalance: 0,
        status: 'Active',
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      });
      db.BankAccounts.push({
        id: `BNK-${company.code}-01`,
        companyId: id,
        code: 'BNK-01',
        bankName: 'Primary Operating Bank',
        accountName: company.name,
        accountNumber: 'PENDING',
        branchName: company.city,
        ledgerAccountId: `${id}-ACC-1020`,
        openingBalance: 0,
        currentBalance: 0,
        reconciledBalance: 0,
        status: 'Active',
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      });
      const admin = db.Users.find((u) => u.id === req.authUser!.id);
      if (admin && !admin.allowedCompanyIds.includes(id)) admin.allowedCompanyIds.push(id);
      addAuditLog(db, id, req.authUser!, 'COMPANY_CREATE', 'Companies', id, `Created company ${company.name} with Chart of Accounts & default warehouse`);
      return company;
    });
    res.status(201).json(created);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// PRODUCTS & MASTER DATA
// ============================================================================
app.post('/api/products', requireAuth, requirePerm('products', 'Create'), async (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(160),
      genericName: z.string().min(1).max(160),
      brandName: z.string().optional(),
      composition: z.string().optional(),
      manufacturerName: z.string().optional(),
      categoryName: z.string().optional(),
      dosageForm: z.string().min(2),
      strength: z.string().optional(),
      packSize: z.string().optional(),
      baseUnit: z.string().min(1),
      barcode: z.string().optional(),
      skuCode: z.string().optional(),
      hsnCode: z.string().optional(),
      purchasePrice: z.number().min(0),
      mrp: z.number().min(0),
      wholesalePrice: z.number().min(0),
      retailPrice: z.number().min(0),
      vatRate: z.number().min(0).max(30).default(0),
      minStockLevel: z.number().min(0).default(20),
      maxStockLevel: z.number().min(0).default(1000),
      reorderLevel: z.number().min(0).default(50),
      unitConversions: z.array(z.object({ unitName: z.string().min(1), factorToBase: z.number().positive() })).optional(),
    });
    const p = schema.parse(req.body);
    const created = await withDbLock((db) => {
      const companyId = req.activeCompanyId!;
      const now = new Date().toISOString();
      const count = db.Products.filter((x) => x.companyId === companyId).length + 1001;
      const product = {
        id: `PRD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        companyId,
        code: `MED-${count}`,
        name: p.name.trim(),
        genericName: p.genericName.trim(),
        brandName: p.brandName || p.name.trim(),
        composition: p.composition || p.genericName.trim(),
        manufacturerId: 'MFG-CUSTOM',
        manufacturerName: p.manufacturerName || 'General Manufacturer',
        categoryId: 'CAT-CUSTOM',
        categoryName: p.categoryName || 'General Medicine',
        dosageForm: p.dosageForm as any,
        strength: p.strength || '-',
        packSize: p.packSize || '-',
        baseUnit: p.baseUnit,
        unitConversions: p.unitConversions?.length ? p.unitConversions : [{ unitName: p.baseUnit, factorToBase: 1 }],
        barcode: p.barcode || '',
        skuCode: p.skuCode || `SKU-${count}`,
        hsnCode: p.hsnCode || '30049099',
        purchasePrice: p.purchasePrice,
        costPrice: p.purchasePrice,
        mrp: p.mrp,
        wholesalePrice: p.wholesalePrice,
        retailPrice: p.retailPrice,
        vatCategory: (p.vatRate > 0 ? 'Taxable (13%)' : 'Exempt (0%)') as 'Taxable (13%)' | 'Exempt (0%)',
        vatRate: p.vatRate,
        minStockLevel: p.minStockLevel,
        maxStockLevel: p.maxStockLevel,
        reorderLevel: p.reorderLevel,
        status: 'Active' as const,
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      };
      db.Products.unshift(product);
      addAuditLog(db, companyId, req.authUser!, 'PRODUCT_CREATE', 'Products', product.id, `Added product ${product.name} (${product.code})`);
      return product;
    });
    res.status(201).json(created);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// CUSTOMERS & SUPPLIERS
// ============================================================================
app.post('/api/customers', requireAuth, requirePerm('receivables', 'Create'), async (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(140),
      customerType: z.string().min(2),
      panVatNumber: z.string().optional(),
      address: z.string().min(2),
      contactPerson: z.string().optional(),
      mobile: z.string().optional(),
      email: z.string().optional(),
      creditLimit: z.number().min(0).default(100000),
      creditDays: z.number().int().min(0).default(30),
    });
    const c = schema.parse(req.body);
    const created = await withDbLock((db) => {
      const companyId = req.activeCompanyId!;
      const now = new Date().toISOString();
      const idx = db.Customers.filter((x) => x.companyId === companyId).length + 1;
      const customer = {
        id: `CUST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        companyId,
        code: `C-${String(idx).padStart(4, '0')}`,
        name: c.name.trim(),
        customerType: c.customerType as any,
        panVatNumber: c.panVatNumber || '',
        address: c.address,
        contactPerson: c.contactPerson || '',
        mobile: c.mobile || '',
        email: c.email || '',
        creditLimit: c.creditLimit,
        creditDays: c.creditDays,
        openingBalance: 0,
        currentOutstanding: 0,
        status: 'Active' as const,
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      };
      db.Customers.unshift(customer);
      addAuditLog(db, companyId, req.authUser!, 'CUSTOMER_CREATE', 'AR', customer.id, `Created customer ${customer.name}`);
      return customer;
    });
    res.status(201).json(created);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/suppliers', requireAuth, requirePerm('payables', 'Create'), async (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(140),
      panVatNumber: z.string().optional(),
      address: z.string().min(2),
      contactPerson: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().optional(),
      bankDetails: z.string().optional(),
      creditLimit: z.number().min(0).default(500000),
      creditDays: z.number().int().min(0).default(30),
    });
    const s = schema.parse(req.body);
    const created = await withDbLock((db) => {
      const companyId = req.activeCompanyId!;
      const now = new Date().toISOString();
      const idx = db.Suppliers.filter((x) => x.companyId === companyId).length + 1;
      const supplier = {
        id: `SUP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        companyId,
        code: `S-${String(idx).padStart(4, '0')}`,
        name: s.name.trim(),
        panVatNumber: s.panVatNumber || '',
        address: s.address,
        contactPerson: s.contactPerson || '',
        phone: s.phone || '',
        email: s.email || '',
        bankDetails: s.bankDetails || '',
        openingBalance: 0,
        creditLimit: s.creditLimit,
        creditDays: s.creditDays,
        outstandingBalance: 0,
        status: 'Active' as const,
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      };
      db.Suppliers.unshift(supplier);
      addAuditLog(db, companyId, req.authUser!, 'SUPPLIER_CREATE', 'AP', supplier.id, `Created supplier ${supplier.name}`);
      return supplier;
    });
    res.status(201).json(created);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// INVENTORY, FEFO, ADJUSTMENTS & TRANSFERS
// ============================================================================
app.get('/api/inventory/fefo/:productId', requireAuth, (req, res) => {
  const db = loadDatabase();
  const warehouseId = typeof req.query.warehouseId === 'string' ? req.query.warehouseId : undefined;
  const batches = getFefoBatches(db, req.activeCompanyId!, String(req.params.productId), warehouseId);
  res.json({ batches });
});

app.post('/api/inventory/adjust', requireAuth, requirePerm('inventory', 'Edit'), async (req, res) => {
  try {
    const schema = z.object({
      batchId: z.string().min(1),
      adjustmentType: z.enum(['Stock Adjustment', 'Damage Stock', 'Expired Stock']),
      qtyDelta: z.number(),
      reason: z.string().min(2),
    });
    const a = schema.parse(req.body);
    const result = await withDbLock((db) => {
      const companyId = req.activeCompanyId!;
      const batch = db.Batches.find((b) => b.id === a.batchId && b.companyId === companyId);
      if (!batch) throw new Error('Batch not found.');
      const effectiveDelta = a.adjustmentType === 'Stock Adjustment' ? a.qtyDelta : -Math.abs(a.qtyDelta);
      if (batch.availableQty + effectiveDelta < 0) {
        throw new Error(`Adjustment would make stock negative (current: ${batch.availableQty}).`);
      }
      batch.availableQty = round2(batch.availableQty + effectiveDelta);
      batch.updatedAt = new Date().toISOString();
      batch.updatedBy = req.authUser!.fullName;
      const refNo = `ADJ-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      recordStockMovement(db, {
        companyId,
        txDate: new Date().toISOString().slice(0, 10),
        txType: a.adjustmentType,
        referenceNo: refNo,
        batch,
        qtyIn: effectiveDelta > 0 ? effectiveDelta : 0,
        qtyOut: effectiveDelta < 0 ? Math.abs(effectiveDelta) : 0,
        unitCost: batch.purchaseRate,
        narration: a.reason,
        actor: req.authUser!.fullName,
      });

      // Automatically post Expired / Damaged stock write-off to P&L!
      if ((a.adjustmentType === 'Damage Stock' || a.adjustmentType === 'Expired Stock') && effectiveDelta < 0) {
        const lossVal = round2(Math.abs(effectiveDelta) * batch.purchaseRate);
        if (lossVal > 0) {
          const lossAcc = findAccountByCode(db, companyId, '5200');
          const invAcc = findAccountByCode(db, companyId, '1040');
          postJournalEntry(db, {
            companyId,
            voucherType: 'Adjustment Journal',
            txDate: new Date().toISOString().slice(0, 10),
            referenceNo: refNo,
            narration: `${a.adjustmentType} write-off (${batch.batchNumber}): ${a.reason}`,
            lines: [
              { accountId: lossAcc.id, debit: lossVal, credit: 0, narration: a.reason },
              { accountId: invAcc.id, debit: 0, credit: lossVal, narration: `Batch ${batch.batchNumber} reduction` },
            ],
            actor: req.authUser!.fullName,
          });
        }
      }
      refreshAccountBalances(db, companyId);
      addAuditLog(db, companyId, req.authUser!, 'STOCK_ADJUST', 'Inventory', batch.id, `${a.adjustmentType} on ${batch.batchNumber} (${effectiveDelta})`);
      return batch;
    });
    res.json(result);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/inventory/transfer', requireAuth, requirePerm('inventory', 'Edit'), async (req, res) => {
  try {
    const schema = z.object({
      batchId: z.string().min(1),
      targetWarehouseId: z.string().min(1),
      qty: z.number().positive(),
      reason: z.string().optional(),
    });
    const t = schema.parse(req.body);
    const result = await withDbLock((db) => {
      const companyId = req.activeCompanyId!;
      const src = db.Batches.find((b) => b.id === t.batchId && b.companyId === companyId);
      if (!src) throw new Error('Source batch not found.');
      const destWh = db.Warehouses.find((w) => w.id === t.targetWarehouseId && w.companyId === companyId);
      if (!destWh) throw new Error('Target warehouse not found.');
      if (src.warehouseId === destWh.id) throw new Error('Source and target warehouses must differ.');
      if (t.qty > src.availableQty) throw new Error(`Only ${src.availableQty} units available in source batch.`);

      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      const refNo = `TRF-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      src.availableQty = round2(src.availableQty - t.qty);
      recordStockMovement(db, {
        companyId,
        txDate: today,
        txType: 'Warehouse Transfer Out',
        referenceNo: refNo,
        batch: src,
        qtyIn: 0,
        qtyOut: t.qty,
        unitCost: src.purchaseRate,
        narration: `Transfer to ${destWh.name}`,
        actor: req.authUser!.fullName,
      });

      let dest = db.Batches.find(
        (b) => b.companyId === companyId && b.productId === src.productId && b.batchNumber === src.batchNumber && b.warehouseId === destWh.id
      );
      if (!dest) {
        dest = {
          ...src,
          id: `BCH-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          warehouseId: destWh.id,
          warehouseName: destWh.name,
          qtyReceived: t.qty,
          freeQty: 0,
          availableQty: t.qty,
          createdAt: now,
          updatedAt: now,
          createdBy: req.authUser!.fullName,
          updatedBy: req.authUser!.fullName,
        };
        db.Batches.unshift(dest);
      } else {
        dest.availableQty = round2(dest.availableQty + t.qty);
      }
      recordStockMovement(db, {
        companyId,
        txDate: today,
        txType: 'Warehouse Transfer In',
        referenceNo: refNo,
        batch: dest,
        qtyIn: t.qty,
        qtyOut: 0,
        unitCost: src.purchaseRate,
        narration: `Received from ${src.warehouseName}`,
        actor: req.authUser!.fullName,
      });
      addAuditLog(db, companyId, req.authUser!, 'STOCK_TRANSFER', 'Inventory', refNo, `Transferred ${t.qty} of ${src.batchNumber} to ${destWh.name}`);
      return { source: src, destination: dest };
    });
    res.json(result);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// PURCHASES & RETURNS
// ============================================================================
app.post('/api/purchases/invoices', requireAuth, requirePerm('purchases', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      supplierId: z.string().min(1),
      warehouseId: z.string().min(1),
      invoiceDate: z.string().min(8),
      supplierInvoiceNo: z.string().min(1),
      paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Online Payment', 'Credit', 'Mixed', 'Other']),
      paidAmount: z.number().min(0).default(0),
      notes: z.string().optional().default(''),
      idempotencyKey: z.string().optional(),
      lines: z.array(
        z.object({
          productId: z.string().min(1),
          batchNumber: z.string().min(1),
          mfgDate: z.string().min(8),
          expiryDate: z.string().min(8),
          qty: z.number().positive(),
          freeQty: z.number().min(0).default(0),
          purchaseRate: z.number().positive(),
          mrp: z.number().min(0),
          sellingPrice: z.number().min(0),
          discountPct: z.number().min(0).max(100).default(0),
          schemeDiscount: z.number().min(0).default(0),
        })
      ).min(1),
    });
    const parsed = schema.parse(req.body);
    const inv = await withDbLock((db) => {
      const created = postPurchaseInvoiceWorkflow(db, {
        ...parsed,
        companyId: req.activeCompanyId!,
        actor: req.authUser!.fullName,
      });
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'PURCHASE_POST', 'Purchases', created.id, `Posted ${created.invoiceNumber} (${created.supplierName}) — NPR ${created.netAmount}`);
      return created;
    });
    res.status(201).json(inv);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/purchases/returns', requireAuth, requirePerm('purchases', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      purchaseInvoiceId: z.string().min(1),
      batchNumber: z.string().min(1),
      qty: z.number().positive(),
      returnDate: z.string().min(8),
      reason: z.string().min(2),
    });
    const parsed = schema.parse(req.body);
    const ret = await withDbLock((db) => {
      const created = postPurchaseReturnWorkflow(db, {
        ...parsed,
        companyId: req.activeCompanyId!,
        actor: req.authUser!.fullName,
      });
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'PURCHASE_RETURN', 'Purchases', created.id, `Posted purchase return ${created.returnNumber}`);
      return created;
    });
    res.status(201).json(ret);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// SALES, POS & RETURNS
// ============================================================================
app.post('/api/sales/invoices', requireAuth, requirePerm('sales', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      channel: z.enum(['Wholesale', 'Retail POS']),
      customerId: z.string().min(1),
      warehouseId: z.string().min(1),
      invoiceDate: z.string().min(8),
      paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Online Payment', 'Credit', 'Mixed', 'Other']),
      paidAmount: z.number().min(0).default(0),
      cashPaid: z.number().min(0).optional(),
      bankPaid: z.number().min(0).optional(),
      notes: z.string().optional().default(''),
      idempotencyKey: z.string().optional(),
      lines: z.array(
        z.object({
          productId: z.string().min(1),
          batchId: z.string().min(1),
          qty: z.number().positive(),
          freeQty: z.number().min(0).optional(),
          unitName: z.string().optional(),
          unitFactor: z.number().positive().optional(),
          unitPrice: z.number().positive(),
          discountPct: z.number().min(0).max(100).optional(),
        })
      ).min(1),
    });
    const parsed = schema.parse(req.body);
    const inv = await withDbLock((db) => {
      const created = postSalesInvoiceWorkflow(db, {
        ...parsed,
        companyId: req.activeCompanyId!,
        actor: req.authUser!.fullName,
        salespersonName: req.authUser!.fullName,
      });
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'SALES_POST', 'Sales', created.id, `Posted ${created.channel} ${created.invoiceNumber} — NPR ${created.netAmount}`);
      return created;
    });
    res.status(201).json(inv);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/sales/returns', requireAuth, requirePerm('sales', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      salesInvoiceId: z.string().min(1),
      batchId: z.string().min(1),
      qty: z.number().positive(),
      returnDate: z.string().min(8),
      reason: z.string().min(2),
      refundMethod: z.enum(['Accounts Receivable', 'Cash', 'Bank Transfer']),
    });
    const parsed = schema.parse(req.body);
    const ret = await withDbLock((db) => {
      const created = postSalesReturnWorkflow(db, {
        ...parsed,
        companyId: req.activeCompanyId!,
        actor: req.authUser!.fullName,
      });
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'SALES_RETURN', 'Sales', created.id, `Posted sales return ${created.returnNumber}`);
      return created;
    });
    res.status(201).json(ret);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// AR RECEIPTS, AP PAYMENTS, EXPENSES & VOUCHERS
// ============================================================================
app.post('/api/ar/receipts', requireAuth, requirePerm('receivables', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      customerId: z.string().min(1),
      salesInvoiceId: z.string().optional(),
      receiptDate: z.string().min(8),
      depositAccountId: z.string().min(1),
      paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Online Payment', 'Other']),
      amount: z.number().positive(),
      isAdvance: z.boolean().default(false),
      referenceNo: z.string().optional(),
      narration: z.string().optional().default(''),
    });
    const parsed = schema.parse(req.body);
    const rec = await withDbLock((db) => {
      const created = postCustomerReceiptWorkflow(db, {
        ...parsed,
        companyId: req.activeCompanyId!,
        actor: req.authUser!.fullName,
      });
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'AR_RECEIPT', 'Receivables', created.id, `Received NPR ${created.amount} from ${created.customerName}`);
      return created;
    });
    res.status(201).json(rec);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/ap/payments', requireAuth, requirePerm('payables', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      supplierId: z.string().min(1),
      purchaseInvoiceId: z.string().optional(),
      paymentDate: z.string().min(8),
      paymentAccountId: z.string().min(1),
      paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Online Payment', 'Other']),
      amount: z.number().positive(),
      isAdvance: z.boolean().default(false),
      referenceNo: z.string().optional(),
      narration: z.string().optional().default(''),
    });
    const parsed = schema.parse(req.body);
    const pay = await withDbLock((db) => {
      const created = postSupplierPaymentWorkflow(db, {
        ...parsed,
        companyId: req.activeCompanyId!,
        actor: req.authUser!.fullName,
      });
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'AP_PAYMENT', 'Payables', created.id, `Paid NPR ${created.amount} to ${created.supplierName}`);
      return created;
    });
    res.status(201).json(pay);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/expenses', requireAuth, requirePerm('expenses', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      expenseDate: z.string().min(8),
      category: z.string().min(2),
      expenseAccountId: z.string().min(1),
      vendorName: z.string().min(1),
      paidFromAccountId: z.string().min(1),
      paymentMethod: z.enum(['Cash', 'Bank Transfer', 'Cheque', 'Online Payment', 'Other']),
      taxableAmount: z.number().positive(),
      vatRate: z.number().min(0).max(30).default(0),
      narration: z.string().optional().default(''),
    });
    const parsed = schema.parse(req.body);
    const exp = await withDbLock((db) => {
      const created = postExpenseWorkflow(db, {
        ...parsed,
        companyId: req.activeCompanyId!,
        actor: req.authUser!.fullName,
      });
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'EXPENSE_POST', 'Expenses', created.id, `Posted expense ${created.voucherNumber} (${created.category}) — NPR ${created.totalAmount}`);
      return created;
    });
    res.status(201).json(exp);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// DOUBLE-ENTRY ACCOUNTING & CHART OF ACCOUNTS
// ============================================================================
app.post('/api/accounting/accounts', requireAuth, requirePerm('accounting', 'Create'), async (req, res) => {
  try {
    const schema = z.object({
      code: z.string().min(2).max(16),
      name: z.string().min(2).max(120),
      category: z.enum(['Assets', 'Liabilities', 'Equity', 'Income', 'Expenses']),
      subCategory: z.string().min(2).max(80),
      openingBalance: z.number().default(0),
    });
    const parsed = schema.parse(req.body);
    const created = await withDbLock((db) => {
      const companyId = req.activeCompanyId!;
      if (db.ChartOfAccounts.some((a) => a.companyId === companyId && a.code === parsed.code.trim())) {
        throw new Error(`Account code ${parsed.code} already exists.`);
      }
      const now = new Date().toISOString();
      const normalBalance = parsed.category === 'Assets' || parsed.category === 'Expenses' ? 'Debit' : 'Credit';
      const acc = {
        id: `${companyId}-ACC-${parsed.code.trim()}`,
        companyId,
        code: parsed.code.trim(),
        name: parsed.name.trim(),
        category: parsed.category,
        subCategory: parsed.subCategory.trim(),
        isSystem: false,
        openingBalance: parsed.openingBalance,
        currentBalance: parsed.openingBalance,
        normalBalance: normalBalance as 'Debit' | 'Credit',
        status: 'Active' as const,
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      };
      db.ChartOfAccounts.push(acc);
      addAuditLog(db, companyId, req.authUser!, 'COA_CREATE', 'Accounting', acc.id, `Added ledger account ${acc.code} ${acc.name}`);
      return acc;
    });
    res.status(201).json(created);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/accounting/journals', requireAuth, requirePerm('accounting', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      voucherType: z.enum(['Manual Journal', 'Opening Journal', 'Adjustment Journal', 'Depreciation Journal', 'Closing Journal', 'Payment Voucher', 'Receipt Voucher', 'Contra Voucher']),
      txDate: z.string().min(8),
      referenceNo: z.string().optional().default('MANUAL'),
      narration: z.string().min(2),
      lines: z.array(
        z.object({
          accountId: z.string().min(1),
          debit: z.number().min(0),
          credit: z.number().min(0),
          narration: z.string().optional(),
        })
      ).min(2),
    });
    const parsed = schema.parse(req.body);
    const entry = await withDbLock((db) => {
      const je = postJournalEntry(db, {
        companyId: req.activeCompanyId!,
        voucherType: parsed.voucherType,
        txDate: parsed.txDate,
        referenceNo: parsed.referenceNo || 'MANUAL',
        narration: parsed.narration,
        lines: parsed.lines,
        actor: req.authUser!.fullName,
      });
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'JOURNAL_POST', 'Accounting', je.id, `Posted ${je.voucherType} ${je.voucherNumber} (NPR ${je.totalDebit})`);
      return je;
    });
    res.status(201).json(entry);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/accounting/journals/:id/reverse', requireAuth, requirePerm('accounting', 'Post'), async (req, res) => {
  try {
    const schema = z.object({ reason: z.string().min(3) });
    const { reason } = schema.parse(req.body);
    const reversal = await withDbLock((db) => {
      const rev = reverseJournalEntry(db, req.activeCompanyId!, String(req.params.id), reason, req.authUser!.fullName);
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'JOURNAL_REVERSE', 'Accounting', rev.id, `Reversed entry via ${rev.voucherNumber}: ${reason}`);
      return rev;
    });
    res.status(201).json(reversal);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/cashbank/contra', requireAuth, requirePerm('cashbank', 'Post'), async (req, res) => {
  try {
    const schema = z.object({
      txDate: z.string().min(8),
      transferType: z.enum(['Cash to Bank', 'Bank to Cash', 'Bank to Bank', 'Cash to Cash']),
      fromAccountId: z.string().min(1),
      toAccountId: z.string().min(1),
      amount: z.number().positive(),
      narration: z.string().min(2),
    });
    const parsed = schema.parse(req.body);
    const result = await withDbLock((db) => {
      const companyId = req.activeCompanyId!;
      const fromAcc = db.ChartOfAccounts.find((a) => a.id === parsed.fromAccountId && a.companyId === companyId);
      const toAcc = db.ChartOfAccounts.find((a) => a.id === parsed.toAccountId && a.companyId === companyId);
      if (!fromAcc || !toAcc) throw new Error('Invalid source or destination account.');
      const voucherNumber = nextDocNumber(db, companyId, 'CONTRA_VOUCHER', req.authUser!.fullName);
      const je = postJournalEntry(db, {
        companyId,
        voucherType: 'Contra Voucher',
        txDate: parsed.txDate,
        referenceNo: voucherNumber,
        narration: `${parsed.transferType}: ${parsed.narration}`,
        lines: [
          { accountId: toAcc.id, debit: parsed.amount, credit: 0, narration: parsed.narration },
          { accountId: fromAcc.id, debit: 0, credit: parsed.amount, narration: parsed.narration },
        ],
        actor: req.authUser!.fullName,
      });
      const now = new Date().toISOString();
      const cv = {
        id: `CV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        companyId,
        voucherNumber,
        txDate: parsed.txDate,
        transferType: parsed.transferType,
        fromAccountId: fromAcc.id,
        fromAccountName: fromAcc.name,
        toAccountId: toAcc.id,
        toAccountName: toAcc.name,
        amount: parsed.amount,
        narration: parsed.narration,
        journalEntryId: je.id,
        status: 'Posted' as const,
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      };
      db.ContraVouchers.unshift(cv);
      addAuditLog(db, companyId, req.authUser!, 'CONTRA_POST', 'Cash & Bank', cv.id, `${cv.transferType} ${cv.voucherNumber} NPR ${cv.amount}`);
      return cv;
    });
    res.status(201).json(result);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// USERS & RBAC
// ============================================================================
app.post('/api/users', requireAuth, requirePerm('users', 'Create'), async (req, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      email: z.string().email(),
      roleName: z.string().min(2),
      password: z.string().min(6).max(128),
      allowedCompanyIds: z.array(z.string()).optional(),
    });
    const parsed = schema.parse(req.body);
    const created = await withDbLock((db) => {
      const normalized = parsed.email.trim().toLowerCase();
      if (db.Users.some((u) => u.email.toLowerCase() === normalized)) {
        throw new Error('A user with this email already exists.');
      }
      const role = db.Roles.find((r) => r.name === parsed.roleName);
      if (!role) throw new Error('Invalid role selected.');
      const { hash, salt } = hashPassword(parsed.password);
      const now = new Date().toISOString();
      const user = {
        id: `USR-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        companyId: req.activeCompanyId!,
        allowedCompanyIds: parsed.allowedCompanyIds?.length ? parsed.allowedCompanyIds : [req.activeCompanyId!],
        fullName: parsed.fullName.trim(),
        email: normalized,
        roleId: role.id,
        roleName: role.name as RoleName,
        passwordHash: hash,
        salt,
        status: 'Active' as const,
        createdAt: now,
        updatedAt: now,
        createdBy: req.authUser!.fullName,
        updatedBy: req.authUser!.fullName,
      };
      db.Users.push(user);
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'USER_CREATE', 'Users', user.id, `Created user ${user.email} (${user.roleName})`);
      return toSafeUser(user);
    });
    res.status(201).json(created);
  } catch (err) {
    safeError(res, err);
  }
});

// ============================================================================
// GOOGLE SHEETS, APPS SCRIPT, DRIVE & BACKUP MAINTENANCE
// ============================================================================
app.put('/api/settings/sheets', requireAuth, requirePerm('settings', 'Edit'), async (req, res) => {
  try {
    const schema = z.object({
      googleServiceAccountEmail: z.string().max(200).optional().default(''),
      googleSpreadsheetId: z.string().max(200).optional().default(''),
      googleDriveFolderId: z.string().max(200).optional().default(''),
      gasWebAppUrl: z.string().max(400).optional().default(''),
      applicationName: z.string().min(2).max(120).optional(),
      defaultCompanyId: z.string().optional(),
      autoDailyBackup: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body);
    if (parsed.gasWebAppUrl) {
      const u = new URL(parsed.gasWebAppUrl);
      if (u.protocol !== 'https:' || (u.hostname !== 'script.google.com' && u.hostname !== 'script.googleusercontent.com')) {
        throw new Error('GAS Web App URL must use https://script.google.com or script.googleusercontent.com');
      }
    }
    const updated = await withDbLock((db) => {
      const s = db.AppSettings[0];
      s.googleServiceAccountEmail = parsed.googleServiceAccountEmail.trim();
      s.googleSpreadsheetId = parsed.googleSpreadsheetId.trim();
      s.googleDriveFolderId = parsed.googleDriveFolderId.trim();
      s.gasWebAppUrl = parsed.gasWebAppUrl.trim();
      if (parsed.applicationName) s.applicationName = parsed.applicationName.trim();
      if (parsed.defaultCompanyId) s.defaultCompanyId = parsed.defaultCompanyId;
      if (typeof parsed.autoDailyBackup === 'boolean') s.autoDailyBackup = parsed.autoDailyBackup;
      s.updatedAt = new Date().toISOString();
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'SETTINGS_UPDATE', 'Google Sheets', 'GLOBAL-SETTINGS', 'Updated Google Sheets & Drive configuration');
      return s;
    });
    res.json(updated);
  } catch (err) {
    safeError(res, err);
  }
});

app.get('/api/gas/script', requireAuth, requirePerm('settings', 'View'), (_req, res) => {
  const db = loadDatabase();
  const script = generateGoogleAppsScript(db.AppSettings[0]);
  res.json({ fileName: 'Code.gs', script, worksheets: SHEET_NAMES });
});

app.post('/api/drive/register', requireAuth, requirePerm('settings', 'Edit'), async (req, res) => {
  try {
    const schema = z.object({
      category: z.enum([
        'Company Logo', 'Product Image', 'Purchase Invoice', 'Sales Invoice PDF',
        'Supplier Document', 'Customer Document', 'Expense Receipt', 'Backup File',
      ]),
      fileName: z.string().min(1).max(200),
      mimeType: z.string().min(3).max(100),
      sizeBytes: z.number().min(0),
      driveFileId: z.string().min(3).max(200),
      linkedRef: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const created = await withDbLock((db) => {
      const entry = {
        id: `DRV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        companyId: req.activeCompanyId!,
        ...parsed,
        uploadedBy: req.authUser!.fullName,
        uploadedAt: new Date().toISOString(),
      };
      db.AppSettings[0].driveFiles.unshift(entry);
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'DRIVE_FILE_LINK', 'Google Drive', entry.id, `Linked Drive file ${entry.fileName} (${entry.category})`);
      return entry;
    });
    res.status(201).json(created);
  } catch (err) {
    safeError(res, err);
  }
});

app.get('/api/maintenance/health', requireAuth, requirePerm('settings', 'View'), (_req, res) => {
  res.json({
    health: runDatabaseHealthCheck(),
    backups: listLocalBackups(),
  });
});

app.post('/api/maintenance/backup', requireAuth, requirePerm('settings', 'Edit'), (req, res) => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'manual';
    const meta = createLocalBackup(reason);
    withDbLock((db) => {
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'BACKUP_CREATE', 'Maintenance', meta.fileName, `Created database backup ${meta.fileName}`);
    }).catch(() => {});
    res.status(201).json(meta);
  } catch (err) {
    safeError(res, err);
  }
});

app.post('/api/maintenance/restore', requireAuth, requirePerm('settings', 'Approve'), async (req, res) => {
  try {
    const schema = z.object({ fileName: z.string().min(1) });
    const { fileName } = schema.parse(req.body);
    restoreLocalBackup(fileName);
    await withDbLock((db) => {
      addAuditLog(db, req.activeCompanyId!, req.authUser!, 'BACKUP_RESTORE', 'Maintenance', fileName, `Restored database from ${fileName}`);
    });
    res.json({ ok: true, fileName });
  } catch (err) {
    safeError(res, err);
  }
});

app.get('/api/maintenance/export-json', requireAuth, requirePerm('settings', 'Export'), (_req, res) => {
  const db = loadDatabase();
  // Strip password hashes & salts from exported snapshot
  const safeExport = {
    ...db,
    Users: db.Users.map(toSafeUser),
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="pharmaflow_erp_export_${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(JSON.stringify(safeExport, null, 2));
});

// ============================================================================
// VITE DEV / STATIC SERVING
// ============================================================================
async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PharmaFlow ERP server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
