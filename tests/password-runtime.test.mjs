import test from 'node:test';
import assert from 'node:assert/strict';
import {pbkdf2Sync} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {hashAdminPassword,verifyAdminPassword} from '../lib/admin-auth.mjs';

// Synthetic fixtures only; none of these are user credentials.
test('password hashes match independent native PBKDF2 at 100,000 iterations',async()=>{
 for(const password of ['test-only Maple river 49!', 'test-only cafe\u0301 river 🌿 49!']){
  const encoded=await hashAdminPassword(password),[scheme,cost,salt,key]=encoded.split('$');
  assert.equal(scheme,'pbkdf2-sha256');assert.equal(cost,'100000');
  const expected=pbkdf2Sync(password.normalize('NFC'),Buffer.from(salt,'base64'),100000,32,'sha256');
  assert.equal(Buffer.from(key,'base64').toString('hex'),expected.toString('hex'));
  const legacySalt=Buffer.alloc(16,7),legacyKey=pbkdf2Sync(password.normalize('NFC'),legacySalt,600000,32,'sha256');
  const legacy=`pbkdf2-sha256$600000$${legacySalt.toString('base64')}$${legacyKey.toString('base64')}`;
  assert.equal(await verifyAdminPassword(password,legacy),true);
 }
});

test('Worker password setup and verification work with the production native iteration cap',async()=>{
 const require=createRequire(import.meta.resolve('wrangler'));
 const {build}=require('esbuild'),{Miniflare}=require('miniflare');
 const root=fileURLToPath(new URL('..',import.meta.url));
 const bundle=await build({absWorkingDir:root,bundle:true,write:false,format:'esm',platform:'neutral',target:'es2022',stdin:{resolveDir:root,sourcefile:'password-runtime-worker.mjs',contents:`
  import {pbkdf2} from 'node:crypto';
  import {hashAdminPassword,verifyAdminPassword} from './lib/admin-auth.mjs';
  export default {async fetch(){
   const cap=await new Promise(resolve=>pbkdf2('synthetic-only',new Uint8Array(16),600000,32,'sha256',error=>resolve(error?.name)));
   const password='test-only Worker river 72!';
   const hash=await hashAdminPassword(password);
   const legacy=${JSON.stringify((() => {
    const salt=Buffer.alloc(16,7);
    const key=pbkdf2Sync('test-only Worker river 72!',salt,600000,32,'sha256');
    return 'pbkdf2-sha256$600000$'+salt.toString('base64')+'$'+key.toString('base64');
   })())};
   return Response.json({cap,legacy:await verifyAdminPassword(password,legacy),correct:await verifyAdminPassword(password,hash),incorrect:await verifyAdminPassword('test-only incorrect river 73!',hash),iterations:hash.split('$')[1]});
  }};`},plugins:[{name:'production-pbkdf2-cap',setup(builder){
  builder.onResolve({filter:/^node:crypto$/},args=>args.namespace==='production-crypto'?{path:'node:crypto',external:true}:{path:'node:crypto',namespace:'production-crypto'});
  builder.onLoad({filter:/.*/,namespace:'production-crypto'},()=>({loader:'js',contents:`
   import {pbkdf2 as nativePbkdf2,timingSafeEqual} from 'node:crypto';
   export {timingSafeEqual};
   export function pbkdf2(password,salt,iterations,length,digest,callback){
    if(iterations>100000){callback(new DOMException('iteration counts above 100000 are not supported','NotSupportedError'));return;}
    return nativePbkdf2(password,salt,iterations,length,digest,callback);
   }`}));
 }}]});
 const runtime=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat']});
 try{const response=await runtime.dispatchFetch('https://password-runtime.test/');assert.equal(response.status,200);assert.deepEqual(await response.json(),{cap:'NotSupportedError',legacy:true,correct:true,incorrect:false,iterations:'100000'})}finally{await runtime.dispose()}
});

test('leaving account setup clears passwords even when Show password is on',()=>{
 const source=readFileSync(new URL('../public/manager-auth.js',import.meta.url),'utf8'),tree=ts.createSourceFile('manager-auth.js',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const statement=tree.statements.find(node=>ts.isExpressionStatement(node)&&ts.isCallExpression(node.expression)&&node.expression.expression.getText(tree)==='addEventListener'&&node.expression.arguments[0]?.text==='pagehide');
 const login={type:'text',value:'synthetic login only'},password={type:'text',value:'synthetic setup only'},confirm={type:'password',value:'synthetic setup only'};let handler;
 const forms={'#loginForm':{reset(){login.value=''}},'#activateForm':{reset(){password.value='';confirm.value=''}}};
 const context=vm.createContext({invitationToken:'synthetic token only',q:selector=>forms[selector],document:{querySelectorAll:()=>[login,password,confirm].filter(field=>field.type==='password')},addEventListener:(name,callback)=>{handler=callback}});
 vm.runInContext(statement.getText(tree),context);handler();assert.equal(context.invitationToken,'');assert.equal(login.value,'');assert.equal(password.value,'');assert.equal(confirm.value,'');
});
