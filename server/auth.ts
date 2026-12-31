import crypto from 'crypto';
import type { PermissionAction, RoleName, SafeUser, UserRecord } from '../src/shared/types.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.APP_SESSION_SECRET || EPHEMERAL_SECRET;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  if (!password || !hash || !salt) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

interface SessionPayload {
  userId: string;
  email: string;
  roleName: RoleName;
  exp: number;
}

export function signSessionToken(user: UserRecord, ttlHours = 12): string {
  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    roleName: user.roleName,
    exp: Date.now() + ttlHours * 60 * 60 * 1000,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.userId || !payload.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function toSafeUser(user: UserRecord): SafeUser {
  const { passwordHash: _ph, salt: _s, ...safe } = user;
  return safe;
}

export const ROLE_PERMISSION_MAP: Record<RoleName, Record<string, PermissionAction[]>> = {
  'Super Admin': { '*': ['View', 'Create', 'Edit', 'Delete Draft', 'Approve', 'Post', 'Cancel', 'Export', 'Print'] },
  'Company Admin': { '*': ['View', 'Create', 'Edit', 'Delete Draft', 'Approve', 'Post', 'Cancel', 'Export', 'Print'] },
  Accountant: {
    dashboard: ['View', 'Export'],
    accounting: ['View', 'Create', 'Edit', 'Post', 'Export', 'Print'],
    cashbank: ['View', 'Create', 'Edit', 'Post', 'Export', 'Print'],
    expenses: ['View', 'Create', 'Edit', 'Post', 'Export', 'Print'],
    tax: ['View', 'Export', 'Print'],
    receivables: ['View', 'Create', 'Post', 'Export', 'Print'],
    payables: ['View', 'Create', 'Post', 'Export', 'Print'],
    reports: ['View', 'Export', 'Print'],
    purchases: ['View', 'Export', 'Print'],
    sales: ['View', 'Export', 'Print'],
    inventory: ['View', 'Export'],
    products: ['View'],
  },
  'Finance Manager': {
    '*': ['View', 'Create', 'Edit', 'Approve', 'Post', 'Export', 'Print'],
  },
  'Purchase Manager': {
    dashboard: ['View'],
    products: ['View', 'Create', 'Edit'],
    inventory: ['View', 'Create', 'Edit', 'Export', 'Print'],
    purchases: ['View', 'Create', 'Edit', 'Approve', 'Post', 'Export', 'Print'],
    payables: ['View', 'Create', 'Export', 'Print'],
    reports: ['View', 'Export', 'Print'],
  },
  'Sales Manager': {
    dashboard: ['View'],
    products: ['View'],
    inventory: ['View', 'Export'],
    sales: ['View', 'Create', 'Edit', 'Approve', 'Post', 'Export', 'Print'],
    receivables: ['View', 'Create', 'Post', 'Export', 'Print'],
    reports: ['View', 'Export', 'Print'],
  },
  Salesperson: {
    dashboard: ['View'],
    products: ['View'],
    inventory: ['View'],
    sales: ['View', 'Create', 'Print'],
    receivables: ['View'],
  },
  Storekeeper: {
    dashboard: ['View'],
    products: ['View'],
    inventory: ['View', 'Create', 'Edit', 'Print'],
    purchases: ['View', 'Create'],
    sales: ['View'],
  },
  Cashier: {
    dashboard: ['View'],
    products: ['View'],
    inventory: ['View'],
    sales: ['View', 'Create', 'Post', 'Print'],
    receivables: ['View', 'Create', 'Post', 'Print'],
    cashbank: ['View'],
  },
  Auditor: {
    '*': ['View', 'Export', 'Print'],
  },
};

export function hasPermission(role: RoleName, moduleName: string, action: PermissionAction): boolean {
  const perms = ROLE_PERMISSION_MAP[role];
  if (!perms) return false;
  if (perms['*']?.includes(action)) return true;
  if (perms[moduleName]?.includes(action)) return true;
  return false;
}
