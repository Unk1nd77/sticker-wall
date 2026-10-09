// A player's own avatar, the part both clients share: where a picture is asked for, how a chosen file becomes the
// 32 by 32 points the server takes, and the panel in which a player chooses, buys and changes it.
// The file a player chooses never leaves the browser. It is drawn here, cut to a square from its middle and shrunk;
// what is sent is the colours of the points and nothing else (see worker/avatar.js). The price comes from the server
// with the account's state.
export const AVATAR_SIZE=32,AVATAR_CAT='/assets/stickers/cat-0.png';
const SIZE=AVATAR_SIZE,num=n=>Number(n||0).toLocaleString('ru-RU');

// --- showing a picture ------------------------------------------------------------------------------------------
// The address of an account's picture: the cat until the account shows one of its own (rev above 0). A picture never
// changes under its address, so the browser keeps it. One that did not come (taken off a moment ago, the address over
// its limit, no connection) is the cat for a minute, and is not asked for on every redraw of a tip meanwhile.
const RETRY_MS=60000,missed=new Map();
export function avatarUrl(owner,rev){
 if(!owner||!(rev>0))return AVATAR_CAT;
 const url=`/api/avatar?id=${encodeURIComponent(owner)}&v=${Math.floor(rev)}`;
 return missed.get(url)>Date.now()-RETRY_MS?AVATAR_CAT:url;
}
// What an <img> is told: its address, and whether the picture is a player's own (the stylesheets keep the points of
// those sharp where they are shown large).
export function showAvatar(img,owner,rev){const url=avatarUrl(owner,rev);if(img.getAttribute('src')!==url)img.setAttribute('src',url);img.dataset.avatar=url===AVATAR_CAT?'':'own';}
// A small picture for the line of a nick. Its box is set by the stylesheet in the size of the text around it, so the
// line does not move when the picture comes, or does not come.
export const avatarTag=(owner,rev,cls='nick-avatar')=>{const url=avatarUrl(owner,rev);return `<img class="${cls}" src="${url.replace(/&/g,'&amp;')}" alt="" data-avatar="${url===AVATAR_CAT?'':'own'}" decoding="async">`;};
// A picture that failed gives its place to the cat, wherever on the page it is.
if(typeof document!=='undefined')document.addEventListener('error',e=>{
 const img=e.target;if(img?.tagName!=='IMG'||img.dataset.avatar===undefined)return;
 const url=img.getAttribute('src');if(!url||url===AVATAR_CAT)return;
 if(missed.size>=500)missed.clear();missed.set(url,Date.now());
 img.dataset.avatar='';img.setAttribute('src',AVATAR_CAT);
},true);

// --- from a file to 32 by 32 points -------------------------------------------------------------------------------
// The picture is drawn on a square sheet whose side is 32 doubled as often as the picture allows, 1024 at most, and
// each of the 32 by 32 points is then the mean of the block of the sheet it stands for. A browser's own shrinking of
// a photo straight down to 32 points looks at a few points of thousands, and differs from browser to browser.
// A picture smaller than 32 points is enlarged point by point, without blur: it is drawn art already.
// What is see-through is laid on white, the colour of the wall the stickers are drawn for.
const SHEET=1024,PAPER='#fff',FILE_MAX=50*1024*1024;
export const UNREADABLE='Этот файл не открылся как картинка. Выбери другой: подойдёт JPG, PNG, GIF или WebP.',TOO_BIG='Файл больше 50 МБ. Выбери картинку поменьше.',
 GUARDED='Браузер не дал игре прочитать картинку: в нём включена защита от слежки. Разреши этому сайту доступ к canvas (значок в адресной строке) или открой игру в другом браузере.';
