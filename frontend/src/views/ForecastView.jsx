import React from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { AlertTriangle, CheckCircle2, FlaskConical, ArrowRight } from 'lucide-react';
import { formatAxisLakhs, formatINR, formatShortDate } from '../utils/format';

export default function ForecastView({ forecastData, onNavigate }) {
  const fc = forecastData?.forecast;
  const anomalies = forecastData?.anomalies || [];

  if (!fc) {
    return (
      <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--ink-muted)' }}>
        Running Holt-Winters vs Seasonal Naive 60-day backtest...
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <div className="page-head-row">
        <div>
          <h2 className="page-heading-title">Forecast &amp; Risks</h2>
          <p className="page-heading-sub">
            Out-of-sample MAE backtest, 12-month history, and Robust Z-score outlier monitoring.
          </p>
        </div>
        {onNavigate && (
          <button type="button" className="btn btn-accent" onClick={() => onNavigate('scenarios')}>
            <FlaskConical size={14} />
            <span>Test a Scenario</span>
            <ArrowRight size={13.5} />
          </button>
        )}
      </div>

      {/* Model Gate Summary */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <div className="kpi-label">Active Forecast Model</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink-primary)' }}>
            {fc.model_selected}
          </div>
          <div className="kpi-meta">
            <CheckCircle2 size={13} color="var(--safe)" />
            Baseline gate enforced (MAE)
          </div>
        </div>
        <div className="card kpi-card">
          <div className="kpi-label">Holt-Winters MAE ({fc.holdout_days}d holdout)</div>
          <div className="kpi-value mono">
            {fc.holt_winters_mae !== null ? formatINR(fc.holt_winters_mae) : '—'}
          </div>
          <div className="kpi-meta">per day out-of-sample error</div>
        </div>
        <div className="card kpi-card">
          <div className="kpi-label">Seasonal Naive MAE (Baseline)</div>
          <div className="kpi-value mono">
            {fc.seasonal_naive_mae !== null ? formatINR(fc.seasonal_naive_mae) : '—'}
          </div>
          <div className="kpi-meta">7-day repeat benchmark</div>
        </div>
        <div className="card kpi-card">
          <div className="kpi-label">Robust Z-Score Anomalies</div>
          <div className="kpi-value mono" style={{ color: anomalies.length > 0 ? 'var(--warn)' : 'var(--safe)' }}>
            {anomalies.length}
          </div>
          <div className="kpi-meta">Median + MAD (|M| ≥ 3.5)</div>
        </div>
      </div>

      <div className="insight-callout">
        <strong>Why we trust this forecast:</strong> {fc.naive_winning_reason || 'Complex model only used when it beats baseline on held-out MAE.'}
      </div>

      {/* Holdout Backtest Chart */}
      <div className="grid-2">
        <div className="card">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Held-Out {fc.holdout_days}-Day Backtest (Daily POS Sales)</h2>
              <div className="panel-sub">Actual vs Holt-Winters vs Seasonal Naive</div>
            </div>
          </div>
          <div className="panel-body">
            <div style={{ width: '100%', height: 250 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={fc.holdout_comparison || []} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={formatShortDate} tick={{ fontSize: 10.5, fill: 'var(--chart-axis)' }} minTickGap={22} />
                  <YAxis tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} tick={{ fontSize: 10.5, fill: 'var(--chart-axis)' }} width={46} />
                  <Tooltip formatter={(v) => formatINR(v)} labelFormatter={formatShortDate} />
                  <Line type="monotone" dataKey="actual" name="Actual Sales" stroke="var(--ink-primary)" strokeWidth={1.8} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="holt_winters" name="Holt-Winters" stroke="var(--accent)" strokeWidth={1.6} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="seasonal_naive" name="Seasonal Naive" stroke="var(--warn)" strokeWidth={1.4} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">12-Month Weekly History</h2>
              <div className="panel-sub">{fc.history_days} daily observations ingested</div>
            </div>
          </div>
          <div className="panel-body">
            <div style={{ width: '100%', height: 250 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={fc.history_series || []} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="week" tickFormatter={formatShortDate} tick={{ fontSize: 10.5, fill: 'var(--chart-axis)' }} minTickGap={26} />
                  <YAxis tickFormatter={formatAxisLakhs} tick={{ fontSize: 10.5, fill: 'var(--chart-axis)' }} width={50} />
                  <Tooltip formatter={(v) => formatINR(v)} labelFormatter={formatShortDate} />
                  <Area type="monotone" dataKey="inflow" name="Weekly Inflows" stroke="var(--accent)" fill="var(--accent-soft)" strokeWidth={1.8} isAnimationActive={false} />
                  <Area type="monotone" dataKey="outflow" name="Weekly OpEx" stroke="var(--danger)" fill="var(--danger-soft)" strokeWidth={1.5} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Anomaly Table */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Flagged Unusual Transactions (Robust Z-Score)</h2>
            <div className="panel-sub">Computed using Iglewicz &amp; Hoaglin modified Z-score (Median + MAD) on variable entries</div>
          </div>
        </div>
        <div className="table-wrap" style={{ maxHeight: 300 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Category &amp; Party</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Median Baseline</th>
                <th className="text-right">Robust Z</th>
                <th>Severity</th>
              </tr>
            </thead>
            <tbody>
              {anomalies.map((a, idx) => (
                <tr key={idx}>
                  <td className="mono">{formatShortDate(a.date)}</td>
                  <td><span className={`badge ${a.tx_type === 'inflow' ? 'badge-safe' : 'badge-danger'}`}>{a.tx_type}</span></td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{a.category}</div>
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{a.counterparty}</div>
                  </td>
                  <td className="text-right mono" style={{ fontWeight: 700 }}>{formatINR(a.amount)}</td>
                  <td className="text-right mono" style={{ color: 'var(--ink-muted)' }}>{formatINR(a.baseline_median)}</td>
                  <td className="text-right mono" style={{ fontWeight: 650, color: 'var(--warn)' }}>{a.robust_z_score}</td>
                  <td>
                    <span className="badge badge-warn">
                      <AlertTriangle size={10.5} /> {a.severity.toUpperCase()}
                    </span>
                  </td>
                </tr>
              ))}
              {anomalies.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                    No statistical outliers detected in the active dataset.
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
