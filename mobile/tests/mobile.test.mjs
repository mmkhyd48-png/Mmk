import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

const mobile = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, mobile), 'utf8');

test('release config launches the canonical HTTPS storefront with a local error page', async () => {
  const source = await read('capacitor.config.ts');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  const { default: config } = await import('data:text/javascript,' + encodeURIComponent(outputText));
  assert.equal(config.appId, 'in.mmkenterprises.app');
  assert.equal(config.webDir, 'dist');
  assert.deepEqual(config.server, {
    url: 'https://mmkenterprises.in',
    cleartext: false,
    androidScheme: 'https',
    errorPath: 'offline.html',
    allowNavigation: ['mmkenterprises.in', 'www.mmkenterprises.in'],
  });
  assert.equal(config.android.allowMixedContent, false);
  assert.equal(config.plugins.SplashScreen.backgroundColor, '#1B2138');
  assert.equal(config.plugins.SplashScreen.launchAutoHide, true);
});

test('the built web directory has only the launcher and offline actions', async () => {
  assert.deepEqual((await readdir(new URL('dist/', mobile))).sort(), ['index.html', 'offline.html']);
  for (const page of ['index.html', 'offline.html']) {
    assert.equal(await read('dist/' + page), await read('www/' + page));
  }
  const offline = await read('dist/offline.html');
  assert.match(offline, /href="https:\/\/mmkenterprises\.in">Retry Connection/);
  assert.match(offline, /href="https:\/\/wa\.me\/918688679800">WhatsApp MMK/);
  assert.match(offline, /href="tel:\+918688679800">Call/);
  assert.doesNotMatch(offline, /<script\b/);
});

test('Android update metadata and checkout identity are maintained', async () => {
  const gradle = await read('android/app/build.gradle');
  assert.match(gradle, /applicationId "in\.mmkenterprises\.app"/);
  assert.match(gradle, /versionCode 16\b/);
  assert.match(gradle, /versionName "2\.0\.2"/);
});
