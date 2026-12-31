/** REST API client for CashAhead FastAPI backend. */

const API_BASE = import.meta.env.VITE_API_BASE || '/api/v1';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      detail = err.detail || detail;
    } catch {
      // ignore json parse error
    }
    throw new Error(detail);
  }
  return res.json();
}

export const api = {
  health: () => request('/health'),
  listStores: () => request('/stores'),
  updateStore: (storeId, body) =>
    request(`/stores/${storeId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  optimise: (scenario) =>
    request('/optimise', { method: 'POST', body: JSON.stringify(scenario) }),
  getForecast: (storeId, horizonDays = 30, salesDropPct = 0) =>
    request(`/forecast/${storeId}?horizon_days=${horizonDays}&sales_drop_pct=${salesDropPct}`),
  getAnomalies: (storeId, threshold = 3.5) =>
    request(`/anomalies/${storeId}?threshold=${threshold}`),
  uploadDataset: (storeId, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request(`/data/upload/${storeId}`, { method: 'POST', body: fd });
  },
  getIngestionLogs: (storeId) => request(`/data/logs/${storeId}`),
  resetStoreData: (storeId) => request(`/data/reset/${storeId}`, { method: 'POST' }),
  chatCopilot: (storeId, message, scenario) =>
    request('/copilot/chat', {
      method: 'POST',
      body: JSON.stringify({ store_id: storeId, message, scenario }),
    }),
  listDecisions: (storeId) => request(`/decisions/${storeId}`),
  recordDecision: (payload) =>
    request('/decisions', { method: 'POST', body: JSON.stringify(payload) }),
  sampleCsvUrl: () => `${API_BASE}/data/sample-csv`,
  exportLedgerUrl: (storeId, planCode, format, scenario) => {
    const qs = new URLSearchParams({
      plan_code: planCode,
      format,
      stock_purchase_amount: String(scenario.stock_purchase_amount),
      horizon_days: String(scenario.horizon_days),
      sales_drop_pct: String(scenario.sales_drop_pct),
      receivable_delay_days: String(scenario.receivable_delay_days),
      mode: scenario.mode,
    });
    return `${API_BASE}/export/ledger/${storeId}?${qs.toString()}`;
  },
};
