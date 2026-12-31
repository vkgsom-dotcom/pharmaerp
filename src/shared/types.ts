export const SHEET_NAMES = [
  'Companies',
  'Branches',
  'Users',
  'Roles',
  'Permissions',
  'Customers',
  'Suppliers',
  'Products',
  'ProductCategories',
  'Manufacturers',
  'Units',
  'Warehouses',
  'Batches',
  'StockLedger',
  'StockSummary',
  'PurchaseOrders',
  'PurchaseInvoices',
  'PurchaseItems',
  'PurchaseReturns',
  'SalesOrders',
  'SalesInvoices',
  'SalesItems',
  'SalesReturns',
  'ChartOfAccounts',
  'JournalEntries',
  'JournalEntryLines',
  'GeneralLedger',
  'PaymentVouchers',
  'ReceiptVouchers',
  'ContraVouchers',
  'CashAccounts',
  'BankAccounts',
  'BankTransactions',
  'Expenses',
  'TaxRecords',
  'CustomerReceipts',
  'SupplierPayments',
  'CreditNotes',
  'DebitNotes',
  'FiscalYears',
  'NumberSequences',
  'Approvals',
  'AuditLogs',
  'AppSettings',
] as const;

export type SheetName = (typeof SHEET_NAMES)[number];

export type TransactionStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Approved'
  | 'Posted'
  | 'Cancelled'
  | 'Reversed';

export type AccountCategory =
  | 'Assets'
  | 'Liabilities'
  | 'Equity'
  | 'Income'
  | 'Expenses';

export type RoleName =
  | 'Super Admin'
  | 'Company Admin'
  | 'Accountant'
  | 'Finance Manager'
  | 'Purchase Manager'
  | 'Sales Manager'
  | 'Salesperson'
  | 'Storekeeper'
  | 'Cashier'
  | 'Auditor';

export type PermissionAction =
  | 'View'
  | 'Create'
  | 'Edit'
  | 'Delete Draft'
  | 'Approve'
  | 'Post'
  | 'Cancel'
  | 'Export'
  | 'Print';

export type PaymentMethod =
  | 'Cash'
  | 'Bank Transfer'
  | 'Cheque'
  | 'Online Payment'
  | 'Credit'
  | 'Mixed'
  | 'Other';

export type CustomerType =
  | 'Retail Pharmacy'
  | 'Hospital'
  | 'Clinic'
  | 'Medical Institution'
  | 'Wholesale Customer'
  | 'Distributor'
  | 'Individual Customer';

export type DosageForm =
  | 'Tablet'
  | 'Capsule'
  | 'Syrup'
  | 'Injection'
  | 'Drops'
  | 'Cream'
  | 'Ointment'
  | 'Medical Device'
  | 'Surgical Product'
  | 'General Healthcare';

