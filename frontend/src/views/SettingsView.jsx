import React, { useEffect, useState } from 'react';
import {
  Save,
  Sun,
  Moon,
  Braces,
  ExternalLink,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../api';

const PREFS_KEY = 'cashahead_workspace_prefs';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors
  }
  return {
    displayName: 'Uday Kolse (Owner)',
    demoRole: 'Business owner',
    cashRiskAlerts: true,
    paymentReminders: true,
    anomalyAlerts: true,
  };
}

export default function SettingsView({
  activeStore,
  stores,
  onSelectStore,
  scenario,
  onChangeHorizon,
  theme,
  onToggleTheme,
  health,
  onStoreUpdated,
  onResetDemo,
  onNavigate,
  onToast,
}) {
  const [name, setName] = useState(activeStore?.name || '');
  const [openingCash, setOpeningCash] = useState(activeStore?.opening_cash ?? 500000);
  const [safetyBuffer, setSafetyBuffer] = useState(activeStore?.safety_buffer ?? 100000);
  const [horizonPref, setHorizonPref] = useState(scenario.horizon_days || 30);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [prefs, setPrefs] = useState(loadPrefs);

  useEffect(() => {
    if (activeStore) {
      setName(activeStore.name || '');
      setOpeningCash(activeStore.opening_cash ?? 500000);
      setSafetyBuffer(activeStore.safety_buffer ?? 100000);
      setSavedFlag(false);
    }
  }, [activeStore]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!activeStore) return;
    setSaving(true);
    try {
      await api.updateStore(activeStore.id, {
        name: name.trim() || activeStore.name,
        opening_cash: Math.max(0, Number(openingCash) || 0),
        safety_buffer: Math.max(0, Number(safetyBuffer) || 0),
      });
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      onChangeHorizon(Number(horizonPref));
      await onStoreUpdated(Math.max(0, Number(safetyBuffer) || 0));
      setSavedFlag(true);
      onToast('Store settings saved to FastAPI database');
    } catch (err) {
      onToast(`Save failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack-lg">
      <div className="page-head-row">
        <div>
          <h2 className="page-heading-title">Settings</h2>
          <p className="page-heading-sub">
            Manage store cash parameters, workspace preferences, appearance, and backend diagnostics.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => onNavigate('api')}>
          <Braces size={13.5} />
          <span>Open API &amp; Audit Log</span>
        </button>
      </div>

      <form onSubmit={handleSave} className="stack-lg">
        <div className="grid-2">
          {/* Business Profile (PATCH /api/v1/stores/{store_id}) */}
          <div className="card">
            <div className="panel-header">
              <div>
                <h3 className="panel-title">Business Profile</h3>
                <div className="panel-sub">Persisted via <code className="mono">PATCH /api/v1/stores/{activeStore?.id}</code></div>
              </div>
              <span className="badge badge-neutral mono">{activeStore?.city || 'Pune'}</span>
            </div>

            <div className="panel-body stack-md">
              <label className="field-stack">
                <span>Active Store</span>
                <select
                  className="num-input"
                  value={activeStore?.id || scenario.store_id}
                  onChange={(e) => onSelectStore(e.target.value)}
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>

              <label className="field-stack">
                <span>Business / Store Name</span>
                <input
                  className="num-input"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setSavedFlag(false);
                  }}
                />
              </label>

              <div className="grid-2">
                <label className="field-stack">
                  <span>Opening Cash (INR)</span>
                  <input
                    type="number"
                    min={0}
                    step={25000}
                    className="num-input mono"
                    required
                    value={openingCash}
                    onChange={(e) => {
                      setOpeningCash(e.target.value);
                      setSavedFlag(false);
                    }}
                  />
                </label>

                <label className="field-stack">
                  <span>Safety Cash Buffer (INR)</span>
                  <input
                    type="number"
                    min={0}
                    step={25000}
                    className="num-input mono"
                    required
                    value={safetyBuffer}
                    onChange={(e) => {
                      setSafetyBuffer(e.target.value);
                      setSavedFlag(false);
                    }}
                  />
                </label>
              </div>

              <div className="grid-2">
                <label className="field-stack">
                  <span>Default Forecast Horizon</span>
                  <select
                    className="num-input"
                    value={horizonPref}
                    onChange={(e) => {
                      setHorizonPref(Number(e.target.value));
                      setSavedFlag(false);
                    }}
                  >
                    <option value={30}>30 days</option>
                    <option value={60}>60 days</option>
                    <option value={90}>90 days</option>
                  </select>
                </label>

                <label className="field-stack">
                  <span>Currency</span>
                  <input className="num-input" readOnly value="INR (Indian Rupee ₹)" />
                </label>
              </div>
            </div>
          </div>

          {/* Appearance & Alert Preferences */}
          <div className="card">
            <div className="panel-header">
              <div>
                <h3 className="panel-title">Appearance &amp; Preferences</h3>
                <div className="panel-sub">Workspace theme, approval identity, and alert toggles</div>
              </div>
            </div>

            <div className="panel-body stack-md">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>Color Theme</div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    Currently {theme === 'light' ? 'Precision Light' : 'Obsidian Dark'}
                  </div>
                </div>
                <button type="button" className="btn" onClick={onToggleTheme}>
                  {theme === 'light' ? <Moon size={13.5} /> : <Sun size={13.5} />}
                  <span>Switch to {theme === 'light' ? 'Dark' : 'Light'}</span>
                </button>
              </div>

              <div className="grid-2">
                <label className="field-stack">
                  <span>Display Name</span>
                  <input
                    className="num-input"
                    value={prefs.displayName}
                    onChange={(e) => {
                      setPrefs((p) => ({ ...p, displayName: e.target.value }));
                      setSavedFlag(false);
                    }}
                  />
                </label>
                <label className="field-stack">
                  <span>Workspace Role</span>
                  <select
                    className="num-input"
                    value={prefs.demoRole}
                    onChange={(e) => {
                      setPrefs((p) => ({ ...p, demoRole: e.target.value }));
                      setSavedFlag(false);
                    }}
                  >
                    <option value="Business owner">Business owner</option>
                    <option value="Finance manager">Finance manager</option>
                    <option value="Analyst">Analyst</option>
                  </select>
                </label>
              </div>

              <div className="stack-md" style={{ gap: 7 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  Notification Preferences
                </div>
                {[
                  ['cashRiskAlerts', 'Cash buffer breach alerts'],
                  ['paymentReminders', 'Upcoming obligation reminders'],
                  ['anomalyAlerts', 'Robust Z-score anomaly alerts'],
                ].map(([key, label]) => (
                  <label key={key} className="pref-check-row">
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(prefs[key])}
                      onChange={(e) => {
                        setPrefs((p) => ({ ...p, [key]: e.target.checked }));
                        setSavedFlag(false);
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ fontSize: 12, color: 'var(--safe)', display: 'flex', alignItems: 'center', gap: 6 }}>
            {savedFlag && (
              <>
                <CheckCircle2 size={14.5} />
                <span>Preferences &amp; store settings saved.</span>
              </>
            )}
          </div>
          <button id="btn-save-settings" type="submit" className="btn btn-accent" disabled={saving}>
            <Save size={14} />
            <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
          </button>
        </div>
      </form>

      {/* System Health & Quick Actions */}
      <div className="card">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">System Engines &amp; Audit Access</h3>
            <div className="panel-sub">Connected to FastAPI + SQLAlchemy + PuLP CBC solver</div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={onResetDemo}>
              <RotateCcw size={13} />
              <span>Reset Demo Data</span>
            </button>
            <a
              href="http://localhost:8000/docs"
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary"
              style={{ textDecoration: 'none' }}
            >
              <span>Swagger /docs</span>
              <ExternalLink size={13} />
            </a>
          </div>
        </div>

        <div className="panel-body">
          <div className="grid-3">
            {Object.entries(health?.engines || {}).map(([k, v]) => (
              <div
                key={k}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)', fontWeight: 650 }}>
                  {k.replace('_', ' ')}
                </div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginTop: 3 }}>{v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
