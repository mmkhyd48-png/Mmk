import { Capacitor, CapacitorHttp, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { Browser } from '@capacitor/browser';
import { Clipboard } from '@capacitor/clipboard';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Network } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import { PushNotifications } from '@capacitor/push-notifications';
import { acceptStaffSession, apiFetch, localFetch, native, offlineCatalogue, staffRead } from './api';
import { pruneSharedFiles, shareBlob, showDocument } from './documents';
import { deepLink, documentPath, localPage, production } from './routes';
import { createProjectLists } from './project-lists';
import { createComparison, attachCatalogueTools } from './catalogue-tools';
import { installCatalogueImages } from './images';

const theme = matchMedia('(prefers-color-scheme: dark)');
const appearanceKey = 'mmk:appearance';
type Appearance = 'system' | 'light' | 'dark';
let appearance: Appearance = 'system';
try {
  const saved = localStorage.getItem(appearanceKey);
  if (saved === 'light' || saved === 'dark') appearance = saved;
} catch { /* Follow system when storage is unavailable. */ }
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let refreshAvailable = false;
let pendingDocument: URL | undefined;
const projectLists = createProjectLists();
const comparison = createComparison();

function tap() {
  if (native) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}

function whenVisible(element: Element): Promise<void> {
  return new Promise((resolve) => {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      resolve();
    }, { rootMargin: '120px' });
    observer.observe(element);
    addEventListener('pagehide', () => observer.disconnect(), { once: true });
  });
}

Object.assign(window, {
  MMKMobile: {
    fetch: apiFetch, whenVisible, shareBlob, comparison, projectLists,
    updateBagCount(count: number) {
      const bag = document.querySelector('[data-mobile-bag]');
      if (bag) {
        bag.setAttribute('aria-label', count ? 'Bag, ' + count + ' items' : 'Bag');
        const badge = bag.querySelector<HTMLElement>('.mobile-bag-count')!;
        badge.hidden = count === 0;
        badge.textContent = String(count);
      }
    },
    get offlineCatalogue() { return offlineCatalogue; },
    copy: (text: string) => native ? Clipboard.write({ string: text }) : navigator.clipboard.writeText(text),
  },
});

function announce(message: string) {
  const status = document.getElementById('mobileAnnouncement');
  if (!status) return;
  status.textContent = message;
  setTimeout(() => { if (status.textContent === message) status.textContent = ''; }, 3800);
}

async function openExternal(url: URL) {
  if (!['https:', 'mailto:', 'tel:'].includes(url.protocol) || url.username || url.password) return;
  try {
    if (!native) {
      if (url.protocol === 'https:') browserOpen(url.href, '_blank', 'noopener,noreferrer');
      else location.assign(url.href);
      return;
    }
    if (url.protocol !== 'https:' || url.hostname === 'wa.me') {
      const { completed } = await AppLauncher.openUrl({ url: url.href });
      if (completed) return;
      if (url.protocol !== 'https:') throw new Error();
    }
    await Browser.open({ url: url.href, presentationStyle: 'popover' });
  } catch {
    announce('No app could open this link.');
  }
}

const browserOpen = window.open.bind(window);
window.open = (value) => {
  if (value) void openExternal(new URL(value, location.href));
  return null;
};

function goBack() {
  const dialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')];
  if (dialogs.length) { dialogs.at(-1)?.close(); return; }
  const overlay = document.querySelector('#cartOverlay:not([hidden])');
  if (overlay) { document.getElementById('closeCart')?.click(); return; }
  const openMenu = document.querySelector('button[aria-expanded="true"]#menuToggle, button[aria-expanded="true"]#sidebarToggle');
  if (openMenu instanceof HTMLElement) { openMenu.click(); return; }
  if (history.length > 1) history.back();
  else if (location.pathname !== '/') location.replace('/');
  else if (Capacitor.getPlatform() === 'android') void App.minimizeApp();
}

function onDeepLink(raw: string, first = false) {
  const target = deepLink(raw);
  if (!target) return;
  const url = new URL(target, location.href);
  if (documentPath(url.pathname)) {
    if (first) pendingDocument = url;
    else void showDocument(url);
    return;
  }
  if (first) history.replaceState(null, '', target);
  else location.assign(target);
}

