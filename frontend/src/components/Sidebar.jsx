import React from 'react';
import {
  LayoutDashboard,
  Activity,
  TrendingUp,
  FlaskConical,
  Target,
  ArrowLeftRight,
  Database,
  Settings,
  Braces,
  RotateCcw,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, section: 'workspace' },
  { id: 'cashflow', label: 'Cash Flow', icon: Activity, section: 'workspace' },
  { id: 'forecast', label: 'Forecast & Risks', icon: TrendingUp, section: 'workspace', badgeKey: 'anomalies' },
  { id: 'scenarios', label: 'Scenario Simulator', icon: FlaskConical, section: 'workspace' },
  { id: 'optimiser', label: 'Optimisation', icon: Target, section: 'workspace' },
  { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight, section: 'manage' },
  { id: 'data', label: 'Data Management', icon: Database, section: 'manage' },
  { id: 'settings', label: 'Settings', icon: Settings, section: 'manage' },
];

export default function Sidebar({
  activeView,
  onSelectView,
  stores,
  activeStoreId,
  onSelectStore,
  anomalyCount,
  backendOnline,
  solverTimeMs,
  onResetDemo,
}) {
  const renderSection = (sectionKey, title) => {
    const items = NAV_ITEMS.filter((i) => i.section === sectionKey);
    return (
      <div key={sectionKey}>
        <div className="nav-section-label">{title}</div>
        <div className="nav-list">
          {items.map((item) => {
            const Icon = item.icon;
            const badge = item.badgeKey === 'anomalies' && anomalyCount > 0 ? anomalyCount : null;
            return (
              <button
                key={item.id}
                id={`nav-${item.id}`}
                type="button"
                className={`nav-item ${activeView === item.id ? 'active' : ''}`}
                onClick={() => onSelectView(item.id)}
              >
                <Icon size={15.5} strokeWidth={1.85} />
                <span>{item.label}</span>
                {badge !== null && <span className="nav-badge mono">{badge}</span>}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <aside className="sidebar">
      <div className="brand-mark">
        <div className="brand-icon">₹</div>
        <div className="brand-text">
          <span className="brand-name">CashAhead</span>
          <span className="brand-sub">Financial Intelligence</span>
        </div>
      </div>

      <div className="store-switcher">
        <div className="store-switcher-label">Active Store</div>
        <select
          id="store-selector"
          className="store-select"
          value={activeStoreId}
          onChange={(e) => onSelectStore(e.target.value)}
        >
          {stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {renderSection('workspace', 'Workspace')}
      {renderSection('manage', 'Manage')}

      <div className="sidebar-footer">
        <button
          id="nav-api"
          type="button"
          className={`nav-item ${activeView === 'api' ? 'active' : ''}`}
          onClick={() => onSelectView('api')}
          title="Inspect live FastAPI JSON & owner decision audit log"
        >
          <Braces size={14.5} strokeWidth={1.8} />
          <span>API &amp; Audit Log</span>
        </button>

        <button
          id="btn-reset-demo"
          type="button"
          className="nav-item"
          onClick={onResetDemo}
          title="Reset store dataset to baseline"
        >
          <RotateCcw size={14.5} strokeWidth={1.8} />
          <span>Reset Demo Data</span>
        </button>

        <div className="engine-status">
          <span className={`status-dot ${backendOnline ? '' : 'offline'}`} />
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}>
            <strong style={{ fontSize: 11, color: 'var(--ink-primary)' }}>
              {backendOnline ? 'FastAPI + PuLP Live' : 'Backend Offline'}
            </strong>
            <span className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
              {backendOnline && solverTimeMs ? `CBC solved in ${solverTimeMs} ms` : 'Check port 8000'}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
