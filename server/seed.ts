import crypto from 'crypto';
import type {
  AccountCategory,
  Batch,
  Branch,
  BankAccount,
  CashAccount,
  ChartAccount,
  Company,
  Customer,
  Expense,
  FiscalYear,
  Manufacturer,
  NumberSequence,
  PermissionRecord,
  PharmaDatabase,
  Product,
  ProductCategory,
  RoleName,
  RoleRecord,
  Supplier,
  UnitMaster,
  UserRecord,
  Warehouse,
} from '../src/shared/types.ts';
import { adToBs, getNepaliFiscalYear, todayIso } from '../src/shared/nepaliDate.ts';
import { hashPassword, ROLE_PERMISSION_MAP } from './auth.ts';

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

function addDays(iso: string, offsetDays: number): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export function buildInitialCoa(companyId: string, now: string, actor: string): ChartAccount[] {
  const defs: Array<{ code: string; name: string; category: AccountCategory; subCategory: string; normalBalance: 'Debit' | 'Credit' }> = [
    // Assets
    { code: '1010', name: 'Cash in Hand', category: 'Assets', subCategory: 'Current Assets', normalBalance: 'Debit' },
    { code: '1020', name: 'Bank Accounts', category: 'Assets', subCategory: 'Current Assets', normalBalance: 'Debit' },
    { code: '1030', name: 'Accounts Receivable', category: 'Assets', subCategory: 'Current Assets', normalBalance: 'Debit' },
    { code: '1040', name: 'Pharmaceutical Inventory', category: 'Assets', subCategory: 'Current Assets', normalBalance: 'Debit' },
    { code: '1050', name: 'Input VAT Receivable', category: 'Assets', subCategory: 'Current Assets', normalBalance: 'Debit' },
    { code: '1060', name: 'Advance Payments to Suppliers', category: 'Assets', subCategory: 'Current Assets', normalBalance: 'Debit' },
    { code: '1510', name: 'Cold Storage Equipment', category: 'Assets', subCategory: 'Fixed Assets', normalBalance: 'Debit' },
    { code: '1520', name: 'Office Furniture & Fixtures', category: 'Assets', subCategory: 'Fixed Assets', normalBalance: 'Debit' },
    { code: '1530', name: 'Delivery Vehicles', category: 'Assets', subCategory: 'Fixed Assets', normalBalance: 'Debit' },
    // Liabilities
    { code: '2010', name: 'Accounts Payable', category: 'Liabilities', subCategory: 'Current Liabilities', normalBalance: 'Credit' },
    { code: '2020', name: 'Output VAT Payable', category: 'Liabilities', subCategory: 'Current Liabilities', normalBalance: 'Credit' },
    { code: '2030', name: 'Customer Advance Receipts', category: 'Liabilities', subCategory: 'Current Liabilities', normalBalance: 'Credit' },
    { code: '2040', name: 'Outstanding Expenses', category: 'Liabilities', subCategory: 'Current Liabilities', normalBalance: 'Credit' },
    { code: '2510', name: 'Business Term Loan', category: 'Liabilities', subCategory: 'Long-Term Liabilities', normalBalance: 'Credit' },
    // Equity
    { code: '3010', name: 'Share Capital', category: 'Equity', subCategory: 'Equity', normalBalance: 'Credit' },
    { code: '3020', name: 'Retained Earnings', category: 'Equity', subCategory: 'Equity', normalBalance: 'Credit' },
    // Income
    { code: '4010', name: 'Wholesale Sales Revenue', category: 'Income', subCategory: 'Operating Income', normalBalance: 'Credit' },
    { code: '4020', name: 'Retail POS Sales Revenue', category: 'Income', subCategory: 'Operating Income', normalBalance: 'Credit' },
    { code: '4030', name: 'Sales Returns & Allowances', category: 'Income', subCategory: 'Contra Revenue', normalBalance: 'Debit' },
    { code: '4110', name: 'Discount Received', category: 'Income', subCategory: 'Other Income', normalBalance: 'Credit' },
    { code: '4120', name: 'Interest & Other Income', category: 'Income', subCategory: 'Other Income', normalBalance: 'Credit' },
    // Expenses
    { code: '5010', name: 'Cost of Goods Sold', category: 'Expenses', subCategory: 'Direct Cost', normalBalance: 'Debit' },
    { code: '5020', name: 'Purchase & Freight Expenses', category: 'Expenses', subCategory: 'Direct Cost', normalBalance: 'Debit' },
    { code: '5110', name: 'Salaries & Wages', category: 'Expenses', subCategory: 'Operating Expenses', normalBalance: 'Debit' },
    { code: '5120', name: 'Office & Warehouse Rent', category: 'Expenses', subCategory: 'Operating Expenses', normalBalance: 'Debit' },
    { code: '5130', name: 'Electricity & Cold-Chain Power', category: 'Expenses', subCategory: 'Operating Expenses', normalBalance: 'Debit' },
    { code: '5140', name: 'Transportation & Delivery Fuel', category: 'Expenses', subCategory: 'Operating Expenses', normalBalance: 'Debit' },
    { code: '5150', name: 'Internet & Communication', category: 'Expenses', subCategory: 'Operating Expenses', normalBalance: 'Debit' },
    { code: '5160', name: 'Marketing & Promotion', category: 'Expenses', subCategory: 'Operating Expenses', normalBalance: 'Debit' },
    { code: '5170', name: 'Maintenance & Calibration', category: 'Expenses', subCategory: 'Operating Expenses', normalBalance: 'Debit' },
    { code: '5180', name: 'Administrative & Office Expenses', category: 'Expenses', subCategory: 'Operating Expenses', normalBalance: 'Debit' },
    { code: '5190', name: 'Bank Charges', category: 'Expenses', subCategory: 'Financial Expenses', normalBalance: 'Debit' },
    { code: '5200', name: 'Expired & Damaged Stock Loss', category: 'Expenses', subCategory: 'Inventory Loss', normalBalance: 'Debit' },
  ];

  return defs.map((d) => ({
    id: `${companyId}-ACC-${d.code}`,
    companyId,
    code: d.code,
    name: d.name,
    category: d.category,
    subCategory: d.subCategory,
    isSystem: true,
    openingBalance: 0,
    currentBalance: 0,
    normalBalance: d.normalBalance,
    status: 'Active',
    createdAt: now,
    updatedAt: now,
    createdBy: actor,
    updatedBy: actor,
  }));
}

