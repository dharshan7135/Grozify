import axios from 'axios';

const primaryBaseURL = import.meta.env.VITE_API_URL || '/api';
const directBackendURL = import.meta.env.VITE_BACKEND_URL
  ? `${import.meta.env.VITE_BACKEND_URL.replace(/\/$/, '')}/api`
  : 'http://localhost:5000/api';

function createClient(baseURL) {
  const client = axios.create({
    baseURL,
    headers: { 'Content-Type': 'application/json' },
    timeout: 45000,
  });
  client.interceptors.request.use((config) => {
    const token = localStorage.getItem('smartmart_staff_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });
  return client;
}

const primaryHttp = createClient(primaryBaseURL);
const fallbackHttp = createClient(directBackendURL);

async function requestWithFallback(method, url, data, config = {}) {
  try {
    return await primaryHttp.request({ method, url, data, ...config });
  } catch (err) {
    const status = err?.response?.status;
    if ((status === 404 || !err?.response) && primaryBaseURL !== directBackendURL) {
      return await fallbackHttp.request({ method, url, data, ...config });
    }
    throw err;
  }
}

export const smsApi = {
  getStatus: () => requestWithFallback('get', '/sms/status'),
  chat: (message, history = [], config = {}) =>
    requestWithFallback('post', '/sms/chat', { message, history }, config),
  confirm: (previewId, idempotencyKey) =>
    requestWithFallback('post', '/sms/confirm', { previewId, idempotencyKey }),
  transcribe: async (audioBlob, languageHint) => {
    const audioBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(audioBlob);
    });
    return requestWithFallback('post', '/sms/voice/stt', {
      audioBase64,
      mimeType: audioBlob.type || 'audio/webm',
      languageHint,
    });
  },
  synthesize: (text, language = 'en') =>
    requestWithFallback(
      'post',
      '/sms/voice/tts',
      { text, language },
      { responseType: 'blob' }
    ),
  createOrGetPickingSession: (params) =>
    requestWithFallback('post', '/picking/sessions', params),
  getPickingSession: (sessionId) =>
    requestWithFallback('get', `/picking/sessions/${sessionId}`),
  updatePickingItem: (sessionId, productId, payload) =>
    requestWithFallback('patch', `/picking/sessions/${sessionId}/items/${productId}`, payload),
  navigatePickingSession: (sessionId, moveIndex) =>
    requestWithFallback('patch', `/picking/sessions/${sessionId}/navigate`, { moveIndex }),
};

export function formatSmsError(err) {
  const status = err?.response?.status;
  const data = err?.response?.data;
  if (data && typeof data === 'object' && data.message) {
    return data.message;
  }
  if (status === 500 || !err?.response) {
    return "Local backend (port 5000) is not reachable. Stop your old terminal (Ctrl+C) and run 'npm run dev' from the project root.";
  }
  return err?.message || 'SMS request failed';
}
