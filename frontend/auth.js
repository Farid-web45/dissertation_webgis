// =====================================================================
// Shared authentication helpers
// Token is stored in localStorage (this is a real deployed app running
// in the student's own browser, not a sandboxed preview, so this is safe)
// =====================================================================

// Relative path — works locally (Flask now serves the frontend directly)
// and in production, without needing to hardcode a hostname.
const API_BASE = "/api";

function getToken() {
  return localStorage.getItem("aru_token");
}

function getStudent() {
  const raw = localStorage.getItem("aru_student");
  return raw ? JSON.parse(raw) : null;
}

function saveSession(token, student) {
  localStorage.setItem("aru_token", token);
  localStorage.setItem("aru_student", JSON.stringify(student));
}

function clearSession() {
  localStorage.removeItem("aru_token");
  localStorage.removeItem("aru_student");
}

function logout() {
  clearSession();
  window.location.href = "login.html";
}

// Call at the top of any page that requires login
function requireAuth() {
  if (!getToken()) {
    window.location.href = "login.html";
  }
}

// Wrapper around fetch() that automatically attaches the auth token
// and redirects to login if the session has expired.
async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
  if (token) headers["Authorization"] = "Bearer " + token;

  const res = await fetch(API_BASE + path, { ...options, headers });

  if (res.status === 401) {
    clearSession();
    window.location.href = "login.html";
    throw new Error("Session expired");
  }
  return res;
}

// Wrapper around fetch() for multipart/form-data uploads (FormData sets
// its own Content-Type with boundary, so we must NOT set it manually).
async function apiFetchForm(path, formData, method = "POST") {
  const token = getToken();
  const headers = {};
  if (token) headers["Authorization"] = "Bearer " + token;

  const res = await fetch(API_BASE + path, { method, headers, body: formData });

  if (res.status === 401) {
    clearSession();
    window.location.href = "login.html";
    throw new Error("Session expired");
  }
  return res;
}

// Downloads a protected file (report / dataset) that requires an auth
// header, which a plain <a href> cannot send.
async function downloadFile(path, filename) {
  const res = await apiFetch(path);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Download failed");
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "download";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

// Populate the shared navbar's auth-dependent area (login/register vs
// student name/logout). Call after DOMContentLoaded on pages that
// include an element with id="navAuthArea".
function renderNavAuth() {
  const el = document.getElementById("navAuthArea");
  if (!el) return;

  const student = getStudent();
  if (student) {
    el.innerHTML = `
      <span class="nav-student">${escapeHtmlAuth(student.full_name)}</span>
      <button id="navLogoutBtn" class="nav-btn nav-btn-ghost">Log out</button>
    `;
    document.getElementById("navLogoutBtn").addEventListener("click", logout);
  } else {
    el.innerHTML = `
      <a href="login.html" class="nav-btn nav-btn-ghost">Log in</a>
      <a href="register.html" class="nav-btn nav-btn-primary">Register</a>
    `;
  }
}

function escapeHtmlAuth(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
