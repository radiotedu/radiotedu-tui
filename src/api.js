const {loadAuth, saveAuth, clearAuth} = require('./store');
const {cleanEmail} = require('./typed-input');
const {version} = require('../package.json');

function validateApiBase(rawValue, fallback) {
  const candidate = String(rawValue || fallback).trim().replace(/\/$/, '');
  const parsed = new URL(candidate);
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname.toLowerCase());
  if (parsed.protocol === 'https:') return candidate;
  if (parsed.protocol === 'http:' && isLoopback) return candidate;
  throw new Error('RADIOTEDU_API_BASE must use HTTPS (HTTP is only allowed for localhost).');
}

function validateVerificationUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || '').trim());
  } catch {
    throw new Error('Device verification URL is invalid.');
  }
  const apiHost = new URL(API_BASE).hostname.toLowerCase();
  const isLocalApi = ['localhost', '127.0.0.1', '[::1]'].includes(apiHost);
  const allowedHost = parsed.hostname.toLowerCase() === 'radiotedu.com' || (isLocalApi && parsed.hostname.toLowerCase() === apiHost);
  if (!allowedHost) throw new Error('Device verification URL has an unexpected host.');
  if (parsed.protocol !== 'https:' && !(isLocalApi && parsed.protocol === 'http:')) {
    throw new Error('Device verification URL must use HTTPS.');
  }
  if (!parsed.pathname.startsWith('/device')) {
    throw new Error('Device verification URL has an unexpected path.');
  }
  return parsed.toString();
}

const API_BASE = validateApiBase(process.env.RADIOTEDU_API_BASE, 'https://radiotedu.com/social/api/v1');
// E-mail and password sign-in lives here; the sessions it issues can only be renewed and ended here.
const NATIVE_API_BASE = validateApiBase(process.env.RADIOTEDU_API_BASE, 'https://radiotedu.com/jukebox/api/v1');
const REQUEST_TIMEOUT_MS = 20_000;
// These calls start a session: they must not send, renew or delete the one already saved.
const SESSIONLESS = /^\/auth\/(login|device\/|erp-link\/login\/)/;
let refreshPromise = null;

function unwrap(payload) {
  return payload && payload.data !== undefined ? payload.data : payload;
}

async function refreshSession(auth, base = API_BASE) {
  if (!auth?.refresh_token) throw new Error('No refresh token available.');
  const response = await fetch(`${base}/auth/refresh`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    method: 'POST',
    headers: {'Accept': 'application/json', 'Content-Type': 'application/json'},
    body: JSON.stringify({refresh_token: auth.refresh_token}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status < 500 && response.status !== 429 && base !== NATIVE_API_BASE) return refreshSession(auth, NATIVE_API_BASE);
    throw Object.assign(new Error(payload?.error || `Session refresh failed (${response.status})`), {status: response.status});
  }
  const session = unwrap(payload);
  if (!session?.access_token || !session?.refresh_token) throw new Error('Session refresh response was invalid.');
  saveAuth({...auth, access_token: session.access_token, refresh_token: session.refresh_token, user: session.user || auth.user || null});
  return loadAuth();
}

async function request(path, {base = API_BASE, ...options} = {}, retried = false) {
  const auth = SESSIONLESS.test(path) ? null : loadAuth();
  const headers = {'Accept': 'application/json', 'User-Agent': `radiotedu-tui/${version}`, ...(options.body ? {'Content-Type': 'application/json'} : {}), ...(options.headers || {})};
  if (auth?.access_token) headers.Authorization = `Bearer ${auth.access_token}`;
  const response = await fetch(`${base}${path}`, {signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...options, headers});
  const text = await response.text();
  let payload;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = {raw: text}; }
  if (response.status === 401 && auth && !retried && !path.includes('/auth/refresh')) {
    try {
      refreshPromise ||= refreshSession(auth);
      await refreshPromise;
      refreshPromise = null;
      return request(path, {base, ...options}, true);
    } catch (error) {
      refreshPromise = null;
      // A dropped connection or a busy server is not a reason to sign the listener out.
      if (error.status && error.status < 500 && error.status !== 429) clearAuth();
      throw error;
    }
  }
  if (!response.ok) {
    if (response.status === 401 && auth) clearAuth();
    throw Object.assign(new Error(payload?.error || payload?.message || `RadioTEDU API returned ${response.status}`), {status: response.status});
  }
  return unwrap(payload);
}

async function login(email, password) {
  const session = await request('/auth/login', {base: NATIVE_API_BASE, method: 'POST', body: JSON.stringify({email: cleanEmail(email), password})});
  if (!session?.access_token || !session?.refresh_token) throw new Error('Login response did not contain a valid session.');
  saveAuth({access_token: session.access_token, refresh_token: session.refresh_token, user: session.user || null});
  return session.user || await me();
}

async function me() { return request('/auth/me'); }
async function gamificationHome() { return request('/gamification/home'); }

