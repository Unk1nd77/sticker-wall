// The bots' mail: every address <name>@bots.memesticker.win sends and receives through Resend, with no mailbox to
// make first (the domain is set up in Resend for both).
//
//   npm run mail -- send 3 someone@example.com "Тема" "Текст письма"   sends a letter from bot3@bots.memesticker.win
//   npm run mail -- read 3                                             shows the last 10 letters that came to bot3
//   npm run mail -- read 3 25                                          the last 25
//
// The bot is a number (3 → bot3) or a whole name (bot3, support). The key is RESEND_API_KEY from the environment or
// from .dev.vars (which git does not keep); the owner writes it there himself.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const DOMAIN='bots.memesticker.win';
const API='https://api.resend.com';

// "3" → "bot3@bots.memesticker.win"; "support" → "support@bots.memesticker.win".
export function botAddress(bot){
 const name=String(bot||'').trim().toLowerCase(),local=/^\d+$/.test(name)?`bot${name}`:name;
 if(!/^[a-z0-9][a-z0-9._-]*$/.test(local))throw new Error(`Не понял, какой бот: «${bot}». Нужен номер (3) или имя (bot3).`);
 return `${local}@${DOMAIN}`;
}
// Whether a received letter was sent to this address (in To, Cc or Bcc, bare or as "Name <address>"), ignoring case.
export const sentTo=(letter,address)=>[letter.to,letter.cc,letter.bcc].flat().filter(Boolean)
 .some(a=>{const s=String(a).trim().toLowerCase();return (s.match(/<([^>]+)>/)?.[1]??s).trim()===address;});

function apiKey(){
 if(process.env.RESEND_API_KEY)return process.env.RESEND_API_KEY.trim();
 try{
  const line=readFileSync(new URL('../.dev.vars',import.meta.url),'utf8').split('\n').find(l=>l.startsWith('RESEND_API_KEY='));
  if(line)return line.slice('RESEND_API_KEY='.length).trim().replace(/^"(.*)"$/,'$1');
 }catch{}
 throw new Error('Нет ключа: впиши строку RESEND_API_KEY=… в файл .dev.vars в папке проекта.');
}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
// Resend lets a key make 2 requests a second; a refusal for speed is waited out and asked again.
async function resend(key,pathname,options={}){
 for(let attempt=0;;attempt++){
  const response=await fetch(API+pathname,{...options,headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json',...options.headers}});
  if(response.status===429&&attempt<5){await pause(1000);continue;}
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(`Resend ответил ${response.status}: ${body.message||body.name||'без объяснений'}`);
  return body;
 }
}

export async function send(key,bot,to,subject,text){
 const from=botAddress(bot);
 const sent=await resend(key,'/emails',{method:'POST',body:JSON.stringify({from:`${from.split('@')[0]} <${from}>`,to:[to],subject,text})});
 return {from,id:sent.id};
}

// The newest letters to the bot, newest first, each with its text. Resend keeps one list for the whole domain, so it
// is read page by page (100 at a time, at most 10 pages) until enough of this bot's letters are found.
export async function read(key,bot,count=10){
 const address=botAddress(bot),found=[];
 let after=null;
 for(let page=0;page<10&&found.length<count;page++){
  const list=await resend(key,`/emails/receiving?limit=100${after?`&after=${after}`:''}`);
  const letters=list.data||[];
  found.push(...letters.filter(l=>sentTo(l,address)));
  if(!list.has_more||!letters.length)break;
  after=letters.at(-1).id;
 }
 const out=[];
 for(const letter of found.slice(0,count)){
  out.push(await resend(key,`/emails/receiving/${letter.id}`));
  await pause(500);
 }
 return {address,letters:out};
}

const plain=html=>String(html||'').replace(/<(script|style)[\s\S]*?<\/\1>/gi,'').replace(/<br\s*\/?>|<\/p>/gi,'\n')
 .replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&')
 .replace(/\n{3,}/g,'\n\n').trim();

// 1 письмо, 2 письма, 5 писем, 11 писем, 21 письмо.
export const letterWord=n=>n%10===1&&n%100!==11?'письмо':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'письма':'писем';

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const [command,bot,...rest]=process.argv.slice(2);
 try{
  if(command==='send'&&rest.length>=3){
   const [to,subject,...text]=rest;
   const {from,id}=await send(apiKey(),bot,to,subject,text.join(' '));
   console.log(`Отправлено от ${from} на ${to} (id ${id}).`);
  }else if(command==='read'&&bot){
   const {address,letters}=await read(apiKey(),bot,Math.max(1,Number(rest[0])||10));
   if(!letters.length)console.log(`У ${address} писем нет.`);
   for(const l of letters){
    console.log(`\n── ${new Date(l.created_at).toLocaleString('ru-RU')} · от ${l.from}\n   Тема: ${l.subject||'(без темы)'}\n`);
    console.log((l.text||plain(l.html)||'(пустое письмо)').trim());
   }
   if(letters.length)console.log(`\n(${letters.length} ${letterWord(letters.length)} для ${address}, новые сверху)`);
  }else{
   console.log('Как пользоваться:\n  npm run mail -- send 3 кому@почта.ру "Тема" "Текст"\n  npm run mail -- read 3 [сколько]');
   process.exitCode=1;
  }
 }catch(error){
  console.error(error.message);
  process.exitCode=1;
 }
}
