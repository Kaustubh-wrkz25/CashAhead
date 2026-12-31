import React from 'react';
import { CheckCircle2, ShieldCheck, ArrowRight } from 'lucide-react';
import { formatINR, formatShortDate } from '../utils/format';

export default function OptimiserView({ optResult, scenario, onChangeScenario, onOpenApproval }) {
  const plans = optResult?.plans || [];
  const planB = plans.find((p) => p.code === 'PLAN_B');

  return (
    <div className="stack-lg">
      <div className="overview-grid">
        {/* Constraint Controls */}
        <div className="card">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">MILP Constraint Configuration</h2>
              <div className="panel-sub">
                Real PuLP CBC mixed-integer linear programming formulation
              </div>
            </div>
            <span className="badge badge-safe mono">
              {optResult ? `Solved ${optResult.solve_time_ms} ms` : 'Ready'}
            </span>
          </div>

          <div className="panel-body stack-md">
            <div className="grid-2">
              <div className="control-group" style={{ borderBottom: 'none', paddingBottom: 0 }}>
                <label className="control-label">Stock Purchase Amount (₹)</label>
                <input
                  type="number"
                  step={25000}
                  min={0}
                  className="num-input mono"
                  value={scenario.stock_purchase_amount}
                  onChange={(e) => onChangeScenario({ stock_purchase_amount: Number(e.target.value) || 0 })}
                />
              </div>

              <div className="control-group" style={{ borderBottom: 'none', paddingBottom: 0 }}>
                <label className="control-label">Safety Cash Buffer (₹)</label>
                <input
                  type="number"
                  step={25000}
                  min={0}
                  className="num-input mono"
                  value={scenario.safety_buffer ?? optResult?.safety_buffer ?? 100000}
                  onChange={(e) => onChangeScenario({ safety_buffer: Number(e.target.value) || 0 })}
                />
              </div>

              <div className="control-group" style={{ borderBottom: 'none', paddingBottom: 0 }}>
                <label className="control-label">Supplier Credit Term (Net Days)</label>
                <select
                  className="num-input"
                  value={scenario.supplier_credit_term_days}
                  onChange={(e) => onChangeScenario({ supplier_credit_term_days: Number(e.target.value) })}
                >
                  <option value={0}>Net-0 (Pay on Order)</option>
                  <option value={7}>Net-7 Days</option>
                  <option value={15}>Net-15 Days</option>
                  <option value={30}>Net-30 Days</option>
                </select>
              </div>

              <div className="control-group" style={{ borderBottom: 'none', paddingBottom: 0 }}>
                <label className="control-label">Minimum Split Tranche (₹)</label>
                <input
                  type="number"
                  step={25000}
                  min={0}
                  className="num-input mono"
                  value={scenario.min_tranche_amount}
                  onChange={(e) => onChangeScenario({ min_tranche_amount: Number(e.target.value) || 0 })}
                />
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--bg-subtle)',
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: 12.5 }}>Allow Split Supplier Orders</div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  Uncheck if supplier mandates a single invoice shipment
                </div>
              </div>
              <input
                type="checkbox"
                checked={scenario.allow_split}
                onChange={(e) => onChangeScenario({ allow_split: e.target.checked })}
                style={{ width: 17, height: 17, accentColor: 'var(--accent)', cursor: 'pointer' }}
              />
            </div>

            <div className="card" style={{ padding: 13, background: 'var(--bg-subtle)' }}>
              <div style={{ fontSize: 11, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)', marginBottom: 6 }}>
                Active Mathematical Program
              </div>
              <div className="mono" style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, marginBottom: 7 }}>
                {optResult?.objective}
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11.5, color: 'var(--ink-secondary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                {(optResult?.constraints || []).map((c, i) => (
                  <li key={i} className="mono">{c}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Optimal Allocation Schedule */}
        <div className="card">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Optimal Order Schedule (Plan B)</h2>
              <div className="panel-sub">{planB?.subtitle}</div>
            </div>
            <ShieldCheck size={17} color={planB?.feasible ? 'var(--safe)' : 'var(--danger)'} />
          </div>

          <div className="panel-body stack-md">
            {(planB?.schedule || []).map((tr, i) => (
              <div
                key={i}
                style={{
                  padding: '11px 13px',
                  borderRadius: 8,
                  border: '1px solid var(--border-default)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontWeight: 650, fontSize: 13 }}>
                    Tranche {i + 1} · Day {tr.day} ({formatShortDate(tr.date)})
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>{tr.reason}</div>
                </div>
                <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--accent)' }}>
                  {formatINR(tr.amount)}
                </div>
              </div>
            ))}

            <div className="insight-callout">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <CheckCircle2 size={14} color="var(--safe)" />
                <strong>Disruption Formula:</strong>
              </div>
              <div className="mono">{planB?.score_formula}</div>
            </div>

            {planB && (
              <button type="button" className="btn btn-accent" onClick={() => onOpenApproval(planB)}>
                <span>Approve / Edit This Schedule</span>
                <ArrowRight size={13.5} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Comparison Table */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="panel-header">
          <h2 className="panel-title">All Candidate Plans Side-by-Side</h2>
        </div>
        <div className="table-wrap" style={{ maxHeight: 'none' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Plan</th>
                <th>Schedule</th>
                <th className="text-right">Lowest Cash</th>
                <th>Lowest Day</th>
                <th className="text-right">Breach Days</th>
                <th className="text-right">Disruption Score</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.code}>
                  <td><strong>{p.code.replace('_', ' ')}: {p.label}</strong></td>
                  <td className="mono" style={{ fontSize: 11.5 }}>{p.subtitle}</td>
                  <td className="text-right mono" style={{ fontWeight: 650, color: p.feasible ? 'var(--safe)' : 'var(--danger)' }}>
                    {formatINR(p.lowest_cash)}
                  </td>
                  <td className="mono">Day {p.lowest_cash_day}</td>
                  <td className="text-right mono">{p.breach_days}</td>
                  <td className="text-right mono" style={{ fontWeight: 650 }}>
                    {p.feasible ? p.disruption_score : 'Invalid'}
                  </td>
                  <td>
                    <span className={`badge ${p.feasible ? 'badge-safe' : 'badge-danger'}`}>
                      {p.solver_status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
