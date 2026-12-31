import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Layers,
  TrendingDown,
  Users,
  CalendarDays,
  Wallet,
  Pencil,
  FlaskConical,
  AlertTriangle,
  ShieldCheck,
  ArrowRight,
  Info,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import { api } from '../api';
import { formatAxisLakhs, formatINR, formatLakhs, formatShortDate } from '../utils/format';

const SCENARIO_KINDS = [
  { id: 'inventory', label: 'Inventory purchase', desc: 'Upfront vs Net terms vs split', icon: Layers },
  { id: 'sales', label: 'Sales decline', desc: 'Demand drop stress test', icon: TrendingDown },
  { id: 'hiring', label: 'Additional hiring', desc: 'New monthly payroll impact', icon: Users },
  { id: 'delay', label: 'Delayed customer payment', desc: 'Late receivable timing shock', icon: CalendarDays },
  { id: 'loan', label: 'New loan or obligation', desc: 'Inflow & scheduled repayment', icon: Wallet },
  { id: 'custom', label: 'Custom scenario', desc: 'One-off inflow or outflow', icon: Pencil },
];

function computeMetrics(ledger, buffer) {
  if (!ledger?.length) {
    return { lowest: 0, lowestDay: 0, lowestDate: '', breachDay: null, breachDate: null, breachDays: 0, monthEnd: 0 };
  }
  let lowest = Number(ledger[0].closing);
  let lowestDay = ledger[0].day;
  let lowestDate = ledger[0].date;
  let breachDay = null;
  let breachDate = null;
  let breachDays = 0;

  ledger.forEach((r) => {
    const val = Number(r.closing);
    if (val < lowest) {
      lowest = val;
      lowestDay = r.day;
      lowestDate = r.date;
    }
    if (val < buffer) {
      breachDays += 1;
      if (breachDay === null) {
        breachDay = r.day;
        breachDate = r.date;
      }
    }
  });

  const last = ledger[ledger.length - 1];
  return {
    lowest,
    lowestDay,
    lowestDate,
    breachDay,
    breachDate,
    breachDays,
    monthEnd: Number(last.closing),
  };
}

function ComparisonTooltip({ active, payload, isInventory }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-default)',
        borderRadius: 9,
        padding: '10px 12px',
        boxShadow: 'var(--shadow-lg)',
        minWidth: 220,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 7 }}>
        <strong style={{ fontSize: 12.5 }}>Day {row.day}</strong>
        <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
          {formatShortDate(row.date)}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
        <TipRow label="Baseline (No Event)" val={row.baseline} color="var(--brand)" />
        <TipRow
          label={isInventory ? 'Full Purchase' : 'Scenario'}
          val={row.scenario}
          color="var(--danger)"
        />
        {row.split !== undefined && row.split !== null && (
          <TipRow label="MILP Split / Optimal" val={row.split} color="var(--accent)" />
        )}
      </div>
    </div>
  );
}

function TipRow({ label, val, color }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--ink-secondary)' }}>
        <span style={{ width: 8, height: 2.5, borderRadius: 2, background: color, display: 'inline-block' }} />
        {label}
      </span>
      <span className="mono" style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
        {formatINR(val)}
      </span>
    </div>
  );
}