const tabs = [
  { name: 'Showroom', href: '/', icon: '<path d="M3 10 12 3l9 7v10H3zM9 20v-6h6v6"/>' },
  { name: 'Catalogue', href: '/#collection', icon: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>' },
  { name: 'Studio', href: '/#studio', icon: '<rect x="3" y="5" width="18" height="14" rx="3"/><rect x="8" y="8" width="8" height="8" rx="1"/>' },
  { name: 'Bag', href: '/?action=bag', icon: '<path d="M4 8h16l1 13H3zM8 10V7a4 4 0 0 1 8 0v3"/>' },
  { name: 'More', href: '/contact', icon: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>' },
];

function addNavigation(kind: string) {
  const top = document.createElement('div');
  top.className = 'mobile-top';
  const title = kind === 'manager' ? 'Store Manager' : kind === 'login' || kind === 'activate' ? 'Owner & staff access' : 'MMK Enterprises';
  top.innerHTML = '<button class="mobile-back" aria-label="Go back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>' +
    '<img src="/favicon.svg" alt="" width="32" height="32"><strong>' + title + '</strong>';
  top.querySelector('button')!.addEventListener('click', goBack);
  top.querySelector('button')!.hidden = location.pathname === '/' && !location.hash;
  document.body.prepend(top);
  const status = document.createElement('div');
  status.className = 'mobile-connectivity';
  status.setAttribute('role', 'status');
  status.innerHTML = '<span></span><button type="button">Refresh</button>';
  status.querySelector('button')!.addEventListener('click', () => location.reload());
  top.after(status);
  const announcement = document.createElement('div');
  announcement.id = 'mobileAnnouncement';
  announcement.setAttribute('role', 'status');
  document.body.append(announcement);
  if (kind === 'manager' || kind === 'login' || kind === 'activate') return;

  const navigation = document.createElement('nav');
  navigation.className = 'mobile-tabs';
  navigation.setAttribute('aria-label', 'App navigation');
  for (const tab of tabs) {
    const link = document.createElement('a');
    link.href = tab.href;
    if (tab.name === 'Bag') link.dataset.mobileBag = '';
    if (tab.name === 'More') link.dataset.mobileMore = '';
    link.innerHTML = '<span class="mobile-tab-icon"><svg viewBox="0 0 24 24" aria-hidden="true">' +
      tab.icon + '</svg></span><span class="mobile-tab-label">' + tab.name + '</span>';
    if (tab.name === 'Bag') {
      const badge = document.createElement('span');
      badge.className = 'mobile-bag-count';
      badge.hidden = true;
      badge.setAttribute('aria-hidden', 'true');
      link.append(badge);
    }
    navigation.append(link);
  }
  document.body.append(navigation);
  const compare = document.createElement('button');
  compare.type = 'button';
  compare.dataset.openComparison = '';
  compare.className = 'comparison-fab';
  compare.hidden = true;
  document.body.append(compare);
  const more = document.createElement('dialog');
  more.className = 'mobile-more';
  more.setAttribute('aria-labelledby', 'moreTitle');
  more.innerHTML = '<header class="mobile-more-header"><h2 id="moreTitle">More</h2>' +
    '<button data-dismiss aria-label="Close menu">×</button></header>' +
    '<section class="mobile-menu-group" aria-label="Shopping">' +
    '<button data-mobile-quote>Quick Quote Builder</button><a href="/catalogues">Supplier catalogues</a>' +
    '<a href="/#categories">Product categories</a><button type="button" data-open-comparison>Compare products</button><button type="button" data-project-lists>Project lists</button><a href="/orders">Order history</a></section>' +
    '<section class="mobile-menu-group" aria-label="Support">' +
    '<a href="/contact">Contact &amp; support</a><a href="/about">About MMK</a>' +
    '<button data-mobile-share>Share MMK Enterprises</button></section>' +
    '<fieldset class="mobile-appearance"><legend>Appearance</legend>' +
    '<label><input type="radio" name="appearance" value="system">System</label>' +
    '<label><input type="radio" name="appearance" value="light">Light</label>' +
    '<label><input type="radio" name="appearance" value="dark">Dark</label></fieldset>' +
    '<section class="mobile-menu-group" aria-label="Store management and app updates">' +
    '<a href="/admin#products" class="mobile-owner-link">Owner &amp; staff sign-in</a></section>';
  for (const input of more.querySelectorAll<HTMLInputElement>('input[name="appearance"]')) {
    input.checked = input.value === appearance;
    input.addEventListener('change', () => {
      appearance = input.value as Appearance;
      try { localStorage.setItem(appearanceKey, appearance); } catch { /* Apply for this session. */ }
      applyTheme();
    });
  }
  more.querySelector('[data-dismiss]')!.addEventListener('click', () => more.close());
  if (Capacitor.getPlatform() === 'android') addAndroidUpdates(more.lastElementChild!);
  document.body.append(more);
}

const androidUpdateFeed = 'https://raw.githubusercontent.com/mmkhyd48-png/Mmk/mobile-downloads/android-update.json';
const androidDownload = 'https://github.com/mmkhyd48-png/Mmk/raw/refs/heads/mobile-downloads/MMK-Enterprises-debug.apk';

function addAndroidUpdates(menu: Element) {
  const check = document.createElement('button');
  check.type = 'button';
  check.textContent = 'Check for updates';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.className = 'mobile-update-status';
  status.hidden = true;
  const download = document.createElement('a');
  download.href = androidDownload;
  download.textContent = 'Download Android update';
  download.hidden = true;
  menu.append(check, status, download);

  check.addEventListener('click', async () => {
    check.disabled = true;
    download.hidden = true;
    status.hidden = false;
    status.textContent = 'Checking for updates…';
    try {
      const installed = Number((await App.getInfo()).build);
      const response = await CapacitorHttp.get({
        url: androidUpdateFeed,
        responseType: 'json',
        headers: { 'Cache-Control': 'no-cache' },
        connectTimeout: 10000,
        readTimeout: 10000,
        disableRedirects: true,
      });
      const latest = response.data?.versionCode;
      if (response.status !== 200 || !Number.isSafeInteger(latest) || latest < 1 ||
          !Number.isSafeInteger(installed) || installed < 1) {
        throw new Error('Invalid Android update information');
      }
      download.hidden = latest <= installed;
      status.textContent = download.hidden
        ? 'MMK Enterprises is up to date.'
        : 'An update is available. Open the downloaded APK to confirm installation.';
    } catch {
      status.textContent = 'Could not check for updates. Check your connection and try again.';
    } finally {
      check.disabled = false;
    }
  });
}

function updateTabs() {
  const current = location.pathname === '/' ?
    location.hash === '#studio' ? 'Studio' : location.hash === '#collection' ? 'Catalogue' : 'Showroom'
    : location.pathname.startsWith('/products/') || location.pathname === '/catalogues' ? 'Catalogue' : 'More';
  for (const link of document.querySelectorAll('.mobile-tabs a')) {
    if (link.querySelector('.mobile-tab-label')?.textContent === current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const back = document.querySelector<HTMLButtonElement>('.mobile-back');
  if (back) back.hidden = current === 'Showroom' && !location.hash;
}

function installInteractions() {
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest<HTMLElement>('a[href], button[data-mobile-quote], button[data-mobile-share], button[data-compare], button[data-open-comparison], button[data-project-lists]');
    if (!target) return;
    if (target.hasAttribute('data-store-web-login')) {
      event.preventDefault();
      void openExternal(new URL((target as HTMLAnchorElement).href));
      return;
    }
    if (target.hasAttribute('data-project-lists')) {
      document.querySelector<HTMLDialogElement>('.mobile-more[open]')?.close();
      projectLists.show();
      return;
    }
    if (target.hasAttribute('data-open-comparison')) {
      document.querySelector<HTMLDialogElement>('.mobile-more[open]')?.close();
      comparison.show();
      return;
    }
    if (target.hasAttribute('data-compare')) {
      comparison.toggle(Number(target.dataset.compare), announce);
      return;
    }
    if (target.hasAttribute('data-mobile-more')) {
      event.preventDefault();
      document.querySelector<HTMLDialogElement>('.mobile-more')?.showModal();
      tap();
      return;
    }
    if (target.hasAttribute('data-mobile-bag') || target.hasAttribute('data-mobile-quote')) {
      const isBag = target.hasAttribute('data-mobile-bag');
      document.querySelector<HTMLDialogElement>('.mobile-more[open]')?.close();
      const trigger = document.getElementById(isBag ? 'openCart' : 'openQuickQuote');
      if (trigger) { event.preventDefault(); trigger.click(); tap(); }
      else if (!isBag) location.assign('/?action=quote');
      return;
    }
    if (target.hasAttribute('data-mobile-share')) {
      const url = production + location.pathname + location.search;
      if (native) void import('@capacitor/share').then(({ Share }) => Share.share({ title: 'MMK Enterprises', url })).catch(() => {});
      else if (navigator.share) void navigator.share({ title: 'MMK Enterprises', url }).catch(() => {});
      else void navigator.clipboard.writeText(url).then(() => announce('Link copied.')).catch(() => announce('Could not copy the link.'));
      return;
    }
    if (!(target instanceof HTMLAnchorElement) || event.defaultPrevented) return;
    const url = new URL(target.href, location.href);
    const local = url.protocol === location.protocol && url.host === location.host;
    if ((local || url.origin === production) && documentPath(url.pathname)) {
      event.preventDefault(); tap(); void showDocument(url); return;
    }
    if (target.download && url.protocol === 'blob:') {
      if (!native) return;
      event.preventDefault();
      void localFetch(url.href).then((response) => response.blob()).then((blob) => shareBlob(blob, target.download))
        .catch(() => announce('Could not share the file.'));
      return;
    }
    if ((local || url.origin === production) && localPage(url.pathname)) {
      if (target.closest('.mobile-tabs')) tap();
      if (!local || target.target === '_blank') {
        event.preventDefault();
        location.assign(url.pathname + url.search + url.hash);
      }
      return;
    }
    event.preventDefault();
    if (local) void openExternal(new URL(url.pathname + url.search + url.hash, production));
    else void openExternal(url);
  });
  addEventListener('hashchange', updateTabs);
  let start: { x: number; y: number } | undefined;
  document.addEventListener('touchstart', (event) => {
    const point = event.touches[0];
    if (!refreshAvailable || scrollY > 2 || event.touches.length !== 1 ||
        (event.target as Element).closest('button,input,textarea,select,a,canvas,dialog,.config-view,.cart-drawer')) return;
    start = { x: point.clientX, y: point.clientY };
  }, { passive: true });
  document.addEventListener('touchcancel', () => { start = undefined; });
  document.addEventListener('touchend', (event) => {
    const gesture = start;
    start = undefined;
    const point = event.changedTouches[0];
    if (!gesture || scrollY > 2 || point.clientY - gesture.y < 100 || Math.abs(point.clientX - gesture.x) > 70) return;
    tap();
    location.reload();
  }, { passive: true });
}

function updateConnectivity(connected: boolean) {
  document.body.dataset.offline = String(!connected);
  const label = document.querySelector('.mobile-connectivity span');
  if (label) label.textContent = !connected || offlineCatalogue ? 'Offline catalogue · stock and prices may change' : '';
}

function applyTheme() {
  const dark = appearance === 'dark' || (appearance === 'system' && theme.matches);
  document.documentElement.dataset.appearance = dark ? 'dark' : 'light';
  if (native) void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
}

async function mount() {
  const path = location.pathname;
  if (!localPage(path)) { location.replace('/'); return; }
  let kind = path === '/' ? 'home' : 'page';
  let showProductAssistant = false;
  if (path === '/admin') {
    const loginPath = '/admin/login' + (location.hash === '#products' ? '#products' : '');
    const response = await staffRead('/api/admin/auth/me').catch(() => undefined);
    if (response?.status === 401 || response?.status === 403) { location.replace(loginPath); return; }
    const session = response?.ok ? await response.clone().json().catch(() => null) : null;
    if (!response || !session?.user?.role || !session.capabilities) {
      const hash = location.hash === '#products' ? '#products' : '';
      location.replace('/admin/login?connection=1' + hash);
      return;
    }
    showProductAssistant = Capacitor.getPlatform() === 'android' && session.user.role === 'owner';
    acceptStaffSession(response);
    kind = 'manager';
  } else if (path === '/admin/login') kind = 'login';
  else if (path === '/admin/activate') kind = 'activate';

  const response = await localFetch('/shells/' + kind + '.html');
  if (!response.ok) throw new Error('Could not open this page.');
  const template = new DOMParser().parseFromString(await response.text(), 'text/html');
  document.title = template.title;
  for (const { name, value } of template.body.attributes) document.body.setAttribute(name, value);
  const styles = Array.from(template.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map((style) =>
    new Promise<void>((resolve, reject) => {
      style.onload = () => resolve();
      style.onerror = () => reject(new Error('Could not load the app styles.'));
      document.head.insertBefore(style, document.getElementById('mobileStyles'));
    }),
  );
  const scripts = Array.from(template.querySelectorAll<HTMLScriptElement>('script[src]'));
  scripts.forEach((script) => script.remove());
  await Promise.all(styles);
  document.body.replaceChildren(...template.body.childNodes);
  document.body.dataset.mobilePage = kind;
  addNavigation(kind);
  updateTabs();
  updateConnectivity(navigator.onLine);
  installInteractions();
  installCatalogueImages(kind === 'home' || kind === 'page');
  refreshAvailable = kind === 'home' || kind === 'page';

  const action = new URLSearchParams(location.search).get('action');
  document.addEventListener('mmk:ready', () => {
    updateConnectivity(navigator.onLine);
    if (action === 'quote') document.getElementById('openQuickQuote')?.click();
  }, { once: true });
  if (showProductAssistant) {
    const { attachProductAssistant } = await import('./product-ai');
    attachProductAssistant();
    attachCatalogueTools();
  }
  for (const script of scripts) {
    await new Promise<void>((resolve, reject) => {
      const element = document.createElement('script');
      element.src = script.getAttribute('src')!;
      element.onload = () => resolve();
      element.onerror = () => reject(new Error('Could not load this page.'));
      document.body.append(element);
    });
  }
  if (showProductAssistant) {
    const { attachProductPhotoSearch } = await import('./product-photo');
    attachProductPhotoSearch();
  }
  if (action === 'bag') document.getElementById('openCart')?.click();
  if (pendingDocument) void showDocument(pendingDocument);
}

async function start() {
  applyTheme();
  try {
    if (native) {
      void App.addListener('appUrlOpen', ({ url }) => onDeepLink(url));
      void PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
        if (typeof notification.data?.url !== 'string') return;
        const target = deepLink(notification.data.url);
        if (target && !target.startsWith('/admin') && !target.startsWith('/orders')) onDeepLink(notification.data.url);
      }).catch(() => {});
      if (Capacitor.getPlatform() === 'android') void App.addListener('backButton', goBack);
      const launch = await App.getLaunchUrl().catch(() => undefined);
      if (launch?.url) onDeepLink(launch.url, true);
    }
    theme.addEventListener('change', applyTheme);
    motion.addEventListener('change', () => {
      if (motion.matches) document.body.classList.add('reduce-motion');
    });
    await mount();
    if (native) {
      void Network.getStatus().then(({ connected }) => updateConnectivity(connected)).catch(() => {});
      void Network.addListener('networkStatusChange', ({ connected }) => updateConnectivity(connected));
      void App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) return;
        applyTheme();
        void Network.getStatus().then(({ connected }) => updateConnectivity(connected)).catch(() => {});
      });
      void pruneSharedFiles();
    }
    addEventListener('online', () => updateConnectivity(true));
    addEventListener('offline', () => updateConnectivity(false));
  } catch (error) {
    const main = document.createElement('main');
    main.className = 'app-boot';
    const details = document.createElement('p');
    details.textContent = error instanceof Error ? error.message : 'Could not connect to MMK Enterprises.';
    const retry = document.createElement('button');
    retry.textContent = 'Try again';
    retry.onclick = () => location.reload();
    const home = document.createElement('a');
    home.textContent = 'Return to showroom';
    home.href = '/';
    main.append(details, retry, home);
    document.body.replaceChildren(main);
  } finally {
    if (native) void SplashScreen.hide().catch(() => {});
  }
}

void start();
