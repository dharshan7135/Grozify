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

async function blobToWav16k(audioBlob) {
  const arrayBuf = await audioBlob.arrayBuffer();
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf);
    const targetRate = 16000;
    const length = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, length, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const rawSamples = rendered.getChannelData(0);

    // Remove DC offset and peak-normalize quiet microphone recordings for higher STT accuracy
    let sum = 0;
    for (let i = 0; i < rawSamples.length; i++) sum += rawSamples[i];
    const mean = rawSamples.length > 0 ? sum / rawSamples.length : 0;
    let peak = 0;
    for (let i = 0; i < rawSamples.length; i++) {
      const v = Math.abs(rawSamples[i] - mean);
      if (v > peak) peak = v;
    }
    const gain = peak > 0.005 && peak < 0.85 ? Math.min(8.0, 0.88 / peak) : 1.0;

    const wavBuf = new ArrayBuffer(44 + rawSamples.length * 2);
    const view = new DataView(wavBuf);
    const writeStr = (offset, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + rawSamples.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, rawSamples.length * 2, true);
    let offset = 44;
    for (let i = 0; i < rawSamples.length; i++) {
      const s = Math.max(-1, Math.min(1, (rawSamples[i] - mean) * gain));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Blob([wavBuf], { type: 'audio/wav' });
  } finally {
    await ctx.close().catch(() => {});
  }
}

export const smsApi = {
  getStatus: () => requestWithFallback('get', '/sms/status'),
  chat: (message, history = [], config = {}) =>
    requestWithFallback('post', '/sms/chat', { message, history }, config),
  confirm: (previewId, idempotencyKey) =>
    requestWithFallback('post', '/sms/confirm', { previewId, idempotencyKey }),
  transcribe: async (audioBlob, languageHint) => {
    let uploadBlob = audioBlob;
    try {
      uploadBlob = await blobToWav16k(audioBlob);
    } catch {
      // Fallback to original blob if decodeAudioData fails
    }
    const audioBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(uploadBlob);
    });
    return requestWithFallback('post', '/sms/voice/stt', {
      audioBase64,
      mimeType: uploadBlob.type || 'audio/wav',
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
