import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';

const origin='https://apex.test';
const env={
 SUPABASE_URL:'https://apex-fixture.supabase.co',
 SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
 APEX_SESSION_SECRET:'test-only-session-secret-32-bytes-minimum-not-production'
};
const email='fan@gmail.com',password='separate-apex-passphrase';
const profile={id:'918f86be-030e-457a-811f-a57bb3fd9ee7',email};
const nativeFetch=globalThis.fetch;
let calls=[],outcome='success';
globalThis.fetch=async (url,init)=>{
 const endpoint=new URL(url);
 assert.equal(endpoint.origin,env.SUPABASE_URL);
 assert.equal(init.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
 assert.equal(init.redirect,'error');
 const body=JSON.parse(init.body);
 assert.deepEqual({email:body.email,password:body.password},{email,password});
 calls.push(endpoint.pathname);
 if(endpoint.pathname==='/auth/v1/signup'){
  assert.equal(endpoint.searchParams.get('redirect_to'),origin+'/login');
  assert.match(body.code_challenge,/^[A-Za-z0-9_-]{43}$/);
  return Response.json(profile);
 }
 assert.equal(endpoint.searchParams.get('grant_type'),'password');
 if(outcome==='invalid')return Response.json({error_code:'invalid_credentials'},{status:400});
 if(outcome==='unconfirmed')return Response.json({error_code:'email_not_confirmed'},{status:400});
 if(outcome==='limited')return Response.json({},{status:429});
 if(outcome==='offline')throw Error('Provider disconnected');
 return Response.json({access_token:'provider-token',expires_in:3600,user:outcome==='mismatch'?{...profile,email:'another@gmail.com'}:profile});
};

const call=(path,init={},config=env)=>worker.fetch(new Request(origin+'/api/auth/'+path,init),config);
const post=(path,body,headers={},config=env)=>call(path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)},config);
try{
 assert.equal((await (await call('me')).json()).passwordEnabled,true);
 assert.equal((await (await call('me',{},{})).json()).passwordEnabled,false);
 assert.equal((await (await call('me',{},{...env,SUPABASE_URL:'https://fake.test'})).json()).passwordEnabled,false);
 assert.equal((await post('password/login',{email,password},{},{})).status,503);
 assert.equal((await post('password/login',{email,password},{Origin:'https://elsewhere.test'})).status,403);
 assert.equal((await post('password/login',{email,password},{'Content-Type':'text/plain; note=application/json'})).status,403);
 assert.equal((await post('password/login',{email,password:'x'.repeat(1100)})).status,413);
 for(const address of ['fan@example.com','fan@gmail.com.example.com','fan@googlemail.com','@gmail.com']){
  assert.equal((await post('password/login',{email:address,password})).status,400);
  assert.equal((await post('password/signup',{email:address,password})).status,400);
 }
 assert.equal((await post('password/signup',{email,password:'short'})).status,400);
 assert.equal(calls.length,0,'Invalid input cannot reach the provider');
 assert.equal((await post('google',{})).status,404);
 assert.equal((await post('email/start',{email})).status,404);
 const signup=await post('password/signup',{email,password});
 assert.deepEqual(await signup.json(),{confirmationRequired:true});
 assert.equal(signup.headers.get('Set-Cookie'),null);
 for(const [next,status] of [['invalid',401],['unconfirmed',401],['limited',429],['offline',503],['mismatch',503]]){
  outcome=next;
  assert.equal((await post('password/login',{email,password})).status,status,next);
 }
 outcome='success';
 const signedIn=await post('password/login',{email:' FAN@GMAIL.COM ',password});
 const cookie=signedIn.headers.get('Set-Cookie');
 assert.match(cookie,/^__Host-apex_session=.*Max-Age=3600; Secure; HttpOnly; SameSite=Lax$/);
 const response=await signedIn.text();
 assert.equal(signedIn.status,200);
 assert(!response.includes(password)&&!response.includes('provider-token'));
 const session=cookie.split(';')[0];
 const me=await (await call('me',{headers:{Cookie:session}})).json();
 assert.equal(me.user.id,'supabase:'+profile.id);
 assert.equal(me.user.email,email);
 assert.equal((await (await call('me',{headers:{Cookie:session+'x'}})).json()).user,null);
 assert.equal((await (await call('me',{headers:{Cookie:session,'oai-authenticated-user-id':'different-host-user'}})).json()).user,null);
 assert.equal((await post('signout',null,{Origin:'https://elsewhere.test'})).status,403);
 assert.match((await post('signout',null)).headers.get('Set-Cookie'),/__Host-apex_session=; Path=\/; Max-Age=0/);
 assert(calls.every(route=>route==='/auth/v1/token'||route==='/auth/v1/signup'));
 const page=await (await worker.fetch(new Request(origin+'/login'))).text();
 assert(page.includes('Gmail address')&&page.includes('type="password"'));
 assert(!page.includes('Continue with Google')&&!page.includes('Six-digit code'));
 new vm.Script(await readFile('login-entry-auth.js','utf8'));
 console.log('Passed Gmail-only password sign-in, signup confirmation, provider outages and rate limits, origin, boundaries, session integrity, logout and login markup.');
}finally{globalThis.fetch=nativeFetch;}
