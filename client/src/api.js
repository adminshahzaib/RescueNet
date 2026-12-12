// api.js: the ONLY place that talks to the backend over HTTP.
//
// How login works here (see Action.md section 3):
//  - The 15-minute ACCESS TOKEN is kept in a normal variable (memory only, never localStorage).
//  - The REFRESH TOKEN lives in an HttpOnly cookie that the browser sends by itself,
//    which is why every fetch uses credentials: 'include'.
//  - If a call returns 401 we refresh the token ONCE (single-flight) and retry the call.

let accessToken = null;          // current access token
let onSessionEnded = () => {};   // AuthContext sets this: "refresh failed, go to login"

export const setToken = (t) => { accessToken = t; };
export const getToken = () => accessToken;
export const setSessionEndedHandler = (fn) => { onSessionEnded = fn; };

// An error that carries the HTTP status and the backend's error details.
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Turns a 422 error into { fieldName: 'message' } so forms can show errors under inputs.
export function fieldErrors(err) {
  const out = {};
  if (err instanceof ApiError && err.status === 422 && Array.isArray(err.details)) {
    err.details.forEach((d) => { out[d.field] = d.message; });
  }
  return out;
}

// ---- single-flight refresh: if 5 calls fail at once they all share ONE refresh request ----
let refreshing = null;
export function refreshSession() {
  if (!refreshing) {
    refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) throw new ApiError(res.status, 'Session expired');
        const data = await res.json();
        accessToken = data.accessToken;
        return data; // { accessToken, user }
      })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

// The one request function. Everything else (get/post/patch) is a shortcut for it.
async function request(method, path, body, isRetry = false) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(path, {
    method,
    headers,
    credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  // Access token expired: refresh once, then repeat the same call.
  const isAuthCall = path.startsWith('/api/auth/');
  if (res.status === 401 && !isRetry && !isAuthCall) {
    try {
      await refreshSession();
    } catch {
      onSessionEnded();
      throw new ApiError(401, 'Session expired. Please sign in again.');
    }
    return request(method, path, body, true);
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data.error || {};
    throw new ApiError(res.status, e.message || 'Request failed', e.details);
  }
  return data;
}

export const get = (path) => request('GET', path);
export const post = (path, body = {}) => request('POST', path, body);
export const patch = (path, body) => request('PATCH', path, body);
