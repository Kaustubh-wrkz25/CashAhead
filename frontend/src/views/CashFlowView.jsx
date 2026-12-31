import React, { useMemo } from 'react';
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  TrendingUp,
} from 'lucide-react';
import CashTrajectoryChart from '../components/CashTrajectoryChart';
import LedgerView from './LedgerView';
import { formatINR, formatLakhs, formatShortDate } from '../utils/format';

export default function CashFlowView({
  optResult,
  scenario,
  onChangeHorizon,
  selectedPlanCode,
  onSelectPlan,
  onExportCsv,
  onExportXlsx,
}) {
  const plans = optResult?.plans || [];
  const activePlan = plans.find((p) => p.code === selectedPlanCode) || plans[1] || plans[0];

  const stats = useMemo(() => {
    const ledger = activePlan?.daily_ledger || [];
    if (!ledger.length) return { opening: 0, incoming: 0, outgoing: 0, closing: 0, endDate: '' };
    const incoming = ledger.reduce((sum, r) => sum + Number(r.receipts || 0), 0);
    const outgoing = ledger.reduce((sum, r) => sum + Number(r.payments || 0) + Number(r.stock_outflow || 0), 0);
    const last = ledger[ledger.length - 1];
    return {
      opening: Number(ledger[0].opening || optResult?.opening_cash || 0),
      incoming,
      outgoing,
      closing: Number(last.closing || 0),
      endDate: last.date,
    };
  }, [activePlan, optResult]);

  if (!optResult) {
    return (
      <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--ink-muted)' }}>
        Loading cash flow data from FastAPI...
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <div className="page-head-row">
        <div>
          <h2 className="page-heading-title">Cash Flow</h2>
          <p className="page-heading-sub">
            Follow your daily cash position, scheduled receipts, obligations, and deterministic ledger.
          </p>
        </div>
      </div>

      {/* 4 Cash Flow KPIs */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Opening Balance</span>
            <span className="kpi-icon-tile brand"><Wallet size={14.5} /></span>
          </div>
          <div className="kpi-value mono">{formatINR(stats.opening)}</div>
          <div className="kpi-meta">Starting balance today (Day 0)</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Incoming Cash</span>
            <span className="kpi-icon-tile safe"><ArrowDownLeft size={14.5} /></span>
          </div>
          <div className="kpi-value mono" style={{ color: 'var(--safe)' }}>{formatINR(stats.incoming)}</div>
          <div className="kpi-meta">Scheduled &amp; forecasted · next {optResult.horizon_days} days</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Outgoing Cash</span>
            <span className="kpi-icon-tile warn"><ArrowUpRight size={14.5} /></span>
          </div>
          <div className="kpi-value mono">{formatINR(stats.outgoing)}</div>
          <div className="kpi-meta">Obligations + stock plan ({formatLakhs(stats.outgoing)})</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Closing Balance</span>
            <span className="kpi-icon-tile brand"><TrendingUp size={14.5} /></span>
          </div>
          <div className="kpi-value mono">{formatINR(stats.closing)}</div>
          <div className="kpi-meta">Projected on {formatShortDate(stats.endDate)}</div>
        </div>
      </div>

      {/* Cash Balance Timeline Chart */}
      <div className="card">
        <div className="panel-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h3 className="panel-title">Cash Balance Timeline</h3>
            <div className="panel-sub">Daily closing balances under each candidate plan with safety buffer floor</div>
          </div>
          <div className="segmented" role="group" aria-label="Cash flow horizon">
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
        </div>
        <div className="panel-body">
          <CashTrajectoryChart
            plans={plans}
            safetyBuffer={optResult.safety_buffer}
            selectedPlanCode={selectedPlanCode}
            showBand={scenario.mode === 'full_retail'}
          />
        </div>
      </div>

      {/* Embedded Deterministic Daily Cash Ledger */}
      <LedgerView
        optResult={optResult}
        selectedPlanCode={selectedPlanCode}
        onSelectPlan={onSelectPlan}
        onExportCsv={onExportCsv}
        onExportXlsx={onExportXlsx}
      />
    </div>
  );
}
