// public/js/api.js — Centralised fetch wrapper with JWT injection

const API_BASE = '';

async function apiFetch(path, options = {}) {
  const token = localStorage.getItem('dl_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers
  };
  // For FormData, remove Content-Type so browser sets boundary
  if (options.body instanceof FormData) delete headers['Content-Type'];

  const resp = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (resp.status === 401) {
    localStorage.removeItem('dl_token');
    localStorage.removeItem('dl_user');
    window.location.href = '/login.html';
    return;
  }
  return resp;
}

async function apiJSON(path, options = {}) {
  const resp = await apiFetch(path, options);
  if (!resp) return null;
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

window.apiFetch = apiFetch;
window.apiJSON  = apiJSON;
