import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// The panel from public/save.js on a stand-in page: just enough of the DOM for it to draw into, and a stand-in for
// Google's script that remembers the page's callback, so a "sign-in" can be delivered by hand.
class El{
 constructor(tag){this.tag=tag;this.kids=[];this.className='';this.text='';this.isConnected=true;this.offsetParent={};this.disabled=false;}
 set textContent(v){this.kids=[];this.text=String(v);}
 get textContent(){return this.text+this.kids.map(k=>k.textContent).join('');}
 append(...list){for(const k of list)if(typeof k!=='string')this.kids.push(k);}
 remove(){}
 find(cls){for(const k of this.kids){if(k.className.split(' ').includes(cls))return k;const deep=k.find(cls);if(deep)return deep;}return null;}
}
const gis={inits:[],buttons:0,initialize(o){this.inits.push(o);},renderButton(){this.buttons++;}};
let scripts=0;
globalThis.window=globalThis;
globalThis.document={createElement:tag=>new El(tag),head:{append(script){scripts++;globalThis.google={accounts:{id:gis}};queueMicrotask(()=>script.onload());}}};
const store=new Map();globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))};
const {savePanel,hintDue,worthSaving}=await import('../public/save.js');
const settle=()=>new Promise(r=>setTimeout(r,5));

test('the panel offers Google only when shown, asks before leaving a guest behind, and offers sign-out',async()=>{
 const box=new El('div'),calls=[],changes=[],states=[];let answer;
 const pane=savePanel(box,{api:async(path,body)=>{calls.push([path,body]);return answer(body);},changed:async(d,how)=>{changes.push(how);if(d)pane.update(d);},state:s=>states.push(s)});
 // Feature off: nothing drawn, and answers without sign-in fields (a placement, a drop) are ignored.
 pane.update({balance:5});pane.update({linked:false,signedIn:false});await settle();
 assert.equal(box.kids.length,0);assert.equal(scripts,0);assert.equal(states.at(-1).clientId,'');
 // Off screen: the state is known to the entry button, but Google's script is not fetched.
 box.offsetParent=null;pane.update({googleClientId:'cid',linked:false,signedIn:false});await settle();
 assert.equal(scripts,0);assert.equal(states.at(-1).clientId,'cid');
 box.offsetParent={};pane.show();await settle();
 assert.equal(scripts,1);assert.equal(gis.inits.length,1);assert.equal(gis.inits[0].client_id,'cid');assert.equal(gis.buttons,1);assert.ok(box.find('save-google'));
 // Google answers with a token; the server says this guest has something to lose.
 answer=body=>body.confirm?{googleClientId:'cid',linked:true,signedIn:true,nick:'Старый'}:{confirm:true,guest:{nick:'Гость_1',placed:3,spent:199}};
 gis.inits[0].callback({credential:'token-1'});await settle();
 assert.deepEqual(calls,[['login/google',{credential:'token-1'}]]);assert.deepEqual(changes,[]);
 assert.match(box.textContent,/Гость_1/);assert.match(box.textContent,/стикеров на стене: 3/);assert.match(box.textContent,/потрачено монет: 199/);assert.match(box.textContent,/не перенесётся/);
 // "Stay": nothing is sent, the button is back.
 box.find('save-stay').onclick();await settle();assert.equal(calls.length,1);assert.ok(box.find('save-google'));
 gis.inits[0].callback({credential:'token-2'});await settle();box.find('save-go').onclick();await settle();
 assert.deepEqual(calls.slice(1),[['login/google',{credential:'token-2'}],['login/google',{credential:'token-2',confirm:true}]]);assert.deepEqual(changes,['in']);
 assert.match(box.textContent,/Прогресс сохранён/);assert.ok(!box.find('save-google'));assert.equal(states.at(-1).linked,true);
 // A token arriving while already saved goes nowhere.
 gis.inits[0].callback({credential:'token-3'});await settle();assert.equal(calls.length,3);
 // Sign-out is offered because this browser came in by signing in.
 answer=()=>({ok:true});box.find('save-out').onclick();await settle();
 assert.deepEqual(calls.at(-1),['logout',{}]);assert.deepEqual(changes,['in','out']);
 // The browser the account was made in can leave it too, and is told it starts anew; either one can sign out everywhere.
 pane.update({googleClientId:'cid',linked:false,signedIn:false});pane.update({googleClientId:'cid',linked:true,signedIn:true});await settle();
 assert.match(box.textContent,/вернётся к своему гостевому прогрессу/);assert.ok(box.find('save-out')&&box.find('save-out-all'));
 pane.update({googleClientId:'cid',linked:true,signedIn:false});await settle();
 assert.match(box.textContent,/Прогресс сохранён/);assert.match(box.textContent,/новая гостевая игра/);
 box.find('save-out').onclick();await settle();assert.deepEqual(calls.at(-1),['logout',{}]);assert.deepEqual(changes,['in','out','out']);
 pane.update({googleClientId:'cid',linked:true,signedIn:false});await settle();
 box.find('save-out-all').onclick();await settle();assert.deepEqual(calls.at(-1),['logout',{everywhere:true}]);assert.deepEqual(changes,['in','out','out','out']);
 // A server refusal is shown in the panel, in the server's words.
 pane.update({googleClientId:'cid',linked:false,signedIn:false});await settle();answer=()=>{throw Error('Google не подтвердил вход. Попробуй войти ещё раз.');};
 gis.inits[0].callback({credential:'bad'});await settle();assert.match(box.find('save-error').textContent,/Google не подтвердил вход/);
 assert.equal(scripts,1);assert.equal(gis.inits.length,1);
});

