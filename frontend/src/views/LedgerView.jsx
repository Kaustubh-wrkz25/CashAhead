import React, { useMemo, useState } from 'react';
import { Search, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { formatINR, formatShortDate } from '../utils/format';

export default function LedgerView({
  optResult,
  selectedPlanCode,
  onSelectPlan,
  onExportCsv,
  onExportXlsx,
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  const plans = optResult?.plans || [];
  const activePlan = plans.find((p) => p.code === selectedPlanCode) || plans[1];

  const rows = useMemo(() => {
    const ledger = activePlan?.daily_ledger || [];
    return ledger.filter((r) => {
      if (filter === 'breach' && !r.is_breach) return false;
      if (filter === 'moves' && r.receipts === 0 && r.payments === 0 && r.stock_outflow === 0) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `day ${r.day} ${r.date} ${r.events.map((e) => `${e.category} ${e.counterparty}`).join(' ')}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [activePlan, filter, search]);

  return (
    <div className="stack-md">
      <div className="card" style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={13.5} style={{ position: 'absolute', left: 9, color: 'var(--ink-muted)' }} />
            <input
              className="chat-input"
              style={{ width: 220, paddingLeft: 29, height: 31 }}
              placeholder="Filter day, date, or event..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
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

          <div className="segmented">
            {[
              { id: 'all', label: 'All Days' },
              { id: 'moves', label: 'Active Cashflow' },
              { id: 'breach', label: 'Breaches Only' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`seg-btn ${filter === f.id ? 'active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 7 }}>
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

      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Day</th>
                <th>Date</th>
                <th className="text-right">Opening</th>
                <th className="text-right">+ Receipts</th>
                <th className="text-right">− Payments</th>
                <th className="text-right">− Stock Order</th>
                <th className="text-right">Closing</th>
                <th>Buffer</th>
                <th>Scheduled Events &amp; Risk Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.day} className={r.is_breach ? 'breach-row' : ''}>
                  <td className="mono" style={{ fontWeight: 600 }}>D{r.day}</td>
                  <td className="mono" style={{ color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                    {formatShortDate(r.date)}
                  </td>
                  <td className="text-right mono">{formatINR(r.opening)}</td>
                  <td className="text-right mono" style={{ color: r.receipts > 0 ? 'var(--safe)' : 'var(--ink-muted)' }}>
                    {r.receipts > 0 ? `+${formatINR(r.receipts)}` : '—'}
                  </td>
                  <td className="text-right mono" style={{ color: r.payments > 0 ? 'var(--ink-primary)' : 'var(--ink-muted)' }}>
                    {r.payments > 0 ? `−${formatINR(r.payments)}` : '—'}
                  </td>
                  <td className="text-right mono" style={{ color: r.stock_outflow > 0 ? 'var(--accent)' : 'var(--ink-muted)', fontWeight: r.stock_outflow > 0 ? 650 : 400 }}>
                    {r.stock_outflow > 0 ? `−${formatINR(r.stock_outflow)}` : '—'}
                  </td>
                  <td
                    className="text-right mono"
                    style={{ fontWeight: 700, color: r.is_breach ? 'var(--danger)' : 'var(--ink-primary)' }}
                  >
                    {formatINR(r.closing)}
                  </td>
                  <td>
                    {r.is_breach ? (
                      <span className="badge badge-danger">
                        <AlertTriangle size={10.5} /> BREACH
                      </span>
                    ) : (
                      <span className="badge badge-safe">
                        <CheckCircle2 size={10.5} /> SAFE
                      </span>
                    )}
                  </td>
                  <td style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                    {r.events.length === 0 ? (
                      <span style={{ color: 'var(--ink-muted)' }}>—</span>
                    ) : (
                      r.events.slice(0, 3).map((e, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>
                            <strong>{e.category}</strong> ({formatINR(e.amount)})
                          </span>
                          {e.source === 'decision_plan' && (
                            <span className="badge badge-neutral" style={{ fontSize: 9.5 }}>MILP</span>
                          )}
                          {e.is_anomaly && (
                            <span className="badge badge-warn" style={{ fontSize: 9.5 }}>Z-OUTLIER</span>
                          )}
                        </div>
                      ))
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                    No days match this filter.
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
