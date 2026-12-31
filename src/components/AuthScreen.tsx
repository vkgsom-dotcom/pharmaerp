import React, { useState } from 'react';
import { Lock, Sun, Moon, ArrowRight } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { inputCls } from './ui/Primitives';
import type { SafeUser } from '../shared/types';

interface AuthScreenProps {
  needsSetup: boolean;
  defaultAdminEmail: string;
  worksheetCount: number;
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, user: SafeUser) => void;
}

export function AuthScreen({
  needsSetup,
  defaultAdminEmail,
  worksheetCount,
  darkMode,
  onToggleTheme,
  onAuthenticated,
}: AuthScreenProps) {
  const [fullName, setFullName] = useState('Dr. Kavita Sharma');
  const [email, setEmail] = useState(defaultAdminEmail || 'admin@pharmaflow.erp');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (needsSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const payload = needsSetup ? { fullName, email, password } : { email, password };
      const res = await apiRequest<{ token: string; user: SafeUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authenticate.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Visual Side Panel */}
      <div className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-slate-900 flex-col justify-between p-10">
        <img
          src="/src/assets/images/auth_pharma_facility_1798734194418.jpg"
          alt="Modern pharmaceutical cold-chain distribution warehouse"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/35" />

        <div className="relative z-10 flex items-center gap-2.5 text-white">
          <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <rect width="28" height="28" rx="6" fill="#0F766E" />
            <path d="M14 7v14M7 14h14" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span className="font-display text-lg font-semibold tracking-tight">PharmaFlow ERP</span>
        </div>

        <div className="relative z-10 max-w-md">
          <h2 className="font-display text-3xl font-semibold text-white leading-tight text-balance">
            Precision pharmaceutical distribution and double-entry control.
          </h2>
          <p className="mt-3 text-sm text-slate-200/90 leading-relaxed">
            Unified multi-company workspace for FEFO batch inventory, wholesale and retail POS billing, Nepal 13% VAT reporting, and Google Sheets synchronization.
          </p>
          <div className="mt-6 flex items-center gap-3 text-xs text-slate-300 font-mono tabular-nums">
            <span>{worksheetCount} Worksheets</span>
            <span aria-hidden="true">·</span>
            <span>FEFO Enforced</span>
            <span aria-hidden="true">·</span>
            <span>AD / BS Dates</span>
          </div>
        </div>
      </div>

      {/* Form Panel */}
      <div className="lg:col-span-7 flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <div className="flex lg:hidden items-center gap-2">
            <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect width="28" height="28" rx="6" fill="#0F766E" />
              <path d="M14 7v14M7 14h14" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            <span className="font-display text-base font-semibold tracking-tight">PharmaFlow ERP</span>
          </div>
          <div className="hidden lg:block text-xs text-slate-500 dark:text-slate-400">
            Pharmaceutical Distribution &amp; Retail Management
          </div>
          <button
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Toggle color theme"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-12">
          <div className="mb-7">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 mb-2">
              <Lock className="w-3.5 h-3.5" />
              <span>{needsSetup ? 'First-Run Initialization' : 'Authorized Personnel Sign-In'}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
              {needsSetup ? 'Set up administrator account' : 'Sign in to PharmaFlow'}
            </h1>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              {needsSetup
                ? 'Choose your Super Admin credentials to unlock the pre-configured multi-company ledger, batch inventory, and Google Sheets connector.'
                : 'Enter your work email and password to access your assigned company workspace.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {needsSetup && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Administrator Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputCls}
                  placeholder="Full name"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputCls}
                placeholder="admin@pharmaflow.erp"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Password
              </label>
              <input
                type="password"
                required
                minLength={needsSetup ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
                placeholder={needsSetup ? 'Minimum 6 characters' : 'Enter password'}
              />
            </div>

            {needsSetup && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputCls}
                  placeholder="Re-enter password"
                />
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 px-4 py-2.5 text-sm font-medium text-white transition-colors disabled:opacity-60"
            >
              <span>{submitting ? 'Authenticating...' : needsSetup ? 'Initialize & Enter ERP' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {needsSetup && (
            <p className="mt-5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Your password is hashed with a unique random salt before storage. Once initialized, registration locks automatically and additional staff roles are created from User &amp; Role Management.
            </p>
          )}
        </div>

        <div className="text-xs text-slate-400 dark:text-slate-500 flex items-center justify-between gap-4">
          <span>Himalaya Pharma Distributors · Valley Care Retail</span>
          <span className="font-mono">Nepal VAT Ready</span>
        </div>
      </div>
    </div>
  );
}
