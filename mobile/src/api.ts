import { Capacitor, CapacitorHttp, registerPlugin, type HttpOptions, type HttpResponse } from '@capacitor/core';
import { documentPath, production } from './routes';

export const native = Capacitor.isNativePlatform();
const androidAdminTransport = registerPlugin<{ request(options: HttpOptions): Promise<HttpResponse> }>('StoreAdminTransport');
const iosTransport = registerPlugin<{ request(options: HttpOptions): Promise<HttpResponse> }>('StoreTransport');
const transport = Capacitor.getPlatform() === 'ios' ? iosTransport : CapacitorHttp;
export const localFetch = window.fetch.bind(window);
function json(value: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(value), { ...init, headers: { 'Content-Type': 'application/json' } });
}

const emptyPayments = { enabled: false, mode: 'disabled', liveReady: false };
const snapshotKey = 'mmk:public-catalogue:v1';
const checkoutRoutes = /^\/api\/(?:checkout\/|payments\/|orders(?:\/|$))/;

export let offlineCatalogue = false;

export function fileBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(blob);
  });
}

function decodeBase64(data: string) {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

export async function nativeRequest(path: string, init: RequestInit = {}, binary = false): Promise<Response> {
  const url = new URL(path, production);
  if (!path.startsWith('/') || url.origin !== production ||
      !(url.pathname.startsWith('/api/') || documentPath(url.pathname) ||
        /^\/media\/[a-zA-Z0-9._/-]+$/.test(url.pathname))) {
    throw new Error('Unsupported store address.');
  }
  const method = (init.method ?? 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT'].includes(method)) throw new Error('Unsupported store request.');
  if (!native) return localFetch(path, { ...init, redirect: 'manual' });

  init.signal?.throwIfAborted();
  const sourceHeaders = new Headers(init.headers);
  const headers: Record<string, string> = { Accept: binary ? '*/*' : 'application/json' };
  for (const name of ['Content-Type', 'X-MMK-CSRF']) {
    const value = sourceHeaders.get(name);
    if (value) headers[name] = value;
  }
  // Native requests have no browser Origin. Scope the first-party Origin to
  // this fixed HTTPS service. The server still verifies staff CSRF tokens.
  if (method !== 'GET') headers.Origin = production;
  const file = init.body instanceof Blob;
  // Pass JSON objects to the plugin so Android and iOS serialize them alike.
  const data = file ? await fileBase64(init.body as Blob) :
    typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
  init.signal?.throwIfAborted();
  const timeout = file || binary ? 60000 : url.pathname === '/api/config' ? 6500 : 18000;
  const androidAdmin = Capacitor.getPlatform() === 'android' && url.pathname.startsWith('/api/admin/');
  const result = await (androidAdmin ? androidAdminTransport : transport).request({
    url: url.href, method, headers, data,
    dataType: file ? 'file' : undefined,
    responseType: binary ? 'arraybuffer' : 'json',
    disableRedirects: true,
    connectTimeout: timeout,
    readTimeout: timeout,
  });
  init.signal?.throwIfAborted();
  const responseHeaders = new Headers();
  for (const [key, value] of Object.entries(result.headers)) {
    if (['content-type', 'location'].includes(key.toLowerCase())) responseHeaders.set(key, value);
  }
  const body = binary && result.status >= 200 && result.status < 300 && typeof result.data === 'string'
    ? decodeBase64(result.data)
    : androidAdmin && typeof result.data === 'string'
      ? result.data
      : JSON.stringify(result.data ?? {});
  return new Response([204, 205, 304].includes(result.status) ? null : body, {
    status: result.status,
    headers: responseHeaders,
  });
}

function validConfig(config: unknown): config is { products: unknown[]; business: object; catalogues: unknown[]; payments?: object } {
  if (!config || typeof config !== 'object') return false;
  const value = config as Record<string, unknown>;
  return Array.isArray(value.products) && value.business !== null &&
    typeof value.business === 'object' && Array.isArray(value.catalogues);
}

async function configResponse(init: RequestInit) {
  try {
    const response = await nativeRequest('/api/config', init);
    if (!response.ok) throw new Error('Catalogue unavailable.');
    const config: unknown = await response.json();
    if (!validConfig(config)) throw new Error('Invalid catalogue.');
    try { localStorage.setItem(snapshotKey, JSON.stringify(config)); } catch { /* Bundled fallback remains available. */ }
    offlineCatalogue = false;
    return json({ ...config, payments: emptyPayments });
  } catch {
    init.signal?.throwIfAborted();
    let cached: unknown;
    try { cached = JSON.parse(localStorage.getItem(snapshotKey) || 'null'); } catch { /* Use bundled fallback. */ }
    if (!validConfig(cached)) cached = await localFetch('/offline-catalogue.json').then((response) => response.json());
    if (!validConfig(cached)) throw new Error('Catalogue unavailable.');
    offlineCatalogue = true;
    document.body.dataset.offlineCatalogue = 'true';
    const products = cached.products.map((product) => ({
      ...(product as Record<string, unknown>), stockConfirmed: false, approvedForSale: false,
    }));
    return json({ ...cached, products, payments: emptyPayments });
  }
}

// Retry a transient failure only for read-only management requests.
export async function staffRead(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    const response = await nativeRequest(path, init);
    if (![502, 503, 504].includes(response.status)) return response;
  } catch (error) {
    if (init.signal?.aborted) throw error;
  }
  return nativeRequest(path, init);
}

let staffPreflight: Response | undefined;
export function acceptStaffSession(response: Response) {
  staffPreflight = response;
}

export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (method === 'GET' && path === '/api/config' && !location.pathname.startsWith('/admin')) {
    return configResponse(init);
  }
  if (method === 'GET' && path === '/api/admin/auth/me' && staffPreflight) {
    const response = staffPreflight;
    staffPreflight = undefined;
    return Promise.resolve(response);
  }
  if (method === 'GET' && path.startsWith('/api/admin/')) return staffRead(path, init);
  if (method !== 'GET' && checkoutRoutes.test(path)) {
    return Promise.resolve(json({ error: 'Use the bag to request a quote.' }, { status: 403 }));
  }
  return nativeRequest(path, init);
}
