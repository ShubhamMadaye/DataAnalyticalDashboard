// public/js/auth.js — Login / Register frontend

const API  = '';  // same origin
let   currentTab = 'login';

function switchTab(tab) {
  currentTab = tab;
  document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
  document.getElementById('register-form').classList.toggle('hidden', tab !== 'register');
  document.getElementById('tab-login').classList.toggle('active', tab === 'login');
  document.getElementById('tab-register').classList.toggle('active', tab === 'register');
}

function togglePwd(id) {
  const el = document.getElementById(id);
  el.type  = el.type === 'password' ? 'text' : 'password';
}

function setLoading(btn, spinner, loading) {
  btn.disabled = loading;
  btn.querySelector('.btn-label').textContent = loading
    ? (currentTab === 'login' ? 'Signing in…' : 'Creating account…')
    : (currentTab === 'login' ? 'Sign In' : 'Create Account');
  spinner.classList.toggle('hidden', !loading);
}

function showError(id, msg) {
  const el = document.getElementById(id);
  el.textContent = msg;
  el.classList.remove('hidden');
}

function hideError(id) {
  document.getElementById(id).classList.add('hidden');
}

async function handleLogin(e) {
  e.preventDefault();
  hideError('login-error');
  const btn     = document.getElementById('login-btn');
  const spinner = btn.querySelector('.btn-spinner');
  setLoading(btn, spinner, true);

  const email    = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;

  try {
    const resp = await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Login failed');

    localStorage.setItem('dl_token', data.token);
    localStorage.setItem('dl_user',  JSON.stringify(data.user));
    window.location.href = '/dashboard.html';
  } catch (err) {
    showError('login-error', err.message);
    setLoading(btn, spinner, false);
  }
}

async function handleRegister(e) {
  e.preventDefault();
  hideError('reg-error');
  const btn     = document.getElementById('reg-btn');
  const spinner = btn.querySelector('.btn-spinner');
  setLoading(btn, spinner, true);

  const name     = document.getElementById('reg-name').value.trim();
  const email    = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  const role     = 'analyst'; // all self-registered users are analysts by default

  try {
    const resp = await fetch(`${API}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password, role })
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Registration failed');

    // Auto-login after register
    const login = await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const loginData = await login.json();
    if (login.ok) {
      localStorage.setItem('dl_token', loginData.token);
      localStorage.setItem('dl_user',  JSON.stringify(loginData.user));
      window.location.href = '/dashboard.html';
    } else {
      // Show success + ask to log in
      showError('reg-error', '✅ Account created! Please sign in.');
      document.getElementById('reg-error').style.background = 'rgba(16,185,129,0.1)';
      document.getElementById('reg-error').style.borderColor = 'rgba(16,185,129,0.3)';
      document.getElementById('reg-error').style.color = '#34d399';
      setTimeout(() => switchTab('login'), 1800);
    }
  } catch (err) {
    showError('reg-error', err.message);
  } finally {
    setLoading(btn, spinner, false);
  }
}

// Redirect if already logged in
(function () {
  const token = localStorage.getItem('dl_token');
  if (token) window.location.href = '/dashboard.html';
})();
