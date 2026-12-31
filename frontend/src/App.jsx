import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from './api';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import CopilotDrawer from './components/CopilotDrawer';
import CommandPalette from './components/CommandPalette';
import ApprovalModal from './components/ApprovalModal';
import OverviewView from './views/OverviewView';
import CashFlowView from './views/CashFlowView';
import ForecastView from './views/ForecastView';
import ScenarioView from './views/ScenarioView';
import OptimiserView from './views/OptimiserView';
import TransactionsView from './views/TransactionsView';
import DataPipelineView from './views/DataPipelineView';
import SettingsView from './views/SettingsView';
import SystemApiView from './views/SystemApiView';

const DEFAULT_SCENARIO = {
  store_id: 'MH-PUNE-01',
  horizon_days: 30,
  stock_purchase_amount: 200000,
  safety_buffer: 100000,
  sales_drop_pct: 0,
  receivable_delay_days: 0,
  include_predicted_daily: false,
  allow_split: true,
  max_delay_days: 30,
  min_tranche_amount: 25000,
  supplier_credit_term_days: 0,
  mode: 'pitch_demo',
};

export default function App() {
  const [theme, setTheme] = useState('light');
  const [activeView, setActiveView] = useState('overview');
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [approvalPlan, setApprovalPlan] = useState(null);

  const [health, setHealth] = useState(null);
  const [backendOnline, setBackendOnline] = useState(true);
  const [stores, setStores] = useState([]);
  const [scenario, setScenario] = useState(DEFAULT_SCENARIO);
  const [selectedPlanCode, setSelectedPlanCode] = useState('PLAN_B');

  const [optResult, setOptResult] = useState(null);
  const [forecastData, setForecastData] = useState(null);
  const [logs, setLogs] = useState([]);
  const [decisions, setDecisions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3200);
  }, []);

  // Apply light/dark theme token attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      }
      if (e.key === 'Escape') {
        setCommandOpen(false);
        setApprovalPlan(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Bootstrap stores + backend health
  const refreshMeta = useCallback(async (storeId) => {
    try {
      const [h, st] = await Promise.all([api.health(), api.listStores()]);
      setHealth(h);
      setStores(st);
      setBackendOnline(true);
      const targetId = storeId || st[0]?.id || 'MH-PUNE-01';
      const [lg, dc] = await Promise.all([
        api.getIngestionLogs(targetId),
        api.listDecisions(targetId),
      ]);
      setLogs(lg);
      setDecisions(dc);
    } catch {
      setBackendOnline(false);
    }
  }, []);

  useEffect(() => {
    refreshMeta(scenario.store_id);
  }, [refreshMeta, scenario.store_id]);

  // Re-run real PuLP MILP optimiser whenever scenario changes (debounced 140ms)
  const runOptimise = useCallback(
    async (sc) => {
      setLoading(true);
      try {
        const res = await api.optimise(sc);
        setOptResult(res);
        setBackendOnline(true);
      } catch (err) {
        setBackendOnline(false);
        showToast(`API error: ${err.message}`);
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      runOptimise(scenario);
    }, 140);
    return () => clearTimeout(timer);
  }, [scenario, runOptimise]);

  // Fetch forecast backtest when opening forecast tab or changing store/horizon/stress
  useEffect(() => {
    let active = true;
    if (activeView === 'forecast' || !forecastData) {
      api
        .getForecast(scenario.store_id, scenario.horizon_days, scenario.sales_drop_pct)
        .then((res) => {
          if (active) setForecastData(res);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [activeView, scenario.store_id, scenario.horizon_days, scenario.sales_drop_pct]);

  const updateScenario = useCallback((patch) => {
    setScenario((prev) => ({
      ...prev,
      ...patch,
      max_delay_days: patch.horizon_days
        ? Math.max(patch.horizon_days, prev.max_delay_days)
        : prev.max_delay_days,
    }));
  }, []);

  const handleSelectStore = useCallback(
    (newId) => {
      const st = stores.find((s) => s.id === newId);
      setForecastData(null);
      setScenario((prev) => ({
        ...prev,
        store_id: newId,
        safety_buffer: st ? st.safety_buffer : 100000,
      }));
      showToast(`Switched store to ${st?.name || newId}`);
    },
    [stores, showToast]
  );

  const handleChangeHorizon = useCallback(
    (h) => {
      setForecastData(null);
      updateScenario({ horizon_days: h, max_delay_days: h });
    },
    [updateScenario]
  );

  const handleResetDemo = useCallback(async () => {
    try {
      await api.resetStoreData(scenario.store_id);
      await refreshMeta(scenario.store_id);
      setForecastData(null);
      setScenario((prev) => ({
        ...DEFAULT_SCENARIO,
        store_id: prev.store_id,
        safety_buffer: prev.store_id === 'MH-PUNE-01' ? 100000 : 150000,
      }));
      setSelectedPlanCode('PLAN_B');
      showToast('Store dataset reset to clean 12-month seed');
    } catch (err) {
      showToast(`Reset failed: ${err.message}`);
    }
  }, [scenario.store_id, refreshMeta, showToast]);

  const handleExport = useCallback(
    (fmt = 'csv') => {
      const url = api.exportLedgerUrl(scenario.store_id, selectedPlanCode, fmt, scenario);
      window.open(url, '_blank');
      showToast(`Exporting ${selectedPlanCode} ledger as ${fmt.toUpperCase()}...`);
    },
    [scenario, selectedPlanCode, showToast]
  );

  const handleConfirmApproval = async (payload) => {
    try {
      await api.recordDecision({ store_id: scenario.store_id, ...payload });
      const dc = await api.listDecisions(scenario.store_id);
      setDecisions(dc);
      showToast(`Recorded: ${payload.plan_code} (${payload.action.toUpperCase()})`);
    } catch (err) {
      showToast(`Save failed: ${err.message}`);
    }
  };

  const activeStore = stores.find((s) => s.id === scenario.store_id);
  const anomalyCount = optResult?.anomalies?.length || 0;

  const commandActions = useMemo(
    () => [
      { id: 'cmd-overview', label: 'Open Overview', hint: 'Executive KPIs & forecast chart', run: () => setActiveView('overview') },
      { id: 'cmd-cashflow', label: 'Open Cash Flow & Ledger', hint: 'Daily movements & timeline', run: () => setActiveView('cashflow') },
      { id: 'cmd-fc', label: 'Open Forecast & Risks', hint: '60-day MAE holdout backtest & Z-score', run: () => setActiveView('forecast') },
      { id: 'cmd-scenarios', label: 'Open Scenario Simulator', hint: 'Test inventory, sales drop, hiring, delays', run: () => setActiveView('scenarios') },
      { id: 'cmd-opt', label: 'Open Optimisation', hint: 'PuLP MILP constraints & plans', run: () => setActiveView('optimiser') },
      { id: 'cmd-tx', label: 'Open Transactions', hint: 'Filterable business ledger', run: () => setActiveView('transactions') },
      { id: 'cmd-data', label: 'Open Data Management', hint: 'Categorized CSV / Excel upload grid', run: () => setActiveView('data') },
      { id: 'cmd-settings', label: 'Open Settings', hint: 'Store profile, buffer & theme', run: () => setActiveView('settings') },
      { id: 'cmd-api', label: 'Inspect API & Audit Log', hint: 'FastAPI JSON + owner approvals', run: () => setActiveView('api') },
      { id: 'cmd-copilot', label: 'Toggle AI Copilot Drawer', hint: 'Top-right tool-grounded assistant', run: () => setCopilotOpen((o) => !o) },
      { id: 'cmd-csv', label: 'Export Ledger as CSV', hint: `Downloads ${selectedPlanCode}`, run: () => handleExport('csv') },
      { id: 'cmd-xlsx', label: 'Export Ledger as Excel (.xlsx)', hint: `Downloads ${selectedPlanCode}`, run: () => handleExport('xlsx') },
      { id: 'cmd-theme', label: `Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`, hint: 'Executive theme toggle', run: () => setTheme((t) => (t === 'light' ? 'dark' : 'light')) },
    ],
    [selectedPlanCode, theme, handleExport]
  );

  return (
    <div className="app-shell">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        stores={stores.length ? stores : [{ id: 'MH-PUNE-01', name: 'Sahyadri Supermart — Kothrud' }]}
        activeStoreId={scenario.store_id}
        onSelectStore={handleSelectStore}
        anomalyCount={anomalyCount}
        backendOnline={backendOnline}
        solverTimeMs={optResult?.solve_time_ms}
        onResetDemo={handleResetDemo}
      />

      <div className="main-column">
        <TopBar
          activeView={activeView}
          horizonDays={scenario.horizon_days}
          onChangeHorizon={handleChangeHorizon}
          mode={scenario.mode}
          onChangeMode={(m) => updateScenario({ mode: m })}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          copilotOpen={copilotOpen}
          onToggleCopilot={() => setCopilotOpen((o) => !o)}
          onOpenCommand={() => setCommandOpen(true)}
          onExportCsv={() => handleExport('csv')}
        />

        <main className="workspace">
          {activeView === 'overview' && (
            <OverviewView
              optResult={optResult}
              loading={loading}
              scenario={scenario}
              onChangeHorizon={handleChangeHorizon}
              selectedPlanCode={selectedPlanCode}
              onSelectPlan={setSelectedPlanCode}
              onOpenApproval={(p) => setApprovalPlan(p)}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'cashflow' && (
            <CashFlowView
              optResult={optResult}
              scenario={scenario}
              onChangeHorizon={handleChangeHorizon}
              selectedPlanCode={selectedPlanCode}
              onSelectPlan={setSelectedPlanCode}
              onExportCsv={() => handleExport('csv')}
              onExportXlsx={() => handleExport('xlsx')}
            />
          )}

          {activeView === 'forecast' && (
            <ForecastView forecastData={forecastData} onNavigate={setActiveView} />
          )}

          {activeView === 'scenarios' && (
            <ScenarioView
              scenario={scenario}
              optResult={optResult}
              onChangeScenario={updateScenario}
              onNavigate={setActiveView}
              onToast={showToast}
            />
          )}

          {activeView === 'optimiser' && (
            <OptimiserView
              optResult={optResult}
              scenario={scenario}
              onChangeScenario={updateScenario}
              onOpenApproval={(p) => setApprovalPlan(p)}
            />
          )}

          {activeView === 'transactions' && (
            <TransactionsView
              optResult={optResult}
              selectedPlanCode={selectedPlanCode}
              onSelectPlan={setSelectedPlanCode}
              onExportCsv={() => handleExport('csv')}
              onExportXlsx={() => handleExport('xlsx')}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'data' && (
            <DataPipelineView
              storeId={scenario.store_id}
              activeStore={activeStore}
              logs={logs}
              onUploaded={async () => {
                await refreshMeta(scenario.store_id);
                await runOptimise(scenario);
                setForecastData(null);
              }}
              onResetDemo={handleResetDemo}
              onToast={showToast}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              activeStore={activeStore}
              stores={stores.length ? stores : [{ id: 'MH-PUNE-01', name: 'Sahyadri Supermart — Kothrud', opening_cash: 500000, safety_buffer: 100000 }]}
              onSelectStore={handleSelectStore}
              scenario={scenario}
              onChangeHorizon={handleChangeHorizon}
              theme={theme}
              onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              health={health}
              onStoreUpdated={async (newBuffer) => {
                await refreshMeta(scenario.store_id);
                updateScenario({ safety_buffer: newBuffer });
              }}
              onResetDemo={handleResetDemo}
              onNavigate={setActiveView}
              onToast={showToast}
            />
          )}

          {activeView === 'api' && (
            <SystemApiView optResult={optResult} decisions={decisions} health={health} />
          )}
        </main>
      </div>

      <CopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        storeId={scenario.store_id}
        scenario={scenario}
        onSelectPlan={(code) => {
          setSelectedPlanCode(code);
          setActiveView('overview');
        }}
      />

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        actions={commandActions}
      />

      <ApprovalModal
        open={Boolean(approvalPlan)}
        plan={approvalPlan}
        purchaseAmount={scenario.stock_purchase_amount}
        onClose={() => setApprovalPlan(null)}
        onConfirm={handleConfirmApproval}
      />

      {toast && (
        <div className="toast">
          <CheckCircle2 size={14.5} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