// rgba: the sheet, four bytes a point; side: its side, a multiple of 32. Returns three bytes a point, rows from the top.
export function averaged(rgba,side){
 const k=side/SIZE,n=k*k,out=new Uint8Array(SIZE*SIZE*3);
 for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){
  let r=0,g=0,b=0;
  for(let j=0;j<k;j++){let at=((y*k+j)*side+x*k)*4;for(let i=0;i<k;i++,at+=4){r+=rgba[at];g+=rgba[at+1];b+=rgba[at+2];}}
  const to=(y*SIZE+x)*3;out[to]=Math.round(r/n);out[to+1]=Math.round(g/n);out[to+2]=Math.round(b/n);
 }
 return out;
}
// The colours as the server takes them: base64 of the bytes, 4 096 characters.
export const packed=rgb=>{let text='';for(let i=0;i<rgb.length;i++)text+=String.fromCharCode(rgb[i]);return btoa(text);};
// The side of the sheet for a picture whose shorter side is `side`.
export const sheetSide=side=>{let size=SIZE;while(size*2<=Math.min(side,SHEET))size*=2;return size;};
// Some browsers keep a page from telling them apart by what they draw: a page that reads a canvas back gets a blank
// or scrambled sheet instead (Tor Browser, Firefox with resistFingerprinting, until the player allows the site). The
// player would then pay for a white or noisy square. So four points painted in a known colour are read back first;
// if they are not that colour, the player is told why instead. A guard that only nudges a colour by a step or two
// (Brave, Firefox's stricter tracking protection) passes, and averaging the blocks takes those steps out again.
function readable(){
 const sheet=document.createElement('canvas');sheet.width=sheet.height=2;
 const pen=sheet.getContext('2d');pen.fillStyle='rgb(30,144,200)';pen.fillRect(0,0,2,2);
 const d=pen.getImageData(0,0,2,2).data;
 for(let i=0;i<16;i+=4)if(Math.abs(d[i]-30)>8||Math.abs(d[i+1]-144)>8||Math.abs(d[i+2]-200)>8||d[i+3]!==255)return false;
 return true;
}
// A file as something that can be drawn. createImageBitmap reads it off the page's own thread, takes the first frame of
// an animation and turns a photo the way the camera was held; what it cannot read an <img> sometimes can (an SVG).
async function drawable(file){
 if(typeof createImageBitmap==='function')try{return await createImageBitmap(file);}catch{}
 const url=URL.createObjectURL(file),img=new Image();
 try{img.src=url;await img.decode();return img;}catch{throw Error(UNREADABLE);}finally{URL.revokeObjectURL(url);}
}
// The chosen file as {pixels, rgb}: the text that is sent and the same colours as bytes, for the preview. The preview
// is painted from these very bytes, so what the player sees before paying is what everyone will see after.
export async function shrink(file){
 if(file.size>FILE_MAX)throw Error(TOO_BIG);
 const source=await drawable(file),w=source.naturalWidth||source.width,h=source.naturalHeight||source.height;
 try{
  if(!(w>0&&h>0))throw Error(UNREADABLE);
  if(!readable())throw Error(GUARDED);
  const side=Math.min(w,h),size=sheetSide(side),sheet=document.createElement('canvas');sheet.width=sheet.height=size;
  const pen=sheet.getContext('2d',{willReadFrequently:true});
  pen.fillStyle=PAPER;pen.fillRect(0,0,size,size);pen.imageSmoothingEnabled=side>size;pen.imageSmoothingQuality='high';
  let rgba;
  // A picture the browser opened and cannot draw, or may not read back, is one more that did not open.
  try{pen.drawImage(source,Math.floor((w-side)/2),Math.floor((h-side)/2),side,side,0,0,size,size);rgba=pen.getImageData(0,0,size,size).data;}catch{throw Error(UNREADABLE);}
  const rgb=averaged(rgba,size);
  return {pixels:packed(rgb),rgb};
 }finally{source.close?.();}
}
// Paints the 32 by 32 points on a canvas of that size; the stylesheet decides how large it is shown.
export function paint(canvas,rgb){
 canvas.width=canvas.height=SIZE;
 const pen=canvas.getContext('2d'),image=pen.createImageData(SIZE,SIZE);
 for(let i=0,to=0;i<rgb.length;i+=3,to+=4){image.data[to]=rgb[i];image.data[to+1]=rgb[i+1];image.data[to+2]=rgb[i+2];image.data[to+3]=255;}
 pen.putImageData(image,0,0);
}

