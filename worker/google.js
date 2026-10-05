// Sign-in with Google: checks the ID token (a JWT) that Google Identity Services hands to the browser.
// Only the public client id is involved, there is no client secret. The one thing taken from a token is `sub`.
export const GOOGLE_CERTS='https://www.googleapis.com/oauth2/v3/certs',GOOGLE_ISSUERS=['accounts.google.com','https://accounts.google.com'];
// Placeholders to tune: how often an unknown key id may trigger a re-read of Google's keys, the clock difference
// forgiven on "issued at" / "not before" (never on expiry), and the longest token read at all.
export const KEYS_REFRESH_MS=60000,CLOCK_SKEW_S=60,TOKEN_MAX=4096;
// reason: 'token' is a token that must not be trusted, 'keys' is Google's key set being unreachable.
const reject=(reason,detail)=>{throw Object.assign(new Error('Google sign-in: '+detail),{google:reason});};
const bytes=part=>Uint8Array.from(atob(part.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const object=part=>{try{const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes(part)));return v&&typeof v==='object'&&!Array.isArray(v)?v:null;}catch{return null;}};
// Google's signing keys by key id, kept by this instance. Google rotates them, so a key id that is not here
// re-reads the set, but not more often than KEYS_REFRESH_MS: made-up key ids cannot make the worker hammer Google.
let keys=new Map(),keysFrom='',keysAt=0,loading=null;
async function load(url,now){
 const r=await fetch(url,{headers:{Accept:'application/json'}});if(!r.ok)throw Error('status '+r.status);
 const next=new Map();
 for(const k of (await r.json()).keys||[])if(k&&k.kty==='RSA'&&typeof k.kid==='string'&&(!k.use||k.use==='sig')&&(!k.alg||k.alg==='RS256'))
  next.set(k.kid,await crypto.subtle.importKey('jwk',{kty:'RSA',n:k.n,e:k.e,alg:'RS256',ext:true},{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']).catch(()=>null));
 keys=next;keysFrom=url;keysAt=now;
}
async function keyFor(kid,url,now){
 if(keysFrom!==url){keys=new Map();keysFrom=url;keysAt=0;}
 if(!keys.get(kid)&&(!keys.size||now-keysAt>=KEYS_REFRESH_MS)){
  loading??=load(url,now).finally(()=>{loading=null;});
  try{await loading;}catch(e){if(!keys.size)reject('keys',e.message);}
 }
 return keys.get(kid)||null;
}
// Resolves with Google's stable subject id, or throws. `now` is real time in milliseconds, never the game clock.
export async function googleSubject(token,clientId,{now=Date.now(),certs=GOOGLE_CERTS}={}){
 if(typeof token!=='string'||!token||token.length>TOKEN_MAX)reject('token','no token');
 const parts=token.split('.');if(parts.length!==3||parts.some(p=>!/^[A-Za-z0-9_-]+$/.test(p)))reject('token','not a JWT');
 const head=object(parts[0]),claims=object(parts[1]);if(!head||!claims)reject('token','unreadable');
 // The algorithm is fixed here, never taken from the token: "none" and the symmetric ones stop at this line.
 if(head.alg!=='RS256'||typeof head.kid!=='string'||!head.kid||head.kid.length>200)reject('token','algorithm');
 const key=await keyFor(head.kid,certs,now);if(!key)reject('token','unknown key');
 let signature;try{signature=bytes(parts[2]);}catch{reject('token','signature');}
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,signature,new TextEncoder().encode(parts[0]+'.'+parts[1])))reject('token','signature');
 const seconds=now/1000;
 if(!GOOGLE_ISSUERS.includes(claims.iss))reject('token','issuer');
 if(typeof clientId!=='string'||!clientId||claims.aud!==clientId)reject('token','audience');
 if(typeof claims.exp!=='number'||!(claims.exp>seconds))reject('token','expired');
 for(const start of [claims.iat,claims.nbf])if(start!==undefined&&!(typeof start==='number'&&start<=seconds+CLOCK_SKEW_S))reject('token','not valid yet');
 if(typeof claims.sub!=='string'||!/^[\x21-\x7e]{1,255}$/.test(claims.sub))reject('token','subject');
 return claims.sub;
}
