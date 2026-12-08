export const production = 'https://mmkenterprises.in';

const pages = new Set([
  '/', '/catalogues', '/about', '/contact', '/orders', '/delivery', '/returns', '/privacy', '/terms',
]);
const staff = new Set(['/admin', '/admin/login', '/admin/activate']);
const product = /^\/products\/[a-z0-9][a-z0-9-]*$/;
const publicDocument = /^\/catalogues\/[a-z0-9-]+\.pdf$/;
const staffDocument = /^\/api\/admin\/catalogues\/[a-z0-9-]+\/download$/;

export function localPage(path: string): boolean {
  return pages.has(path) || staff.has(path) || product.test(path);
}

export function documentPath(path: string): boolean {
  return publicDocument.test(path) || staffDocument.test(path) || path === '/api/admin/export';
}

export function deepLink(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.port) return;
    if (url.origin !== production && !(url.protocol === 'mmkenterprises:' && url.hostname === 'app')) return;
    if (!localPage(url.pathname) && !publicDocument.test(url.pathname)) return;
    return url.pathname + url.search + url.hash;
  } catch {
    return;
  }
}
