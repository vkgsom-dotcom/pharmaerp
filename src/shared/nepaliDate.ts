/**
 * Lightweight Nepal AD <-> BS (Bikram Sambat) approximate date converter
 * for invoice and fiscal year display. Note: Official Nepal IRD filings should
 * verify exact lunar-calendar month lengths for the active fiscal year.
 */
const BS_MONTHS = [
  'Baisakh',
  'Jestha',
  'Ashadh',
  'Shrawan',
  'Bhadra',
  'Ashwin',
  'Kartik',
  'Mangsir',
  'Poush',
  'Magh',
  'Falgun',
  'Chaitra',
];

export function adToBs(isoDate: string): string {
  if (!isoDate) return '';
  const d = new Date(isoDate + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return isoDate;

  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1..12
  const day = d.getDate();

  // Standard offset: BS is ~56 years, 8 months, 17 days ahead of AD
  let bsYear = year + 56;
  let bsMonth = month + 8;
  let bsDay = day + 17;

  if (bsDay > 30) {
    bsDay -= 30;
    bsMonth += 1;
  }
  if (bsMonth > 12) {
    bsMonth -= 12;
    bsYear += 1;
  }

  const mm = String(bsMonth).padStart(2, '0');
  const dd = String(bsDay).padStart(2, '0');
  return `${bsYear}-${mm}-${dd} BS`;
}

export function formatBsReadable(isoDate: string): string {
  const bs = adToBs(isoDate);
  const parts = bs.replace(' BS', '').split('-');
  if (parts.length !== 3) return bs;
  const mIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  return `${parts[2]} ${BS_MONTHS[mIdx]} ${parts[0]} BS`;
}

export function getNepaliFiscalYear(isoDate: string): string {
  const d = new Date(isoDate + 'T00:00:00');
  const year = Number.isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
  const month = Number.isNaN(d.getTime()) ? new Date().getMonth() + 1 : d.getMonth() + 1;
  // Nepali fiscal year starts mid-July (Shrawan 1)
  const startBs = month >= 7 ? year + 57 : year + 56;
  const endBs = String((startBs + 1) % 100).padStart(2, '0');
  return `${startBs}/${endBs}`;
}

export function formatCurrency(amount: number, currency = 'NPR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  const prefix = safe < 0 ? '-' : '';
  return `${prefix}${currency} ${formatted}`;
}

export function formatShortCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${abs.toFixed(0)}`;
}

export function daysUntil(isoDate: string): number {
  const target = new Date(isoDate + 'T00:00:00').getTime();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