export default function ScenarioView({
  scenario,
  optResult,
  onChangeScenario,
  onNavigate,
  onToast,
}) {
  const horizon = scenario.horizon_days || 30;
  const [kind, setKind] = useState('inventory');

  // Shared & per-scenario inputs
  const [amount, setAmount] = useState(scenario.stock_purchase_amount || 200000);
  const [startDay, setStartDay] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('upfront');
  const [creditTermDays, setCreditTermDays] = useState(scenario.supplier_credit_term_days || 0);
  const [splitSecondAmount, setSplitSecondAmount] = useState(100000);
  const [splitSecondDay, setSplitSecondDay] = useState(20);
  const [salesDropPct, setSalesDropPct] = useState(scenario.sales_drop_pct || 20);
  const [salesDuration, setSalesDuration] = useState(30);
  const [employees, setEmployees] = useState(1);
  const [monthlySalary, setMonthlySalary] = useState(28000);
  const [delayDays, setDelayDays] = useState(scenario.receivable_delay_days || 7);
  const [loanAmount, setLoanAmount] = useState(300000);
  const [repaymentAmount, setRepaymentAmount] = useState(50000);
  const [repaymentDay, setRepaymentDay] = useState(25);
  const [customDirection, setCustomDirection] = useState('outflow');
  const [customAmount, setCustomAmount] = useState(75000);
  const [buffer, setBuffer] = useState(scenario.safety_buffer ?? optResult?.safety_buffer ?? 100000);

  const [simResult, setSimResult] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  // Keep buffer synced when switching stores
  useEffect(() => {
    if (optResult?.safety_buffer !== undefined) {
      setBuffer(scenario.safety_buffer ?? optResult.safety_buffer);
    }
  }, [scenario.store_id]);

  // Discover scheduled expected customer receipts for the "Delayed customer payment" selector
  const scheduledReceipts = useMemo(() => {
    const basePlan = optResult?.plans?.find((p) => p.code === 'PLAN_C') || optResult?.plans?.[0];
    if (!basePlan?.daily_ledger) return [];
    const items = [];
    basePlan.daily_ledger.forEach((d) => {
      (d.events || []).forEach((e, idx) => {
        if (e.tx_type === 'inflow' && e.source === 'scheduled') {
          items.push({
            id: `${d.day}-${idx}`,
            day: d.day,
            date: d.date,
            label: `${e.category} · ${e.counterparty}`,
            amount: Number(e.amount),
          });
        }
      });
    });
    return items;
  }, [optResult]);

  const [selectedReceiptId, setSelectedReceiptId] = useState('');
  useEffect(() => {
    if (!selectedReceiptId && scheduledReceipts.length > 0) {
      setSelectedReceiptId(scheduledReceipts[0].id);
    }
  }, [scheduledReceipts, selectedReceiptId]);

  const executeSimulation = useCallback(async (showFeedback = false) => {
    setRunning(true);
    setError('');
    try {
      const basePayload = {
        ...scenario,
        horizon_days: horizon,
        safety_buffer: Number(buffer) || 0,
        stock_purchase_amount: 0,
        sales_drop_pct: 0,
        receivable_delay_days: 0,
        supplier_credit_term_days: 0,
      };

      // Always pull the live FastAPI baseline (zero event)
      const baselineRes = await api.optimise(basePayload);
      const baselineLedger = baselineRes.plans?.[0]?.daily_ledger || [];

      let chartRows = [];
      let chosenLedger = [];
      let splitLedger = null;
      let labelNote = '';
      let isOverlay = false;

      if (kind === 'inventory') {
        const invRes = await api.optimise({
          ...basePayload,
          stock_purchase_amount: Math.max(0, Number(amount) || 0),
          supplier_credit_term_days: Number(creditTermDays) || 0,
          allow_split: true,
        });
        const planA = invRes.plans?.find((p) => p.code === 'PLAN_A');
        const planB = invRes.plans?.find((p) => p.code === 'PLAN_B');

        // Build custom split series if user chose explicit split method
        if (paymentMethod === 'split') {
          const secondAmt = Math.min(Math.max(0, Number(splitSecondAmount) || 0), Math.max(0, Number(amount) || 0));
          const firstAmt = Math.max(0, (Number(amount) || 0) - secondAmt);
          const firstDay = Math.min(horizon, Math.max(0, Number(startDay) + Number(creditTermDays)));
          const secondDayClamped = Math.min(horizon, Math.max(firstDay, Number(splitSecondDay)));

          let cumulative = 0;
          chosenLedger = baselineLedger.map((r) => {
            if (r.day === firstDay) cumulative += firstAmt;
            if (r.day === secondDayClamped) cumulative += secondAmt;
            return { ...r, closing: Number(r.closing) - cumulative };
          });
          splitLedger = planB?.daily_ledger || null;
          labelNote = `Custom split (${formatINR(firstAmt)} D${firstDay} + ${formatINR(secondAmt)} D${secondDayClamped}) vs Full Purchase & PuLP MILP Plan B.`;
        } else {
          // If startDay > 0 apply start-day offset on top of baseline, else exact FastAPI Plan A
          if (Number(startDay) > 0) {
            const effDay = Math.min(horizon, Number(startDay) + Number(creditTermDays));
            let cum = 0;
            chosenLedger = baselineLedger.map((r) => {
              if (r.day === effDay) cum += Number(amount) || 0;
              return { ...r, closing: Number(r.closing) - cum };
            });
          } else {
            chosenLedger = planA?.daily_ledger || baselineLedger;
          }
          splitLedger = planB?.daily_ledger || null;
          labelNote = `Live PuLP MILP comparison via POST /api/v1/optimise (solved in ${invRes.solve_time_ms} ms).`;
        }

        chartRows = baselineLedger.map((r, i) => ({
          day: r.day,
          date: r.date,
          baseline: Number(r.closing),
          scenario: Number((Number(startDay) === 0 && paymentMethod === 'upfront' ? planA?.daily_ledger?.[i]?.closing : chosenLedger[i]?.closing) ?? r.closing),
          fullPurchase: Number(planA?.daily_ledger?.[i]?.closing ?? r.closing),
          split: splitLedger?.[i] ? Number(splitLedger[i].closing) : null,
          band: [Math.max(0, Number(r.closing_p10 ?? r.closing)), Number(r.closing_p90 ?? r.closing)],
        }));
      } else if (kind === 'sales') {
        const salesRes = await api.optimise({
          ...basePayload,
          sales_drop_pct: Math.min(60, Math.max(0, Number(salesDropPct) || 0)),
        });
        const fullResLedger = salesRes.plans?.[0]?.daily_ledger || baselineLedger;

        // Respect custom duration if shorter than full horizon
        const effDuration = Math.min(horizon, Math.max(1, Number(salesDuration) || horizon));
        const dailyDrag = effDuration < horizon
          ? baselineLedger.map((r, i) => Number(r.closing) - Number(fullResLedger[i]?.closing ?? r.closing))
          : null;

        chosenLedger = baselineLedger.map((r, i) => {
          if (!dailyDrag) return fullResLedger[i] || r;
          const clampedDrag = i <= effDuration ? dailyDrag[i] : dailyDrag[effDuration];
          return { ...r, closing: Number(r.closing) - clampedDrag };
        });
        labelNote = `Stress-tested −${salesDropPct}% sales via FastAPI POST /api/v1/optimise (${effDuration}d duration).`;
        chartRows = baselineLedger.map((r, i) => ({
          day: r.day,
          date: r.date,
          baseline: Number(r.closing),
          scenario: Number(chosenLedger[i]?.closing ?? r.closing),
          split: null,
          band: [Math.max(0, Number(r.closing_p10 ?? r.closing)), Number(r.closing_p90 ?? r.closing)],
        }));
      } else if (kind === 'delay') {
        const delayRes = await api.optimise({
          ...basePayload,
          receivable_delay_days: Math.min(30, Math.max(0, Number(delayDays) || 0)),
        });
        chosenLedger = delayRes.plans?.[0]?.daily_ledger || baselineLedger;
        labelNote = `Shifted scheduled customer receipt(s) by +${delayDays} days via FastAPI POST /api/v1/optimise.`;
        chartRows = baselineLedger.map((r, i) => ({
          day: r.day,
          date: r.date,
          baseline: Number(r.closing),
          scenario: Number(chosenLedger[i]?.closing ?? r.closing),
          split: null,
          band: [Math.max(0, Number(r.closing_p10 ?? r.closing)), Number(r.closing_p90 ?? r.closing)],
        }));
      } else if (kind === 'hiring') {
        isOverlay = true;
        const totalMonthly = (Math.max(1, Number(employees) || 1)) * (Math.max(0, Number(monthlySalary) || 0));
        const dailySalary = totalMonthly / 30;
        const sDay = Math.max(0, Math.min(horizon, Number(startDay) || 0));
        let cum = 0;
        chosenLedger = baselineLedger.map((r) => {
          if (r.day >= sDay && r.day > 0) cum += dailySalary;
          return { ...r, closing: Math.round(Number(r.closing) - cum) };
        });
        labelNote = `Layered ${employees} hire(s) at ${formatINR(monthlySalary)}/mo onto live FastAPI baseline.`;
        chartRows = baselineLedger.map((r, i) => ({
          day: r.day,
          date: r.date,
          baseline: Number(r.closing),
          scenario: Number(chosenLedger[i]?.closing ?? r.closing),
          split: null,
          band: [Math.max(0, Number(r.closing_p10 ?? r.closing)), Number(r.closing_p90 ?? r.closing)],
        }));
      } else if (kind === 'loan') {
        isOverlay = true;
        const sDay = Math.max(0, Math.min(horizon, Number(startDay) || 0));
        const rDay = Math.max(sDay, Math.min(horizon, Number(repaymentDay) || 25));
        let cum = 0;
        chosenLedger = baselineLedger.map((r) => {
          if (r.day === sDay) cum += Number(loanAmount) || 0;
          if (r.day === rDay) cum -= Number(repaymentAmount) || 0;
          return { ...r, closing: Math.round(Number(r.closing) + cum) };
        });
        labelNote = `Layered ${formatINR(loanAmount)} inflow (D${sDay}) & ${formatINR(repaymentAmount)} repayment (D${rDay}) onto live FastAPI baseline.`;
        chartRows = baselineLedger.map((r, i) => ({
          day: r.day,
          date: r.date,
          baseline: Number(r.closing),
          scenario: Number(chosenLedger[i]?.closing ?? r.closing),
          split: null,
          band: [Math.max(0, Number(r.closing_p10 ?? r.closing)), Number(r.closing_p90 ?? r.closing)],
        }));
      } else {
        isOverlay = true;
        const sDay = Math.max(0, Math.min(horizon, Number(startDay) || 0));
        const delta = (customDirection === 'inflow' ? 1 : -1) * (Math.max(0, Number(customAmount) || 0));
        let cum = 0;
        chosenLedger = baselineLedger.map((r) => {
          if (r.day === sDay) cum += delta;
          return { ...r, closing: Math.round(Number(r.closing) + cum) };
        });
        labelNote = `Layered custom ${customDirection === 'inflow' ? 'incoming' : 'outgoing'} ${formatINR(customAmount)} on Day ${sDay} onto live FastAPI baseline.`;
        chartRows = baselineLedger.map((r, i) => ({
          day: r.day,
          date: r.date,
          baseline: Number(r.closing),
          scenario: Number(chosenLedger[i]?.closing ?? r.closing),
          split: null,
          band: [Math.max(0, Number(r.closing_p10 ?? r.closing)), Number(r.closing_p90 ?? r.closing)],
        }));
      }

      const baseMetrics = computeMetrics(baselineLedger, Number(buffer) || 0);
      const scenMetrics = computeMetrics(chosenLedger, Number(buffer) || 0);
      const decisionRow = chosenLedger.find((r) => r.day === Math.min(horizon, Math.max(0, Number(startDay) + (kind === 'inventory' ? Number(creditTermDays) : 0))));
      const nextObligationRow = chosenLedger.find((r) => r.day > Number(startDay) && Number(r.payments) > 0);

      setSimResult({
        chartRows,
        baseMetrics,
        scenMetrics,
        splitAvailable: Boolean(splitLedger),
        decisionCash: decisionRow ? Number(decisionRow.closing) : null,
        decisionDay: decisionRow?.day ?? startDay,
        nextObligationRow,
        labelNote,
        isOverlay,
      });

      if (showFeedback && onToast) {
        onToast('Scenario simulation updated via FastAPI');
      }
    } catch (err) {
      setError(err.message || 'Could not run simulation against FastAPI.');
    } finally {
      setRunning(false);
    }
  }, [
    scenario, horizon, buffer, kind, amount, creditTermDays, paymentMethod,
    splitSecondAmount, splitSecondDay, startDay, salesDropPct, salesDuration,
    delayDays, employees, monthlySalary, loanAmount, repaymentAmount, repaymentDay,
    customDirection, customAmount, onToast,
  ]);

  // Initial load & debounced preview when changing inputs
  useEffect(() => {
    const timer = setTimeout(() => {
      executeSimulation(false);
    }, 280);
    return () => clearTimeout(timer);
  }, [executeSimulation]);

  const handleSubmit = (e) => {
    e.preventDefault();
    // Persist key backend-supported scenario params globally so Optimisation page reflects them
    if (kind === 'inventory') {
      onChangeScenario({
        stock_purchase_amount: Math.max(0, Number(amount) || 0),
        supplier_credit_term_days: Number(creditTermDays) || 0,
        safety_buffer: Math.max(0, Number(buffer) || 0),
      });
    } else if (kind === 'sales') {
      onChangeScenario({
        sales_drop_pct: Math.min(60, Math.max(0, Number(salesDropPct) || 0)),
        safety_buffer: Math.max(0, Number(buffer) || 0),
      });
    } else if (kind === 'delay') {
      onChangeScenario({
        receivable_delay_days: Math.min(30, Math.max(0, Number(delayDays) || 0)),
        safety_buffer: Math.max(0, Number(buffer) || 0),
      });
    } else {
      onChangeScenario({ safety_buffer: Math.max(0, Number(buffer) || 0) });
    }
    executeSimulation(true);
  };

  const yDomain = useMemo(() => {
    if (!simResult?.chartRows?.length) return [0, 600000];
    let minV = 0;
    let maxV = (Number(buffer) || 0) * 2;
    simResult.chartRows.forEach((r) => {
      [r.baseline, r.scenario, r.split].forEach((v) => {
        if (typeof v === 'number' && !Number.isNaN(v)) {
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      });
    });
    return [Math.floor(minV / 50000) * 50000, Math.ceil((maxV * 1.08) / 50000) * 50000];
  }, [simResult, buffer]);

  const scenDelta = simResult
    ? simResult.scenMetrics.lowest - simResult.baseMetrics.lowest
    : 0;

  return (
    <div className="stack-lg">
      <div className="page-head-row">
        <div>
          <h2 className="page-heading-title">Scenario Simulator</h2>
          <p className="page-heading-sub">
            Test a financial decision against your live FastAPI cash forecast before you commit.
          </p>
        </div>
        <span className="badge badge-neutral mono">Horizon: {horizon}D · Live Backend</span>
      </div>

      {/* Scenario Selector Card */}
      <div className="card">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">What would you like to test?</h3>
            <div className="panel-sub">Select a decision type to configure parameters and compare against baseline</div>
          </div>
          {running && <span className="badge badge-neutral mono">Simulating...</span>}
        </div>

        <div className="panel-body stack-md">
          {/* 6 Structured Scenario Type Cards */}
          <div className="scenario-type-grid">
            {SCENARIO_KINDS.map((sk) => {
              const Icon = sk.icon;
              const selected = kind === sk.id;
              return (
                <button
                  key={sk.id}
                  id={`scenario-kind-${sk.id}`}
                  type="button"
                  aria-pressed={selected}
                  className={`scenario-type-card ${selected ? 'selected' : ''}`}
                  onClick={() => {
                    setKind(sk.id);
                    setError('');
                  }}
                >
                  <span className="scenario-type-icon">
                    <Icon size={16.5} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, lineHeight: 1.25 }}>{sk.label}</div>
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)', fontWeight: 400, marginTop: 2 }}>
                      {sk.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Parameter Inputs Form */}
          <form onSubmit={handleSubmit} className="stack-md" style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
            <div className="scenario-form-grid">
              {kind === 'inventory' && (
                <>
                  <label className="field-stack">
                    <span>Purchase amount (INR)</span>
                    <input
                      type="number"
                      min={0}
                      step={25000}
                      className="num-input mono"
                      value={amount}
                      onChange={(e) => setAmount(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-stack">
                    <span>Order day offset</span>
                    <input
                      type="number"
                      min={0}
                      max={horizon}
                      className="num-input mono"
                      value={startDay}
                      onChange={(e) => setStartDay(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-stack">
                    <span>Payment method</span>
                    <select
                      className="num-input"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                    >
                      <option value="upfront">Upfront (Single payment)</option>
                      <option value="split">Split purchase (Two tranches)</option>
                    </select>
                  </label>
                  <label className="field-stack">
                    <span>Supplier payment terms</span>
                    <select
                      className="num-input"
                      value={creditTermDays}
                      onChange={(e) => setCreditTermDays(Number(e.target.value))}
                    >
                      <option value={0}>Pay on order (Net-0)</option>
                      <option value={7}>Net 7 days</option>
                      <option value={15}>Net 15 days</option>
                      <option value={30}>Net 30 days</option>
                    </select>
                  </label>
                  {paymentMethod === 'split' && (
                    <>
                      <label className="field-stack">
                        <span>Second tranche amount (INR)</span>
                        <input
                          type="number"
                          min={0}
                          max={amount}
                          step={25000}
                          className="num-input mono"
                          value={splitSecondAmount}
                          onChange={(e) => setSplitSecondAmount(Number(e.target.value))}
                        />
                      </label>
                      <label className="field-stack">
                        <span>Second tranche day</span>
                        <input
                          type="number"
                          min={Math.min(horizon, startDay + creditTermDays)}
                          max={horizon}
                          className="num-input mono"
                          value={splitSecondDay}
                          onChange={(e) => setSplitSecondDay(Number(e.target.value))}
                        />
                      </label>
                    </>
                  )}
                </>
              )}

              {kind === 'sales' && (
                <>
                  <label className="field-stack">
                    <span>Sales decrease (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step={5}
                      className="num-input mono"
                      value={salesDropPct}
                      onChange={(e) => setSalesDropPct(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-stack">
                    <span>Duration (days)</span>
                    <input
                      type="number"
                      min={1}
                      max={horizon}
                      className="num-input mono"
                      value={salesDuration}
                      onChange={(e) => setSalesDuration(Number(e.target.value))}
                    />
                  </label>
                </>
              )}

              {kind === 'hiring' && (
                <>
                  <label className="field-stack">
                    <span>Number of employees</span>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      className="num-input mono"
                      value={employees}
                      onChange={(e) => setEmployees(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-stack">
                    <span>Monthly salary per employee (INR)</span>
                    <input
                      type="number"
                      min={5000}
                      step={1000}
                      className="num-input mono"
                      value={monthlySalary}
                      onChange={(e) => setMonthlySalary(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-stack">
                    <span>Start day offset</span>
                    <input
                      type="number"
                      min={0}
                      max={horizon}
                      className="num-input mono"
                      value={startDay}
                      onChange={(e) => setStartDay(Number(e.target.value))}
                    />
                  </label>
                </>
              )}

              {kind === 'delay' && (
                <>
                  <label className="field-stack">
                    <span>Customer receipt reference</span>
                    <select
                      className="num-input"
                      value={selectedReceiptId}
                      onChange={(e) => setSelectedReceiptId(e.target.value)}
                    >
                      {scheduledReceipts.length > 0 ? (
                        scheduledReceipts.map((r) => (
                          <option key={r.id} value={r.id}>
                            Day {r.day} · {r.label} ({formatINR(r.amount)})
                          </option>
                        ))
                      ) : (
                        <option value="">All scheduled customer receipts</option>
                      )}
                    </select>
                  </label>
                  <label className="field-stack">
                    <span>Delay duration (days)</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      className="num-input mono"
                      value={delayDays}
                      onChange={(e) => setDelayDays(Number(e.target.value))}
                    />
                  </label>
                </>
              )}

              {kind === 'loan' && (
                <>
                  <label className="field-stack">
                    <span>Loan / inflow amount (INR)</span>
                    <input
                      type="number"
                      min={0}
                      step={25000}
                      className="num-input mono"
                      value={loanAmount}
                      onChange={(e) => setLoanAmount(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-stack">
                    <span>Repayment amount (INR)</span>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      className="num-input mono"
                      value={repaymentAmount}
                      onChange={(e) => setRepaymentAmount(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-stack">
                    <span>Repayment day offset</span>
                    <input
                      type="number"
                      min={startDay}
                      max={horizon}
                      className="num-input mono"
                      value={repaymentDay}
                      onChange={(e) => setRepaymentDay(Number(e.target.value))}
                    />
                  </label>
                </>
              )}

              {kind === 'custom' && (
                <>
                  <label className="field-stack">
                    <span>Direction</span>
                    <select
                      className="num-input"
                      value={customDirection}
                      onChange={(e) => setCustomDirection(e.target.value)}
                    >
                      <option value="outflow">Outgoing payment</option>
                      <option value="inflow">Incoming receipt</option>
                    </select>
                  </label>
                  <label className="field-stack">
                    <span>Amount (INR)</span>
                    <input
                      type="number"
                      min={0}
                      step={5000}
                      className="num-input mono"
                      value={customAmount}
                      onChange={(e) => setCustomAmount(Number(e.target.value))}
                    />
                  </label>
                  <label className="field-stack">
                    <span>Effective day offset</span>
                    <input
                      type="number"
                      min={0}
                      max={horizon}
                      className="num-input mono"
                      value={startDay}
                      onChange={(e) => setStartDay(Number(e.target.value))}
                    />
                  </label>
                </>
              )}

              <label className="field-stack">
                <span>Minimum safety buffer (INR)</span>
                <input
                  type="number"
                  min={0}
                  step={25000}
                  className="num-input mono"
                  value={buffer}
                  onChange={(e) => setBuffer(Number(e.target.value))}
                />
              </label>

              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button
                  id="btn-run-simulation"
                  type="submit"
                  className="btn btn-accent"
                  style={{ height: 34, padding: '0 16px', width: '100%' }}
                  disabled={running}
                >
                  <FlaskConical size={14.5} />
                  <span>{running ? 'Running...' : 'Run Simulation'}</span>
                </button>
              </div>
            </div>

            {error && (
              <div className="insight-callout" style={{ borderColor: 'var(--danger)', color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={14.5} />
                <span>{error}</span>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 11.5, color: 'var(--ink-muted)' }}>
              <span>{simResult?.labelNote || 'Results preview updates automatically as you change inputs.'}</span>
              {paymentMethod === 'split' && kind === 'inventory' && (
                <span>Use split payments only when supplier terms permit them.</span>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Impact KPI Cards */}
      {simResult && (
        <>
          <div className="kpi-grid">
            <div className="card kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Lowest Projected Cash</span>
                <span className={`kpi-icon-tile ${simResult.scenMetrics.breachDay !== null ? 'danger' : 'safe'}`}>
                  <TrendingDown size={14.5} />
                </span>
              </div>
              <div
                className="kpi-value mono"
                style={{ color: simResult.scenMetrics.breachDay !== null ? 'var(--danger)' : 'var(--ink-primary)' }}
              >
                {formatINR(simResult.scenMetrics.lowest)}
              </div>
              <div className="kpi-meta">
                {formatShortDate(simResult.scenMetrics.lowestDate)} · Day {simResult.scenMetrics.lowestDay}
              </div>
            </div>

            <div className="card kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Safety Buffer Breach</span>
                {simResult.scenMetrics.breachDay !== null ? (
                  <span className="kpi-icon-tile danger"><AlertTriangle size={14.5} /></span>
                ) : (
                  <span className="kpi-icon-tile safe"><ShieldCheck size={14.5} /></span>
                )}
              </div>
              <div
                className="kpi-value"
                style={{
                  fontSize: 20,
                  color: simResult.scenMetrics.breachDay !== null ? 'var(--danger)' : 'var(--safe)',
                }}
              >
                {simResult.scenMetrics.breachDay !== null ? `Yes (${simResult.scenMetrics.breachDays}d)` : 'No'}
              </div>
              <div className="kpi-meta">
                {simResult.scenMetrics.breachDay !== null
                  ? `First breach: ${formatShortDate(simResult.scenMetrics.breachDate)} · Day ${simResult.scenMetrics.breachDay}`
                  : `Maintained above ${formatLakhs(buffer)}`}
              </div>
            </div>

            <div className="card kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Cash After Decision</span>
                <span className="kpi-icon-tile brand"><Wallet size={14.5} /></span>
              </div>
              <div className="kpi-value mono">
                {simResult.decisionCash !== null ? formatINR(simResult.decisionCash) : '—'}
              </div>
              <div className="kpi-meta">Day {simResult.decisionDay} closing balance</div>
            </div>

            <div className="card kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Lowest Cash vs Baseline</span>
                <span className={`kpi-icon-tile ${scenDelta < 0 ? 'warn' : 'safe'}`}>
                  <Info size={14.5} />
                </span>
              </div>
              <div
                className="kpi-value mono"
                style={{ color: scenDelta < 0 ? 'var(--danger)' : scenDelta > 0 ? 'var(--safe)' : 'var(--ink-primary)' }}
              >
                {scenDelta >= 0 ? '+' : ''}{formatINR(scenDelta)}
              </div>
              <div className="kpi-meta">Baseline trough: {formatLakhs(simResult.baseMetrics.lowest)}</div>
            </div>
          </div>

          {/* Scenario Comparison Multi-Line Chart */}
          <div className="card">
            <div className="panel-header">
              <div>
                <h3 className="panel-title">Scenario Comparison</h3>
                <div className="panel-sub">
                  Daily closing balances comparing Baseline, {kind === 'inventory' ? 'Full / Custom Purchase' : 'Scenario Impact'}, and MILP Split
                </div>
              </div>
              {simResult.isOverlay && (
                <span className="badge badge-warn">Overlay on live baseline</span>
              )}
            </div>

            <div className="panel-body">
              <div style={{ width: '100%', height: 300 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={simResult.chartRows} margin={{ top: 10, right: 16, left: 2, bottom: 2 }}>
                    <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="day"
                      tickFormatter={(d) => `D${d}`}
                      tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
                      axisLine={{ stroke: 'var(--border-subtle)' }}
                      tickLine={false}
                      minTickGap={18}
                    />
                    <YAxis
                      domain={yDomain}
                      tickFormatter={formatAxisLakhs}
                      tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip content={<ComparisonTooltip isInventory={kind === 'inventory'} />} />
                    <ReferenceArea
                      y1={yDomain[0]}
                      y2={Number(buffer) || 0}
                      fill="var(--danger)"
                      fillOpacity={0.045}
                      ifOverflow="hidden"
                    />
                    <ReferenceLine
                      y={Number(buffer) || 0}
                      stroke="var(--warn)"
                      strokeDasharray="5 4"
                      strokeWidth={1.5}
                      label={{
                        value: `Safety Buffer (${formatAxisLakhs(Number(buffer) || 0)})`,
                        position: 'insideTopRight',
                        fill: 'var(--warn)',
                        fontSize: 10.5,
                        fontWeight: 600,
                      }}
                    />
                    {scenario.mode === 'full_retail' && (
                      <Area
                        type="stepAfter"
                        dataKey="band"
                        stroke="none"
                        fill="var(--chart-band)"
                        isAnimationActive={false}
                      />
                    )}
                    <Line
                      type="stepAfter"
                      dataKey="baseline"
                      name="Baseline"
                      stroke="var(--brand)"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="stepAfter"
                      dataKey="scenario"
                      name={kind === 'inventory' ? 'Full purchase' : 'Scenario'}
                      stroke="var(--danger)"
                      strokeWidth={2.4}
                      dot={false}
                      isAnimationActive={false}
                    />
                    {simResult.splitAvailable && (
                      <Line
                        type="stepAfter"
                        dataKey="split"
                        name="MILP Split / Optimal"
                        stroke="var(--accent)"
                        strokeWidth={2.6}
                        dot={false}
                        isAnimationActive={false}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 10, fontSize: 11.5, color: 'var(--ink-muted)' }}>
                <LegendLine color="var(--brand)" label="Baseline (No Event)" dashed />
                <LegendLine color="var(--danger)" label={kind === 'inventory' ? 'Full / Custom Purchase' : 'Stressed Scenario'} />
                {simResult.splitAvailable && (
                  <LegendLine color="var(--accent)" label="Plan B (PuLP MILP Optimal Split)" />
                )}
                <LegendLine color="var(--warn)" label="Safety Buffer Floor" dashed />
              </div>
            </div>
          </div>

          {/* Impact Summary Strip */}
          <div className="card scenario-impact-strip">
            <div>
              <div className="plan-stat-label">Cash after decision</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-primary)', marginTop: 2 }}>
                {simResult.decisionCash !== null
                  ? `${formatINR(simResult.decisionCash)} closing balance on Day ${simResult.decisionDay}`
                  : 'Outside forecast horizon'}
              </div>
            </div>
            <div>
              <div className="plan-stat-label">Impact on upcoming obligations</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-primary)', marginTop: 2 }}>
                {simResult.nextObligationRow
                  ? `${formatINR(simResult.nextObligationRow.closing)} after next dues on ${formatShortDate(simResult.nextObligationRow.date)} (Day ${simResult.nextObligationRow.day})`
                  : 'No later payments inside this forecast horizon'}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate('optimiser')}
            >
              <span>Compare optimised plans</span>
              <ArrowRight size={13.5} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function LegendLine({ color, label, dashed }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span
        style={{
          width: 14,
          height: 0,
          borderTop: `2.5px ${dashed ? 'dashed' : 'solid'} ${color}`,
          display: 'inline-block',
        }}
      />
      <span>{label}</span>
    </span>
  );
}