// --- the panel ----------------------------------------------------------------------------------------------------
// The words of the main client; the XP client gives its own for the ones it says differently.
export const AVATAR_WORDS={
 now:'Сейчас у тебя:',next:'Так будет выглядеть:',self:'в шапке',others:'на стене и в лидерах',pasted:'Наклеил',
 about:'Подойдёт любая картинка с устройства: игра сама уменьшит её до 32×32 точек. Сам файл никуда не отправляется.',
 price:p=>`◎ ${num(p)} один раз, потом менять бесплатно`,owned:'Аватарка куплена: менять её можно бесплатно.',
 short:(p,have)=>`Не хватает ◎ ${num(p-have)}: на счету ◎ ${num(have)}.`,
 pick:'Выбрать картинку',again:'Выбрать другую',buy:p=>`Купить за ◎ ${num(p)}`,set:'Поставить эту картинку',poor:'Недостаточно монет',cat:'Вернуть кота',wait:'Секунду…',opening:'Открываю картинку…',
 doubt:'Связь пропала, и неизвестно, прошло ли действие. Кнопки включатся, когда сервер ответит.',
 bought:p=>`Аватарка твоя: списано ◎ ${num(p)}. Менять её теперь можно бесплатно.`,changed:'Аватарка обновлена.',back:'Кот вернулся. Покупка осталась: свою картинку можно поставить снова бесплатно.',
 boughtTitle:'Аватарка куплена',changedTitle:'Аватарка изменена',backTitle:'Кот вернулся',failTitle:'Аватарка не изменена'};
