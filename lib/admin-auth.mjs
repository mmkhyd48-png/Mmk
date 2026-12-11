import {timingSafeEqual} from 'node:crypto';
import {pbkdf2Async} from '@noble/hashes/pbkdf2.js';
import {sha256} from '@noble/hashes/sha2.js';
import {InputError, digest} from './payment-core.mjs';

const IDLE=30*60000,ABSOLUTE=8*3600000,INVITE_LIFE=24*3600000,ITERATIONS=100000;
const token=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
const encode=bytes=>btoa(String.fromCharCode(...bytes));
const decode=value=>Uint8Array.from(atob(value),x=>x.charCodeAt(0));
export function ownerIdentity(req,env){
 if(env?.STORE_HOSTED_AUTH!=='chatgpt')return false;
 const id=req.headers.get('oai-authenticated-user-id'),email=req.headers.get('oai-authenticated-user-email');
 return Boolean(id&&(env.STORE_OWNER_USER_ID?id===env.STORE_OWNER_USER_ID:env.STORE_OWNER_EMAIL&&email?.toLowerCase()===env.STORE_OWNER_EMAIL.toLowerCase()));
}
export function capabilities(role){return{products:true,catalogues:true,settings:role!=='catalogue',orders:role!=='catalogue',team:role==='owner',export:role==='owner'}}
function cookieName(req){const url=new URL(req.url);return url.protocol==='http:'&&['localhost','127.0.0.1','terminal.local'].includes(url.hostname)?'mmk_admin_preview':'__Host-mmk_admin'}
function cookieToken(req){return(req.headers.get('cookie')||'').match(new RegExp('(?:^|;\\s*)'+cookieName(req)+'=([a-f0-9]{64})(?:;|$)'))?.[1]}
function cookie(req,value,maxAge=ABSOLUTE/1000){return `${cookieName(req)}=${value}; Path=/; ${cookieName(req).startsWith('__Host-')?'Secure; ':''}HttpOnly; SameSite=Strict; Max-Age=${maxAge}`}
function username(value){if(typeof value!=='string'||!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(value.trim().toLowerCase()))throw new InputError('Use a username of 3–40 letters, numbers, dots, dashes or underscores.');return value.trim().toLowerCase()}
function password(value){if(typeof value!=='string')throw new InputError('Enter a password.');const normalized=value.normalize('NFC');if([...normalized].length<10||[...normalized].length>128||/[\x00-\x1f\x7f-\x9f]/.test(normalized)||new Set(normalized).size<5||['password12','passwordpassword','mmkenterprises123','1234567890','123456789012345','qwertyuiop','qwertyuiopasdfgh'].includes(normalized.toLowerCase()))throw new InputError('Use a unique password or passphrase of 10–128 characters.');return normalized}
async function derive(value,salt,cost=ITERATIONS){
 const bytes=new TextEncoder().encode(value);
 try{
  if(globalThis.crypto?.subtle){
   const key=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveBits']);
   try {
    return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:cost,hash:'SHA-256'},key,256));
   } catch (error) {
    // Some Workers cap native PBKDF2 at 100,000 iterations. Legacy
    // verifiers still require the original cost on every runtime.
    if(cost<=ITERATIONS||error?.name!=='NotSupportedError')throw error;
   }
  }
  return await pbkdf2Async(sha256,bytes,salt,{c:cost,dkLen:32,asyncTick:10});
 }finally{bytes.fill(0)}
}
export async function hashAdminPassword(value){const salt=crypto.getRandomValues(new Uint8Array(16)),key=await derive(password(value),salt,ITERATIONS);return `pbkdf2-sha256$${ITERATIONS}$${encode(salt)}$${encode(key)}`}
export async function verifyAdminPassword(value,encoded){
 if(typeof value!=='string'||value.length>512)return false;
 let salt=new Uint8Array(16),expected=new Uint8Array(32),cost=ITERATIONS,valid=false;
 try{const [scheme,c,s,k]=String(encoded||'').split('$');const parsed=Number(c);if(scheme==='pbkdf2-sha256'&&(parsed===100000||parsed===600000)){cost=parsed;salt=decode(s);expected=decode(k);valid=salt.length===16&&expected.length===32}}catch{}
 // Unknown accounts incur fast native key-derivation work without timing leaks.
 if(!valid){cost=ITERATIONS;salt=new Uint8Array(16);expected=new Uint8Array(32)}
 const actual=await derive(value.normalize('NFC'),salt,cost);return timingSafeEqual(actual,expected)&&valid;
}
async function authRate(db,scope,identity,limit,windowMs=600000){const now=Date.now(),bucket=Math.floor(now/windowMs),id=await digest('admin-auth:'+scope+':'+identity+':'+bucket);const result=await db.prepare('INSERT INTO limits(id,count,expires) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET count=count+1 RETURNING count').bind(id,(bucket+1)*windowMs).first();if(result.count>limit)throw new InputError('Too many attempts. Please wait 10 minutes and try again.',429)}
const ip=req=>req.headers.get('cf-connecting-ip')||req.headers.get('x-nf-client-connection-ip')||(req.headers.get('x-forwarded-for')||'').split(',')[0].trim()||'local';
export async function auditAdmin(db,actor,action,resource=''){try{await db.prepare('INSERT INTO admin_audit(id,actor_id,actor_name,action,resource,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),actor.id,actor.name,action,String(resource).slice(0,120),Date.now()).run()}catch{console.error('Admin activity entry unavailable') }}
export async function resolveAdmin(req,env,db,{owner=true,touch=true}={}){
 const raw=cookieToken(req);
 if(raw){const id=await digest('mmk-admin-session:'+raw),row=await db.prepare('SELECT s.*,u.username,u.display_name,u.role,u.disabled,u.version AS user_version FROM admin_sessions s JOIN admin_users u ON u.id=s.user_id WHERE s.id=? AND s.expires_at>? AND s.created_at>?').bind(id,Date.now(),Date.now()-ABSOLUTE).first();
  if(row&&!row.disabled&&row.version===row.user_version){if(touch&&row.last_seen<Date.now()-120000)await db.prepare('UPDATE admin_sessions SET last_seen=?,expires_at=? WHERE id=?').bind(Date.now(),Math.min(row.created_at+ABSOLUTE,Date.now()+IDLE),id).run();return{id:row.user_id,name:row.display_name,username:row.username,role:row.role,mode:'password',sessionId:id,csrf:row.csrf,capabilities:capabilities(row.role)}}
 }
 if(owner&&ownerIdentity(req,env))return{id:'platform-owner',name:'Site owner',username:'Site owner',role:'owner',mode:'owner',csrf:null,capabilities:capabilities('owner')};
 return null;
}
export function requireAdminCapability(admin,capability){if(!admin)throw new InputError('Sign in to store management.',401);if(!admin.capabilities[capability])throw new InputError('This account does not have access to this section.',403)}
export function requireAdminCsrf(req,admin){if(admin?.mode==='password'&&req.method!=='GET'){const value=req.headers.get('x-mmk-csrf');if(!value||value!==admin.csrf)throw new InputError('Your management session changed. Reload and try again.',403)}}
async function issueSession(req,db,user){await db.prepare('DELETE FROM admin_sessions WHERE expires_at<=? OR created_at<=?').bind(Date.now(),Date.now()-ABSOLUTE).run();const raw=token(),id=await digest('mmk-admin-session:'+raw),now=Date.now(),old=cookieToken(req);if(old)await db.prepare('DELETE FROM admin_sessions WHERE id=?').bind(await digest('mmk-admin-session:'+old)).run();const csrf=token();await db.prepare('INSERT INTO admin_sessions(id,user_id,csrf,version,created_at,last_seen,expires_at) VALUES(?,?,?,?,?,?,?)').bind(id,user.id,csrf,user.version,now,now,now+IDLE).run();await db.prepare('UPDATE admin_users SET last_login=? WHERE id=?').bind(now,user.id).run();return{'Set-Cookie':cookie(req,raw)}}
function accountPublic(row){return{id:row.id,name:row.display_name,username:row.username,role:row.role,status:row.disabled?'disabled':row.password_hash?'active':'pending',lastLogin:row.last_login,createdAt:row.created_at,inviteExpiresAt:row.invite_expires,version:row.version}}
async function inviteDetails(db,raw){if(typeof raw!=='string'||!/^[a-f0-9]{64}$/.test(raw))throw new InputError('This setup link is invalid or expired.',410);const row=await db.prepare('SELECT * FROM admin_users WHERE invite_hash=? AND invite_expires>? AND disabled=0').bind(await digest('mmk-admin-invite:'+raw),Date.now()).first();if(!row)throw new InputError('This setup link is invalid or expired. Ask the owner for a new link.',410);return row}
export async function handleAdminAuth(req,env,db,readBody,reply){
 const path=new URL(req.url).pathname,method=req.method;
 if(path==='/api/admin/auth/login'&&method==='POST'){
  await authRate(db,'login-ip',ip(req),12);const{data}=await readBody(req,4096);const login=typeof data.username==='string'?data.username.trim().toLowerCase().slice(0,100):'';await authRate(db,'login-user',login,20);
  const user=await db.prepare('SELECT * FROM admin_users WHERE username=?').bind(login).first();const valid=await verifyAdminPassword(data.password,user?.password_hash);
  if(!valid||!user||user.disabled||!user.password_hash)throw new InputError('Username or password is incorrect, or this account is unavailable.',401);
  const headers=await issueSession(req,db,user);await auditAdmin(db,{id:user.id,name:user.display_name},'Signed in');return reply({signedIn:true},200,headers);
 }
 if(path==='/api/admin/auth/invite'&&method==='POST'){await authRate(db,'invite-ip',ip(req),30);const{data}=await readBody(req,4096);const row=await inviteDetails(db,data.token);return reply({name:row.display_name,username:row.username,role:row.role,expiresAt:row.invite_expires})}
 if(path==='/api/admin/auth/activate'&&method==='POST'){
  await authRate(db,'activate-ip',ip(req),10);const{data}=await readBody(req,4096),user=await inviteDetails(db,data.token),hash=await hashAdminPassword(data.password);
  const result=await db.prepare('UPDATE admin_users SET password_hash=?,invite_hash=NULL,invite_expires=NULL,version=version+1 WHERE id=? AND invite_hash=? AND invite_expires>? AND disabled=0').bind(hash,user.id,user.invite_hash,Date.now()).run();if((result.meta?.changes??result.changes)!==1)throw new InputError('This setup link has already been used. Sign in or ask for a new link.',410);
  await db.prepare('DELETE FROM admin_sessions WHERE user_id=?').bind(user.id).run();user.version++;const headers=await issueSession(req,db,user);await auditAdmin(db,{id:user.id,name:user.display_name},'Account activated');return reply({activated:true},200,headers);
 }
 if(path==='/api/admin/auth/bootstrap-owner'&&method==='POST'){
  await authRate(db,'bootstrap-ip',ip(req),5);
  const configured=typeof env?.STORE_OWNER_BOOTSTRAP_SECRET==='string'?env.STORE_OWNER_BOOTSTRAP_SECRET:'';
  if(configured.length<32)throw new InputError('Owner bootstrap is not configured on this server.',403);
  const{data}=await readBody(req,4096);
  const supplied=typeof data.secret==='string'?data.secret:'';
  const expectedDigest=sha256(new TextEncoder().encode(configured)),suppliedDigest=sha256(new TextEncoder().encode(supplied));
  if(!timingSafeEqual(expectedDigest,suppliedDigest))throw new InputError('Invalid bootstrap secret.',403);
  const existingOwner=await db.prepare("SELECT id FROM admin_users WHERE role='owner' LIMIT 1").first();
  if(existingOwner)throw new InputError('An owner account already exists. Sign in with your owner username and password.',409);
  const login=username(data.username),name=typeof data.name==='string'?data.name.trim():'';
  if(name.length<2||name.length>80||/[\x00-\x1f]/.test(name))throw new InputError('Enter a display name of 2–80 characters.');
  if(await db.prepare('SELECT id FROM admin_users WHERE username=?').bind(login).first())throw new InputError('That username is already in use.',409);
  const hash=await hashAdminPassword(data.password),id=crypto.randomUUID(),now=Date.now();
  const inserted=await db.prepare("INSERT INTO admin_users(id,username,display_name,role,password_hash,disabled,version,invite_hash,invite_expires,created_at,last_login) SELECT ?,?,?,'owner',?,0,1,NULL,NULL,?,NULL WHERE NOT EXISTS (SELECT 1 FROM admin_users WHERE role='owner')").bind(id,login,name,hash,now).run();
  if((inserted.meta?.changes??inserted.changes)!==1)throw new InputError('An owner account already exists. Sign in with your owner username and password.',409);
  const ownerRow={id,username:login,display_name:name,role:'owner',version:1};
  const headers=await issueSession(req,db,ownerRow);
  await auditAdmin(db,{id,name},'Bootstrapped independent owner account',id);
  return reply({bootstrapped:true},200,headers);
 }
 if(!path.startsWith('/api/admin/auth/')&&!path.startsWith('/api/admin/accounts')&&path!=='/api/admin/activity')return null;
 const admin=await resolveAdmin(req,env,db);requireAdminCapability(admin,'products');requireAdminCsrf(req,admin);
 if(path==='/api/admin/auth/me'&&method==='GET')return reply({user:{name:admin.name,username:admin.username,role:admin.role,mode:admin.mode},capabilities:admin.capabilities,csrfToken:admin.csrf,idleMinutes:30,absoluteHours:8});
 if(path==='/api/admin/auth/logout'&&method==='POST'){if(admin.sessionId)await db.prepare('DELETE FROM admin_sessions WHERE id=?').bind(admin.sessionId).run();await auditAdmin(db,admin,'Signed out');return reply({signedOut:true,ownerSignOut:admin.mode==='owner'?'/signout-with-chatgpt?return_to=%2Fadmin%2Flogin':null},200,{'Set-Cookie':cookie(req,'',0)})}
 if(path==='/api/admin/auth/password'&&method==='POST'){
  if(admin.mode!=='password')throw new InputError('This owner session uses the hosting account. Use a manager account to change its password.',400);
  await authRate(db,'password-change',admin.id,5);const{data}=await readBody(req,4096),user=await db.prepare('SELECT * FROM admin_users WHERE id=?').bind(admin.id).first();if(!await verifyAdminPassword(data.currentPassword,user.password_hash))throw new InputError('Current password is incorrect.',400);const hash=await hashAdminPassword(data.newPassword);
  const changed=await db.prepare('UPDATE admin_users SET password_hash=?,version=version+1 WHERE id=? AND version=? AND disabled=0').bind(hash,user.id,user.version).run();if((changed.meta?.changes??changed.changes)!==1)throw new InputError('Account changed. Sign in again.',409);await db.prepare('DELETE FROM admin_sessions WHERE user_id=?').bind(user.id).run();user.version++;const headers=await issueSession(req,db,user);await auditAdmin(db,admin,'Password changed; other sessions revoked');return reply({changed:true},200,headers);
 }
 requireAdminCapability(admin,'team');
 if(path==='/api/admin/accounts'&&method==='GET'){const rows=await db.prepare('SELECT * FROM admin_users ORDER BY created_at DESC LIMIT 100').all();return reply({accounts:rows.results.map(accountPublic)})}
 if(path==='/api/admin/accounts'&&method==='POST'){
  await authRate(db,'account-create',admin.id,5);const{data}=await readBody(req,4096),login=username(data.username),name=typeof data.name==='string'?data.name.trim():'';if(name.length<2||name.length>80||/[\x00-\x1f]/.test(name))throw new InputError('Enter a display name of 2–80 characters.');if(!['catalogue','manager'].includes(data.role))throw new InputError('Choose an account role.');
  const count=await db.prepare('SELECT count(*) AS n FROM admin_users').first();if(count.n>=20)throw new InputError('This store supports up to 20 manager accounts. Reset or reuse an existing account.',409);
  if(await db.prepare('SELECT id FROM admin_users WHERE username=?').bind(login).first())throw new InputError('That username is already in use.',409);
  const raw=token(),id=crypto.randomUUID(),expires=Date.now()+INVITE_LIFE;
  try{await db.prepare('INSERT INTO admin_users(id,username,display_name,role,password_hash,disabled,version,invite_hash,invite_expires,created_at,last_login) VALUES(?,?,?,?,NULL,0,1,?,?,?,NULL)').bind(id,login,name,data.role,await digest('mmk-admin-invite:'+raw),expires,Date.now()).run()}catch{throw new InputError('That username is already in use.',409)}
  await auditAdmin(db,admin,'Created account invitation',id);return reply({account:{id,name,username:login,role:data.role,status:'pending',version:1},setupPath:'/admin/activate#token='+raw,expiresAt:expires});
 }
 const match=path.match(/^\/api\/admin\/accounts\/([a-f0-9-]{36})$/);
 if(match&&method==='POST'){
  const{data}=await readBody(req,4096),user=await db.prepare('SELECT * FROM admin_users WHERE id=?').bind(match[1]).first();if(!user)throw new InputError('Account not found.',404);if(user.role==='owner')throw new InputError('The owner account cannot be modified through manager team actions.',403);if(data.version!==user.version)throw new InputError('This account changed. Refresh the list before continuing.',409);
  if(data.action==='reset'){
   const raw=token(),expires=Date.now()+INVITE_LIFE;const result=await db.prepare('UPDATE admin_users SET password_hash=NULL,disabled=0,version=version+1,invite_hash=?,invite_expires=? WHERE id=? AND version=?').bind(await digest('mmk-admin-invite:'+raw),expires,user.id,user.version).run();if((result.meta?.changes??result.changes)!==1)throw new InputError('Account changed. Refresh and retry.',409);await db.prepare('DELETE FROM admin_sessions WHERE user_id=?').bind(user.id).run();await auditAdmin(db,admin,'Reset account access',user.id);return reply({setupPath:'/admin/activate#token='+raw,expiresAt:expires});
  }
  if(data.action==='disable'||data.action==='role'){
   if(data.action==='role'&&!['catalogue','manager'].includes(data.role))throw new InputError('Choose an account role.');
   const result=await db.prepare('UPDATE admin_users SET disabled=?,role=?,version=version+1,invite_hash=NULL,invite_expires=NULL WHERE id=? AND version=?').bind(data.action==='disable'?1:user.disabled,data.action==='role'?data.role:user.role,user.id,user.version).run();if((result.meta?.changes??result.changes)!==1)throw new InputError('Account changed. Refresh and retry.',409);await db.prepare('DELETE FROM admin_sessions WHERE user_id=?').bind(user.id).run();await auditAdmin(db,admin,data.action==='disable'?'Disabled account':'Changed account role',user.id);return reply({updated:true});
  }
  throw new InputError('Choose a valid account action.');
 }
 if(path==='/api/admin/activity'&&method==='GET'){const rows=await db.prepare('SELECT actor_name,action,resource,created_at FROM admin_audit ORDER BY created_at DESC LIMIT 50').all();return reply({activity:rows.results})}
 return reply({error:'Not found.'},404);
}
