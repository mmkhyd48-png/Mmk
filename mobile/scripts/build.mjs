import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { BUILTIN_CATALOGUES } from '../../lib/catalogue-docs.mjs';

const mobile = new URL('../', import.meta.url);
const repo = new URL('../', mobile);
const enableProductAi = process.env.MMK_PRODUCT_AI !== '0';
const out = new URL('dist/', mobile);
const read = (path) => readFile(new URL(path, repo), 'utf8');
const write = (path, content) => writeFile(new URL(path, out), content);
const replaceOnce = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`Shared source changed near: ${from}`);
  return source.replace(from, to);
};
await rm(out, { recursive: true, force: true });
await mkdir(new URL('shells/', out), { recursive: true });

const files = [
  'assets', 'fonts', 'vendor', 'favicon.svg', 'fan-poster.svg', 'table-poster.svg',
  'store.css', 'theme.css', 'atelier.css', 'switch-builder.css',
  'switch-builder.js', 'switch-builder-model.js', 'scene.js', 'manager.css',
  'website-editor.js',
];
await Promise.all(files.map((file) =>
  cp(new URL('public/' + file, repo), new URL(file, out), { recursive: true }),
));

await write('atelier.js', replaceOnce(await read('public/atelier.js'), 'new URL(link.href,location.origin)', 'new URL(link.href,location.href)'));
const store = await read('app/store.html');
await write('shells/home.html', store);
await write('shells/page.html', store.replace(
  /<!--HOME_START-->[\s\S]*?<!--HOME_END-->/,
  '<section class="page-section mobile-skeleton" aria-label="Loading page"><div></div><div></div><div></div></section>',
));
await write('shells/manager.html',
  (await read('app/admin/admin.html')).replace('{{OWNER_SIGNOUT}}', '/admin/login')
    .replace('<a href="/admin/login">Open sign-in →</a>',
      '<a href="https://mmkenterprises.in/admin" data-store-web-login>Open Store Manager on website ↗</a>'));
const auth = (await read('app/admin/auth.html')).replace('{{OWNER_ENTRY}}',
  '<p class="small-copy"><a href="https://mmkenterprises.in/admin/login" data-store-web-login>Open website sign-in ↗</a></p>');
await write('shells/login.html', auth.replace('{{MODE}}', 'login')
  .replace('<h2>Welcome back.</h2><p>Sign in with your store username and password.</p>',
    '<h2>Owner &amp; staff sign-in</h2><p>Use your store username and password to add products, edit prices and manage stock.</p>'));
await write('shells/activate.html', auth.replace('{{MODE}}', 'activate'));

