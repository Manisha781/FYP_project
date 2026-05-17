const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000';
const DEFAULT_REQUEST_TIMEOUT_MS = 12000;

export function getAuthToken() {
  return localStorage.getItem('authToken') || '';
}

export function buildAuthHeaders(extraHeaders = {}) {
  const token = getAuthToken();
  return {
    ...extraHeaders,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function readErrorMessage(response) {
  try {
    const data = await response.json();
    return data.detail || data.message || 'Request failed';
  } catch {
    return 'Request failed';
  }
}

export async function apiFetchJson(path, options = {}) {
  const controller = new AbortController();
  const timeoutMs = Number(options.timeoutMs || DEFAULT_REQUEST_TIMEOUT_MS);
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    signal: options.signal || controller.signal,
    headers: buildAuthHeaders({
      ...(options.headers || {}),
    }),
  }).finally(() => {
    window.clearTimeout(timeoutId);
  });

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) {
      localStorage.removeItem('authToken');
      window.location.assign('/login');
      throw new Error('Unauthorized');
    }
    const error = new Error(await readErrorMessage(response));
    error.status = response.status;
    throw error;
  }

  return response.json();
}
