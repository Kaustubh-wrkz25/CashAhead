import React, { useState } from 'react';
import { Copy, Check, ExternalLink } from 'lucide-react';
import { formatINR } from '../utils/format';

export default function SystemApiView({ optResult, decisions, health }) {
  const [copied, setCopied] = useState(false);

  const payloadPreview = optResult
    ? JSON.stringify(
        {
          store_id: optResult.store_id,
          solver_engine: optResult.solver_engine,
          solve_time_ms: optResult.solve_time_ms,
          objective: optResult.objective,
          selected_recommended_code: optResult.selected_recommended_code,
          first_breach_window: optResult.first_breach_window,
          plans: optResult.plans.map((p) => ({
            code: p.code,
            label: p.label,
            feasible: p.feasible,
            lowest_cash: p.lowest_cash,
            lowest_cash_day: p.lowest_cash_day,
            disruption_score: p.disruption_score,
            score_formula: p.score_formula,
            schedule: p.schedule,
          })),
        },
        null,
        2
      )
    : '// Waiting for backend response...';

  const copyJson = async () => {
    await navigator.clipboard.writeText(payloadPreview);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="stack-lg">
      {/* Architecture Strip */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <div>
            <h2 className="panel-title">Live Backend Architecture Status</h2>
            <div className="panel-sub">Real REST API powered by Python FastAPI + SQLAlchemy + PuLP CBC</div>
          </div>
          <a
            href="http://localhost:8000/docs"
            target="_blank"
            rel="noreferrer"
            className="btn btn-primary"
            style={{ textDecoration: 'none' }}
          >
            <span>Open Swagger /docs</span>
            <ExternalLink size={13} />
          </a>
        </div>

        <div className="grid-3">
          {Object.entries(health?.engines || {}).map(([k, v]) => (
            <div key={k} style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)', fontWeight: 650 }}>
                {k.replace('_', ' ')}
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginTop: 3 }}>{v}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Live Payload Preview */}
      <div className="card">
        <div className="panel-header">
          <div>
            <h2 className="panel-title mono">POST /api/v1/optimise — Live Response</h2>
            <div className="panel-sub">Exact JSON returned by FastAPI + PuLP CBC solver (zero mocked values)</div>
          </div>
          <button type="button" className="btn" onClick={copyJson}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? 'Copied' : 'Copy JSON'}</span>
          </button>
        </div>
        <div className="panel-body">
          <pre className="code-block">{payloadPreview}</pre>
        </div>
      </div>

      {/* Owner Decision Audit Log */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Owner Decision Audit Trail</h2>
            <div className="panel-sub">Every Accept / Edit / Reject action recorded permanently in DB</div>
          </div>
        </div>
        <div className="table-wrap" style={{ maxHeight: 280 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Plan</th>
                <th>Action</th>
                <th className="text-right">Order</th>
                <th className="text-right">Lowest Cash</th>
                <th className="text-right">Score</th>
                <th>Approver &amp; Note</th>
              </tr>
            </thead>
            <tbody>
              {(decisions || []).map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.plan_code.replace('_', ' ')}: {d.plan_title}</strong></td>
                  <td>
                    <span className={`badge ${d.action === 'accepted' ? 'badge-safe' : d.action === 'rejected' ? 'badge-danger' : 'badge-warn'}`}>
                      {d.action.toUpperCase()}
                    </span>
                  </td>
                  <td className="text-right mono">{formatINR(d.purchase_amount)}</td>
                  <td className="text-right mono">{formatINR(d.lowest_cash)}</td>
                  <td className="text-right mono">{d.disruption_score}</td>
                  <td style={{ fontSize: 12 }}>
                    <strong>{d.approved_by}</strong>
                    {d.owner_note && <div style={{ color: 'var(--ink-muted)' }}>{d.owner_note}</div>}
                  </td>
                </tr>
              ))}
              {(!decisions || decisions.length === 0) && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                    No owner approvals recorded yet. Click "Review Plan" on Overview to record one.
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