export interface BaseRecord {
  id: string;
  companyId: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export interface Company {
  id: string;
  code: string;
  name: string;
  legalName: string;
  panVatNumber: string;
  ddaLicenseNo: string;
  address: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  website: string;
  logoUrl: string;
  currency: string;
  fiscalYearLabel: string;
  fiscalStartDate: string;
  fiscalEndDate: string;
  vatRate: number;
  invoicePrefix: string;
  nearExpiryAlertDays: number;
  status: 'Active' | 'Inactive';
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export interface Branch extends BaseRecord {
  code: string;
  name: string;
  address: string;
  phone: string;
  managerName: string;
  status: 'Active' | 'Inactive';
}

export interface UserRecord {
  id: string;
  companyId: string;
  allowedCompanyIds: string[];
  fullName: string;
  email: string;
  roleId: string;
  roleName: RoleName;
  passwordHash: string;
  salt: string;
  avatarUrl?: string;
  status: 'Active' | 'Inactive';
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export type SafeUser = Omit<UserRecord, 'passwordHash' | 'salt'>;

export interface RoleRecord {
  id: string;
  name: RoleName;
  description: string;
  isSystem: boolean;
  createdAt: string;
}

export interface PermissionRecord {
  id: string;
  roleId: string;
  module: string;
  actions: PermissionAction[];
}

export interface Customer extends BaseRecord {
  code: string;
  name: string;
  customerType: CustomerType;
  panVatNumber: string;
  address: string;
  contactPerson: string;
  mobile: string;
  email: string;
  creditLimit: number;
  creditDays: number;
  openingBalance: number;
  currentOutstanding: number;
  status: 'Active' | 'Inactive';
}

export interface Supplier extends BaseRecord {
  code: string;
  name: string;
  panVatNumber: string;
  address: string;
  contactPerson: string;
  phone: string;
  email: string;
  bankDetails: string;
  openingBalance: number;
  creditLimit: number;
  creditDays: number;
  outstandingBalance: number;
  status: 'Active' | 'Inactive';
}

export interface UnitConversion {
  unitName: string;
  factorToBase: number;
}

export interface Product extends BaseRecord {
  code: string;
  name: string;
  genericName: string;
  brandName: string;
  composition: string;
  manufacturerId: string;
  manufacturerName: string;
  categoryId: string;
  categoryName: string;
  dosageForm: DosageForm;
  strength: string;
  packSize: string;
  baseUnit: string;
  unitConversions: UnitConversion[];
  barcode: string;
  skuCode: string;
  hsnCode: string;
  purchasePrice: number;
  costPrice: number;
  mrp: number;
  wholesalePrice: number;
  retailPrice: number;
  vatCategory: 'Taxable (13%)' | 'Exempt (0%)';
  vatRate: number;
  minStockLevel: number;
  maxStockLevel: number;
  reorderLevel: number;
  status: 'Active' | 'Inactive';
}

export interface ProductCategory extends BaseRecord {
  name: string;
  description: string;
}

export interface Manufacturer extends BaseRecord {
  name: string;
  country: string;
  contactEmail: string;
}

export interface UnitMaster extends BaseRecord {
  name: string;
  shortCode: string;
  description: string;
}

export interface Warehouse extends BaseRecord {
  code: string;
  name: string;
  branchId: string;
  location: string;
  coldChain: boolean;
  status: 'Active' | 'Inactive';
}

export interface Batch extends BaseRecord {
  productId: string;
  productName: string;
  productCode: string;
  batchNumber: string;
  mfgDate: string;
  expiryDate: string;
  purchaseDate: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  qtyReceived: number;
  freeQty: number;
  availableQty: number;
  purchaseRate: number;
  mrp: number;
  sellingPrice: number;
  status: 'Active' | 'Near Expiry' | 'Expired' | 'Depleted' | 'Quarantine';
}

export type StockTxType =
  | 'Opening Stock'
  | 'Purchase Receipt'
  | 'Sales Issue'
  | 'Purchase Return'
  | 'Sales Return'
  | 'Warehouse Transfer In'
  | 'Warehouse Transfer Out'
  | 'Stock Adjustment'
  | 'Damage Stock'
  | 'Expired Stock'
  | 'Free Stock';

export interface StockLedgerEntry extends BaseRecord {
  txDate: string;
  txType: StockTxType;
  referenceNo: string;
  productId: string;
  productName: string;
  batchId: string;
  batchNumber: string;
  warehouseId: string;
  warehouseName: string;
  qtyIn: number;
  qtyOut: number;
  balanceQty: number;
  unitCost: number;
  totalValue: number;
  narration: string;
}

export interface StockSummaryRecord extends BaseRecord {
  productId: string;
  productName: string;
  warehouseId: string;
  warehouseName: string;
  totalQty: number;
  valuationAmount: number;
  batchCount: number;
}

export interface PurchaseOrderLine {
  productId: string;
  productName: string;
  qty: number;
  freeQty: number;
  rate: number;
  discountPct: number;
  vatRate: number;
  lineTotal: number;
}

export interface PurchaseOrder extends BaseRecord {
  poNumber: string;
  poDate: string;
  expectedDate: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  lines: PurchaseOrderLine[];
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  netAmount: number;
  notes: string;
  status: TransactionStatus;
}

export interface PurchaseInvoiceLine {
  id: string;
  productId: string;
  productName: string;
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
  taxableAmount: number;
  vatRate: number;
  vatAmount: number;
  netAmount: number;
}

export interface PurchaseInvoice extends BaseRecord {
  invoiceNumber: string;
  supplierInvoiceNo: string;
  invoiceDate: string;
  bsDate: string;
  dueDate: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  poNumber?: string;
  lines: PurchaseInvoiceLine[];
  subtotal: number;
  discountTotal: number;
  taxableAmount: number;
  vatAmount: number;
  roundOff: number;
  netAmount: number;
  paidAmount: number;
  dueAmount: number;
  paymentMethod: PaymentMethod;
  journalEntryId?: string;
  idempotencyKey: string;
  notes: string;
  status: TransactionStatus;
}

export interface PurchaseItemRecord extends BaseRecord {
  purchaseInvoiceId: string;
  invoiceNumber: string;
  productId: string;
  productName: string;
  batchNumber: string;
  mfgDate: string;
  expiryDate: string;
  qty: number;
  freeQty: number;
  purchaseRate: number;
  discountPct: number;
  taxableAmount: number;
  vatAmount: number;
  netAmount: number;
}

export interface PurchaseReturn extends BaseRecord {
  returnNumber: string;
  returnDate: string;
  purchaseInvoiceId: string;
  invoiceNumber: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  productId: string;
  productName: string;
  batchId: string;
  batchNumber: string;
  qty: number;
  rate: number;
  taxableAmount: number;
  vatAmount: number;
  netAmount: number;
  reason: string;
  journalEntryId?: string;
  status: TransactionStatus;
}

export interface SalesOrderLine {
  productId: string;
  productName: string;
  qty: number;
  unitPrice: number;
  discountPct: number;
  vatRate: number;
  lineTotal: number;
}

export interface SalesOrder extends BaseRecord {
  orderNumber: string;
  orderDate: string;
  customerId: string;
  customerName: string;
  orderType: 'Quotation' | 'Sales Order';
  lines: SalesOrderLine[];
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  netAmount: number;
  notes: string;
  status: TransactionStatus;
}

export interface SalesInvoiceLine {
  id: string;
  productId: string;
  productName: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  qty: number;
  freeQty: number;
  unitName: string;
  unitFactor: number;
  baseQty: number;
  unitPrice: number;
  costRate: number;
  mrp: number;
  discountPct: number;
  taxableAmount: number;
  vatRate: number;
  vatAmount: number;
  netAmount: number;
}

export interface SalesInvoice extends BaseRecord {
  invoiceNumber: string;
  invoiceDate: string;
  bsDate: string;
  dueDate: string;
  channel: 'Wholesale' | 'Retail POS';
  customerId: string;
  customerName: string;
  customerType: CustomerType;
  warehouseId: string;
  warehouseName: string;
  lines: SalesInvoiceLine[];
  subtotal: number;
  discountTotal: number;
  taxableAmount: number;
  vatAmount: number;
  roundOff: number;
  netAmount: number;
  cogsTotal: number;
  paidAmount: number;
  dueAmount: number;
  paymentMethod: PaymentMethod;
  cashPaid?: number;
  bankPaid?: number;
  paymentAccountId?: string;
  journalEntryId?: string;
  idempotencyKey: string;
  notes: string;
  salespersonName?: string;
  status: TransactionStatus;
}

export interface SalesItemRecord extends BaseRecord {
  salesInvoiceId: string;
  invoiceNumber: string;
  productId: string;
  productName: string;
  batchId: string;
  batchNumber: string;
  qty: number;
  freeQty: number;
  unitPrice: number;
  costRate: number;
  discountPct: number;
  taxableAmount: number;
  vatAmount: number;
  netAmount: number;
}

export interface SalesReturn extends BaseRecord {
  returnNumber: string;
  returnDate: string;
  salesInvoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  productId: string;
  productName: string;
  batchId: string;
  batchNumber: string;
  qty: number;
  unitPrice: number;
  costRate: number;
  taxableAmount: number;
  vatAmount: number;
  netAmount: number;
  reason: string;
  refundMethod: 'Accounts Receivable' | 'Cash' | 'Bank Transfer';
  journalEntryId?: string;
  status: TransactionStatus;
}

export interface ChartAccount extends BaseRecord {
  code: string;
  name: string;
  category: AccountCategory;
  subCategory: string;
  parentAccountId?: string;
  isSystem: boolean;
  openingBalance: number;
  currentBalance: number;
  normalBalance: 'Debit' | 'Credit';
  status: 'Active' | 'Inactive';
}

export type VoucherType =
  | 'Manual Journal'
  | 'Opening Journal'
  | 'Adjustment Journal'
  | 'Depreciation Journal'
  | 'Closing Journal'
  | 'Purchase Invoice'
  | 'Sales Invoice'
  | 'Purchase Return'
  | 'Sales Return'
  | 'Customer Receipt'
  | 'Supplier Payment'
  | 'Expense Voucher'
  | 'Payment Voucher'
  | 'Receipt Voucher'
  | 'Contra Voucher'
  | 'Reversal';

export interface JournalEntryLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  narration?: string;
  partyType?: 'Customer' | 'Supplier' | 'None';
  partyId?: string;
  partyName?: string;
}

export interface JournalEntry extends BaseRecord {
  voucherNumber: string;
  voucherType: VoucherType;
  txDate: string;
  bsDate: string;
  referenceNo: string;
  narration: string;
  lines: JournalEntryLine[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
  status: TransactionStatus;
  reversedEntryId?: string;
  approvedBy?: string;
  idempotencyKey?: string;
}

export interface JournalEntryLineRecord extends BaseRecord {
  journalEntryId: string;
  voucherNumber: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  narration: string;
}

export interface GeneralLedgerEntry extends BaseRecord {
  txDate: string;
  bsDate: string;
  journalEntryId: string;
  voucherNumber: string;
  voucherType: VoucherType;
  referenceNo: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  runningBalance: number;
  narration: string;
  partyName?: string;
}

export interface PaymentVoucher extends BaseRecord {
  voucherNumber: string;
  txDate: string;
  payeeName: string;
  accountId: string;
  accountName: string;
  paymentAccountId: string;
  paymentAccountName: string;
  paymentMethod: PaymentMethod;
  chequeNo?: string;
  amount: number;
  narration: string;
  journalEntryId?: string;
  status: TransactionStatus;
}

export interface ReceiptVoucher extends BaseRecord {
  voucherNumber: string;
  txDate: string;
  payerName: string;
  accountId: string;
  accountName: string;
  depositAccountId: string;
  depositAccountName: string;
  paymentMethod: PaymentMethod;
  referenceNo?: string;
  amount: number;
  narration: string;
  journalEntryId?: string;
  status: TransactionStatus;
}

export interface ContraVoucher extends BaseRecord {
  voucherNumber: string;
  txDate: string;
  transferType: 'Cash to Bank' | 'Bank to Cash' | 'Bank to Bank' | 'Cash to Cash';
  fromAccountId: string;
  fromAccountName: string;
  toAccountId: string;
  toAccountName: string;
  amount: number;
  narration: string;
  journalEntryId?: string;
  status: TransactionStatus;
}

export interface CashAccount extends BaseRecord {
  code: string;
  name: string;
  ledgerAccountId: string;
  custodian: string;
  openingBalance: number;
  currentBalance: number;
  status: 'Active' | 'Inactive';
}

export interface BankAccount extends BaseRecord {
  code: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  branchName: string;
  swiftCode?: string;
  ledgerAccountId: string;
  openingBalance: number;
  currentBalance: number;
  reconciledBalance: number;
  status: 'Active' | 'Inactive';
}

export interface BankTransaction extends BaseRecord {
  txDate: string;
  bankAccountId: string;
  bankAccountName: string;
  txType: 'Deposit' | 'Withdrawal' | 'Bank Charge' | 'Interest Income' | 'Transfer';
  referenceNo: string;
  chequeNo?: string;
  amount: number;
  reconciled: boolean;
  narration: string;
}

export interface Expense extends BaseRecord {
  voucherNumber: string;
  expenseDate: string;
  bsDate: string;
  category: string;
  expenseAccountId: string;
  expenseAccountName: string;
  vendorName: string;
  paidFromAccountId: string;
  paidFromAccountName: string;
  paymentMethod: PaymentMethod;
  taxableAmount: number;
  vatAmount: number;
  totalAmount: number;
  attachmentRef?: string;
  narration: string;
  journalEntryId?: string;
  approvedBy?: string;
  status: TransactionStatus;
}

export interface TaxRecord extends BaseRecord {
  txDate: string;
  bsDate: string;
  taxType: 'Input VAT' | 'Output VAT' | 'Input Adjustment' | 'Output Adjustment';
  sourceType: 'Purchase' | 'Sales' | 'Purchase Return' | 'Sales Return' | 'Expense';
  invoiceNumber: string;
  partyName: string;
  partyPanVat: string;
  taxableAmount: number;
  exemptAmount: number;
  vatRate: number;
  vatAmount: number;
}

export interface CustomerReceipt extends BaseRecord {
  receiptNumber: string;
  receiptDate: string;
  customerId: string;
  customerName: string;
  salesInvoiceId?: string;
  invoiceNumber?: string;
  depositAccountId: string;
  depositAccountName: string;
  paymentMethod: PaymentMethod;
  amount: number;
  isAdvance: boolean;
  referenceNo?: string;
  narration: string;
  journalEntryId?: string;
  status: TransactionStatus;
}

export interface SupplierPayment extends BaseRecord {
  paymentNumber: string;
  paymentDate: string;
  supplierId: string;
  supplierName: string;
  purchaseInvoiceId?: string;
  invoiceNumber?: string;
  paymentAccountId: string;
  paymentAccountName: string;
  paymentMethod: PaymentMethod;
  amount: number;
  isAdvance: boolean;
  referenceNo?: string;
  narration: string;
  journalEntryId?: string;
  status: TransactionStatus;
}

export interface CreditNote extends BaseRecord {
  noteNumber: string;
  noteDate: string;
  customerId: string;
  customerName: string;
  invoiceNumber: string;
  amount: number;
  reason: string;
  status: TransactionStatus;
}

export interface DebitNote extends BaseRecord {
  noteNumber: string;
  noteDate: string;
  supplierId: string;
  supplierName: string;
  invoiceNumber: string;
  amount: number;
  reason: string;
  status: TransactionStatus;
}

export interface FiscalYear extends BaseRecord {
  label: string;
  bsLabel: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  isClosed: boolean;
}

export interface NumberSequence extends BaseRecord {
  docType: string;
  prefix: string;
  nextNumber: number;
  padding: number;
}

export interface ApprovalRecord extends BaseRecord {
  docType: string;
  docId: string;
  referenceNo: string;
  requestedBy: string;
  amount: number;
  status: 'Pending' | 'Approved' | 'Rejected';
  decidedBy?: string;
  decidedAt?: string;
  remarks?: string;
}

export interface AuditLog extends BaseRecord {
  timestamp: string;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  module: string;
  recordId: string;
  summary: string;
}

export interface AppSettings {
  id: string;
  googleServiceAccountEmail: string;
  googleSpreadsheetId: string;
  googleDriveFolderId: string;
  gasWebAppUrl: string;
  applicationName: string;
  defaultCompanyId: string;
  databaseVersion: string;
  lastBackupAt?: string;
  autoDailyBackup: boolean;
  adminClaimed: boolean;
  driveFiles: DriveFileMeta[];
  updatedAt: string;
}

export interface DriveFileMeta {
  id: string;
  companyId: string;
  category:
    | 'Company Logo'
    | 'Product Image'
    | 'Purchase Invoice'
    | 'Sales Invoice PDF'
    | 'Supplier Document'
    | 'Customer Document'
    | 'Expense Receipt'
    | 'Backup File';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  driveFileId: string;
  linkedRef?: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface PharmaDatabase {
  Companies: Company[];
  Branches: Branch[];
  Users: UserRecord[];
  Roles: RoleRecord[];
  Permissions: PermissionRecord[];
  Customers: Customer[];
  Suppliers: Supplier[];
  Products: Product[];
  ProductCategories: ProductCategory[];
  Manufacturers: Manufacturer[];
  Units: UnitMaster[];
  Warehouses: Warehouse[];
  Batches: Batch[];
  StockLedger: StockLedgerEntry[];
  StockSummary: StockSummaryRecord[];
  PurchaseOrders: PurchaseOrder[];
  PurchaseInvoices: PurchaseInvoice[];
  PurchaseItems: PurchaseItemRecord[];
  PurchaseReturns: PurchaseReturn[];
  SalesOrders: SalesOrder[];
  SalesInvoices: SalesInvoice[];
  SalesItems: SalesItemRecord[];
  SalesReturns: SalesReturn[];
  ChartOfAccounts: ChartAccount[];
  JournalEntries: JournalEntry[];
  JournalEntryLines: JournalEntryLineRecord[];
  GeneralLedger: GeneralLedgerEntry[];
  PaymentVouchers: PaymentVoucher[];
  ReceiptVouchers: ReceiptVoucher[];
  ContraVouchers: ContraVoucher[];
  CashAccounts: CashAccount[];
  BankAccounts: BankAccount[];
  BankTransactions: BankTransaction[];
  Expenses: Expense[];
  TaxRecords: TaxRecord[];
  CustomerReceipts: CustomerReceipt[];
  SupplierPayments: SupplierPayment[];
  CreditNotes: CreditNote[];
  DebitNotes: DebitNote[];
  FiscalYears: FiscalYear[];
  NumberSequences: NumberSequence[];
  Approvals: ApprovalRecord[];
  AuditLogs: AuditLog[];
  AppSettings: AppSettings[];
}

export interface DashboardKPIs {
  totalSalesToday: number;
  monthlySales: number;
  totalPurchases: number;
  grossProfit: number;
  netProfit: number;
  totalReceivables: number;
  totalPayables: number;
  cashInHand: number;
  totalBankBalance: number;
  totalInventoryValue: number;
  lowStockCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  todayExpenses: number;
  todayCollections: number;
  outstandingCustomerCount: number;
  outstandingSupplierCount: number;
  vatPayable: number;
}
