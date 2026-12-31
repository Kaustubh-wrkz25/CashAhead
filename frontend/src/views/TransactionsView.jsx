import React, { useMemo, useState } from 'react';
import {
  Search,
  Download,
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
} from 'lucide-react';
import { formatINR, formatShortDate } from '../utils/format';

const TABS = [
  'All transactions',
  'Receivables',
  'Payables',
  'Expenses',
  'Fixed Dues',
  'Anomalies',
];

export default function TransactionsView({
  optResult,
  selectedPlanCode,
  onSelectPlan,
  onExportCsv,
  onExportXlsx,
  onNavigate,
}) {
  const [tab, setTab] = useState('All transactions');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [directionFilter, setDirectionFilter] = useState('');

  const plans = optResult?.plans || [];
  const activePlan = plans.find((p) => p.code === selectedPlanCode) || plans[1] || plans[0];

  const allEntries = useMemo(() => {
    const entries = [];
    const ledger = activePlan?.daily_ledger || [];
    ledger.forEach((d) => {
      (d.events || []).forEach((e, idx) => {
        entries.push({
          id: `led-${d.day}-${idx}`,
          day: d.day,
          date: d.date,
          category: e.category || 'General',
          counterparty: e.counterparty || '—',
          tx_type: e.tx_type || 'outflow',
          amount: Number(e.amount || 0),
          is_fixed_due: Boolean(e.is_fixed_due),
          is_anomaly: Boolean(e.is_anomaly),
          source: e.source || 'scheduled',
          note: e.note || '',
        });
      });
    });
    // Also surface historical anomalies from FastAPI anomaly engine when viewing Anomalies tab
    const histAnomalies = optResult?.anomalies || [];
    histAnomalies.forEach((a, idx) => {
      const exists = entries.some(
        (ev) => ev.date === a.date && ev.category === a.category && Math.round(ev.amount) === Math.round(a.amount)
      );
      if (!exists) {
        entries.push({
          id: `anom-${idx}`,
          day: null,
          date: a.date,
          category: a.category,
          counterparty: a.counterparty || 'Historical',
          tx_type: a.tx_type || 'outflow',
          amount: Number(a.amount || 0),
          is_fixed_due: false,
          is_anomaly: true,
          source: 'historical',
          note: `Robust Z-score: ${a.robust_z_score} (${a.severity})`,
        });
      }
    });
    return entries.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  }, [activePlan, optResult]);

  const categories = useMemo(
    () => [...new Set(allEntries.map((e) => e.category))].sort(),
    [allEntries]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEntries.filter((t) => {
      const catLow = t.category.toLowerCase();
      const tabOk =
        tab === 'All transactions'
          ? t.source !== 'historical'
          : tab === 'Receivables'
            ? t.tx_type === 'inflow' && t.source !== 'historical'
            : tab === 'Payables'
              ? t.tx_type === 'outflow' && /supplier|stock|payable|inventory|invoice/.test(catLow) && t.source !== 'historical'
              : tab === 'Expenses'
                ? t.tx_type === 'outflow' && !/supplier|stock|payable|inventory|invoice/.test(catLow) && t.source !== 'historical'
                : tab === 'Fixed Dues'
                  ? t.is_fixed_due && t.source !== 'historical'
                  : t.is_anomaly;

      if (!tabOk) return false;
      if (categoryFilter && t.category !== categoryFilter) return false;
      if (directionFilter && t.tx_type !== directionFilter) return false;
      if (q) {
        const hay = `${t.category} ${t.counterparty} ${t.date} ${t.note} ${t.source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allEntries, tab, categoryFilter, directionFilter, search]);

  const totalIn = filtered.filter((e) => e.tx_type === 'inflow').reduce((s, e) => s + e.amount, 0);
  const totalOut = filtered.filter((e) => e.tx_type === 'outflow').reduce((s, e) => s + e.amount, 0);

  return (
    <div className="stack-lg">
      <div className="page-head-row">
        <div>
          <h2 className="page-heading-title">Transactions</h2>
          <p className="page-heading-sub">
            Search and inspect the live scheduled, forecasted, and flagged business ledger powering your optimisations.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={() => onNavigate('data')}>
            Upload CSV / Excel
          </button>
          <button type="button" className="btn" onClick={onExportCsv}>
            <Download size={13} />
            <span>CSV</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={onExportXlsx}>
            <Download size={13} />
            <span>Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid-3">
        <div className="card kpi-card">
          <span className="kpi-label">Entries Shown</span>
          <div className="kpi-value mono" style={{ fontSize: 20 }}>{filtered.length}</div>
          <div className="kpi-meta">Active plan: {activePlan?.code.replace('_', ' ')}</div>
        </div>
        <div className="card kpi-card">
          <span className="kpi-label">Filtered Inflows</span>
          <div className="kpi-value mono" style={{ fontSize: 20, color: 'var(--safe)' }}>{formatINR(totalIn)}</div>
          <div className="kpi-meta">Receipts &amp; POS sales</div>
        </div>
        <div className="card kpi-card">
          <span className="kpi-label">Filtered Outflows</span>
          <div className="kpi-value mono" style={{ fontSize: 20 }}>{formatINR(totalOut)}</div>
          <div className="kpi-meta">Obligations, OpEx &amp; orders</div>
        </div>
      </div>

      {/* Main Transactions Card */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="filter-tab-row">
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              className={`filter-tab-btn ${tab === t ? 'active' : ''}`}
              onClick={() => setTab(t)}
            >
              {t}
              {t === 'Anomalies' && (optResult?.anomalies?.length || 0) > 0 && (
                <span className="badge badge-warn mono" style={{ marginLeft: 6, padding: '1px 5px', fontSize: 9.5 }}>
                  {optResult.anomalies.length}
                </span>
              )}
            </button>
          ))}
        </div>

        <div
          style={{
            padding: '11px 14px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 9,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={13.5} style={{ position: 'absolute', left: 9, color: 'var(--ink-muted)' }} />
              <input
                className="chat-input"
                style={{ width: 220, paddingLeft: 29, height: 30 }}
                placeholder="Search party, category, note..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <select
              className="num-input"
              style={{ height: 30 }}
              aria-label="Filter category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <select
              className="num-input"
              style={{ height: 30 }}
              aria-label="Filter direction"
              value={directionFilter}
              onChange={(e) => setDirectionFilter(e.target.value)}
            >
              <option value="">All directions</option>
              <option value="inflow">Incoming</option>
              <option value="outflow">Outgoing</option>
            </select>
          </div>

          <div className="segmented">
            {plans.map((p) => (
              <button
                key={p.code}
                type="button"
                className={`seg-btn ${selectedPlanCode === p.code ? 'active' : ''}`}
                onClick={() => onSelectPlan(p.code)}
              >
                {p.code.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 340px)' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Category &amp; Party</th>
                <th>Direction</th>
                <th>Source</th>
                <th className="text-right">Amount</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((tx) => {
                const isInflow = tx.tx_type === 'inflow';
                return (
                  <tr key={tx.id}>
                    <td className="mono" style={{ whiteSpace: 'nowrap', color: 'var(--ink-secondary)' }}>
                      {formatShortDate(tx.date)}
                      {tx.day !== null && (
                        <span style={{ color: 'var(--ink-muted)', marginLeft: 5 }}>D{tx.day}</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <span className={`dir-icon ${isInflow ? 'inflow' : 'outflow'}`}>
                          {isInflow ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}
                        </span>
                        <div>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{tx.category}</span>
                            {tx.is_fixed_due && <span className="badge badge-neutral" style={{ fontSize: 9.5 }}>FIXED</span>}
                            {tx.is_anomaly && (
                              <span className="badge badge-warn" style={{ fontSize: 9.5 }}>
                                <AlertTriangle size={9} /> Z-OUTLIER
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{tx.counterparty}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${isInflow ? 'badge-safe' : 'badge-warn'}`}>
                        {isInflow ? 'Incoming' : 'Outgoing'}
                      </span>
                    </td>
                    <td>
                      <span className="badge badge-neutral" style={{ textTransform: 'uppercase', fontSize: 9.5 }}>
                        {tx.source.replace('_', ' ')}
                      </span>
                    </td>
                    <td
                      className="text-right mono"
                      style={{ fontWeight: 650, color: isInflow ? 'var(--safe)' : 'var(--ink-primary)' }}
                    >
                      {isInflow ? '+' : '−'}{formatINR(tx.amount)}
                    </td>
                    <td style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      {tx.note || '—'}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                    No transactions match the active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
