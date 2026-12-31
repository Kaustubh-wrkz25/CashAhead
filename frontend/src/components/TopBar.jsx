import React from 'react';
import {
  Search,
  Sun,
  Moon,
  Sparkles,
  Download,
} from 'lucide-react';

const TITLES = {
  overview: 'Overview',
  cashflow: 'Cash Flow',
  forecast: 'Forecast & Risks',
  scenarios: 'Scenario Simulator',
  optimiser: 'Optimisation',
  transactions: 'Transactions',
  data: 'Data Management',
  settings: 'Settings',
  api: 'API & Audit Log',
};

export default function TopBar({
  activeView,
  horizonDays,
  onChangeHorizon,
  mode,
  onChangeMode,
  theme,
  onToggleTheme,
  copilotOpen,
  onToggleCopilot,
  onOpenCommand,
  onExportCsv,
}) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <h1 className="page-title">{TITLES[activeView] || 'CashAhead'}</h1>
        <span className="divider-v" />

        <div className="segmented" role="group" aria-label="Forecast horizon">
          {[30, 60, 90].map((h) => (
            <button
              key={h}
              type="button"
              className={`seg-btn mono ${horizonDays === h ? 'active' : ''}`}
              onClick={() => onChangeHorizon(h)}
            >
              {h}D
            </button>
          ))}
        </div>

        <div className="segmented" role="group" aria-label="Cash model mode">
          <button
            type="button"
            className={`seg-btn ${mode === 'pitch_demo' ? 'active' : ''}`}
            onClick={() => onChangeMode('pitch_demo')}
            title="Exact scheduled dues & ₹5L Slide 8 scenario"
          >
            Pitch Demo
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'full_retail' ? 'active' : ''}`}
            onClick={() => onChangeMode('full_retail')}
            title="Layers predicted daily POS sales & OpEx from time-series model"
          >
            Live ML Layer
          </button>
        </div>
      </div>

      <div className="topbar-right">
        <button id="btn-command-palette" type="button" className="btn" onClick={onOpenCommand}>
          <Search size={13.5} />
          <span>Search</span>
          <span className="kbd">⌘K</span>
        </button>

        <button id="btn-export-quick" type="button" className="btn" onClick={onExportCsv}>
          <Download size={13.5} />
          <span>Export CSV</span>
        </button>

        <button
          id="btn-theme-toggle"
          type="button"
          className="btn btn-icon"
          onClick={onToggleTheme}
          title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          aria-label="Toggle color theme"
        >
          {theme === 'light' ? <Moon size={14.5} /> : <Sun size={14.5} />}
        </button>

        <button
          id="btn-copilot-toggle"
          type="button"
          className={`btn ${copilotOpen ? 'btn-accent' : 'btn-primary'}`}
          onClick={onToggleCopilot}
        >
          <Sparkles size={13.5} />
          <span>Copilot</span>
        </button>
      </div>
    </header>
  );
}