test('a saved account in a window of its own is offered «Готово» before the two ways out; a panel without a window is not',async()=>{
 const box=new El('div');let closed=0;
 const pane=savePanel(box,{api:async()=>({}),changed:async()=>{},close:()=>closed++});
 pane.update({googleClientId:'cid',linked:false,signedIn:false});await settle();assert.ok(!box.find('save-close'));
 pane.update({googleClientId:'cid',linked:true,signedIn:true});await settle();
 // The stand-in page keeps a button both where it was made and in the row it was moved to, hence the Set.
 const order=new Set();(function walk(el){for(const k of el.kids){if(k.tag==='button')order.add(k.className);walk(k);}})(box);
 assert.deepEqual([...order],['save-close','save-out','save-out-all']);assert.equal(box.find('save-close').textContent,'Готово');
 box.find('save-close').onclick();assert.equal(closed,1);
 const bare=new El('div'),inline=savePanel(bare,{api:async()=>({}),changed:async()=>{}});
 inline.update({googleClientId:'cid',linked:true,signedIn:true});await settle();assert.ok(!bare.find('save-close'));assert.ok(bare.find('save-out'));
});

test('the entry button is told when this browser has held a saved account before, and both clients word it as a way in and out',async()=>{
 store.clear();const box=new El('div'),states=[];
 const pane=savePanel(box,{api:async()=>({}),changed:async()=>{},state:s=>states.push(s)});
 pane.update({googleClientId:'cid',linked:false,signedIn:false});assert.equal(states.at(-1).known,false);
 pane.update({googleClientId:'cid',linked:true,signedIn:true});assert.equal(states.at(-1).known,true);
 // Signed out: a guest again, but not a newcomer.
 pane.update({googleClientId:'cid',linked:false,signedIn:false});assert.deepEqual([states.at(-1).linked,states.at(-1).known],[false,true]);
 // Another panel in the same browser, later: the mark is still there.
 const later=[];savePanel(new El('div'),{api:async()=>({}),changed:async()=>{},state:s=>later.push(s)}).update({googleClientId:'cid',linked:false,signedIn:false});
 assert.equal(later.at(-1).known,true);
 const app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8');
 assert.match(app,/s\.linked\?'Выйти':s\.known\?'Войти':'Сохранить прогресс'/);assert.match(xp,/s\.linked\?'Выйти из аккаунта Google':s\.known\?'Войти через Google':'Сохранить прогресс'/);
 assert.ok(!/textContent=s\.linked\?'Прогресс сохранён'/.test(app+xp));
});

test('reminders: rare or better only, once a day per kind, never without storage',()=>{
 assert.deepEqual(['common','rare','epic','legendary','mythic',undefined].map(worthSaving),[false,true,true,true,true,false]);
 assert.equal(hintDue('drop'),true);assert.equal(hintDue('drop'),false);assert.equal(hintDue('return'),true);assert.equal(hintDue('return'),false);
 store.set('sw-save-drop','2020-01-01');assert.equal(hintDue('drop'),true);
 globalThis.localStorage={getItem(){throw Error('blocked');},setItem(){}};assert.equal(hintDue('other'),false);
});

