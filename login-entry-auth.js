(()=>{
 const $=selector=>document.querySelector(selector);
 const form=$('#password-signin'),email=$('#signin-email'),password=$('#signin-password');
 const submit=$('#password-submit'),switchMode=$('#password-mode'),retry=$('#retry-login');
 const returnTo=APEXEntry.safeNext(new URLSearchParams(location.search).get('next'));
 document.querySelectorAll('[data-return]').forEach(link=>link.href=APEXEntry.loadingUrl(returnTo));

 let signup=false,available=false;
 function status(message,error=false){
  const node=$('#login-status');
  node.textContent=message;
  node.classList.toggle('error',error);
 }
 function mode(create){
  signup=create;
  password.autocomplete=create?'new-password':'current-password';
  password.minLength=create?12:1;
  password.value='';
  submit.textContent=create?'Create account':'Sign in';
  switchMode.textContent=create?'Back to sign in':'Create an APEX account';
  status(create?'Choose an APEX password with at least 12 characters.':'');
 }
 retry.onclick=()=>location.reload();
 switchMode.onclick=()=>mode(!signup);
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!available||submit.disabled)return;
  const address=email.value.trim();
  if(!/^[^@]+@gmail\.com$/i.test(address)){
   status('Enter a Gmail address ending in @gmail.com.',true);
   email.focus();
   return;
  }
  submit.disabled=switchMode.disabled=true;
  status(signup?'Creating your account…':'Signing in…');
  try{
   const response=await fetch('/api/auth/password/'+(signup?'signup':'login'),{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:address,password:password.value}),signal:AbortSignal.timeout(12000)
   });
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Sign-in is temporarily unavailable.');
   if(result.confirmationRequired){
    mode(false);
    status('Check Gmail for your one-time account confirmation. Then sign in here with your APEX password.');
    return;
   }
   location.assign(APEXEntry.loadingUrl(returnTo));
  }catch(error){
   password.value='';
   status(error.name==='TimeoutError'?'The request timed out. Please try again.':error.message,true);
   password.focus();
  }finally{submit.disabled=switchMode.disabled=false;}
 };
 $('#signout').onclick=async()=>{
  const button=$('#signout');
  button.disabled=true;
  try{
   const response=await fetch('/api/auth/signout',{method:'POST'});
   if(!response.ok)throw Error();
   location.reload();
  }catch{
   button.disabled=false;
   button.textContent='Could not sign out. Try again.';
  }
 };
 (async()=>{
  try{
   const response=await fetch('/api/auth/me',{cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw Error();
   const result=await response.json();
   if(result.user){
    $('#signin-panel').hidden=true;
    $('#signedin-panel').hidden=false;
    $('#signed-name').textContent='Welcome, '+result.user.name+'.';
    $('#signed-email').textContent=result.user.email;
    $('#signed-avatar').textContent=result.user.name.charAt(0).toUpperCase();
    return;
   }
   available=result.passwordEnabled===true;
   submit.disabled=switchMode.disabled=!available;
   status(available?'':'Sign-in is temporarily unavailable. You can still explore APEX.');
  }catch{
   retry.hidden=false;
   status('Sign-in is temporarily unavailable. Please try again.',true);
  }
 })();
})();