export function createNumberSequences(companyId: string, prefix: string, now: string, actor: string): NumberSequence[] {
  const types = [
    ['PO', `${prefix}-PO`],
    ['GRN', `${prefix}-GRN`],
    ['PURCHASE_INVOICE', `${prefix}-PI`],
    ['PURCHASE_RETURN', `${prefix}-PR`],
    ['SALES_ORDER', `${prefix}-SO`],
    ['SALES_INVOICE', `${prefix}-SI`],
    ['RETAIL_POS', `${prefix}-POS`],
    ['SALES_RETURN', `${prefix}-SR`],
    ['JOURNAL', `${prefix}-JV`],
    ['PAYMENT_VOUCHER', `${prefix}-PV`],
    ['RECEIPT_VOUCHER', `${prefix}-RV`],
    ['CONTRA_VOUCHER', `${prefix}-CV`],
    ['CUSTOMER_RECEIPT', `${prefix}-CR`],
    ['SUPPLIER_PAYMENT', `${prefix}-SP`],
    ['EXPENSE', `${prefix}-EXP`],
    ['CREDIT_NOTE', `${prefix}-CN`],
    ['DEBIT_NOTE', `${prefix}-DN`],
  ];
  return types.map(([docType, pfx]) => ({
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
  }));
}

export function createEmptySeedDatabase(): PharmaDatabase {
  const now = new Date().toISOString();
  const today = todayIso();
  const fyLabel = getNepaliFiscalYear(today);
  const actor = 'System Init';

  const comp1Id = 'COMP-HPD';
  const comp2Id = 'COMP-VCR';

  const companies: Company[] = [
    {
      id: comp1Id,
      code: 'HPD',
      name: 'Himalaya Pharma Distributors',
      legalName: 'Himalaya Pharma Distributors Pvt. Ltd.',
      panVatNumber: '604829157',
      ddaLicenseNo: 'DDA-WH-44821',
      address: 'Tripureshwor Marg, Ward 11',
      city: 'Kathmandu',
      country: 'Nepal',
      email: 'finance@himalayapharma.com.np',
      phone: '+977-1-4251908',
      website: 'https://himalayapharma.com.np',
      logoUrl: '',
      currency: 'NPR',
      fiscalYearLabel: fyLabel,
      fiscalStartDate: `${new Date().getFullYear()}-07-16`,
      fiscalEndDate: `${new Date().getFullYear() + 1}-07-15`,
      vatRate: 13,
      invoicePrefix: 'HPD',
      nearExpiryAlertDays: 90,
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
    {
      id: comp2Id,
      code: 'VCR',
      name: 'Valley Care Retail Pharmacy',
      legalName: 'Valley Care Retail Pharmacy Pvt. Ltd.',
      panVatNumber: '609174283',
      ddaLicenseNo: 'DDA-RT-21904',
      address: 'Kupondole Height, Ward 10',
      city: 'Lalitpur',
      country: 'Nepal',
      email: 'billing@valleycarepharmacy.com.np',
      phone: '+977-1-5528340',
      website: 'https://valleycarepharmacy.com.np',
      logoUrl: '',
      currency: 'NPR',
      fiscalYearLabel: fyLabel,
      fiscalStartDate: `${new Date().getFullYear()}-07-16`,
      fiscalEndDate: `${new Date().getFullYear() + 1}-07-15`,
      vatRate: 13,
      invoicePrefix: 'VCR',
      nearExpiryAlertDays: 90,
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
  ];

  const branches: Branch[] = [
    {
      id: 'BR-HPD-01',
      companyId: comp1Id,
      code: 'KTM-HQ',
      name: 'Kathmandu Central Depot',
      address: 'Tripureshwor Marg, Kathmandu',
      phone: '+977-1-4251908',
      managerName: 'Prakash Adhikari',
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
    {
      id: 'BR-HPD-02',
      companyId: comp1Id,
      code: 'PKR-01',
      name: 'Pokhara Regional Hub',
      address: 'Prithvi Chowk, Pokhara',
      phone: '+977-61-530214',
      managerName: 'Sunita Gurung',
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
    {
      id: 'BR-VCR-01',
      companyId: comp2Id,
      code: 'LTP-01',
      name: 'Kupondole Main Counter',
      address: 'Kupondole Height, Lalitpur',
      phone: '+977-1-5528340',
      managerName: 'Ramesh Shrestha',
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
  ];

  const roleDefs: Array<{ name: RoleName; desc: string }> = [
    { name: 'Super Admin', desc: 'Full multi-company access, configuration, and security control' },
    { name: 'Company Admin', desc: 'Full administrative control within assigned company' },
    { name: 'Accountant', desc: 'General ledger, vouchers, AR/AP, VAT, and financial statements' },
    { name: 'Finance Manager', desc: 'Financial approvals, cash/bank management, and reporting' },
    { name: 'Purchase Manager', desc: 'Procurement, GRN, supplier management, and batch intake' },
    { name: 'Sales Manager', desc: 'Wholesale invoicing, credit limits, and receivables oversight' },
    { name: 'Salesperson', desc: 'Sales orders, quotations, and customer follow-up' },
    { name: 'Storekeeper', desc: 'Warehouse stock transfers, physical verification, and expiry control' },
    { name: 'Cashier', desc: 'Retail POS billing and daily cash collection' },
    { name: 'Auditor', desc: 'Read-only access to all ledgers, audit logs, and tax reports' },
  ];

  const roles: RoleRecord[] = roleDefs.map((r, idx) => ({
    id: `ROLE-${String(idx + 1).padStart(2, '0')}`,
    name: r.name,
    description: r.desc,
    isSystem: true,
    createdAt: now,
  }));

  const permissions: PermissionRecord[] = roles.flatMap((role) => {
    const map = ROLE_PERMISSION_MAP[role.name];
    return Object.entries(map).map(([module, actions]) => ({
      id: `PERM-${role.id}-${module}`,
      roleId: role.id,
      module,
      actions,
    }));
  });

  // Seed non-admin staff accounts with locked unguessable hashes until admin sets passwords
  const lockedCred = () => {
    const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
    return { passwordHash: hash, salt };
  };
  const users: UserRecord[] = [
    {
      id: 'USR-001',
      companyId: comp1Id,
      allowedCompanyIds: [comp1Id, comp2Id],
      fullName: 'Dr. Kavita Sharma',
      email: 'admin@pharmaflow.erp',
      roleId: 'ROLE-01',
      roleName: 'Super Admin',
      ...lockedCred(),
      avatarUrl: '/src/assets/images/avatar_admin_portrait_1798734194465.jpg',
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
    {
      id: 'USR-002',
      companyId: comp1Id,
      allowedCompanyIds: [comp1Id],
      fullName: 'Binod Karki',
      email: 'accounts@himalayapharma.com.np',
      roleId: 'ROLE-03',
      roleName: 'Accountant',
      ...lockedCred(),
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
    {
      id: 'USR-003',
      companyId: comp1Id,
      allowedCompanyIds: [comp1Id],
      fullName: 'Anjali Rai',
      email: 'store@himalayapharma.com.np',
      roleId: 'ROLE-08',
      roleName: 'Storekeeper',
      ...lockedCred(),
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
    {
      id: 'USR-004',
      companyId: comp2Id,
      allowedCompanyIds: [comp2Id],
      fullName: 'Suman Maharjan',
      email: 'pos@valleycarepharmacy.com.np',
      roleId: 'ROLE-09',
      roleName: 'Cashier',
      ...lockedCred(),
      status: 'Active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
    },
  ];

  const categories: ProductCategory[] = [
    { id: 'CAT-1', companyId: comp1Id, name: 'Antibiotics', description: 'Oral and injectable antibacterials', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'CAT-2', companyId: comp1Id, name: 'Analgesics & Antipyretics', description: 'Pain relief and fever reducers', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'CAT-3', companyId: comp1Id, name: 'Gastrointestinal', description: 'PPIs, antacids, and oral rehydration', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'CAT-4', companyId: comp1Id, name: 'Endocrinology & Diabetes', description: 'Insulins and oral hypoglycemics', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'CAT-5', companyId: comp1Id, name: 'Surgical & Medical Devices', description: 'Diagnostic monitors and consumables', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'CAT-6', companyId: comp2Id, name: 'OTC & Essential Medicines', description: 'Retail pharmacy fast-movers', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
  ];

  const manufacturers: Manufacturer[] = [
    { id: 'MFG-1', companyId: comp1Id, name: 'Deurali-Janta Pharmaceuticals', country: 'Nepal', contactEmail: 'supply@deuralijanta.com', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'MFG-2', companyId: comp1Id, name: 'Nepal Pharmaceuticals Lab (NPL)', country: 'Nepal', contactEmail: 'orders@npl.com.np', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'MFG-3', companyId: comp1Id, name: 'Quest Pharmaceuticals', country: 'Nepal', contactEmail: 'sales@questpharma.com.np', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'MFG-4', companyId: comp1Id, name: 'Cipla Healthcare Ltd.', country: 'India', contactEmail: 'exports@cipla.example', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'MFG-5', companyId: comp1Id, name: 'Omnimed Diagnostics', country: 'Japan', contactEmail: 'dist@omnimed.example', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
  ];

  const units: UnitMaster[] = [
    { id: 'U-TAB', companyId: comp1Id, name: 'Tablet', shortCode: 'Tab', description: 'Single tablet unit', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'U-STR', companyId: comp1Id, name: 'Strip', shortCode: 'Str', description: 'Blister strip', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'U-BOX', companyId: comp1Id, name: 'Box', shortCode: 'Box', description: 'Inner retail box', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'U-CTN', companyId: comp1Id, name: 'Carton', shortCode: 'Ctn', description: 'Master shipper carton', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'U-BTL', companyId: comp1Id, name: 'Bottle', shortCode: 'Btl', description: 'Liquid bottle', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'U-VIL', companyId: comp1Id, name: 'Vial', shortCode: 'Vil', description: 'Injectable vial', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'U-PCS', companyId: comp1Id, name: 'Piece', shortCode: 'Pcs', description: 'Individual device or pair', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
  ];

  const warehouses: Warehouse[] = [
    { id: 'WH-HPD-MAIN', companyId: comp1Id, code: 'WH-01', name: 'Main Ambient Warehouse', branchId: 'BR-HPD-01', location: 'Tripureshwor Block A', coldChain: false, status: 'Active', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'WH-HPD-COLD', companyId: comp1Id, code: 'WH-02', name: 'Cold-Chain Vault (2-8°C)', branchId: 'BR-HPD-01', location: 'Tripureshwor Block B', coldChain: true, status: 'Active', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
    { id: 'WH-VCR-MAIN', companyId: comp2Id, code: 'WH-R1', name: 'Retail Store & Dispensary', branchId: 'BR-VCR-01', location: 'Kupondole Floor 1', coldChain: false, status: 'Active', createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor },
  ];

  const customers: Customer[] = [
    {
      id: 'CUST-1', companyId: comp1Id, code: 'C-0001', name: 'Grande Valley Hospital', customerType: 'Hospital',
      panVatNumber: '302918471', address: 'Dhapasi, Kathmandu', contactPerson: 'Dr. Mahesh Thapa', mobile: '+977-9851023401', email: 'procurement@grandehospital.example',
      creditLimit: 800000, creditDays: 45, openingBalance: 0, currentOutstanding: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'CUST-2', companyId: comp1Id, code: 'C-0002', name: 'New Baneshwor Medicos', customerType: 'Retail Pharmacy',
      panVatNumber: '601849203', address: 'New Baneshwor, Kathmandu', contactPerson: 'Dipak Joshi', mobile: '+977-9841223344', email: 'orders@baneshwormedicos.example',
      creditLimit: 250000, creditDays: 30, openingBalance: 0, currentOutstanding: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'CUST-3', companyId: comp1Id, code: 'C-0003', name: 'Patan City Clinic & Pharmacy', customerType: 'Clinic',
      panVatNumber: '605310942', address: 'Lagankhel, Lalitpur', contactPerson: 'Sita Basnet', mobile: '+977-9801189234', email: 'pharmacy@patanclinic.example',
      creditLimit: 350000, creditDays: 30, openingBalance: 0, currentOutstanding: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'CUST-4', companyId: comp1Id, code: 'C-0004', name: 'Narayani Wholesale Distributors', customerType: 'Wholesale Customer',
      panVatNumber: '607441982', address: 'Bharatpur-10, Chitwan', contactPerson: 'Hari Neupane', mobile: '+977-9855011223', email: 'buy@narayanidist.example',
      creditLimit: 1200000, creditDays: 60, openingBalance: 0, currentOutstanding: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'CUST-5', companyId: comp2Id, code: 'RC-001', name: 'Walk-in Retail Customer', customerType: 'Individual Customer',
      panVatNumber: '', address: 'Counter Sale', contactPerson: 'Walk-in', mobile: '', email: '',
      creditLimit: 0, creditDays: 0, openingBalance: 0, currentOutstanding: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
  ];

  const suppliers: Supplier[] = [
    {
      id: 'SUP-1', companyId: comp1Id, code: 'S-0001', name: 'Deurali-Janta Direct Supply',
      panVatNumber: '300182941', address: 'Dhapasi Industrial Zone, Kathmandu', contactPerson: 'Rajendra Poudel', phone: '+977-1-4372180', email: 'billing@djpl.example',
      bankDetails: 'Nabil Bank · A/C 02101017500129', openingBalance: 0, creditLimit: 2500000, creditDays: 45, outstandingBalance: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'SUP-2', companyId: comp1Id, code: 'S-0002', name: 'Quest Pharma Nepal',
      panVatNumber: '301994827', address: 'Chhata Pipra, Bara', contactPerson: 'Nabin Subedi', phone: '+977-1-4781220', email: 'dispatch@quest.example',
      bankDetails: 'Global IME Bank · A/C 08401010002914', openingBalance: 0, creditLimit: 1800000, creditDays: 30, outstandingBalance: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'SUP-3', companyId: comp1Id, code: 'S-0003', name: 'Apex Surgical & Cold-Chain Imports',
      panVatNumber: '602837195', address: 'Birgunj Dry Port Road, Parsa', contactPerson: 'Gopal Agrawal', phone: '+977-51-521894', email: 'import@apexmed.example',
      bankDetails: 'Himalayan Bank · A/C 01900284910018', openingBalance: 0, creditLimit: 1500000, creditDays: 45, outstandingBalance: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'SUP-4', companyId: comp2Id, code: 'RS-001', name: 'Himalaya Pharma Distributors',
      panVatNumber: '604829157', address: 'Tripureshwor, Kathmandu', contactPerson: 'Wholesale Desk', phone: '+977-1-4251908', email: 'finance@himalayapharma.com.np',
      bankDetails: 'Nabil Bank · A/C 02101017500991', openingBalance: 0, creditLimit: 500000, creditDays: 30, outstandingBalance: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
  ];

  const products: Product[] = [
    {
      id: 'PRD-1', companyId: comp1Id, code: 'MED-1001', name: 'Cetamol 500mg Tablet', genericName: 'Paracetamol',
      brandName: 'Cetamol', composition: 'Paracetamol BP 500mg', manufacturerId: 'MFG-2', manufacturerName: 'Nepal Pharmaceuticals Lab (NPL)',
      categoryId: 'CAT-2', categoryName: 'Analgesics & Antipyretics', dosageForm: 'Tablet', strength: '500mg', packSize: '10×10 Tabs',
      baseUnit: 'Strip', unitConversions: [{ unitName: 'Strip', factorToBase: 1 }, { unitName: 'Box', factorToBase: 10 }, { unitName: 'Carton', factorToBase: 100 }],
      barcode: '8901234500011', skuCode: 'NPL-CTM-500', hsnCode: '30049099', purchasePrice: 11.5, costPrice: 11.5, mrp: 16, wholesalePrice: 13.5, retailPrice: 15.5,
      vatCategory: 'Exempt (0%)', vatRate: 0, minStockLevel: 150, maxStockLevel: 2500, reorderLevel: 300, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-2', companyId: comp1Id, code: 'MED-1002', name: 'Amoxyclav 625mg Tablet', genericName: 'Amoxicillin + Clavulanic Acid',
      brandName: 'Clavum 625', composition: 'Amoxicillin 500mg + Clavulanic Acid 125mg', manufacturerId: 'MFG-1', manufacturerName: 'Deurali-Janta Pharmaceuticals',
      categoryId: 'CAT-1', categoryName: 'Antibiotics', dosageForm: 'Tablet', strength: '625mg', packSize: '10×6 Tabs',
      baseUnit: 'Strip', unitConversions: [{ unitName: 'Strip', factorToBase: 1 }, { unitName: 'Box', factorToBase: 10 }, { unitName: 'Carton', factorToBase: 50 }],
      barcode: '8901234500028', skuCode: 'DJPL-AMX-625', hsnCode: '30041090', purchasePrice: 165, costPrice: 165, mrp: 225, wholesalePrice: 188, retailPrice: 220,
      vatCategory: 'Exempt (0%)', vatRate: 0, minStockLevel: 80, maxStockLevel: 1200, reorderLevel: 180, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-3', companyId: comp1Id, code: 'MED-1003', name: 'Azithro 500mg Tablet', genericName: 'Azithromycin',
      brandName: 'Azee-500', composition: 'Azithromycin Dihydrate IP 500mg', manufacturerId: 'MFG-4', manufacturerName: 'Cipla Healthcare Ltd.',
      categoryId: 'CAT-1', categoryName: 'Antibiotics', dosageForm: 'Tablet', strength: '500mg', packSize: '10×3 Tabs',
      baseUnit: 'Strip', unitConversions: [{ unitName: 'Strip', factorToBase: 1 }, { unitName: 'Box', factorToBase: 10 }, { unitName: 'Carton', factorToBase: 80 }],
      barcode: '8901234500035', skuCode: 'CPL-AZM-500', hsnCode: '30042064', purchasePrice: 82, costPrice: 82, mrp: 118, wholesalePrice: 95, retailPrice: 115,
      vatCategory: 'Exempt (0%)', vatRate: 0, minStockLevel: 100, maxStockLevel: 1000, reorderLevel: 200, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-4', companyId: comp1Id, code: 'MED-1004', name: 'Pantop 40mg Capsule', genericName: 'Pantoprazole',
      brandName: 'Pantop-40', composition: 'Pantoprazole Sodium 40mg', manufacturerId: 'MFG-3', manufacturerName: 'Quest Pharmaceuticals',
      categoryId: 'CAT-3', categoryName: 'Gastrointestinal', dosageForm: 'Capsule', strength: '40mg', packSize: '10×10 Caps',
      baseUnit: 'Strip', unitConversions: [{ unitName: 'Strip', factorToBase: 1 }, { unitName: 'Box', factorToBase: 10 }, { unitName: 'Carton', factorToBase: 100 }],
      barcode: '8901234500042', skuCode: 'QST-PNP-40', hsnCode: '30049039', purchasePrice: 48, costPrice: 48, mrp: 72, wholesalePrice: 58, retailPrice: 70,
      vatCategory: 'Exempt (0%)', vatRate: 0, minStockLevel: 120, maxStockLevel: 1800, reorderLevel: 250, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-5', companyId: comp1Id, code: 'MED-1005', name: 'Insulin Glargine 100IU/ml', genericName: 'Insulin Glargine',
      brandName: 'Glargine Pen', composition: 'Insulin Glargine 100IU/ml (3ml Cartridge)', manufacturerId: 'MFG-4', manufacturerName: 'Cipla Healthcare Ltd.',
      categoryId: 'CAT-4', categoryName: 'Endocrinology & Diabetes', dosageForm: 'Injection', strength: '100IU/ml', packSize: '5×3ml Vial',
      baseUnit: 'Vial', unitConversions: [{ unitName: 'Vial', factorToBase: 1 }, { unitName: 'Box', factorToBase: 5 }],
      barcode: '8901234500059', skuCode: 'CPL-INS-100', hsnCode: '30043110', purchasePrice: 680, costPrice: 680, mrp: 920, wholesalePrice: 775, retailPrice: 895,
      vatCategory: 'Exempt (0%)', vatRate: 0, minStockLevel: 40, maxStockLevel: 400, reorderLevel: 80, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-6', companyId: comp1Id, code: 'MED-1006', name: 'Cefixime Oral Syrup 100mg/5ml', genericName: 'Cefixime Trihydrate',
      brandName: 'Cef-O Syrup', composition: 'Cefixime 100mg per 5ml (30ml)', manufacturerId: 'MFG-1', manufacturerName: 'Deurali-Janta Pharmaceuticals',
      categoryId: 'CAT-1', categoryName: 'Antibiotics', dosageForm: 'Syrup', strength: '100mg/5ml', packSize: '30ml Bottle',
      baseUnit: 'Bottle', unitConversions: [{ unitName: 'Bottle', factorToBase: 1 }, { unitName: 'Box', factorToBase: 10 }, { unitName: 'Carton', factorToBase: 60 }],
      barcode: '8901234500066', skuCode: 'DJPL-CFX-SYR', hsnCode: '30042019', purchasePrice: 92, costPrice: 92, mrp: 132, wholesalePrice: 108, retailPrice: 128,
      vatCategory: 'Exempt (0%)', vatRate: 0, minStockLevel: 60, maxStockLevel: 800, reorderLevel: 120, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-7', companyId: comp1Id, code: 'MED-1007', name: 'Digital Blood Glucose Monitor', genericName: 'Glucometer Kit',
      brandName: 'GlucoSense Pro', composition: 'Meter + 25 Test Strips + Lancet Device', manufacturerId: 'MFG-5', manufacturerName: 'Omnimed Diagnostics',
      categoryId: 'CAT-5', categoryName: 'Surgical & Medical Devices', dosageForm: 'Medical Device', strength: 'Standard Kit', packSize: '1 Kit / Box',
      baseUnit: 'Piece', unitConversions: [{ unitName: 'Piece', factorToBase: 1 }, { unitName: 'Box', factorToBase: 10 }],
      barcode: '8901234500073', skuCode: 'OMN-BGM-PRO', hsnCode: '90278090', purchasePrice: 1150, costPrice: 1150, mrp: 1850, wholesalePrice: 1420, retailPrice: 1750,
      vatCategory: 'Taxable (13%)', vatRate: 13, minStockLevel: 25, maxStockLevel: 200, reorderLevel: 45, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-8', companyId: comp1Id, code: 'MED-1008', name: 'Sterile Surgical Gloves (Size 7.5)', genericName: 'Latex Surgical Gloves',
      brandName: 'SteriTouch', composition: 'Powder-free Latex Pairs (50 Pairs/Box)', manufacturerId: 'MFG-5', manufacturerName: 'Omnimed Diagnostics',
      categoryId: 'CAT-5', categoryName: 'Surgical & Medical Devices', dosageForm: 'Surgical Product', strength: '7.5', packSize: '50 Pairs/Box',
      baseUnit: 'Box', unitConversions: [{ unitName: 'Box', factorToBase: 1 }, { unitName: 'Carton', factorToBase: 12 }],
      barcode: '8901234500080', skuCode: 'OMN-GLV-75', hsnCode: '40151100', purchasePrice: 1380, costPrice: 1380, mrp: 1950, wholesalePrice: 1620, retailPrice: 1890,
      vatCategory: 'Taxable (13%)', vatRate: 13, minStockLevel: 20, maxStockLevel: 240, reorderLevel: 40, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-9', companyId: comp2Id, code: 'RMED-201', name: 'Cetamol 500mg Tablet (Retail)', genericName: 'Paracetamol',
      brandName: 'Cetamol', composition: 'Paracetamol BP 500mg', manufacturerId: 'MFG-2', manufacturerName: 'Nepal Pharmaceuticals Lab (NPL)',
      categoryId: 'CAT-6', categoryName: 'OTC & Essential Medicines', dosageForm: 'Tablet', strength: '500mg', packSize: '10×10 Tabs',
      baseUnit: 'Strip', unitConversions: [{ unitName: 'Strip', factorToBase: 1 }, { unitName: 'Box', factorToBase: 10 }],
      barcode: '8901234500011', skuCode: 'VCR-CTM-500', hsnCode: '30049099', purchasePrice: 13.5, costPrice: 13.5, mrp: 16, wholesalePrice: 14.5, retailPrice: 16,
      vatCategory: 'Exempt (0%)', vatRate: 0, minStockLevel: 40, maxStockLevel: 500, reorderLevel: 80, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'PRD-10', companyId: comp2Id, code: 'RMED-202', name: 'Digital Thermometer Flexi', genericName: 'Clinical Thermometer',
      brandName: 'ThermoCare', composition: 'Flexible Waterproof Digital Tip', manufacturerId: 'MFG-5', manufacturerName: 'Omnimed Diagnostics',
      categoryId: 'CAT-6', categoryName: 'OTC & Essential Medicines', dosageForm: 'Medical Device', strength: 'Digital', packSize: '1 Pc',
      baseUnit: 'Piece', unitConversions: [{ unitName: 'Piece', factorToBase: 1 }],
      barcode: '8901234500998', skuCode: 'VCR-THM-01', hsnCode: '90251190', purchasePrice: 185, costPrice: 185, mrp: 320, wholesalePrice: 240, retailPrice: 295,
      vatCategory: 'Taxable (13%)', vatRate: 13, minStockLevel: 15, maxStockLevel: 150, reorderLevel: 25, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
  ];

  // Opening batches including Active, Near-Expiry (24 days & 68 days), and 1 Expired batch to showcase FEFO blocking
  const batches: Batch[] = [
    {
      id: 'BCH-101', companyId: comp1Id, productId: 'PRD-1', productName: 'Cetamol 500mg Tablet', productCode: 'MED-1001',
      batchNumber: 'CTM-2504A', mfgDate: addDays(today, -320), expiryDate: addDays(today, 24), purchaseDate: addDays(today, -120),
      supplierId: 'SUP-1', supplierName: 'Deurali-Janta Direct Supply', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 400, freeQty: 40, availableQty: 260, purchaseRate: 11.5, mrp: 16, sellingPrice: 13.5, status: 'Near Expiry',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-102', companyId: comp1Id, productId: 'PRD-1', productName: 'Cetamol 500mg Tablet', productCode: 'MED-1001',
      batchNumber: 'CTM-2601B', mfgDate: addDays(today, -60), expiryDate: addDays(today, 620), purchaseDate: addDays(today, -30),
      supplierId: 'SUP-1', supplierName: 'Deurali-Janta Direct Supply', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 900, freeQty: 90, availableQty: 990, purchaseRate: 11.5, mrp: 16, sellingPrice: 13.5, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-103', companyId: comp1Id, productId: 'PRD-2', productName: 'Amoxyclav 625mg Tablet', productCode: 'MED-1002',
      batchNumber: 'AMX-2602C', mfgDate: addDays(today, -90), expiryDate: addDays(today, 450), purchaseDate: addDays(today, -45),
      supplierId: 'SUP-1', supplierName: 'Deurali-Janta Direct Supply', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 320, freeQty: 20, availableQty: 245, purchaseRate: 165, mrp: 225, sellingPrice: 188, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-104', companyId: comp1Id, productId: 'PRD-3', productName: 'Azithro 500mg Tablet', productCode: 'MED-1003',
      batchNumber: 'AZM-2411X', mfgDate: addDays(today, -750), expiryDate: addDays(today, -18), purchaseDate: addDays(today, -400),
      supplierId: 'SUP-2', supplierName: 'Quest Pharma Nepal', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 120, freeQty: 0, availableQty: 35, purchaseRate: 82, mrp: 118, sellingPrice: 95, status: 'Expired',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-105', companyId: comp1Id, productId: 'PRD-3', productName: 'Azithro 500mg Tablet', productCode: 'MED-1003',
      batchNumber: 'AZM-2605A', mfgDate: addDays(today, -40), expiryDate: addDays(today, 510), purchaseDate: addDays(today, -20),
      supplierId: 'SUP-2', supplierName: 'Quest Pharma Nepal', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 450, freeQty: 30, availableQty: 380, purchaseRate: 82, mrp: 118, sellingPrice: 95, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-106', companyId: comp1Id, productId: 'PRD-4', productName: 'Pantop 40mg Capsule', productCode: 'MED-1004',
      batchNumber: 'PNP-2509D', mfgDate: addDays(today, -240), expiryDate: addDays(today, 68), purchaseDate: addDays(today, -95),
      supplierId: 'SUP-2', supplierName: 'Quest Pharma Nepal', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 500, freeQty: 50, availableQty: 190, purchaseRate: 48, mrp: 72, sellingPrice: 58, status: 'Near Expiry',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-107', companyId: comp1Id, productId: 'PRD-5', productName: 'Insulin Glargine 100IU/ml', productCode: 'MED-1005',
      batchNumber: 'INS-2603K', mfgDate: addDays(today, -50), expiryDate: addDays(today, 340), purchaseDate: addDays(today, -25),
      supplierId: 'SUP-3', supplierName: 'Apex Surgical & Cold-Chain Imports', warehouseId: 'WH-HPD-COLD', warehouseName: 'Cold-Chain Vault (2-8°C)',
      qtyReceived: 120, freeQty: 5, availableQty: 32, purchaseRate: 680, mrp: 920, sellingPrice: 775, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-108', companyId: comp1Id, productId: 'PRD-6', productName: 'Cefixime Oral Syrup 100mg/5ml', productCode: 'MED-1006',
      batchNumber: 'CFX-2601S', mfgDate: addDays(today, -80), expiryDate: addDays(today, 480), purchaseDate: addDays(today, -40),
      supplierId: 'SUP-1', supplierName: 'Deurali-Janta Direct Supply', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 280, freeQty: 20, availableQty: 225, purchaseRate: 92, mrp: 132, sellingPrice: 108, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-109', companyId: comp1Id, productId: 'PRD-7', productName: 'Digital Blood Glucose Monitor', productCode: 'MED-1007',
      batchNumber: 'BGM-2602M', mfgDate: addDays(today, -120), expiryDate: addDays(today, 980), purchaseDate: addDays(today, -35),
      supplierId: 'SUP-3', supplierName: 'Apex Surgical & Cold-Chain Imports', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 90, freeQty: 0, availableQty: 68, purchaseRate: 1150, mrp: 1850, sellingPrice: 1420, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-110', companyId: comp1Id, productId: 'PRD-8', productName: 'Sterile Surgical Gloves (Size 7.5)', productCode: 'MED-1008',
      batchNumber: 'GLV-2512G', mfgDate: addDays(today, -160), expiryDate: addDays(today, 730), purchaseDate: addDays(today, -60),
      supplierId: 'SUP-3', supplierName: 'Apex Surgical & Cold-Chain Imports', warehouseId: 'WH-HPD-MAIN', warehouseName: 'Main Ambient Warehouse',
      qtyReceived: 100, freeQty: 4, availableQty: 74, purchaseRate: 1380, mrp: 1950, sellingPrice: 1620, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-201', companyId: comp2Id, productId: 'PRD-9', productName: 'Cetamol 500mg Tablet (Retail)', productCode: 'RMED-201',
      batchNumber: 'CTM-2601B', mfgDate: addDays(today, -60), expiryDate: addDays(today, 620), purchaseDate: addDays(today, -15),
      supplierId: 'SUP-4', supplierName: 'Himalaya Pharma Distributors', warehouseId: 'WH-VCR-MAIN', warehouseName: 'Retail Store & Dispensary',
      qtyReceived: 200, freeQty: 10, availableQty: 175, purchaseRate: 13.5, mrp: 16, sellingPrice: 16, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BCH-202', companyId: comp2Id, productId: 'PRD-10', productName: 'Digital Thermometer Flexi', productCode: 'RMED-202',
      batchNumber: 'THM-2604R', mfgDate: addDays(today, -80), expiryDate: addDays(today, 1100), purchaseDate: addDays(today, -20),
      supplierId: 'SUP-4', supplierName: 'Himalaya Pharma Distributors', warehouseId: 'WH-VCR-MAIN', warehouseName: 'Retail Store & Dispensary',
      qtyReceived: 60, freeQty: 0, availableQty: 48, purchaseRate: 185, mrp: 320, sellingPrice: 295, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
  ];

  const coa = [
    ...buildInitialCoa(comp1Id, now, actor),
    ...buildInitialCoa(comp2Id, now, actor),
  ];

  const cashAccounts: CashAccount[] = [
    {
      id: 'CASH-HPD-01', companyId: comp1Id, code: 'CSH-01', name: 'Kathmandu Main Cash Box',
      ledgerAccountId: `${comp1Id}-ACC-1010`, custodian: 'Prakash Adhikari', openingBalance: 0, currentBalance: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'CASH-VCR-01', companyId: comp2Id, code: 'CSH-R1', name: 'POS Counter Cash Drawer',
      ledgerAccountId: `${comp2Id}-ACC-1010`, custodian: 'Suman Maharjan', openingBalance: 0, currentBalance: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
  ];

  const bankAccounts: BankAccount[] = [
    {
      id: 'BNK-HPD-01', companyId: comp1Id, code: 'BNK-01', bankName: 'Nabil Bank Ltd.', accountName: 'Himalaya Pharma Distributors',
      accountNumber: '02101017500991', branchName: 'Tripureshwor Branch', swiftCode: 'NARBNPKA',
      ledgerAccountId: `${comp1Id}-ACC-1020`, openingBalance: 0, currentBalance: 0, reconciledBalance: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'BNK-VCR-01', companyId: comp2Id, code: 'BNK-R1', bankName: 'Global IME Bank Ltd.', accountName: 'Valley Care Retail Pharmacy',
      accountNumber: '08401010004412', branchName: 'Kupondole Branch', swiftCode: 'GLBBNPKA',
      ledgerAccountId: `${comp2Id}-ACC-1020`, openingBalance: 0, currentBalance: 0, reconciledBalance: 0, status: 'Active',
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
  ];

  const fiscalYears: FiscalYear[] = [
    {
      id: 'FY-HPD-1', companyId: comp1Id, label: `FY ${fyLabel}`, bsLabel: fyLabel,
      startDate: `${new Date().getFullYear()}-07-16`, endDate: `${new Date().getFullYear() + 1}-07-15`,
      isCurrent: true, isClosed: false, createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
    {
      id: 'FY-VCR-1', companyId: comp2Id, label: `FY ${fyLabel}`, bsLabel: fyLabel,
      startDate: `${new Date().getFullYear()}-07-16`, endDate: `${new Date().getFullYear() + 1}-07-15`,
      isCurrent: true, isClosed: false, createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    },
  ];

  const sequences = [
    ...createNumberSequences(comp1Id, 'HPD', now, actor),
    ...createNumberSequences(comp2Id, 'VCR', now, actor),
  ];

  const stockLedger = batches.map((b) => ({
    id: uid('SL'),
    companyId: b.companyId,
    txDate: b.purchaseDate,
    txType: 'Opening Stock' as const,
    referenceNo: `OPN-${b.batchNumber}`,
    productId: b.productId,
    productName: b.productName,
    batchId: b.id,
    batchNumber: b.batchNumber,
    warehouseId: b.warehouseId,
    warehouseName: b.warehouseName,
    qtyIn: b.availableQty,
    qtyOut: 0,
    balanceQty: b.availableQty,
    unitCost: b.purchaseRate,
    totalValue: Number((b.availableQty * b.purchaseRate).toFixed(2)),
    narration: `Opening batch balance (${b.batchNumber}, Exp ${b.expiryDate})`,
    createdAt: now,
    updatedAt: now,
    createdBy: actor,
    updatedBy: actor,
  }));

  const expenses: Expense[] = [];

  return {
    Companies: companies,
    Branches: branches,
    Users: users,
    Roles: roles,
    Permissions: permissions,
    Customers: customers,
    Suppliers: suppliers,
    Products: products,
    ProductCategories: categories,
    Manufacturers: manufacturers,
    Units: units,
    Warehouses: warehouses,
    Batches: batches,
    StockLedger: stockLedger,
    StockSummary: [],
    PurchaseOrders: [],
    PurchaseInvoices: [],
    PurchaseItems: [],
    PurchaseReturns: [],
    SalesOrders: [],
    SalesInvoices: [],
    SalesItems: [],
    SalesReturns: [],
    ChartOfAccounts: coa,
    JournalEntries: [],
    JournalEntryLines: [],
    GeneralLedger: [],
    PaymentVouchers: [],
    ReceiptVouchers: [],
    ContraVouchers: [],
    CashAccounts: cashAccounts,
    BankAccounts: bankAccounts,
    BankTransactions: [],
    Expenses: expenses,
    TaxRecords: [],
    CustomerReceipts: [],
    SupplierPayments: [],
    CreditNotes: [],
    DebitNotes: [],
    FiscalYears: fiscalYears,
    NumberSequences: sequences,
    Approvals: [],
    AuditLogs: [
      {
        id: uid('AUD'),
        companyId: comp1Id,
        timestamp: now,
        userId: 'SYSTEM',
        userName: 'System Initializer',
        userRole: 'System',
        action: 'DATABASE_INIT',
        module: 'System',
        recordId: 'SCHEMA-44',
        summary: 'Initialized all 44 PharmaFlow ERP worksheets, multi-company Chart of Accounts, and opening batch inventory.',
        createdAt: now,
        updatedAt: now,
        createdBy: actor,
        updatedBy: actor,
      },
    ],
    AppSettings: [
      {
        id: 'GLOBAL-SETTINGS',
        googleServiceAccountEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '',
        googleSpreadsheetId: process.env.GOOGLE_SPREADSHEET_ID || '',
        googleDriveFolderId: process.env.GOOGLE_DRIVE_FOLDER_ID || '',
        gasWebAppUrl: process.env.GAS_WEBAPP_URL || '',
        applicationName: 'PharmaFlow ERP',
        defaultCompanyId: comp1Id,
        databaseVersion: '1.0.0',
        autoDailyBackup: true,
        adminClaimed: Boolean(process.env.ADMIN_PASSWORD),
        driveFiles: [
          {
            id: 'DRV-INIT-1',
            companyId: comp1Id,
            category: 'Company Logo',
            fileName: 'himalaya_pharma_brand_kit.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 248120,
            driveFileId: 'pending-drive-sync-001',
            linkedRef: 'COMP-HPD',
            uploadedBy: 'System',
            uploadedAt: now,
          },
          {
            id: 'DRV-INIT-2',
            companyId: comp1Id,
            category: 'Supplier Document',
            fileName: 'deurali_janta_dda_certificate.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 412800,
            driveFileId: 'pending-drive-sync-002',
            linkedRef: 'SUP-1',
            uploadedBy: 'System',
            uploadedAt: now,
          },
        ],
        updatedAt: now,
      },
    ],
  };
}