for (const name of ['store', 'manager', 'manager-auth']) {
  let source = replaceOnce(await read(`public/${name}.js`), 'await fetch(path,', 'await window.MMKMobile.fetch(path,');
  if (name === 'store') {
    source = replaceOnce(source, 'products=config.products;applyShopAppearance', 'products=config.products;window.MMKMobile.comparison.setProducts(products);window.MMKMobile.projectLists.setCatalogue(products,showQuickQuoteBuilder);applyShopAppearance');
    source = replaceOnce(source, 'id="productEnquiry" style="width:100%">', 'id="saveProject" type="button" style="width:100%">Save to project</button><button class="button ghost" id="productEnquiry" style="width:100%">');
    source = replaceOnce(source, "case'productEnquiry':", "case'saveProject':window.MMKMobile.projectLists.show({id:currentProduct.id,variantId:$('#detailVariant').value,qty:Math.max(1,Math.min(999,Math.trunc(Number($('#detailQty').value))||1))});break;case'productEnquiry':");
    source = replaceOnce(source, 'function showQuickQuoteBuilder(){', "function showQuickQuoteBuilder(projectName='',projectLines=[]){");
    source = replaceOnce(source, ' let quoteItems=[];', ` const quoteItems=projectLines.flatMap(({id,variantId,qty})=>{
  const p=products.find(product=>product.id===id);
  if(!p)return [];
  const vars=p.variants?.length?p.variants:[{id:'default',label:'Standard',price:p.price}];
  const v=vars.find(variant=>variant.id===variantId);
  if(!v)return [];
  return [{id,name:p.name,variantId,variantLabel:v.label,qty,unitPaise:p.pricePending?0:Math.round((v.price??p.price)*100),pricePending:Boolean(p.pricePending)}];
 });`);
    source = replaceOnce(source, " noteInput.addEventListener('input',renderQuote);", " noteInput.value=projectName;noteInput.addEventListener('input',renderQuote);");
    source = replaceOnce(source, "Explore ↗</a></div><div class=\"availability\"><span class=\"dot\"></span>${p.stockConfirmed?",
      "Explore ↗</a></div><button type=\"button\" class=\"product-compare\" data-compare=\"${E(p.id)}\" aria-pressed=\"false\">Compare</button><div class=\"availability\"><span class=\"dot\"></span>${p.stockConfirmed?");
    source = replaceOnce(source, "$('#loadMore').hidden=visibleCount>=list.length;", "window.MMKMobile.comparison.sync();$('#loadMore').hidden=visibleCount>=list.length;");

    source = replaceOnce(source, "body > #whatsapp'", "body > #whatsapp,body > .mobile-top,body > .mobile-tabs,body > .comparison-fab'");
    source = replaceOnce(source, "$('#cartCount').textContent=n;", "$('#cartCount').textContent=n;window.MMKMobile.updateBagCount(n);");
    source = replaceOnce(source, 'function renderHome(){', 'function renderHome(){\n if(window.MMKMobile.offlineCatalogue) document.body.dataset.offlineCatalogue="true";');
    source = replaceOnce(source, "const module=await import('/scene.js?v=from-below-1');", "await window.MMKMobile.whenVisible($('#heroFan'));const module=await import('/scene.js?v=from-below-1');");
  }
  if (name === 'manager-auth') {
    source = replaceOnce(source, "else if(new URLSearchParams(location.search).has('expired'))",
      "else if(new URLSearchParams(location.search).has('connection'))message('Could not verify your session. Check your connection before signing in.');else if(new URLSearchParams(location.search).has('expired'))");
    source = replaceOnce(source, "result.error||'Please try again.'",
      "result?.error||(response.status>=500?'Store sign-in is temporarily unavailable. Try again in a moment.':'Could not sign in. Check your connection and try again.')");
    const login = "await request('/api/admin/auth/login',{username:data.get('username'),password:data.get('password')});form.reset();";
    source = replaceOnce(source, login + "location.replace('/admin')",
      login + "location.replace(location.hash === '#products' ? '/admin#products' : '/admin')");
  }
  if (name === 'manager') {
    source = replaceOnce(source,
      "const [catalogue,docs,shop]=await Promise.all([api('/api/admin/products'),api('/api/admin/catalogues'),api(auth.capabilities.settings?'/api/admin/settings':'/api/config')]);",
      "const loadWorkspace=(path,label,timeout)=>api(path,{timeout}).catch(error=>{throw Error(label+' could not load. '+error.message)});const [catalogue,docs,shop]=await Promise.all([loadWorkspace('/api/admin/products','Products',85000),loadWorkspace('/api/admin/catalogues','Supplier catalogues',85000),loadWorkspace(auth.capabilities.settings?'/api/admin/settings':'/api/config','Shop settings',85000)]);");
    source = replaceOnce(source, 'const labels={', "const labels={assistant:'Product Assistant','catalogue-tools':'Catalogue tools',");
    source = replaceOnce(source, "if(!labels[name])name='overview';",
      "if(!labels[name]||['assistant','catalogue-tools'].includes(name)&&(auth?.user.role!=='owner'||!$('[data-panel='+name+']')))name='overview';");
    source = replaceOnce(source, 'currentSection=name;',
      "const leavingAssistant=currentSection==='assistant'&&name!=='assistant';currentSection=name;" +
      "if(leavingAssistant)document.dispatchEvent(new Event('mmk:assistant-hide'));" +
      "if(name==='assistant'||name==='catalogue-tools')document.dispatchEvent(new Event('mmk:'+name+'-show'));");
    source = replaceOnce(source, '}init();',
      "}window.MMKProductEditor={products:()=>auth?.user.role==='owner'?products:[],open:async id=>{if(auth?.user.role!=='owner'||(id!==null&&!products.some(product=>product.id===id)))return false;await openProduct(id);return $('#productDialog').open},save:async product=>{if(auth?.user.role!=='owner')throw Error('Owner access required.');await post('/api/admin/products',product)},refresh:refreshProducts};init();");

    source = source.replaceAll('navigator.clipboard.writeText(', 'window.MMKMobile.copy(');
    source = replaceOnce(source, 'function downloadQuotePdf({deliveryOnly=false}={}){', 'async function downloadQuotePdf({deliveryOnly=false}={}){');
    source = replaceOnce(source, '  window.MMKQuotePDF.download({', '  try { await window.MMKQuotePDF.download({');
    source = replaceOnce(source, "  toast('PDF downloaded.');", '  } catch (error) { toast(error.message); }');
    source = replaceOnce(source, '  window.print();', '  void downloadQuotePdf(opts);');
  }
  await write(`${name}.js`, source);
}
let pdf = await read('public/quote-pdf.js');
pdf = replaceOnce(pdf, "      const url = URL.createObjectURL(blob);\n      const a = document.createElement('a');\n", '');
pdf = replaceOnce(pdf, `      a.href = url;
      a.download = \`\${safeNum}\${cfg.deliveryOnly ? '-DeliverySlip' : ''}.pdf\`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);`,
  "      return window.MMKMobile.shareBlob(blob, safeNum + (cfg.deliveryOnly ? '-DeliverySlip' : '') + '.pdf');");
await write('quote-pdf.js', pdf);

const products = JSON.parse(await read('catalogue.json'))
  .filter((product) => !product.draft && !product.archived);
const business = JSON.parse(await read('business.json'));
await write('offline-catalogue.json', JSON.stringify({
  products,
  business,
  catalogues: BUILTIN_CATALOGUES,
  payments: { enabled: false, mode: 'disabled', liveReady: false },
}));

await cp(new URL('src/index.html', mobile), new URL('index.html', out));
await cp(new URL('src/mobile.css', mobile), new URL('mobile.css', out));
await build({
  entryPoints: [fileURLToPath(new URL('src/app.ts', mobile))],
  bundle: true,
  format: 'esm',
  target: ['safari16', 'chrome110'],
  outfile: fileURLToPath(new URL('app.js', out)),
  minify: true,
});

if (enableProductAi) {
  await mkdir(new URL('local-ai-runtime/', out));
  await cp(new URL('licenses/onnxruntime.txt', mobile), new URL('local-ai-runtime/onnxruntime-license.txt', out));
  await cp(new URL('node_modules/@huggingface/transformers/LICENSE', mobile), new URL('local-ai-runtime/transformers-license.txt', out));
  for (const file of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) {
    await cp(new URL('node_modules/onnxruntime-web/dist/' + file, mobile), new URL('local-ai-runtime/' + file, out));
  }
  await build({
    entryPoints: [fileURLToPath(new URL('src/product-ai-worker.ts', mobile))],
    outfile: fileURLToPath(new URL('product-ai-worker.js', out)),
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'chrome110',
    minify: true,
  });
}