async function startListening(channelId, clientSessionId) {
  return request('/economy/listening/start', {method: 'POST', body: JSON.stringify({channel_id: channelId, client_session_id: clientSessionId})});
}

async function heartbeatListening(sessionId, nonce) {
  return request('/economy/listening/heartbeat', {method: 'POST', body: JSON.stringify({session_id: sessionId, nonce, is_playing: true})});
}

async function logout() {
  // Without the refresh token the server cannot end the session, only this computer would forget it.
  const refreshToken = loadAuth()?.refresh_token;
  const body = JSON.stringify(refreshToken ? {refresh_token: refreshToken} : {});
  clearAuth();
  // Each service ignores a token the other one issued.
  const results = await Promise.allSettled([API_BASE, NATIVE_API_BASE].map(base => request('/auth/logout', {base, method: 'POST', body})));
  if (results.every(result => result.status === 'rejected')) throw results[0].reason;
}

async function startErpLogin(returnUri, pkce) {
  return request('/auth/erp-link/login/start', {method: 'POST', body: JSON.stringify({
    return_uri: returnUri,
    ...(pkce ? {code_challenge: pkce.codeChallenge, code_challenge_method: pkce.method} : {}),
  })});
}

function validateAuthorizationUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || '').trim());
  } catch {
    throw new Error('ERP login did not return a valid authorization URL.');
  }
  if (parsed.protocol !== 'https:') throw new Error('ERP authorize URL must use https.');
  if (parsed.hostname !== 'radiotedu.com') throw new Error('ERP authorize URL has an unexpected host.');
  if (parsed.pathname !== '/erp/oauth/authorize') throw new Error('ERP authorize URL has an unexpected path.');
  if (parsed.searchParams.get('response_type') !== 'code') {
    throw new Error('ERP authorize URL is missing response_type=code. Start login again so the TUI sends its PKCE code_challenge.');
  }
  if (!parsed.searchParams.get('client_id')) throw new Error('ERP authorize URL is missing client_id.');
  if (!parsed.searchParams.get('code_challenge')) {
    throw new Error('ERP authorize URL is missing code_challenge. Start login again so the TUI sends its PKCE code_challenge.');
  }
  return parsed.toString();
}

async function exchangeErpCode(code, codeVerifier) {
  const session = await request('/auth/erp-link/login/exchange', {method: 'POST', body: JSON.stringify({
    code,
    ...(codeVerifier ? {code_verifier: codeVerifier} : {}),
  })});
  if (!session?.access_token || !session?.refresh_token) throw new Error('ERP login response did not contain a valid session.');
  saveAuth({access_token: session.access_token, refresh_token: session.refresh_token, user: session.user || null});
  return session.user || await me();
}

async function startStudySession(location, clientSessionId, targetMinutes) {
  return request('/study/sessions/start', {method: 'POST', body: JSON.stringify({location, clientSessionId, sessionType: 'study', ...(targetMinutes ? {pomodoroTargetMinutes: targetMinutes} : {})})});
}

async function heartbeatStudySession(sessionId, nonce, studiedSecondsDelta) {
  return request(`/study/sessions/${encodeURIComponent(sessionId)}/heartbeat`, {method: 'POST', body: JSON.stringify({nonce, focused: true, foreground: true, position: {x: 0, y: 0}, interaction: 'seated', studiedSecondsDelta})});
}

async function finishStudySession(sessionId, nonce) {
  return request(`/study/sessions/${encodeURIComponent(sessionId)}/finish`, {method: 'POST', body: JSON.stringify({nonce})});
}

async function initDeviceAuth() {
  const session = await request('/auth/device/init', {method: 'POST'});
  if (!session?.device_token || !session?.user_code) {
    throw new Error('Cihaz yetkilendirme oturumu başlatılamadı.');
  }
  return {
    deviceToken: session.device_token,
    userCode: session.user_code,
    verificationUrl: validateVerificationUrl(session.verification_url || `https://radiotedu.com/device?code=${encodeURIComponent(session.user_code)}`),
    expiresIn: session.expires_in || 600,
    interval: session.interval || 2,
  };
}

async function pollDeviceAuth(deviceToken) {
  const session = await request('/auth/device/poll', {
    method: 'POST',
    body: JSON.stringify({device_token: deviceToken}),
  });
  if (session?.status === 'approved') {
    if (!session?.access_token || !session?.refresh_token) {
      throw new Error('Onaylanan oturum jetonları geçersiz.');
    }
    saveAuth({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      user: session.user || null,
    });
    const user = session.user || await me();
    return {status: 'approved', user};
  }
  return session;
}

module.exports = {API_BASE, validateApiBase, validateVerificationUrl, request, login, me, gamificationHome, startListening, heartbeatListening, logout, startErpLogin, validateAuthorizationUrl, exchangeErpCode, initDeviceAuth, pollDeviceAuth, startStudySession, heartbeatStudySession, finishStudySession};
