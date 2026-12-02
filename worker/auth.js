const ApexAuth=(()=>{
 const encoder=new TextEncoder(),decoder=new TextDecoder();
 const SESSION='__Host-apex_session';
 const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
 const bytes64=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 const base64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const cookie=(name,value,age)=>name+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
 const hasSessionSecret=env=>typeof env.APEX_SESSION_SECRET==='string'&&env.APEX_SESSION_SECRET.length>=32;
 const gmail=value=>typeof value==='string'&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@gmail\.com$/i.test(value.trim())?value.trim().toLowerCase():'';

 function provider(env){
  try{
   const url=new URL(env.SUPABASE_URL);
   if(url.protocol!=='https:'||!/^([a-z0-9-]+\.)supabase\.co$/.test(url.hostname)||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash)return null;
   const key=env.SUPABASE_PUBLISHABLE_KEY?.trim();
   if(!key?.startsWith('sb_publishable_')||!hasSessionSecret(env))return null;
   return {origin:url.origin,key};
  }catch{return null;}
 }
 const configured=env=>Boolean(provider(env));
 async function signingKey(secret){
  return crypto.subtle.importKey('raw',encoder.encode('session:'+secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 }
 async function seal(value,secret){
  const body=base64(encoder.encode(JSON.stringify(value)));
  const signature=await crypto.subtle.sign('HMAC',await signingKey(secret),encoder.encode(body));
  return body+'.'+base64(new Uint8Array(signature));
 }
 const siteIdentity=request=>request.headers.get('oai-authenticated-user-id')||'';
 async function user(request,env){
  if(!hasSessionSecret(env))return null;
  const token=(request.headers.get('Cookie')||'').split(';').map(part=>part.trim()).find(part=>part.startsWith(SESSION+'='))?.slice(SESSION.length+1);
  if(!token||token.length>5000)return null;
  try{
   const parts=token.split('.');
   if(parts.length!==2||!parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p)))return null;
   if(!await crypto.subtle.verify('HMAC',await signingKey(env.APEX_SESSION_SECRET),bytes64(parts[1]),encoder.encode(parts[0])))return null;
   const session=JSON.parse(decoder.decode(bytes64(parts[0])));
   if(!Number.isFinite(session.exp)||session.exp<=Date.now()/1000||session.siteUserId!==siteIdentity(request)||typeof session.sub!=='string')return null;
   return {id:session.sub,name:session.name,email:session.email};
  }catch{return null;}
 }

 async function passwordAuth(request,env,url){
  const auth=provider(env);
  if(!auth)return json({error:'Password sign-in is temporarily unavailable.'},503);
  if(request.headers.get('Origin')!==url.origin||request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return json({error:'Invalid sign-in request.'},403);
  let body;
  try{
   const text=await request.text();
   if(text.length>1024)return json({error:'Sign-in request too large.'},413);
   body=JSON.parse(text);
  }catch{return json({error:'Invalid sign-in request.'},400);}
  const email=gmail(body?.email),password=body?.password,signup=url.pathname.endsWith('/signup');
  if(!email)return json({error:'Enter a Gmail address ending in @gmail.com.'},400);
  if(typeof password!=='string'||password.length<(signup?12:1)||encoder.encode(password).length>72){
   return json({error:signup?'Choose an APEX password with at least 12 characters and at most 72 UTF-8 bytes.':'Enter your APEX password.'},400);
  }
  try{
   const endpoint=new URL(signup?'/auth/v1/signup':'/auth/v1/token?grant_type=password',auth.origin);
   const payload={email,password};
   if(signup){
    endpoint.searchParams.set('redirect_to',new URL('/login',url.origin).href);
    const verifier=crypto.getRandomValues(new Uint8Array(32));
    payload.code_challenge=base64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(base64(verifier)))));
    payload.code_challenge_method='s256';
   }
   const result=await fetch(endpoint,{
    method:'POST',headers:{apikey:auth.key,'Content-Type':'application/json'},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(8000),redirect:'error'
   });
   const data=await result.json();
   if(result.status===429)return json({error:'Too many attempts. Wait a moment and try again.'},429);
   if(result.status>=500)return json({error:'Password sign-in is temporarily unavailable.'},503);
   if(signup&&(!result.ok||!data.access_token)){
    if(result.ok||data.error_code==='user_already_exists'||data.error_code==='email_exists')return json({confirmationRequired:true});
    return json({error:'Could not create an account. Check your details and try again.'},400);
   }
   if(!result.ok){
    if(data.error_code==='email_not_confirmed')return json({error:'Confirm your new account using the sign-up email, then sign in.'},401);
    return json({error:'The Gmail address or password is incorrect.'},401);
   }
   const account=data.user;
   if(!data.access_token||!account||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(account.id)||gmail(account.email)!==email){
    return json({error:'Password sign-in is temporarily unavailable.'},503);
   }
   const age=Math.min(604800,Math.floor(data.expires_in));
   if(!Number.isFinite(age)||age<1)return json({error:'Password sign-in is temporarily unavailable.'},503);
   const name=email.split('@')[0];
   const token=await seal({sub:'supabase:'+account.id,email,name,siteUserId:siteIdentity(request),exp:Math.floor(Date.now()/1000)+age},env.APEX_SESSION_SECRET);
   const response=json({ok:true,user:{name,email}});
   response.headers.append('Set-Cookie',cookie(SESSION,token,age));
   return response;
  }catch{return json({error:'Password sign-in is temporarily unavailable.'},503);}
 }

 async function handle(request,env={}){
  const url=new URL(request.url),path=url.pathname;
  if(path==='/api/auth/me'&&request.method==='GET')return json({user:await user(request,env),passwordEnabled:configured(env),googleEnabled:false,emailEnabled:false});
  if(path==='/api/auth/config'&&request.method==='GET')return json({enabled:false,passwordEnabled:configured(env)});
  if(request.method==='POST'&&['/api/auth/password/login','/api/auth/password/signup'].includes(path))return passwordAuth(request,env,url);
  if(path==='/api/auth/signout'&&request.method==='POST'){
   if(request.headers.get('Origin')!==url.origin)return json({error:'Invalid request origin.'},403);
   const response=json({ok:true});
   for(const name of [SESSION,'__Host-apex_google_flow','__Host-apex_email_flow'])response.headers.append('Set-Cookie',cookie(name,'',0));
   return response;
  }
  if(path.startsWith('/api/auth/'))return json({error:'Not found'},404);
  return null;
 }
 return {handle,user,configured};
})();
