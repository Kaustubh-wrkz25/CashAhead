/** Formatting helpers for INR currency, compact lakhs, and dates. */

export function formatINR(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '₹0';
  const num = Number(value);
  const sign = num < 0 ? '−' : '';
  return `${sign}₹${Math.abs(Math.round(num)).toLocaleString('en-IN')}`;
}

export function formatLakhs(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '₹0';
  const num = Number(value);
  const sign = num < 0 ? '−' : '';
  const abs = Math.abs(num);
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}k`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

export function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function formatAxisLakhs(val) {
  if (val === 0) return '₹0';
  return `₹${(val / 100000).toFixed(1)}L`;
}
