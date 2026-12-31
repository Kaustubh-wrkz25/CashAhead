import React, { useState } from 'react';
import {
  TrendingUp,
  ArrowUpRight,
  Layers,
  ArrowDownLeft,
  CalendarDays,
  Wallet,
  UploadCloud,
  Download,
  CheckCircle2,
  RotateCcw,
  ArrowRight,
  Info,
  X,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../api';
import { formatINR } from '../utils/format';

const DATA_CATEGORIES = [
  {
    key: 'Sales',
    label: 'Sales Data',
    subtitle: 'Daily POS & online sales',
    icon: TrendingUp,
  },
  {
    key: 'Expenses',
    label: 'Expense Data',
    subtitle: 'Rent, utilities & salaries',
    icon: ArrowUpRight,
  },
  {
    key: 'Inventory',
    label: 'Inventory Data',
    subtitle: 'Stock orders & replenishment',
    icon: Layers,
  },
  {
    key: 'Receivables',
    label: 'Receivables',
    subtitle: 'Pending customer invoices',
    icon: ArrowDownLeft,
  },
  {
    key: 'Payables',
    label: 'Payables',
    subtitle: 'Supplier bills & dues',
    icon: CalendarDays,
  },
  {
    key: 'Bank',
    label: 'Bank Transactions',
    subtitle: 'Statement credits & debits',
    icon: Wallet,
  },
];

function buildSampleRows(categoryKey) {
  const templates = {
    Sales: [
      { date: '2027-01-02', type: 'inflow', category: 'POS Sales', amount: 18500, counterparty: 'Retail Counter', status: 'actual', is_fixed_due: 'false', notes: 'Daily store counter sales' },
      { date: '2027-01-03', type: 'inflow', category: 'Online Sales', amount: 12400, counterparty: 'Direct UPI Orders', status: 'actual', is_fixed_due: 'false', notes: 'Home delivery orders' },
    ],
    Expenses: [
      { date: '2027-01-05', type: 'outflow', category: 'Electricity Bill', amount: 14200, counterparty: 'MSEDCL Pune', status: 'scheduled', is_fixed_due: 'true', notes: 'Monthly store utility' },
      { date: '2027-01-10', type: 'outflow', category: 'Staff Salaries', amount: 150000, counterparty: 'Store Payroll', status: 'scheduled', is_fixed_due: 'true', notes: 'Monthly payroll obligation' },
    ],
    Inventory: [
      { date: '2027-01-01', type: 'outflow', category: 'Stock Purchase', amount: 100000, counterparty: 'Sahyadri Distributors', status: 'scheduled', is_fixed_due: 'false', notes: 'Fast-moving FMCG restock' },
      { date: '2027-01-20', type: 'outflow', category: 'Packaging Supplies', amount: 18500, counterparty: 'Apex Packaging', status: 'scheduled', is_fixed_due: 'false', notes: 'Carry bags & cartons' },
    ],
    Receivables: [
      { date: '2027-01-20', type: 'inflow', category: 'Customer Receipt', amount: 100000, counterparty: 'Corporate Pantry Account', status: 'scheduled', is_fixed_due: 'false', notes: 'Invoice #INV-409 due' },
      { date: '2027-01-24', type: 'inflow', category: 'Wholesale Receipt', amount: 42000, counterparty: 'Kothrud Traders', status: 'scheduled', is_fixed_due: 'false', notes: 'Bulk order settlement' },
    ],
    Payables: [
      { date: '2027-01-10', type: 'outflow', category: 'Supplier Payment', amount: 150000, counterparty: 'Metro Wholesale', status: 'scheduled', is_fixed_due: 'true', notes: 'Net-30 invoice due' },
      { date: '2027-01-18', type: 'outflow', category: 'Equipment Lease', amount: 22000, counterparty: 'POS Systems India', status: 'scheduled', is_fixed_due: 'true', notes: 'Billing terminal lease' },
    ],
    Bank: [
      { date: '2027-01-04', type: 'inflow', category: 'Bank Deposit', amount: 65000, counterparty: 'HDFC Current A/c', status: 'actual', is_fixed_due: 'false', notes: 'Cash sweep deposit' },
      { date: '2027-01-06', type: 'outflow', category: 'Bank Charges', amount: 1250, counterparty: 'HDFC Bank', status: 'actual', is_fixed_due: 'false', notes: 'Monthly account fee' },
    ],
  };
  return templates[categoryKey] || templates.Sales;
}

export default function DataPipelineView({
  storeId,
  activeStore,
  logs,
  onUploaded,
  onResetDemo,
  onToast,
}) {
  const [draggingKey, setDraggingKey] = useState(null);
  const [uploadingKey, setUploadingKey] = useState(null);
  const [lastReport, setLastReport] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [sampleModalCategory, setSampleModalCategory] = useState(null);

  const handleFile = async (file, categoryKey) => {
    if (!file) return;
    setErrorMsg('');
    if (!/\.(csv|xls|xlsx)$/i.test(file.name)) {
      setErrorMsg('Please choose a .csv, .xls, or .xlsx file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('File exceeds the 5 MB upload limit.');
      return;
    }
    setUploadingKey(categoryKey);
    try {
      const res = await api.uploadDataset(storeId, file);
      setLastReport({ ...res.report, uploadedCategory: categoryKey });
      onToast(
        `Ingested ${res.report.valid_rows} clean rows from ${file.name} (${res.report.duplicates_removed} duplicates stripped)`
      );
      await onUploaded();
    } catch (err) {
      setErrorMsg(err.message || 'Upload failed.');
      onToast(`Upload failed: ${err.message}`);
    } finally {
      setUploadingKey(null);
    }
  };

  const downloadSampleCsv = (categoryKey) => {
    const rows = buildSampleRows(categoryKey);
    const cols = ['date', 'type', 'category', 'amount', 'counterparty', 'status', 'is_fixed_due', 'notes'];
    const csv = [
      cols.join(','),
      ...rows.map((r) => cols.map((c) => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `cashahead-${categoryKey.toLowerCase()}-sample.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeCategoryMeta = DATA_CATEGORIES.find((c) => c.key === sampleModalCategory);

  return (
    <div className="stack-lg">
      {/* Header */}
      <div className="page-head-row">
        <div>
          <h2 className="page-heading-title">Data Management</h2>
          <p className="page-heading-sub">
            Prepare and validate business CSV or Excel files locally via Pandas &amp; NumPy—no bank connection required.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a
            className="btn btn-primary"
            href={api.sampleCsvUrl()}
            download="sample_pune_retail_12m.csv"
            style={{ textDecoration: 'none' }}
          >
            <Download size={13.5} />
            <span>12-Month Sample CSV</span>
          </a>
          <button type="button" className="btn" onClick={onResetDemo}>
            <RotateCcw size={13.5} />
            <span>Restore Seed Data</span>
          </button>
        </div>
      </div>

      {/* Info Banner */}
      <div className="info-banner">
        <Info size={17} className="info-banner-icon" />
        <div>
          <strong>Validated directly by FastAPI + Pandas hygiene pipeline.</strong>{' '}
          Drop a <code className="mono">.csv</code>, <code className="mono">.xls</code>, or <code className="mono">.xlsx</code> file with columns{' '}
          <code className="mono">date</code> (or <code className="mono">day</code>), <code className="mono">type</code>,{' '}
          <code className="mono">category</code>, and <code className="mono">amount</code>. Uploading replaces the active store ledger in one atomic transaction—use{' '}
          <strong>Restore Seed Data</strong> anytime to return to the 12-month demo dataset.
        </div>
      </div>

      {errorMsg && (
        <div
          className="insight-callout"
          style={{
            borderColor: 'var(--danger)',
            color: 'var(--danger)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertTriangle size={15} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 6 Categorized Upload Cards */}
      <div className="data-card-grid">
        {DATA_CATEGORIES.map((cat) => {
          const Icon = cat.icon;
          const isDragging = draggingKey === cat.key;
          const isUploading = uploadingKey === cat.key;
          return (
            <section className="card data-category-card" key={cat.key}>
              <div className="data-category-head">
                <span className="data-category-icon">
                  <Icon size={17} />
                </span>
                <div>
                  <h3 className="data-category-title">{cat.label}</h3>
                  <div className="data-category-sub">{cat.subtitle}</div>
                </div>
              </div>

              <label
                className={`dropzone-compact ${isDragging ? 'dragging' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingKey(cat.key);
                }}
                onDragLeave={() => setDraggingKey(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingKey(null);
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFile(f, cat.key);
                }}
              >
                <input
                  type="file"
                  accept=".csv,.xls,.xlsx"
                  hidden
                  aria-label={`Choose ${cat.label} file`}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f, cat.key);
                    e.target.value = '';
                  }}
                />
                <UploadCloud size={19} color="var(--accent)" />
                <b>{isUploading ? 'Validating & ingesting...' : 'Choose or drop file'}</b>
                <small>CSV, XLS, XLSX · max 5 MB</small>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => setSampleModalCategory(cat.key)}
                >
                  <span>View sample data</span>
                  <ArrowRight size={13} />
                </button>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                  .csv / .xlsx
                </span>
              </div>
            </section>
          );
        })}
      </div>

      {/* Live Hygiene Report + Ingestion History */}
      <div className="overview-grid">
        <div className="card">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">Data Hygiene Diagnostics</h3>
              <div className="panel-sub">Active dataset: {activeStore?.active_dataset_name}</div>
            </div>
            <span className="badge badge-safe">
              <CheckCircle2 size={11} /> Verified
            </span>
          </div>

          <div className="panel-body stack-md">
            {lastReport ? (
              <>
                <div className="plan-stats" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                  <Metric label="Raw Rows" value={lastReport.raw_rows} />
                  <Metric label="Clean Valid" value={lastReport.valid_rows} />
                  <Metric label="Dupes Stripped" value={lastReport.duplicates_removed} />
                  <Metric label="Nulls Imputed" value={lastReport.nulls_imputed} />
                  <Metric label="Rows Dropped" value={lastReport.invalid_rows_dropped} />
                  <Metric label="Z-Outliers" value={lastReport.anomalies_flagged} />
                </div>
                <div className="insight-callout mono" style={{ fontSize: 11.5 }}>
                  Category: {lastReport.uploadedCategory} · File: {lastReport.filename}
                  <br />
                  Range: {lastReport.date_range?.start} → {lastReport.date_range?.end}
                  <br />
                  Inflows: {formatINR(lastReport.total_inflows)} · Outflows: {formatINR(lastReport.total_outflows)}
                </div>
              </>
            ) : (
              <>
                <div className="plan-stats" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
                  <Metric label="Stored Rows" value={activeStore?.transaction_count ?? 0} />
                  <Metric label="Schema Status" value="Valid" />
                  <Metric label="Deduplication" value="SHA-256 hash" />
                  <Metric label="Outlier Detector" value="Median + MAD" />
                </div>
                <div className="insight-callout">
                  Upload any category file above (or the 12-month sample CSV) to run live schema normalization, deduplication, null imputation, and Z-score anomaly scanning via FastAPI.
                </div>
              </>
            )}
          </div>
        </div>

        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="panel-header">
            <div>
              <h3 className="panel-title">Ingestion History Log</h3>
              <div className="panel-sub">Persisted in SQLAlchemy database</div>
            </div>
          </div>
          <div className="table-wrap" style={{ maxHeight: 280 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Filename</th>
                  <th className="text-right">Valid</th>
                  <th className="text-right">Dupes</th>
                  <th className="text-right">Outliers</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(logs || []).map((l) => (
                  <tr key={l.id}>
                    <td className="mono" style={{ fontWeight: 550, fontSize: 11.5 }}>{l.filename}</td>
                    <td className="text-right mono">{l.valid_rows}</td>
                    <td className="text-right mono">{l.duplicates_removed}</td>
                    <td className="text-right mono">{l.anomalies_flagged}</td>
                    <td><span className="badge badge-safe">{l.schema_status.toUpperCase()}</span></td>
                  </tr>
                ))}
                {(!logs || logs.length === 0) && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                      No ingestion logs yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Sample Data Preview Modal */}
      {sampleModalCategory && activeCategoryMeta && (
        <div className="modal-backdrop" onClick={() => setSampleModalCategory(null)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="modal-header">
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 650 }}>
                  {activeCategoryMeta.label} · Sample Data Format
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  Exact columns accepted by <code className="mono">POST /api/v1/data/upload/{storeId}</code>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setSampleModalCategory(null)}
                aria-label="Close sample preview"
              >
                <X size={14} />
              </button>
            </div>

            <div className="modal-body">
              <div className="table-wrap" style={{ maxHeight: 280 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Category</th>
                      <th>Counterparty</th>
                      <th className="text-right">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {buildSampleRows(sampleModalCategory).map((r, i) => (
                      <tr key={i}>
                        <td className="mono">{r.date}</td>
                        <td>
                          <span className={`badge ${r.type === 'inflow' ? 'badge-safe' : 'badge-warn'}`}>
                            {r.type}
                          </span>
                        </td>
                        <td style={{ fontWeight: 600 }}>{r.category}</td>
                        <td style={{ color: 'var(--ink-secondary)' }}>{r.counterparty}</td>
                        <td className="text-right mono" style={{ fontWeight: 650 }}>{formatINR(r.amount)}</td>
                        <td className="mono" style={{ fontSize: 11 }}>{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  Column aliases supported: <code className="mono">tx_date, flow, value, vendor, description</code>
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setSampleModalCategory(null)}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    className="btn btn-accent"
                    onClick={() => downloadSampleCsv(sampleModalCategory)}
                  >
                    <Download size={13.5} />
                    <span>Download Sample CSV</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div>
      <div className="plan-stat-label">{label}</div>
      <div className="plan-stat-val mono">{value}</div>
    </div>
  );
}
