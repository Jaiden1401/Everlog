/**
 * API client with session cookies and CSRF token handling.
 */
let csrfToken = '';

export function setCsrfToken(token) {
    if (token) csrfToken = token;
}

export async function apiRequest(endpoint, { method = 'GET', params = null, body = null } = {}) {
    let url = `api/${endpoint}`;
    if (params) {
        const qs = new URLSearchParams();
        Object.entries(params).forEach(([k, v]) => {
            if (v !== null && v !== undefined && v !== '') {
                qs.append(k, String(v));
            }
        });
        const str = qs.toString();
        if (str) url += (url.includes('?') ? '&' : '?') + str;
    }

    const headers = { 'Accept': 'application/json' };
    const options = {
        method,
        credentials: 'same-origin',
        headers,
    };

    if (body !== null && method !== 'GET') {
        headers['Content-Type'] = 'application/json';
        if (csrfToken) {
            headers['X-CSRF-Token'] = csrfToken;
        }
        options.body = JSON.stringify(body);
    } else if (method !== 'GET' && csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(url, options);
    let data;
    try {
        data = await res.json();
    } catch {
        throw new Error(`Unexpected server response (${res.status}).`);
    }

    if (data && data.csrf_token) {
        csrfToken = data.csrf_token;
    }

    if (res.status === 401 && !endpoint.startsWith('auth.php')) {
        window.dispatchEvent(new CustomEvent('everlog:unauthorized'));
        throw new Error(data.message || 'Session expired. Please sign in again.');
    }

    if (!res.ok || data.success === false) {
        throw new Error(data.message || `Request failed (${res.status}).`);
    }

    return data;
}
