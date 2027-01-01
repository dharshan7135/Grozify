import axios from 'axios';
import { mockApiAdapter } from './mockBackend.js';
import { IS_SUPABASE_ENABLED } from './supabaseClient.js';
import { supabaseApiAdapter } from './supabaseAdapter.js';

export const IS_BACKEND_DISCONNECTED = import.meta.env.VITE_ENABLE_BACKEND !== 'true';
export const BACKEND_MODE = import.meta.env.VITE_ENABLE_BACKEND === 'true'
  ? 'express'
  : IS_SUPABASE_ENABLED
  ? 'supabase'
  : 'standalone';

function resolveApiBaseUrl(raw) {
  const val = String(raw || '').trim().replace(/\/+$/, '');
  if (!val) return '/api';
  const withProto = /^https?:\/\//i.test(val) ? val : `https://${val}`;
  return /\/api$/i.test(withProto) ? withProto : `${withProto}/api`;
}

const baseURL = resolveApiBaseUrl(import.meta.env.VITE_API_URL);

const selectedAdapter =
  BACKEND_MODE === 'express'
    ? undefined
    : BACKEND_MODE === 'supabase'
    ? supabaseApiAdapter
    : mockApiAdapter;

export const api = axios.create({
  baseURL,
  timeout: 60000,
  headers: { 'Content-Type': 'application/json' },
  adapter: selectedAdapter,
});

export const NOTIFICATIONS_UPDATED_EVENT = 'smartmart:notifications-updated';

export function emitNotificationsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT));
  }
}

function isMutatingMethod(method) {
  return ['post', 'put', 'patch', 'delete'].includes(String(method || '').toLowerCase());
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('smartmart_staff_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    if (isMutatingMethod(response.config?.method)) {
      emitNotificationsUpdated();
    }
    return response;
  },
  async (error) => {
    const cfg = error.config;
    const status = error.response?.status;
    const isColdStartRetryable =
      cfg &&
      String(cfg.method || '').toLowerCase() === 'get' &&
      !cfg._retriedOnce &&
      (!status || status === 502 || status === 503 || status === 504);

    if (isColdStartRetryable) {
      cfg._retriedOnce = true;
      await new Promise((r) => setTimeout(r, 2500));
      return api.request(cfg);
    }

    if (status === 401 && !cfg?.url?.includes('/auth/login')) {
      localStorage.removeItem('smartmart_staff_token');
      localStorage.removeItem('smartmart_staff_user');
      const p = window.location.pathname;
      const isPublicStorefront = p === '/' || p.startsWith('/product/') || p.startsWith('/shop') || p === '/login';
      if (!isPublicStorefront) {
        window.location.href = '/?auth=staff';
      }
    }
    return Promise.reject(error);
  }
);

export const shopApi = axios.create({
  baseURL,
  timeout: 60000,
  headers: { 'Content-Type': 'application/json' },
  adapter: selectedAdapter,
});

shopApi.interceptors.request.use((config) => {
  const token = localStorage.getItem('smartmart_customer_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

shopApi.interceptors.response.use((response) => {
  if (isMutatingMethod(response.config?.method)) {
    emitNotificationsUpdated();
  }
  return response;
});

export function getErrorMessage(err, fallback = 'Something went wrong') {
  const status = err?.response?.status;
  const data = err?.response?.data;
  if (data?.errors && Array.isArray(data.errors) && data.errors.length > 0) {
    return data.errors.map((e) => `${e.field ? `${e.field}: ` : ''}${e.message}`).join(' | ');
  }
  if (data && typeof data === 'object' && data.message) {
    return data.message;
  }
  if (status === 500) {
    return 'Backend API server is unreachable or encountered a server error (HTTP 500). Please ensure PostgreSQL and "npm run dev:server" are running.';
  }
  return err?.message || fallback;
}
