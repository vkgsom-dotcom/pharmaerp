import React, { useEffect, useState } from 'react';
import { Plus, Download, Copy, RefreshCw, Database, ShieldCheck, Check, FileCode2 } from 'lucide-react';
import type {
  AppSettings,
  AuditLog,
  Company,
  RoleRecord,
  SafeUser,
} from '../../shared/types';
import { apiRequest, downloadTextFile, getSessionToken } from '../../lib/api';
import {
  ConfirmDialog,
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

interface HealthData {
  ok: boolean;
  worksheetCount: number;
  totalRecords: number;
  unbalancedJournals: string[];
  duplicateInvoices: string[];
  expiredStockWithQty: number;
  negativeStockBatches: string[];
  worksheetCounts: Record<string, number>;
  checks: Array<{ name: string; status: 'Pass' | 'Warn' | 'Fail'; detail: string }>;
}

interface Props {
  company: Company;
  companies: Company[];
  users: SafeUser[];
  roles: RoleRecord[];
  auditLogs: AuditLog[];
  appSettings: AppSettings;
  worksheetNames: string[];
  onSwitchCompany: (id: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
  defaultTab?: 'companies' | 'users' | 'sheets' | 'maintenance' | 'audit';
}

export function AdminSettingsView({
  company,
  companies,
  users,
  roles,
  auditLogs,
  appSettings,
  worksheetNames,
  onSwitchCompany,
  onRefresh,
  onToast,
  defaultTab = 'sheets',
}: Props) {
  const [tab, setTab] = useState<string>(defaultTab);
  const [showAddCompany, setShowAddCompany] = useState(false);
  const [showAddUser, setShowAddUser] = useState(false);
  const [showGasModal, setShowGasModal] = useState(false);
  const [gasCode, setGasCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restoreFile, setRestoreFile] = useState<string | null>(null);

  // Health & Backups
  const [health, setHealth] = useState<HealthData | null>(null);
  const [backups, setBackups] = useState<Array<{ fileName: string; sizeBytes: number; createdAt: string }>>([]);

  // Google Sheets Config
  const [saEmail, setSaEmail] = useState(appSettings.googleServiceAccountEmail || '');
  const [sheetId, setSheetId] = useState(appSettings.googleSpreadsheetId || '');
  const [driveId, setDriveId] = useState(appSettings.googleDriveFolderId || '');
  const [gasUrl, setGasUrl] = useState(appSettings.gasWebAppUrl || '');
  const [appName, setAppName] = useState(appSettings.applicationName || 'PharmaFlow ERP');

  // New Company form
  const [coCode, setCoCode] = useState('');
  const [coName, setCoName] = useState('');
  const [coPan, setCoPan] = useState('');
  const [coDda, setCoDda] = useState('');
  const [coAddr, setCoAddr] = useState('');
  const [coCity, setCoCity] = useState('Kathmandu');
  const [coEmail, setCoEmail] = useState('');
  const [coPhone, setCoPhone] = useState('');
  const [coPrefix, setCoPrefix] = useState('');

  // New User form
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState('Accountant');
  const [uPassword, setUPassword] = useState('');

  const loadHealth = async () => {
    try {
      const res = await apiRequest<{ health: HealthData; backups: Array<{ fileName: string; sizeBytes: number; createdAt: string }> }>('/api/maintenance/health');
      setHealth(res.health);
      setBackups(res.backups);
    } catch {
      // Ignore if unauthorized role
    }
  };

  useEffect(() => {
    if (tab === 'maintenance') {
      void loadHealth();
    }
  }, [tab]);

  const handleSaveSheets = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/settings/sheets', {
        method: 'PUT',
        body: JSON.stringify({
          googleServiceAccountEmail: saEmail,
          googleSpreadsheetId: sheetId,
          googleDriveFolderId: driveId,
          gasWebAppUrl: gasUrl,
          applicationName: appName,
          defaultCompanyId: company.id,
        }),
      });
      onToast('success', 'Saved Google Sheets & Drive configuration.');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleViewGas = async () => {
    try {
      const res = await apiRequest<{ script: string }>('/api/gas/script');
      setGasCode(res.script);
      setShowGasModal(true);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to generate Apps Script.');
    }
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await apiRequest<Company>('/api/companies', {
        method: 'POST',
        body: JSON.stringify({
          code: coCode,
          name: coName,
          panVatNumber: coPan,
          ddaLicenseNo: coDda,
          address: coAddr,
          city: coCity,
          email: coEmail,
          phone: coPhone,
          invoicePrefix: coPrefix || coCode,
          vatRate: 13,
          nearExpiryAlertDays: 90,
        }),
      });
      onToast('success', `Company ${created.name} created with Chart of Accounts & warehouse.`);
      setShowAddCompany(false);
      await onRefresh();
      onSwitchCompany(created.id);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create company.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: uName,
          email: uEmail,
          roleName: uRole,
          password: uPassword,
          allowedCompanyIds: [company.id],
        }),
      });
      onToast('success', `Created user ${uEmail} (${uRole}).`);
      setShowAddUser(false);
      setUName('');
      setUEmail('');
      setUPassword('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBackup = async () => {
    try {
      const meta = await apiRequest<{ fileName: string }>('/api/maintenance/backup', {
        method: 'POST',
        body: JSON.stringify({ reason: 'manual' }),
      });
      onToast('success', `Backup snapshot created: ${meta.fileName}`);
      await loadHealth();
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Backup failed.');
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreFile) return;
    try {
      await apiRequest('/api/maintenance/restore', {
        method: 'POST',
        body: JSON.stringify({ fileName: restoreFile }),
      });
      onToast('success', `Database restored from ${restoreFile}.`);
      setRestoreFile(null);
      await loadHealth();
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const handleDownloadExport = async () => {
    const token = getSessionToken();
    const res = await fetch('/api/maintenance/export-json', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      onToast('error', 'Export failed.');
      return;
    }
    const text = await res.text();
    downloadTextFile(`pharmaflow_database_44sheets_${new Date().toISOString().slice(0, 10)}.json`, text, 'application/json');
    onToast('success', 'Exported full 44-worksheet JSON snapshot (password hashes stripped).');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Administration & Google Sheets Engine"
        subtitle="Multi-company setup · RBAC permissions · Apps Script Code.gs · Backups & Health Diagnostics"
        actions={
          <>
            <button onClick={handleViewGas} className={btnSecondaryCls}>
              <FileCode2 className="w-3.5 h-3.5" /> Generate Code.gs
            </button>
            <button onClick={handleCreateBackup} className={btnPrimaryCls}>
              <Database className="w-3.5 h-3.5" /> Backup Now
            </button>
          </>
        }
      />

      <TabBar
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'sheets', label: 'Google Sheets & Drive' },
          { id: 'companies', label: `Companies (${companies.length})` },
          { id: 'users', label: `Users & Roles (${users.length})` },
          { id: 'maintenance', label: 'Health & Backups' },
          { id: 'audit', label: `Audit Logs (${auditLogs.length})` },
        ]}
      />

      {tab === 'sheets' && (
        <div className="grid lg:grid-cols-12 gap-5">
          <form onSubmit={handleSaveSheets} className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Centralized Spreadsheet &amp; Drive Configuration</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Store only non-secret identifiers here. Never place private service account JSON keys or passwords inside spreadsheets or browser code.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <Field label="APPLICATION_NAME"><input value={appName} onChange={(e) => setAppName(e.target.value)} className={inputCls} /></Field>
              <Field label="COMPANY_ID (Active)"><input disabled value={company.id} className={inputCls} /></Field>
            </div>
            <Field label="GOOGLE_SERVICE_ACCOUNT_EMAIL" hint="Share master Sheet & Drive folder as Editor">
              <input value={saEmail} onChange={(e) => setSaEmail(e.target.value)} className={`${inputCls} font-mono text-xs`} placeholder="pharmaflow-sync@project.iam.gserviceaccount.com" />
            </Field>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <Field label="GOOGLE_SPREADSHEET_ID">
                <input value={sheetId} onChange={(e) => setSheetId(e.target.value)} className={`${inputCls} font-mono text-xs`} placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms" />
              </Field>
              <Field label="GOOGLE_DRIVE_FOLDER_ID">
                <input value={driveId} onChange={(e) => setDriveId(e.target.value)} className={`${inputCls} font-mono text-xs`} placeholder="1a2b3cDriveFolderId" />
              </Field>
            </div>
            <Field label="GAS Web App Deployment URL" hint="https://script.google.com/macros/s/.../exec">
              <input value={gasUrl} onChange={(e) => setGasUrl(e.target.value)} className={`${inputCls} font-mono text-xs`} placeholder="https://script.google.com/macros/s/..." />
            </Field>
            <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="text-xs font-mono text-slate-500">DATABASE_VERSION: {appSettings.databaseVersion}</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={handleViewGas} className={btnSecondaryCls}>Preview Code.gs</button>
                <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Saving...' : 'Save Configuration'}</button>
              </div>
            </div>
          </form>

          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                44-Worksheet Database Schema
              </h3>
              <p className="text-xs text-slate-500 mt-1 mb-3">
                All tabs auto-created by <span className="font-mono">initializeDatabase()</span> in Code.gs with LockService protection.
              </p>
              <div className="max-h-56 overflow-y-auto grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                {worksheetNames.map((w, idx) => (
                  <div key={w} className="truncate">{idx + 1}. {w}</div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">Drive Document Registry</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {appSettings.driveFiles.slice(0, 5).map((f) => (
                  <div key={f.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{f.fileName}</div>
                      <div className="text-[11px] text-slate-500">{f.category} · {(f.sizeBytes / 1024).toFixed(0)} KB</div>
                    </div>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">{f.driveFileId.slice(0, 12)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'companies' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={() => setShowAddCompany(true)} className={btnPrimaryCls}>
              <Plus className="w-3.5 h-3.5" /> Register Company
            </button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {companies.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-slate-500">{c.id} · Prefix {c.invoicePrefix}</div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{c.legalName}</h3>
                    </div>
                    <StatusText status={c.id === company.id ? 'Active' : c.status} />
                  </div>
                  <div className="mt-3 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                    <div>{c.address}, {c.city}, {c.country}</div>
                    <div className="font-mono">PAN/VAT: {c.panVatNumber} · DDA: {c.ddaLicenseNo || '-'}</div>
                    <div>FY {c.fiscalYearLabel} · VAT {c.vatRate}% · Alert {c.nearExpiryAlertDays}d</div>
                  </div>
                </div>
                <div className="flex justify-end pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    onClick={() => onSwitchCompany(c.id)}
                    disabled={c.id === company.id}
                    className={c.id === company.id ? btnSecondaryCls : btnPrimaryCls}
                  >
                    {c.id === company.id ? 'Current Workspace' : 'Switch to Company'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={() => setShowAddUser(true)} className={btnPrimaryCls}>
              <Plus className="w-3.5 h-3.5" /> Add Staff User
            </button>
          </div>
          <div className={tableCardCls}>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Name</th>
                    <th className={thCls}>Email</th>
                    <th className={thCls}>Role</th>
                    <th className={thCls}>Companies</th>
                    <th className={thCls}>Status</th>
                    <th className={thCls}>Last Login</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className={`${tdCls} font-medium`}>{u.fullName}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{u.email}</td>
                      <td className={`${tdCls} text-xs`}>{u.roleName}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{u.allowedCompanyIds.join(', ')}</td>
                      <td className={tdCls}><StatusText status={u.status} /></td>
                      <td className={`${tdCls} font-mono text-xs text-slate-500`}>{u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'maintenance' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={loadHealth} className={btnSecondaryCls}><RefreshCw className="w-3.5 h-3.5" /> Run Health Check</button>
            <button onClick={handleCreateBackup} className={btnPrimaryCls}><Database className="w-3.5 h-3.5" /> Create Backup Snapshot</button>
            <button onClick={handleDownloadExport} className={btnSecondaryCls}><Download className="w-3.5 h-3.5" /> Export Full JSON</button>
          </div>

          {health && (
            <div className={tableCardCls}>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  Database Consistency Checks ({health.totalRecords} records across {health.worksheetCount} worksheets)
                </span>
                <StatusText status={health.ok ? 'Pass' : 'Fail'} />
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {health.checks.map((chk) => (
                  <div key={chk.name} className="px-4 py-3 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{chk.name}</div>
                      <div className="text-slate-500 mt-0.5">{chk.detail}</div>
                    </div>
                    <StatusText status={chk.status} />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className={tableCardCls}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
              Saved Backup Snapshots ({backups.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={thCls}>Snapshot File</th>
                    <th className={thCls}>Created</th>
                    <th className={`${thCls} text-right`}>Size</th>
                    <th className={`${thCls} text-right`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.length === 0 ? (
                    <tr><td colSpan={4} className={`${tdCls} text-center text-slate-400 py-6`}>No backup snapshots created yet.</td></tr>
                  ) : (
                    backups.map((b) => (
                      <tr key={b.fileName}>
                        <td className={`${tdCls} font-mono text-xs`}>{b.fileName}</td>
                        <td className={`${tdCls} font-mono text-xs`}>{b.createdAt.slice(0, 19).replace('T', ' ')}</td>
                        <td className={`${tdCls} text-right font-mono text-xs`}>{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                        <td className={`${tdCls} text-right`}>
                          <button onClick={() => setRestoreFile(b.fileName)} className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline">
                            Restore
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className={tableCardCls}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={thCls}>Timestamp</th>
                  <th className={thCls}>User / Role</th>
                  <th className={thCls}>Module / Action</th>
                  <th className={thCls}>Summary</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>{a.timestamp.slice(0, 19).replace('T', ' ')}</td>
                    <td className={`${tdCls} text-xs`}>
                      <div className="font-medium">{a.userName}</div>
                      <div className="text-[11px] text-slate-500">{a.userRole}</div>
                    </td>
                    <td className={`${tdCls} font-mono text-xs whitespace-nowrap`}>{a.module} · {a.action}</td>
                    <td className={`${tdCls} text-xs text-slate-600 dark:text-slate-300`}>{a.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Apps Script Modal */}
      <Modal
        open={showGasModal}
        onClose={() => setShowGasModal(false)}
        title="Google Apps Script Backend (Code.gs)"
        subtitle="Paste into Extensions → Apps Script on your master Google Sheet and run initializeDatabase()."
        maxWidth="max-w-4xl"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-2">
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(gasCode);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
                onToast('success', 'Copied Code.gs to clipboard.');
              }}
              className={btnSecondaryCls}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Code'}</span>
            </button>
            <button onClick={() => downloadTextFile('Code.gs', gasCode)} className={btnPrimaryCls}>
              <Download className="w-3.5 h-3.5" /> Download Code.gs
            </button>
          </div>
          <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 p-4 text-[11px] font-mono overflow-x-auto max-h-[55vh] leading-relaxed">
            {gasCode}
          </pre>
        </div>
      </Modal>

      {/* Add Company Modal */}
      <Modal open={showAddCompany} onClose={() => setShowAddCompany(false)} title="Register New Company" subtitle="Creates isolated Chart of Accounts, number sequences, warehouse, cash & bank accounts." maxWidth="max-w-lg">
        <form onSubmit={handleCreateCompany} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Company Code"><input required value={coCode} onChange={(e) => setCoCode(e.target.value)} className={inputCls} placeholder="LMB" /></Field>
            <Field label="Invoice Prefix"><input required value={coPrefix} onChange={(e) => setCoPrefix(e.target.value)} className={inputCls} placeholder="LMB" /></Field>
          </div>
          <Field label="Company Name"><input required value={coName} onChange={(e) => setCoName(e.target.value)} className={inputCls} placeholder="Lumbini MedTech Distributors" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="PAN / VAT No"><input required value={coPan} onChange={(e) => setCoPan(e.target.value)} className={inputCls} /></Field>
            <Field label="DDA License No"><input value={coDda} onChange={(e) => setCoDda(e.target.value)} className={inputCls} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Address"><input required value={coAddr} onChange={(e) => setCoAddr(e.target.value)} className={inputCls} /></Field>
            <Field label="City"><input required value={coCity} onChange={(e) => setCoCity(e.target.value)} className={inputCls} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email"><input type="email" required value={coEmail} onChange={(e) => setCoEmail(e.target.value)} className={inputCls} /></Field>
            <Field label="Phone"><input required value={coPhone} onChange={(e) => setCoPhone(e.target.value)} className={inputCls} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddCompany(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Creating...' : 'Create Company'}</button>
          </div>
        </form>
      </Modal>

      {/* Add User Modal */}
      <Modal open={showAddUser} onClose={() => setShowAddUser(false)} title="Create Staff User" maxWidth="max-w-md">
        <form onSubmit={handleCreateUser} className="space-y-3.5">
          <Field label="Full Name"><input required value={uName} onChange={(e) => setUName(e.target.value)} className={inputCls} /></Field>
          <Field label="Work Email"><input type="email" required value={uEmail} onChange={(e) => setUEmail(e.target.value)} className={inputCls} /></Field>
          <Field label="Role">
            <select value={uRole} onChange={(e) => setURole(e.target.value)} className={inputCls}>
              {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="Initial Password"><input type="password" required minLength={6} value={uPassword} onChange={(e) => setUPassword(e.target.value)} className={inputCls} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddUser(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Creating...' : 'Create User'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(restoreFile)}
        title="Restore Database Snapshot?"
        description={`This will replace the current live database state across all 44 worksheets with backup snapshot "${restoreFile}". Consider creating a fresh backup first.`}
        confirmLabel="Restore Snapshot"
        destructive
        onCancel={() => setRestoreFile(null)}
        onConfirm={handleConfirmRestore}
      />
    </div>
  );
}