// Draws the panel into `box` and keeps it in step with the account, like the save panel (save.js).
// send(body): the client's own action call for /api/avatar; its answer is an account answer and comes back here
// through update(). told(text,title) says that something was done, failed(error,title) that the server refused or
// did not answer: each client says it its own way. shown({owner,rev}) runs when the avatar the account shows changes.
// guestNote(): what the confirm button says while this browser has no account yet. words: this client's own words.
// shrinkFile: the way from a file to points, for the tests.
export function avatarPanel(box,{send,told,failed,shown,guestNote,words,shrinkFile=shrink}){
 const w={...AVATAR_WORDS,...words};
 // doubt: a request of this panel was lost on the way (send threw a TypeError, as the clients' action() does after two
 // tries): nobody here knows whether the avatar was bought or changed. Until the account has been read again the
 // buttons stay off: the panel went on offering «Купить» for a picture already paid for, and a press on it, though
 // it charged nothing twice, set the picture once more and used up one of the day's changes.
 let s={owner:'',nick:'',balance:0,guest:true,rev:0,bought:false,price:0},chosen=null,mine=null,busy=false,doubt=false,opening=0,note='';
 const add=(to,tag,cls,text='')=>{const el=document.createElement(tag);el.className=cls;if(text)el.textContent=text;to.append(el);return el;};
 const button=(to,cls,text,press,off=false)=>{const el=add(to,'button',cls,text);el.type='button';el.disabled=busy||doubt||off;el.onclick=press;return el;};
 // The picture in one of its places: the points just chosen, the points this page itself set a moment ago (no
 // request for what it already holds), or the account's picture from the server.
 const picture=(to,cls)=>{
  const rgb=chosen?.rgb||(mine&&mine.rev===s.rev?mine.rgb:null);
  if(rgb){const el=add(to,'canvas',cls);el.dataset.avatar='own';paint(el,rgb);return el;}
  const el=add(to,'img',cls);el.alt='';showAvatar(el,s.owner,s.rev);return el;
 };
 // One file input for the life of the panel, outside the part that is redrawn: a redraw must not close the chooser.
 const input=document.createElement('input');input.type='file';input.accept='image/*';input.hidden=true;input.className='avatar-file';
 input.onchange=async()=>{
  const file=input.files?.[0];input.value='';if(!file||busy||doubt)return;
  const turn=++opening;note=w.opening;draw();
  try{const made=await shrinkFile(file);if(turn!==opening)return;chosen=made;note='';}
  catch(e){if(turn!==opening)return;note=e?.message||UNREADABLE;}
  draw();
 };
 async function run(body,done){
  if(busy||doubt)return;busy=true;note='';draw();
  try{
   const sent=chosen,d=await send(body);
   if(body.pixels&&d.avatar?.rev===d.set)mine={rev:d.set,rgb:sent.rgb};
   chosen=null;busy=false;draw();done(d);
  }catch(e){busy=false;doubt=e instanceof TypeError;draw();failed(e,w.failTitle);}
 }
 function draw(){
  box.textContent='';
  const stage=add(box,'div','avatar-stage');
  picture(add(stage,'div','avatar-large'),'avatar-pic');
  const seen=add(stage,'div','avatar-seen');add(seen,'p','avatar-caption',chosen?w.next:w.now);
  // The sizes it is really shown at: the player's own corner of the page, and the line of a nick.
  const self=add(seen,'p','avatar-sample avatar-sample-self');picture(add(self,'span','avatar'),'');add(self,'small','',w.self);
  const line=add(seen,'p','avatar-sample avatar-sample-nick');add(line,'span','',w.pasted+' ');picture(line,'nick-avatar');add(line,'b','',s.nick||'Игрок');add(line,'small','',w.others);
  add(box,'p','avatar-text',w.about);
  const short=!s.bought&&s.balance<s.price;
  add(box,'p','avatar-price'+(s.bought?' owned':''),s.bought?w.owned:w.price(s.price));
  if(short&&!s.guest)add(box,'p','avatar-short',w.short(s.price,s.balance));
  // What is said about the last press and the buttons stand together at the foot: on a screen too low for the whole
  // panel the stylesheet keeps the foot in sight while the rest scrolls under it.
  const foot=add(box,'div','avatar-foot'),text=busy?w.wait:doubt?w.doubt:note;
  if(text){const said=add(foot,'p','avatar-note'+(busy||doubt||text===w.opening?'':' bad'),text);said.setAttribute('role','status');}
  const row=add(foot,'div','avatar-actions');
  button(row,chosen?'avatar-pick':'avatar-pick main',chosen?w.again:w.pick,()=>input.click());
  if(chosen)button(row,'avatar-go main',s.guest?guestNote?.()||w.wait:short?w.poor:s.bought?w.set:w.buy(s.price),()=>run({pixels:chosen.pixels},d=>told(d.paid>0?w.bought(d.paid):w.changed,d.paid>0?w.boughtTitle:w.changedTitle)),s.guest||short);
  if(s.rev>0)button(row,'avatar-cat',w.cat,()=>run({reset:true},()=>told(w.back,w.backTitle)));
  box.append(input);
 }
 const visible=()=>box.isConnected&&box.offsetParent!==null;
 return {
  // Takes any account answer: the state, a join, an action. Only what it carries is taken.
  update(d){
   if(!d)return;
   const next={...s};
   if(d.owner){next.owner=d.owner;next.guest=!!d.guest;}
   if(d.nick!==undefined)next.nick=d.nick;if(d.balance!==undefined)next.balance=d.balance;
   if(d.avatar)Object.assign(next,{rev:d.avatar.rev||0,bought:!!d.avatar.bought,price:d.avatar.price||0});
   const same=Object.keys(next).every(k=>next[k]===s[k]),face=next.owner!==s.owner||next.rev!==s.rev;
   // The avatar changed and not by a press here that is still waiting for its answer (another device, or a request
   // of this page whose answer was lost): what the account shows now is shown, not a choice made before that.
   if(face&&!busy)chosen=null;
   // A whole reading of the account (the state: it alone says whether progress is saved) ends the doubt: what it
   // says of the avatar is what the buttons now offer.
   const read=doubt&&d.linked!==undefined;if(read)doubt=false;
   s=next;if(face)shown?.({owner:s.owner,rev:s.rev});
   if((!same||read)&&visible())draw();
  },
  // Call when the panel comes on screen: it starts from the avatar the account shows, with nothing chosen.
  show(){chosen=null;note='';opening++;draw();},
  get rev(){return s.rev;}
 };
}
