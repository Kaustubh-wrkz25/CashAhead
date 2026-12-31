import React, { useMemo } from 'react';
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
import { formatAxisLakhs, formatINR, formatShortDate } from '../utils/format';

function CustomTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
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
        <Row label="Plan A (All Today)" val={row.planA} color="var(--danger)" />
        <Row label="Plan B (MILP Split)" val={row.planB} color="var(--accent)" />
        <Row label="Plan C (Delay All)" val={row.planC} color="var(--slate-line)" />
        {row.bandSpread > 0 && (
          <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 2 }}>
            P10–P90 band: {formatINR(row.planB_p10)} to {formatINR(row.planB_p90)}
          </div>
        )}
      </div>
      {row.eventsSummary && (
        <div
          style={{
            marginTop: 7,
            paddingTop: 6,
            borderTop: '1px solid var(--border-subtle)',
            fontSize: 11,
            color: 'var(--ink-secondary)',
          }}
        >
          {row.eventsSummary}
        </div>
      )}
    </div>
  );
}

function Row({ label, val, color }) {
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

export default function CashTrajectoryChart({ plans, safetyBuffer, selectedPlanCode, showBand = true }) {
  const data = useMemo(() => {
    if (!plans || plans.length < 3) return [];
    const map = {};
    plans.forEach((p) => {
      p.daily_ledger.forEach((d) => {
        if (!map[d.day]) {
          map[d.day] = {
            day: d.day,
            date: d.date,
            eventsSummary: d.events
              .filter((e) => e.source !== 'ml_forecast')
              .slice(0, 3)
              .map((e) => `${e.category} (${formatINR(e.amount)})`)
              .join(' · '),
          };
        }
        if (p.code === 'PLAN_A') map[d.day].planA = d.closing;
        if (p.code === 'PLAN_B') {
          map[d.day].planB = d.closing;
          map[d.day].planB_p10 = d.closing_p10;
          map[d.day].planB_p90 = d.closing_p90;
          map[d.day].band = [Math.max(0, d.closing_p10), d.closing_p90];
          map[d.day].bandSpread = Math.max(0, (d.closing_p90 || 0) - (d.closing_p10 || 0));
        }
        if (p.code === 'PLAN_C') map[d.day].planC = d.closing;
      });
    });
    return Object.values(map).sort((a, b) => a.day - b.day);
  }, [plans]);

  const yDomain = useMemo(() => {
    if (!data.length) return [0, 600000];
    let minV = 0;
    let maxV = safetyBuffer * 2;
    data.forEach((r) => {
      [r.planA, r.planB, r.planC, r.planB_p90].forEach((v) => {
        if (typeof v === 'number') {
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      });
    });
    return [Math.floor(minV / 50000) * 50000, Math.ceil((maxV * 1.08) / 50000) * 50000];
  }, [data, safetyBuffer]);

  if (!data.length) {
    return (
      <div style={{ height: 290, display: 'grid', placeItems: 'center', color: 'var(--ink-muted)' }}>
        Loading cash trajectory from FastAPI...
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height: 300 }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 10, right: 16, left: 2, bottom: 2 }}>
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
          <Tooltip content={<CustomTooltip />} />

          {/* Shaded shortfall zone below safety buffer */}
          <ReferenceArea
            y1={yDomain[0]}
            y2={safetyBuffer}
            fill="var(--danger)"
            fillOpacity={0.045}
            ifOverflow="hidden"
          />

          {/* Safety Buffer Floor */}
          <ReferenceLine
            y={safetyBuffer}
            stroke="var(--warn)"
            strokeDasharray="5 4"
            strokeWidth={1.5}
            label={{
              value: `Safety Buffer (${formatAxisLakhs(safetyBuffer)})`,
              position: 'insideTopRight',
              fill: 'var(--warn)',
              fontSize: 10.5,
              fontWeight: 600,
            }}
          />

          {/* P10-P90 Forecast Confidence Band around Plan B */}
          {showBand && (
            <Area
              type="stepAfter"
              dataKey="band"
              stroke="none"
              fill="var(--chart-band)"
              isAnimationActive={false}
              name="P10-P90 Band"
            />
          )}

          {/* Plan C: Delay All */}
          <Line
            type="stepAfter"
            dataKey="planC"
            name="Plan C (Delay All)"
            stroke="var(--slate-line)"
            strokeWidth={selectedPlanCode === 'PLAN_C' ? 2.4 : 1.5}
            strokeDasharray="4 4"
            dot={false}
            isAnimationActive={false}
          />

          {/* Plan A: Buy All Today */}
          <Line
            type="stepAfter"
            dataKey="planA"
            name="Plan A (All Today)"
            stroke="var(--danger)"
            strokeWidth={selectedPlanCode === 'PLAN_A' ? 2.6 : 1.9}
            strokeOpacity={selectedPlanCode === 'PLAN_A' ? 1 : 0.78}
            dot={false}
            isAnimationActive={false}
          />

          {/* Plan B: MILP Optimal Split */}
          <Line
            type="stepAfter"
            dataKey="planB"
            name="Plan B (MILP Split)"
            stroke="var(--accent)"
            strokeWidth={selectedPlanCode === 'PLAN_B' ? 2.8 : 2.1}
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
