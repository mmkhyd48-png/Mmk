import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { preview } from '../scripts/preview.mjs';

const repo = new URL('../../', import.meta.url);
const dist = new URL('../dist/', import.meta.url);
const read = (name) => readFile(new URL(name, dist), 'utf8');
const username = 'mobile-ci-owner';
const password = 'MMK test-only rivers and cottages 642!';
const bootstrap = 'local-mobile-tests-do-not-deploy-this-example';

async function startBackend() {
  const sqlite = new DatabaseSync(':memory:');
  const migrations = JSON.parse(await readFile(new URL('drizzle/meta/_journal.json', repo)));
  for (const { tag } of migrations.entries) sqlite.exec(await readFile(new URL('drizzle/' + tag + '.sql', repo), 'utf8'));
  class Statement {
    constructor(sql, args = []) { this.sql = sql; this.args = args; }
    bind(...args) { return new Statement(this.sql, args); }
    async first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; }
    async all() { return { results: sqlite.prepare(this.sql).all(...this.args) }; }
    async run() {
      const { changes } = sqlite.prepare(this.sql).run(...this.args);
      return { success: true, meta: { changes } };
    }
  }
  globalThis.__mmkMobileTestEnv = {
    STORE_OWNER_BOOTSTRAP_SECRET: bootstrap,
    STORE_LIVE_ENABLED: 'false',
    BUCKET: { async put() {} },
    DB: {
      prepare: (sql) => new Statement(sql),
      async batch(statements) {
        sqlite.exec('BEGIN');
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.run());
          sqlite.exec('COMMIT');
          return results;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      },
    },
  };
  const backend = await build({
    entryPoints: [new URL('lib/store-api.ts', repo).pathname],
    bundle: true, write: false, platform: 'node', format: 'esm',
    plugins: [{
      name: 'test-runtime',
      setup(builder) {
        builder.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'workers', namespace: 'mmk-test' }));
        builder.onLoad({ filter: /.*/, namespace: 'mmk-test' }, () => ({
          contents: 'export const env = new Proxy({}, { get: (_, key) => globalThis.__mmkMobileTestEnv[key] });',
        }));
      },
    }],
  });
  const { handle } = await import('data:text/javascript;base64,' + Buffer.from(backend.outputFiles[0].contents).toString('base64'));
  const server = await preview((request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/catalogues/gmagic-oct-2026.pdf') {
      return readFile(new URL('public' + pathname, repo)).then((bytes) =>
        new Response(bytes, { headers: { 'Content-Type': 'application/pdf' } }));
    }
    return handle(request);
  }, 0);
  const origin = 'http://localhost:' + server.address().port;
  const owner = await fetch(origin + '/api/admin/auth/bootstrap-owner', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, name: 'MMK Test Owner', secret: bootstrap }),
  });
  assert.equal(owner.status, 200, await owner.text());
  return { origin, close: () => { server.close(); sqlite.close(); delete globalThis.__mmkMobileTestEnv; } };
}

test('mobile bundle packs published source items, catalogue assets and protected shells', async () => {
  const source = JSON.parse(await readFile(new URL('catalogue.json', repo)));
  const snapshot = JSON.parse(await read('offline-catalogue.json'));
  assert.deepEqual(snapshot.products, source.filter((product) => !product.draft && !product.archived));
  assert.equal(snapshot.payments.enabled, false);
  assert.equal(snapshot.catalogues.length, 8);
  for (const { image } of snapshot.products) assert.ok((await readFile(new URL('.' + image, dist))).byteLength > 0);
  assert.doesNotMatch(await read('index.html'), /<iframe|https?:\/\/mmkenterprises\.in[^;]*<script/i);
  assert.match(await read('manager.js'), /X-MMK-CSRF/);
  assert.match(await read('quote-pdf.js'), /MMKMobile\.shareBlob/);
  assert.deepEqual((await readdir(new URL('shells/', dist))).sort(), ['activate.html', 'home.html', 'login.html', 'manager.html', 'page.html']);
});

