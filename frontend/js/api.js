// api.js
// API communication module
const API_BASE = localStorage.getItem('BACKEND_URL') || (
    (window.location.port && window.location.port !== '5000') 
        ? 'http://localhost:5000/api' 
        : window.location.origin + '/api'
);

async function apiRequest(endpoint, method = 'GET', body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
    };

    // Attach auth token if available
    const token = getToken();
    if (token) {
        options.headers['Authorization'] = `Bearer ${token}`;
    }

    if (body) options.body = JSON.stringify(body);

    // Step 1: network fetch — catch connection-refused / CORS errors
    let response;
    try {
        response = await fetch(`${API_BASE}${endpoint}`, options);
    } catch (networkErr) {
        console.error('Network error on', endpoint, networkErr);
        throw new Error('Cannot reach the server. Is the Flask backend running?');
    }

    // Step 2: read body as text first so we never call .json() on an HTML page
    const rawText = await response.text();
    let data;
    try {
        data = JSON.parse(rawText);
    } catch (_) {
        // Server returned HTML (Flask error page / catch-all index.html)
        console.error(
            `Non-JSON response [HTTP ${response.status}] from ${method} ${endpoint}:`,
            rawText.substring(0, 400)
        );
        let customMsg = `Server returned a non-JSON response [HTTP ${response.status}]. Check the Flask console for Python errors.`;
        if (response.status === 404 && !window.location.origin.includes('localhost') && !window.location.origin.includes('127.0.0.1')) {
            customMsg = `API Endpoint not found (HTTP 404). Since you are hosted on Netlify, please click "Configure API Endpoint" at the bottom of the page to connect your backend API URL.`;
        }
        throw new Error(customMsg);
    }

    // Step 3: handle HTTP errors that came back as valid JSON
    if (!response.ok) {
        if (response.status === 401 && !endpoint.includes('/login')) {
            logout();
            return;
        }
        throw new Error(data.error || `Request failed [HTTP ${response.status}]`);
    }

    return data;
}
