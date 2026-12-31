import fs from 'fs';
import path from 'path';
import type { PharmaDatabase } from '../src/shared/types.ts';
import { SHEET_NAMES } from '../src/shared/types.ts';
import { createEmptySeedDatabase } from './seed.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'pharmaflow_db.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

let cachedDb: PharmaDatabase | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

export function loadDatabase(): PharmaDatabase {
  if (cachedDb) return cachedDb;
  ensureDirs();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PharmaDatabase;
      // Ensure every worksheet array exists (schema forward migration)
      for (const sheet of SHEET_NAMES) {
        if (!Array.isArray(parsed[sheet])) {
          (parsed as unknown as Record<string, unknown[]>)[sheet] = [];
        }
      }
      cachedDb = parsed;
      return cachedDb;
    } catch (err) {
      console.error('Failed to read database file, reinitializing:', err);
    }
  }
  cachedDb = createEmptySeedDatabase();
  persistSync(cachedDb);
  return cachedDb;
}

function persistSync(db: PharmaDatabase): void {
  ensureDirs();
  const tmpFile = DB_FILE + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

/**
 * Serialized write lock mirroring Google Apps Script LockService to prevent
 * concurrent transaction conflicts or partial writes.
 */
export async function withDbLock<T>(mutator: (db: PharmaDatabase) => T | Promise<T>): Promise<T> {
  const prev = writeQueue;
  let release!: () => void;
  writeQueue = new Promise<void>((res) => {
    release = res;
  });
  await prev;
  try {
    const db = loadDatabase();
    const result = await mutator(db);
    persistSync(db);
    return result;
  } finally {
    release();
  }
}

export function createLocalBackup(reason = 'manual'): { fileName: string; sizeBytes: number; createdAt: string } {
  ensureDirs();
  const db = loadDatabase();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'manual';
  const fileName = `pharmaflow_${safeReason}_${stamp}.json`;
  const target = path.join(BACKUP_DIR, fileName);
  if (!target.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Invalid backup path');
  }
  const content = JSON.stringify(db, null, 2);
  fs.writeFileSync(target, content, 'utf8');
  db.AppSettings[0].lastBackupAt = new Date().toISOString();
  persistSync(db);
  return {
    fileName,
    sizeBytes: Buffer.byteLength(content, 'utf8'),
    createdAt: db.AppSettings[0].lastBackupAt,
  };
}

export function listLocalBackups(): Array<{ fileName: string; sizeBytes: number; createdAt: string }> {
  ensureDirs();
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json'));
  return files
    .map((fileName) => {
      const full = path.join(BACKUP_DIR, fileName);
      const stat = fs.statSync(full);
      return { fileName, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function restoreLocalBackup(fileName: string): PharmaDatabase {
  ensureDirs();
  const base = path.basename(fileName);
  const full = path.resolve(BACKUP_DIR, base);
  if (!full.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(full)) {
    throw new Error('Backup file not found.');
  }
  const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as PharmaDatabase;
  for (const sheet of SHEET_NAMES) {
    if (!Array.isArray(parsed[sheet])) {
      throw new Error(`Invalid backup format: missing worksheet ${sheet}`);
    }
  }
  cachedDb = parsed;
  persistSync(parsed);
  return parsed;
}

export function runDatabaseHealthCheck(): {
  ok: boolean;
  worksheetCount: number;
  totalRecords: number;
  unbalancedJournals: string[];
  duplicateInvoices: string[];
  expiredStockWithQty: number;
  negativeStockBatches: string[];
  worksheetCounts: Record<string, number>;
  checks: Array<{ name: string; status: 'Pass' | 'Warn' | 'Fail'; detail: string }>;
} {
  const db = loadDatabase();
  const worksheetCounts: Record<string, number> = {};
  let totalRecords = 0;
  for (const name of SHEET_NAMES) {
    const count = db[name]?.length || 0;
    worksheetCounts[name] = count;
    totalRecords += count;
  }

  const unbalancedJournals = db.JournalEntries.filter(
    (j) => Math.abs(j.totalDebit - j.totalCredit) > 0.01
  ).map((j) => j.voucherNumber);

  const invoiceKeys = new Set<string>();
  const duplicateInvoices: string[] = [];
  for (const inv of db.SalesInvoices) {
    const k = `${inv.companyId}:${inv.invoiceNumber}`;
    if (invoiceKeys.has(k)) duplicateInvoices.push(inv.invoiceNumber);
    invoiceKeys.add(k);
  }
  for (const inv of db.PurchaseInvoices) {
    const k = `${inv.companyId}:${inv.invoiceNumber}`;
    if (invoiceKeys.has(k)) duplicateInvoices.push(inv.invoiceNumber);
    invoiceKeys.add(k);
  }

  const today = new Date().toISOString().slice(0, 10);
  const expiredStockWithQty = db.Batches.filter(
    (b) => b.availableQty > 0 && b.expiryDate < today
  ).length;
  const negativeStockBatches = db.Batches.filter((b) => b.availableQty < 0).map((b) => b.batchNumber);

  const checks: Array<{ name: string; status: 'Pass' | 'Warn' | 'Fail'; detail: string }> = [
    {
      name: '44-Worksheet Schema Integrity',
      status: SHEET_NAMES.every((s) => Array.isArray(db[s])) ? 'Pass' : 'Fail',
      detail: `${SHEET_NAMES.length} worksheets present (${totalRecords} total records)`,
    },
    {
      name: 'Double-Entry Ledger Equality',
      status: unbalancedJournals.length === 0 ? 'Pass' : 'Fail',
      detail:
        unbalancedJournals.length === 0
          ? `All ${db.JournalEntries.length} posted journal vouchers balance`
          : `Unbalanced: ${unbalancedJournals.join(', ')}`,
    },
    {
      name: 'Duplicate Invoice Guard',
      status: duplicateInvoices.length === 0 ? 'Pass' : 'Fail',
      detail:
        duplicateInvoices.length === 0
          ? 'Zero duplicate invoice numbers across companies'
          : `Duplicates: ${duplicateInvoices.join(', ')}`,
    },
    {
      name: 'Batch Stock Non-Negativity',
      status: negativeStockBatches.length === 0 ? 'Pass' : 'Fail',
      detail:
        negativeStockBatches.length === 0
          ? `All ${db.Batches.length} batches have non-negative stock`
          : `Negative stock: ${negativeStockBatches.join(', ')}`,
    },
    {
      name: 'Expired Stock Quarantine Alert',
      status: expiredStockWithQty === 0 ? 'Pass' : 'Warn',
      detail:
        expiredStockWithQty === 0
          ? 'No expired batches holding available stock'
          : `${expiredStockWithQty} expired batch(es) blocked from sale — dispose or return`,
    },
  ];

  const ok = checks.every((c) => c.status !== 'Fail');
  return {
    ok,
    worksheetCount: SHEET_NAMES.length,
    totalRecords,
    unbalancedJournals,
    duplicateInvoices,
    expiredStockWithQty,
    negativeStockBatches,
    worksheetCounts,
    checks,
  };
}