test('bundled storefront and staff workflows use the existing server', { timeout: 60000 }, async (t) => {
  const backend = await startBackend();
  t.after(backend.close);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox'],
  });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(backend.origin + '/?no3d=1');
  await page.locator('.product-card').first().waitFor();
  assert.equal(await page.locator('.product-card').count(), 24);
  await page.locator('.product-card [data-compare]').nth(0).click();
  await page.locator('.product-card [data-compare]').nth(1).click();
  await page.locator('.comparison-fab').click();
  assert.equal(await page.locator('.comparison-grid article').count(), 2);
  await page.getByRole('button', { name: 'Close comparison' }).click();
  await page.getByRole('navigation', { name: 'App navigation' }).getByText('Catalogue').click();
  await page.locator('#search').fill('GM 8059');
  await page.locator('.product-card').first().waitFor();
  assert.match(await page.locator('.product-card').first().innerText(), /8059/);
  const detail = page.locator('.product-card a[href^="/products/"]').first();
  await detail.click();
  await page.locator('#main h1').waitFor();
  assert.equal(await page.locator('#heroFan').count(), 0);
  assert.match(await page.locator('#main').innerText(), /on request/i);

  await page.locator('#saveProject').click();
  await page.getByLabel('New project name').fill('Kitchen');
  await page.getByRole('button', { name: 'Create list' }).click();
  await page.getByRole('button', { name: /^Save .* to this list$/ }).click();
  const projectQuantity = page.locator('.project-dialog').getByLabel('Quantity');
  await projectQuantity.fill('4');
  await projectQuantity.press('Tab');
  await page.reload();
  await page.locator('#saveProject').waitFor();
  await page.getByRole('navigation', { name: 'App navigation' }).getByText('More').click();
  await page.getByRole('button', { name: 'Project lists', exact: true }).click();
  assert.equal(await projectQuantity.inputValue(), '4');
  await page.getByRole('button', { name: 'Open in Quick Quote Builder' }).click();
  assert.match(await page.locator('#preparedEnquiry').inputValue(), /× 4 — Price on request[\s\S]*Note: Kitchen/);
  await page.locator('#infoDialog [data-close-dialog]').click();

  await page.goto(backend.origin + '/?no3d=1#studio');
  await page.locator('#builderLight').waitFor();
  await page.waitForFunction(() => !document.querySelector('#builderAdd').disabled);
  await page.locator('#builderAdd').click();
  await page.waitForFunction(() => Number(document.querySelector('#cartCount').textContent) === 2);
  await page.getByRole('navigation', { name: 'App navigation' }).getByText('Bag').click();
  assert.ok(await page.locator('#cartOverlay').isVisible());
  assert.doesNotMatch(await page.locator('#cartContents').innerText(), /pay now|proceed to checkout/i);
  await page.locator('#closeCart').click();
  await page.getByRole('navigation', { name: 'App navigation' }).getByText('More').click();
  await page.getByRole('button', { name: 'Quick Quote Builder', exact: true }).click();
  assert.ok(await page.locator('#infoDialog').isVisible());

  await page.goto(backend.origin + '/catalogues');
  await page.locator('#main a[href^="/catalogues/gmagic"]').first().click();
  await page.getByText('Ready to view or share.').waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('navigation', { name: 'App navigation' }).getByText('More').click();
  await page.getByText('Dark', { exact: true }).click();
  assert.equal(await page.locator('html').getAttribute('data-appearance'), 'dark');
  await page.getByText('Light', { exact: true }).click();
  assert.equal(await page.locator('html').getAttribute('data-appearance'), 'light');
  await page.getByText('System', { exact: true }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.appearance === 'dark');
  let sessionChecks = 0;
  await page.route('**/api/admin/auth/me', async (route) => {
    sessionChecks++;
    if (sessionChecks <= 2) return route.fulfill({ status: 503, body: 'Temporarily unavailable' });
    return route.continue();
  });
  await page.getByRole('link', { name: 'Owner & staff sign-in' }).click();
  await page.waitForURL('**/admin/login?connection=1#products');
  await page.getByText('Could not verify your session. Check your connection before signing in.').waitFor();
  assert.equal(await page.locator('#workspaceContent').count(), 0);
  await page.locator('#loginForm [name="username"]').fill(username);
  await page.locator('#loginPassword').fill(password);
  let catalogueAttempts = 0;
  await page.route('**/api/admin/products', async (route) => {
    if (route.request().method() === 'GET' && ++catalogueAttempts <= 3) {
      return route.fulfill({ status: 503, body: 'Temporarily unavailable' });
    }
    return route.continue();
  });
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL('**/admin#products');
  await page.getByText(/Products could not load/).waitFor();
  assert.equal(catalogueAttempts, 2);
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await page.locator('[data-panel="products"]').waitFor();
  assert.equal(catalogueAttempts, 4);
  assert.equal(await page.locator('html').getAttribute('data-appearance'), 'dark');
  assert.equal(await page.locator('.manager-topbar').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(29, 41, 52)');
  const assistantModule = await build({
    entryPoints: [new URL('../src/product-ai.ts', import.meta.url).pathname],
    bundle: true, write: false, format: 'iife', globalName: 'MMKAssistantTest',
  });
  await page.route('**/assistant-test.js', (route) => route.fulfill({
    contentType: 'text/javascript', body: assistantModule.outputFiles[0].text,
  }));
  await page.addScriptTag({ url: backend.origin + '/assistant-test.js' });
  await page.evaluate(() => window.MMKAssistantTest.attachProductAssistant());
  await page.locator('#sidebarToggle').click();
  await page.getByRole('button', { name: 'Product Assistant' }).click();
  await page.getByLabel('Supplier details').fill('Product name: Mobile owner test product\nBrand: MMK\nModel: MMK-CI-01');
  await page.getByRole('button', { name: 'Continue to product editor' }).click();
  assert.equal(await page.locator('#pName').inputValue(), 'Mobile owner test product');
  assert.equal(await page.locator('#pBrand').inputValue(), 'MMK');
  assert.equal(await page.locator('#productDialog [data-supplier]').count(), 0);
  const photoModule = await build({
    entryPoints: [new URL('../src/product-photo.ts', import.meta.url).pathname],
    bundle: true, write: false, format: 'iife', globalName: 'MMKPhotoTest',
  });
  await page.route('**/photo-test.js', (route) => route.fulfill({
    contentType: 'text/javascript', body: photoModule.outputFiles[0].text,
  }));
  await page.addScriptTag({ url: backend.origin + '/photo-test.js' });
  await page.evaluate(() => window.MMKPhotoTest.attachProductPhotoSearch());
  const photo = await readFile(new URL('public/assets/p0.jpg', repo));
  await page.route('https://example.com/catalogue-photo.jpg', (route) => route.fulfill({
    contentType: 'image/jpeg', headers: { 'Access-Control-Allow-Origin': '*' }, body: photo,
  }));
  await page.getByText('Find a product photo online').click();
  await page.getByLabel('Direct image link').fill('https://example.com/catalogue-photo.jpg');
  await page.getByRole('button', { name: 'Preview photo' }).click();
  await page.getByRole('img', { name: 'Photo to review' }).waitFor();
  assert.equal(await page.locator('#photoList .photo-cell').count(), 0);
  await page.getByRole('button', { name: 'Add this photo' }).click();
  await page.locator('#photoList .photo-cell').waitFor();
  await page.locator('#saveDraft').click();
  await page.getByText('Draft saved. It is hidden from the shop.').waitFor();
  await page.locator('#sidebarToggle').click();
  await page.locator('#sidebar [data-section="products"]').click();
  await page.locator('#productSearch').fill('Mobile owner test product');
  await page.locator('#productRows [data-edit]').first().click();
  await page.locator('#pName').fill('Mobile owner test product updated');
  await page.locator('#saveDraft').click();
  await page.locator('#productRows').getByText('Mobile owner test product updated').waitFor();
  const toolsModule = await build({
    entryPoints: [new URL('../src/catalogue-tools.ts', import.meta.url).pathname],
    bundle: true, write: false, format: 'iife', globalName: 'MMKCatalogueToolsTest',
  });
  await page.route('**/catalogue-tools-test.js', (route) => route.fulfill({
    contentType: 'text/javascript', body: toolsModule.outputFiles[0].text,
  }));
  await page.addScriptTag({ url: backend.origin + '/catalogue-tools-test.js' });
  await page.evaluate(() => window.MMKCatalogueToolsTest.attachCatalogueTools());
  await page.locator('#sidebarToggle').click();
  await page.getByRole('button', { name: 'Catalogue tools' }).click();
  await page.getByLabel('CSV rows').fill('SKU,Price,Stock\nMMK-CI-01,199,3');
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await page.locator('[data-changes] li').waitFor();
  await page.getByRole('button', { name: 'Apply updates' }).click();
  await page.getByText('1 product updates saved.', { exact: true }).waitFor();
  const updated = await page.evaluate(() => window.MMKProductEditor.products().find(p => p.catalogueCode === 'MMK-CI-01'));
  assert.equal(updated.price, 199);
  assert.equal(updated.stock, 3);
  assert.equal(updated.draft, true);
  await page.locator('#sidebarToggle').click();
  await page.locator('[data-section="quotes"]').click();
  await page.locator('#qAddCustomBtn').click();
  await page.locator('#qItemsBody [data-qf="section"]').fill('Living room');
  await page.locator('#qItemsBody [data-qf="name"]').fill('Custom wiring');
  await page.locator('#qItemsBody [data-qf="rate"]').fill('100');
  await page.locator('#qGstMode').selectOption('add');
  await page.locator('#qExtraDiscount').fill('10');
  await page.locator('#qCustomerName').fill('Local Test Customer');
  const savedResponse = page.waitForResponse((response) => response.url().endsWith('/api/admin/quotes') && response.request().method() === 'POST');
  await page.locator('#qSaveBtn').click();
  const { quote } = await (await savedResponse).json();
  assert.equal(quote.data.items[0].section, 'Living room');
  assert.equal(quote.total_paise, 10800);
  await page.waitForFunction(() => document.querySelector('#qBadgeNumber').textContent !== 'New Draft');
  const downloadPending = page.waitForEvent('download');
  await page.locator('#qDownloadPdfBtn').click();
  const download = await downloadPending;
  const pdf = await readFile(await download.path());
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  await page.locator('#qReviseBtn').click();
  await page.waitForFunction(() => document.querySelector('#qBadgeVersion').textContent === 'v2');
  assert.deepEqual(errors, []);
});

