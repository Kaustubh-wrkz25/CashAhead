import React, { useMemo } from 'react';
import {
  Wallet,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  TrendingDown,
  AlertTriangle,
  ShieldCheck,
  Sparkles,
  FlaskConical,
  ArrowRight,
  LayoutDashboard,
} from 'lucide-react';
import CashTrajectoryChart from '../components/CashTrajectoryChart';
import { formatINR, formatLakhs, formatShortDate } from '../utils/format';

export default function OverviewView({
  optResult,
  loading,
  scenario,
  onChangeHorizon,
  selectedPlanCode,
  onSelectPlan,
  onOpenApproval,
  onNavigate,
}) {
  const plans = optResult?.plans || [];
  const planA = plans.find((p) => p.code === 'PLAN_A');
  const planB = plans.find((p) => p.code === 'PLAN_B');
  const activePlan = plans.find((p) => p.code === selectedPlanCode) || planB || plans[0];
  const recommendedPlan = plans.find((p) => p.code === optResult?.selected_recommended_code) || planB;

  const { totalReceipts, totalPayments, upcomingEvents } = useMemo(() => {
    const ledger = activePlan?.daily_ledger || [];
    let receipts = 0;
    let payments = 0;
    const events = [];
    ledger.forEach((d) => {
      receipts += Number(d.receipts || 0);
      payments += Number(d.payments || 0) + Number(d.stock_outflow || 0);
      (d.events || []).forEach((e, idx) => {
        if (e.source === 'ml_forecast') return;
        events.push({
          key: `${d.day}-${idx}-${e.category}`,
          day: d.day,
          date: d.date,
          category: e.category,
          counterparty: e.counterparty,
          tx_type: e.tx_type,
          amount: Number(e.amount || 0),
          source: e.source,
          is_anomaly: Boolean(e.is_anomaly),
        });
      });
    });
    return {
      totalReceipts: receipts,
      totalPayments: payments,
      upcomingEvents: events.slice(0, 8),
    };
  }, [activePlan]);

  const breachDriver = useMemo(() => {
    if (!planA || planA.feasible) return null;
    const dayRow = (planA.daily_ledger || []).find((r) => r.day === planA.lowest_cash_day);
    if (!dayRow) return 'Scheduled obligations precede customer receipts';
    const names = (dayRow.events || [])
      .filter((e) => e.tx_type === 'outflow' && e.source !== 'ml_forecast')
      .map((e) => e.category);
    return names.length
      ? `${names.slice(0, 2).join(' & ')} fall due before incoming receipts`
      : 'Scheduled outflows exceed available buffer';
  }, [planA]);

  if (!optResult) {
    return (
      <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--ink-muted)' }}>
        Connecting to CashAhead FastAPI backend...
      </div>
    );
  }

  const buffer = optResult.safety_buffer;
  const planARisk = planA && !planA.feasible;

  return (
    <div className="stack-lg">
      {/* Executive Header with primary CTA */}
      <div className="page-head-row">
        <div>
          <div className="page-eyebrow">
            <LayoutDashboard size={12.5} />
            <span>Financial Intelligence Workspace</span>
          </div>
          <h2 className="page-heading-title">Financial Overview</h2>
          <p className="page-heading-sub">
            Monitor cash health, anticipate buffer risks, and evaluate optimised purchase timing.
          </p>
        </div>

        <button
          id="btn-run-scenario-cta"
          type="button"
          className="btn btn-accent"
          style={{ height: 35, padding: '0 14px' }}
          onClick={() => onNavigate('scenarios')}
        >
          <FlaskConical size={14.5} />
          <span>Run a Scenario</span>
          <ArrowRight size={14} />
        </button>
      </div>

      {/* Top 4 Executive KPI Cards */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Available Cash</span>
            <span className="kpi-icon-tile brand">
              <Wallet size={14.5} />
            </span>
          </div>
          <div className="kpi-value mono">{formatINR(optResult.opening_cash)}</div>
          <div className="kpi-meta">{formatLakhs(optResult.opening_cash)} confirmed balance today</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Upcoming Obligations</span>
            <span className="kpi-icon-tile warn">
              <ArrowLeftRight size={14.5} />
            </span>
          </div>
          <div className="kpi-value mono">{formatINR(totalPayments)}</div>
          <div className="kpi-meta">
            Next 10 days fixed dues: <strong className="mono">{formatLakhs(optResult.dues_next_10_days)}</strong>
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Expected Receivables</span>
            <span className="kpi-icon-tile safe">
              <ArrowDownLeft size={14.5} />
            </span>
          </div>
          <div className="kpi-value mono">{formatINR(totalReceipts)}</div>
          <div className="kpi-meta">
            Scheduled &amp; forecasted · next {optResult.horizon_days} days
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Lowest Cash ({activePlan?.code.replace('_', ' ')})</span>
            <span className={`kpi-icon-tile ${activePlan?.feasible ? 'safe' : 'danger'}`}>
              <TrendingDown size={14.5} />
            </span>
          </div>
          <div
            className="kpi-value mono"
            style={{ color: activePlan?.feasible ? 'var(--ink-primary)' : 'var(--danger)' }}
          >
            {formatINR(activePlan?.lowest_cash ?? 0)}
          </div>
          <div className="kpi-meta">
            Day {activePlan?.lowest_cash_day ?? 0} · Month-end <strong className="mono">{formatLakhs(activePlan?.month_end_cash ?? 0)}</strong>
          </div>
        </div>
      </div>

      {/* Primary Cash Flow Forecast Chart (Full-Width, Decluttered) */}
      <div className="card">
        <div className="panel-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h3 className="panel-title">Cash Flow Forecast ({optResult.horizon_days}D)</h3>
            <div className="panel-sub">
              Daily cash balance comparing buying all today (Plan A), PuLP MILP split (Plan B), and delaying (Plan C)
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {loading && <span className="badge badge-neutral mono">Syncing...</span>}
            <div className="segmented" role="group" aria-label="Chart horizon">
              {[30, 60, 90].map((h) => (
                <button
                  key={h}
                  type="button"
                  className={`seg-btn mono ${scenario.horizon_days === h ? 'active' : ''}`}
                  onClick={() => onChangeHorizon(h)}
                >
                  {h}D
                </button>
              ))}
            </div>
            <div className="segmented" role="group" aria-label="Highlight plan">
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
        </div>

        <div className="panel-body">
          <CashTrajectoryChart
            plans={plans}
            safetyBuffer={buffer}
            selectedPlanCode={selectedPlanCode}
            showBand={scenario.mode === 'full_retail'}
          />
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 10,
              fontSize: 11.5,
              color: 'var(--ink-muted)',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <LegendDot color="var(--accent)" label="Plan B (MILP Optimal)" />
              <LegendDot color="var(--danger)" label="Plan A (All Today)" />
              <LegendDot color="var(--slate-line)" label="Plan C (Delay All)" />
              <LegendDot color="var(--warn)" label={`Safety Buffer (${formatLakhs(buffer)})`} dashed />
            </div>
            <span className="mono">{optResult.solver_engine} · {optResult.solve_time_ms} ms</span>
          </div>
        </div>
      </div>

      {/* Concise Upcoming Payments Table */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Upcoming Payments &amp; Receipts</h3>
            <div className="panel-sub">
              Next scheduled cash movements under {activePlan?.code.replace('_', ' ')} ({activePlan?.label})
            </div>
          </div>
          <button
            type="button"
            className="text-link-btn"
            onClick={() => onNavigate('cashflow')}
          >
            <span>View cash flow</span>
            <ArrowRight size={13.5} />
          </button>
        </div>

        <div className="table-wrap" style={{ maxHeight: 280 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Transaction</th>
                <th>Due Date</th>
                <th>Type</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {upcomingEvents.map((ev) => {
                const isInflow = ev.tx_type === 'inflow';
                return (
                  <tr key={ev.key}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <span className={`dir-icon ${isInflow ? 'inflow' : 'outflow'}`}>
                          {isInflow ? <ArrowDownLeft size={13.5} /> : <ArrowUpRight size={13.5} />}
                        </span>
                        <div>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{ev.category}</span>
                            {ev.source === 'decision_plan' && <span className="badge badge-neutral" style={{ fontSize: 9.5 }}>MILP</span>}
                            {ev.is_anomaly && <span className="badge badge-warn" style={{ fontSize: 9.5 }}>Z-OUTLIER</span>}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{ev.counterparty}</div>
                        </div>
                      </div>
                    </td>
                    <td className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)', whiteSpace: 'nowrap' }}>
                      {formatShortDate(ev.date)} · Day {ev.day}
                    </td>
                    <td>
                      <span className={`badge ${isInflow ? 'badge-safe' : 'badge-warn'}`}>
                        {isInflow ? 'Incoming' : 'Outgoing'}
                      </span>
                    </td>
                    <td
                      className="text-right mono"
                      style={{ fontWeight: 650, color: isInflow ? 'var(--safe)' : 'var(--ink-primary)' }}
                    >
                      {isInflow ? '+' : '−'}{formatINR(ev.amount)}
                    </td>
                  </tr>
                );
              })}
              {upcomingEvents.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                    No scheduled movements in this horizon.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom 2-Column Executive Summary: Financial Risk + Recommended Action */}
      <div className="overview-bottom-grid">
        <div className={`card summary-panel ${planARisk ? 'risk-active' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {planARisk ? (
                <AlertTriangle size={16.5} color="var(--danger)" />
              ) : (
                <ShieldCheck size={16.5} color="var(--safe)" />
              )}
              <h3 className="panel-title">Financial Risk Summary</h3>
            </div>
            <span className={`badge ${planARisk ? 'badge-danger' : 'badge-safe'}`}>
              {planARisk ? 'CRITICAL' : 'PROTECTED'}
            </span>
          </div>

          {planARisk ? (
            <>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                <strong style={{ color: 'var(--ink-primary)' }}>Cash buffer breach detected.</strong>{' '}
                Buying {formatLakhs(optResult.stock_purchase_amount)} upfront (Plan A) drops cash below your{' '}
                <strong className="mono">{formatLakhs(buffer)}</strong> floor on{' '}
                <strong>Day {planA.breach_start_day ?? planA.lowest_cash_day}</strong>.
              </div>
              <div className="risk-stat-pair">
                <div>
                  <div className="plan-stat-label">Breach Window</div>
                  <div className="plan-stat-val mono">{optResult.first_breach_window || `Day ${planA.lowest_cash_day}`}</div>
                </div>
                <div>
                  <div className="plan-stat-label">Lowest Cash (Plan A)</div>
                  <div className="plan-stat-val mono" style={{ color: 'var(--danger)' }}>
                    {formatINR(planA.lowest_cash)}
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                <strong>Driver:</strong> {breachDriver}.
              </div>
            </>
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              All modeled plans remain above your <strong className="mono">{formatLakhs(buffer)}</strong> safety
              floor over the next {optResult.horizon_days} days.
              {(optResult.anomalies?.length || 0) > 0 && (
                <> However, <strong>{optResult.anomalies.length} unusual transactions</strong> were flagged by Robust Z-score.</>
              )}
            </div>
          )}

          <div style={{ marginTop: 'auto', paddingTop: 4 }}>
            <button type="button" className="text-link-btn" onClick={() => onNavigate('forecast')}>
              <span>Investigate risk</span>
              <ArrowRight size={13.5} />
            </button>
          </div>
        </div>

        <div className="card summary-panel action-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={16.5} color="var(--accent)" />
              <h3 className="panel-title">Recommended Action</h3>
            </div>
            <span className="badge badge-safe">
              {recommendedPlan?.code.replace('_', ' ') || 'PLAN B'} · OPTIMAL
            </span>
          </div>

          <div style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--ink-primary)' }}>
            {recommendedPlan?.label || 'Split your inventory purchase'}
          </div>

          <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
            {recommendedPlan?.schedule?.length ? (
              <>
                {recommendedPlan.schedule
                  .map((s) => `${formatINR(s.amount)} ${s.day === 0 ? 'today' : `on Day ${s.day}`}`)
                  .join(' + ')}
                . {recommendedPlan.recommendation_note}
              </>
            ) : (
              'Review candidate purchase schedules against your cash safety buffer.'
            )}
          </div>

          <div className="risk-stat-pair">
            <div>
              <div className="plan-stat-label">Lowest Cash</div>
              <div className="plan-stat-val mono" style={{ color: recommendedPlan?.feasible ? 'var(--safe)' : 'var(--danger)' }}>
                {formatINR(recommendedPlan?.lowest_cash ?? 0)}
              </div>
            </div>
            <div>
              <div className="plan-stat-label">Disruption Score</div>
              <div className="plan-stat-val mono">
                {recommendedPlan?.feasible ? recommendedPlan.disruption_score : 'Invalid'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 'auto', paddingTop: 4 }}>
            <button type="button" className="text-link-btn" onClick={() => onNavigate('optimiser')}>
              <span>Explore recommendation</span>
              <ArrowRight size={13.5} />
            </button>
            {recommendedPlan && (
              <button
                type="button"
                className="btn btn-primary"
                style={{ height: 28, fontSize: 11.5 }}
                onClick={() => onOpenApproval(recommendedPlan)}
              >
                Review Plan
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function LegendDot({ color, label, dashed }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span
        style={{
          width: 12,
          height: 0,
          borderTop: `2.5px ${dashed ? 'dashed' : 'solid'} ${color}`,
          display: 'inline-block',
        }}
      />
      <span>{label}</span>
    </span>
  );
}