test('main client: the entry in the header is named by its words at every width, and shows the short ones where the header has room',async()=>{
 const app=await readFile('public/app.js','utf8'),html=await readFile('public/index.html','utf8'),css=await readFile('public/wallfirst.css','utf8');
 // What the page does when the panel reports its state, on a stand-in button.
 const a=app.indexOf('state:s=>{save=s;'),b=app.indexOf('},\n changed:',a);assert.ok(a>0&&b>a);
 const classes=new Set(),button={hidden:true,title:'',attrs:{},classList:{toggle:(c,on)=>on?classes.add(c):classes.delete(c)},setAttribute(n,v){this.attrs[n]=v;}},label={textContent:''};
 const report=new Function('$','let save;return '+app.slice(a+6,b+1))(id=>id==='#saveButton'?button:id==='#saveLabel'?label:assert.fail(id));
 const shown=s=>{report({clientId:'google',linked:false,known:false,signedIn:false,...s});return {words:label.textContent,name:button.attrs['aria-label'],brief:classes.has('brief'),saved:classes.has('saved'),hidden:button.hidden,hint:button.title};};
 assert.deepEqual(shown({}),{words:'Сохранить прогресс',name:'Сохранить прогресс',brief:false,saved:false,hidden:false,hint:'Сохранить прогресс через Google'});
 assert.deepEqual(shown({known:true}),{words:'Войти',name:'Войти',brief:true,saved:false,hidden:false,hint:'Войти в сохранённый аккаунт через Google'});
 assert.deepEqual(shown({linked:true,known:true}),{words:'Выйти',name:'Выйти',brief:true,saved:true,hidden:false,hint:'Прогресс сохранён в аккаунте Google. Здесь можно выйти из него'});
 assert.equal(shown({clientId:''}).hidden,true,'No sign-in offered by the server: no entry');
 // Before the script has spoken the button has a name too: only its sign may be in sight.
 assert.match(html,/<button class="save-button" aria-label="Сохранить прогресс" id="saveButton" hidden><span aria-hidden="true">☁<\/span><b id="saveLabel">Сохранить прогресс<\/b><\/button>/);
 // Below 1500 the long words give way to the sign, as before; the short ones stand in the sign's place where the
 // header has room: a wide phone, a tablet and a phone held sideways, a desktop from 1081 up.
 assert.match(css,/@media\(max-width:1500px\)\{\.save-button b\{display:none\}\.save-button\{font-size:15px\}\}/);
 assert.match(css,/@media\(min-width:410px\) and \(max-width:480px\),\(min-width:560px\) and \(max-width:900px\),\(min-width:1081px\) and \(max-width:1500px\)\{\.save-button\.brief b\{display:inline;font-size:12px\}\.save-button\.brief span\{display:none\}\}/);
 // A nick longer than any the game gives yields the points the word takes; one the game gives (89 points at most are drawn of «Слово_1234») is never cut for it.
 const caps=[...css.matchAll(/\.mini-profile:has\(\.save-button\.brief:not\(\[hidden\]\)\) \.nick-button strong\{max-width:(\d+)px\}/g)].map(m=>Number(m[1]));
 assert.deepEqual(caps,[124,94,90]);assert.ok(caps.every(px=>px>=90));
});

test('both clients carry the entry, the panel and the two reminders, and the page ids exist',async()=>{
 const app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8'),html=await readFile('public/index.html','utf8'),xpHtml=await readFile('public/xp.html','utf8');
 for(const src of [app,xp]){assert.match(src,/import \{savePanel,hintDue(,worthSaving)?\} from '\.\/save\.js'/);assert.match(src,/hintDue\('return'\)/);assert.match(src,/\.update\(d\)/);}
 // The case dialog of the main client has no link to saving (the owner's word of 13 October 2026); XP keeps its balloon.
 assert.doesNotMatch(app,/hintDue\('drop'\)|save-inline/);assert.match(xp,/hintDue\('drop'\)/);
 for(const id of ['saveButton','saveLabel','saveDialog','saveClose','savePanel'])assert.ok(html.includes(`id="${id}"`),id);
 for(const id of ['saveItem','saveItemText','w-save','savePanel','loginSave','loginSavePanel'])assert.ok(xpHtml.includes(`id="${id}"`),id);
 // Hidden until the server offers sign-in.
 assert.match(html,/id="saveButton" hidden/);assert.match(xpHtml,/id="saveItem" hidden/);assert.match(xpHtml,/id="loginSave" hidden/);
 // The panel builds its text with textContent only: a nickname from the server never becomes markup.
 assert.ok(!/innerHTML/.test(await readFile('public/save.js','utf8')));
});

test('the panel carries a small plain link to the privacy page, in every state it has',async()=>{
 const box=new El('div'),pane=savePanel(box,{api:async()=>({}),changed:async d=>{if(d)pane.update(d);}});
 // Sign-in is not offered: nothing is drawn, the link included.
 pane.update({linked:false,signedIn:false});pane.show();await settle();assert.equal(box.find('save-privacy'),null);
 for(const state of [{linked:false,signedIn:false},{linked:true,signedIn:true},{linked:true,signedIn:false}]){
  pane.update({googleClientId:'cid',...state});pane.show();await settle();
  const links=box.kids.filter(k=>k.className.split(' ').includes('save-privacy'));
  assert.equal(links.length,1,JSON.stringify(state));
  const [link]=links;
  assert.equal(link.tag,'a');assert.equal(link.textContent,'Приватность');assert.equal(link.href,'/privacy');
  // It opens beside the game, not in place of it, and the page it opens learns nothing of the one it came from.
  assert.equal(link.target,'_blank');assert.equal(link.rel,'noopener');
  // It wears the class of the panel's small note, which both clients already style: the panel keeps its look.
  assert.ok(link.className.split(' ').includes('save-note'));
 }
 for(const file of ['public/wallfirst.css','public/xp.css'])assert.match(await readFile(file,'utf8'),/\.save-panel \.save-note\{/,file);
 assert.match(await readFile('public/privacy.html','utf8'),/<h1>Приватность<\/h1>/);
});