test('cold offline launch loads the repository catalogue', { timeout: 30000 }, async (t) => {
  const server = await preview(undefined, 0);
  t.after(() => server.close());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 768, height: 1024 } });
  await page.goto('http://localhost:' + server.address().port + '/?no3d=1');
  await page.getByText('Offline catalogue · stock and prices may change').waitFor();
  await page.locator('.product-card').first().waitFor();
  assert.equal(await page.locator('.product-card').count(), 24);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test('Android admin bridge uses the production origin and preserves server session checks', { timeout: 30000 }, async (t) => {
  const backend = await startBackend();
  t.after(backend.close);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.androidBridge = {};
    window.Capacitor = {
      PluginHeaders: [{ name: 'StoreAdminTransport', methods: [{ name: 'request', rtype: 'promise' }] }],
      async nativePromise(plugin, method, options) {
        if (plugin !== 'StoreAdminTransport' || method !== 'request') throw new Error('Unexpected native route');
        const remote = new URL(options.url);
        if (remote.origin !== 'https://mmkenterprises.in') throw new Error('Unexpected store origin');
        if (options.method !== 'GET' && options.headers.Origin !== remote.origin) throw new Error('Missing first-party origin');
        const { Origin, ...headers } = options.headers;
        const response = await fetch(remote.pathname, {
          method: options.method,
          headers,
          body: options.data ? JSON.stringify(options.data) : undefined,
        });
        return { status: response.status, headers: Object.fromEntries(response.headers), data: await response.text() };
      },
    };
  });
  await page.route('**/android-bridge-test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Bridge test</title>' }));
  const bundle = await build({
    entryPoints: [new URL('../src/api.ts', import.meta.url).pathname],
    bundle: true, write: false, format: 'iife', globalName: 'MMKApiTest',
  });
  await page.goto(backend.origin + '/android-bridge-test');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const result = await page.evaluate(async ({ username, password }) => {
    const { apiFetch } = window.MMKApiTest;
    const me = '/api/admin/auth/me';
    const before = await apiFetch(me);
    const login = await apiFetch('/api/admin/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const session = await (await apiFetch(me)).json();
    const logout = await apiFetch('/api/admin/auth/logout', {
      method: 'POST', headers: { 'X-MMK-CSRF': session.csrfToken },
    });
    return [before.status, login.status, session.user.role, logout.status, (await apiFetch(me)).status];
  }, { username, password });
  assert.deepEqual(result, [401, 200, 'owner', 200, 401]);
});
