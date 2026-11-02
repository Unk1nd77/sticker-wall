import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

// The browser's Back and Forward in the main client. The page's own code (the part of app.js that writes and reads the
// browser's history) is run on a stand-in browser: a list of entries that behaves as a real one does where it matters
// here. pushState drops what was ahead; back(), forward() and go() land later, as a task of their own, and then
// `popstate` is heard; a dialog's `close` is heard later than close() as well.
const app=await readFile('public/app.js','utf8'),html=await readFile('public/index.html','utf8'),xp=await readFile('public/xp.html','utf8'),css=await readFile('public/wallfirst.css','utf8');
const piece=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a+1);assert.ok(a>=0&&b>a,`The page still has the code between «${from}» and «${to}»`);return app.slice(a,b);};
const line=from=>piece(from,'\n');
const CODE=[line("function setTab(name){"),line("function wholeCatalog(){"),line("function browseCollection(id){"),line("dialog.addEventListener('close',"),piece("const TABS=[","// The player is looking at this window again")].join('\n');
const DIALOGS=['caseDialog','rulesDialog','leadersDialog','reportDialog','saveDialog','questsDialog','payDialog','avatarDialog'],COLLECTIONS=['pepe-1','doge-1'];

// entries: what the browser already holds when the page loads (a reload, a return from another site); at: where it stands.
function page({url='/',entries=[{state:null,url}],at=entries.length-1,collections=COLLECTIONS,signIn=true,refuse=false}={}){
 const list=entries.map(e=>({state:e.state,url:e.url})),tasks=[],pops=[],writes=[],shown=[],opened=[];let now=1000,pressing=false,refusing=refuse,deaf=false;
 const where=()=>new URL(list[at].url,'https://game.test');
 const land=to=>{if(to<0||to>=list.length||to===at)return;at=to;for(const fn of pops)fn({state:list[at].state});};
 const history={get state(){return list[at].state;},get length(){return list.length;},
  pushState(s,_,u){if(refusing)throw new DOMException('too many','SecurityError');writes.push({how:'push',pressing,u});list.splice(at+1);list.push({state:structuredClone(s),url:u});at++;},
  replaceState(s,_,u){if(refusing)throw new DOMException('too many','SecurityError');writes.push({how:'replace',pressing,u});list[at]={state:structuredClone(s),url:u};},
  go(n){assert.notEqual(n,0,'go(0) would reload the page');if(!deaf)tasks.push(()=>land(at+n));},back(){this.go(-1);},forward(){this.go(1);}};
 const location={get pathname(){return where().pathname;},get search(){return where().search;},get hash(){return where().hash;}};
 const dialogs=Object.fromEntries(DIALOGS.map(id=>[id,{id,open:false,heard:[],showModal(){assert.equal(this.open,false,id+' is not opened twice');this.open=true;},close(){if(!this.open)return;this.open=false;tasks.push(()=>this.heard.forEach(fn=>fn()));},addEventListener(type,fn){if(type==='close')this.heard.push(fn);}}]));
 const all=Object.values(dialogs),box={v:'',get value(){return this.v;},set value(v){this.v=v===''||collections.includes(v)?v:'';}},fields={catalogCollection:box,catalogSearch:{value:''},catalogRarity:{value:''}};
 const context={history,location,performance:{now:()=>now},structuredClone,window:{addEventListener:(type,fn)=>{if(type==='popstate')pops.push(fn);}},
  document:{querySelectorAll:sel=>sel==='dialog'?all:all.filter(d=>d.open),getElementById:id=>dialogs[id]||null},
  $:sel=>dialogs[sel.slice(1)]||fields[sel.slice(1)],dialog:dialogs.caseDialog,shown,opened,
  showTab:(name,fill)=>{shown.push(fill===false?name+' (not filled)':name);},signIn:()=>signIn};
 runInNewContext(`let activeTab='wall',collections=[],spinState='idle',catalogPage=0;
  { const real=showTab;showTab=(name,fill)=>{activeTab=name;real(name,fill);}; }
  function openCase(id){if(spinState==='spinning'){if(!dialog.open)dialog.showModal();return;}if(!collections.includes(id))return;opened.push('case '+id);showDialog(dialog,id);}
  function showRules(){showDialog($('#rulesDialog'));}function showLeaders(){showDialog($('#leadersDialog'));}
  function openReport(id){opened.push('report '+id);showDialog($('#reportDialog'),id);}function openSave(){if(!signIn())return;showDialog($('#saveDialog'));}function openAvatar(){showDialog($('#avatarDialog'));}function openQuests(){showDialog($('#questsDialog'));}function openPay(inv){showDialog($('#payDialog'),typeof inv==='string'?inv:undefined);}
  ${CODE}
  this.game={setTab,browseCollection,wholeCatalog,mark,openCase,showRules,showLeaders,openReport,openSave,openAvatar,openQuests,openPay,followCatalog,entry,
   loaded:list=>{collections=list;if(activeTab==='catalog')followCatalog(entry());},spin:s=>{spinState=s;},choose:id=>{$('#catalogCollection').value=id;mark();},
   get tab(){return activeTab;},get page(){return catalogPage;},set page(n){catalogPage=n;}};`,context);
 const game=context.game;
 // Everything that was asked for lands, in the order it was asked.
 const settle=async()=>{for(let i=0;i<50&&tasks.length;i++){tasks.shift()();await null;}assert.equal(tasks.length,0,'The page settles');};
 const p={game,dialogs,shown,opened,writes,settle,box,
  // One thing lands: a closing is heard, or a step through the history arrives.
  async step(){tasks.shift()();await null;},deaf(on){deaf=on;},
  loaded(){game.loaded(collections);},
  // The player's own press: the only time an entry may be added.
  async press(fn){pressing=true;try{fn(game);}finally{pressing=false;}await settle();},
  tab:name=>p.press(g=>g.setTab(name)),
  // The browser's buttons, and a hash typed into the address.
  async back(n=1){land(at-n);await settle();},async forward(n=1){land(at+n);await settle();},
  async typed(hash){list.splice(at+1);list.push({state:null,url:where().pathname+where().search+hash});at++;for(const fn of pops)fn({state:null});await settle();},
  pass(ms){now+=ms;},refuse(on){refusing=on;},
  // What the player sees, and what the browser holds.
  get see(){return `${game.tab}${game.tab==='catalog'&&box.value?'/'+box.value:''}${all.filter(d=>d.open).map(d=>' ['+d.id.replace('Dialog','')+']').join('')}`;},
  get url(){return list[at].url;},get at(){return at;},get length(){return list.length;},get urls(){return list.map(e=>e.url);},get state(){return list[at].state;},
  // An entry is never added but by a press: no trap, and nothing for Chrome to skip.
  get unpressed(){return writes.filter(w=>w.how==='push'&&!w.pressing);}};
 return p;
}
const started=async o=>{const p=page(o);p.loaded();await p.settle();return p;};

test('each tab is one step with its own address; Back and Forward walk them one at a time; the same tab adds nothing',async()=>{
 const p=await started({url:'/?from=ad'});
 assert.equal(p.length,1,'Loading the page adds nothing');assert.equal(p.url,'/?from=ad');
 await p.tab('wall');assert.equal(p.length,1,'Home pressed on Home');
 await p.tab('collection');assert.equal(p.url,'/?from=ad#collection');assert.equal(p.length,2);
 await p.tab('collection');assert.equal(p.length,2,'The same tab again');
 await p.tab('cases');await p.tab('catalog');await p.tab('wall');
 assert.deepEqual(p.urls,['/?from=ad','/?from=ad#collection','/?from=ad#cases','/?from=ad#catalog','/?from=ad'],'What is before the hash stays as it was');
 for(const tab of ['catalog','cases','collection','wall']){await p.back();assert.equal(p.see,tab);}
 assert.equal(p.at,0);assert.equal(p.length,5);
 for(const tab of ['collection','cases','catalog','wall']){await p.forward();assert.equal(p.see,tab);}
 // From the middle a new step drops what was ahead, as in any browser.
 await p.back(3);assert.equal(p.see,'collection');await p.tab('catalog');assert.deepEqual(p.urls,['/?from=ad','/?from=ad#collection','/?from=ad#catalog']);
 assert.deepEqual(p.unpressed,[]);
 // Every move the page makes for the player goes through setTab, and so is a step.
 assert.equal(app.match(/setTab\((?!\))/g).length,9,'The tab press, the menu’s «Каталог», the header search, «Наклеить», a collection browsed, a leader pressed, «Забрать в коллекцию», the way from the tasks to the streak’s free case, and setTab itself');
 for(const call of ["else setTab(tab.dataset.tab);","catalogPage=0;setTab('catalog');};","selected=null;setTab('wall');","$('#leadersDialog').close();setTab('wall');","{dialog.close();setTab('collection');return;}"])assert.ok(app.includes(call),call);
});

test('the page starts on the place its address names, writes its mark over the entry it was loaded on and adds none',async()=>{
 for(const [url,see,address] of [['/','wall','/'],['/#collection','collection','/#collection'],['/#cases','cases','/#cases'],['/#catalog','catalog','/#catalog'],['/#nothing','wall','/'],['/#top','wall','/'],['/#','wall','/'],['/?x=1#cases','cases','/?x=1#cases'],['/?x=1#zzz','wall','/?x=1'],
  ['/#catalog/pepe-1','catalog/pepe-1','/#catalog/pepe-1'],['/#catalog/no-such','catalog','/#catalog'],['/#catalog/','catalog','/#catalog'],['/#catalog/%E0%A4%A','catalog','/#catalog'],['/#cases/pepe-1','cases','/#cases']]){
  const p=await started({url});
  assert.equal(p.see,see,url);assert.equal(p.url,address,url);assert.equal(p.length,1,url+': nothing added');assert.deepEqual(p.writes.filter(w=>w.how==='push'),[],url);
 }
 // Before the first answers the lists are not drawn: an empty one would say «Здесь пока пусто» to a player who has stickers.
 assert.deepEqual(page({url:'/#collection'}).shown,['collection (not filled)']);assert.deepEqual(page({url:'/'}).shown,[],'Home is on screen already');
 assert.match(app,/function showTab\(name,fill=true\)\{activeTab=name;if\(name!=='wall'&&wholeScreen\(\)\)try\{document\.exitFullscreen\(\)\.catch\(\(\)=>\{\}\);\}catch\{\}[^\n]*if\(fill\)\{if\(name==='collection'\)renderInventory\(\);if\(name==='cases'\)renderCases\(\);if\(name==='catalog'\)loadCatalog\(\);\}/);
 assert.match(app,/renderCases\(\);if\(activeTab==='catalog'\)\{followCatalog\(entry\(\)\);loadCatalog\(\);\}/,'start() draws them, the catalog with the collection of its address');
 // A reload in the middle of a visit: the entries around are still there and still ours.
 const mid=await started({entries:[{state:{tab:'wall',i:0},url:'/'},{state:{tab:'cases',i:1},url:'/#cases'},{state:{tab:'catalog',i:2},url:'/#catalog'}],at:1});
 assert.equal(mid.see,'cases');assert.equal(mid.length,3);
 await mid.forward();assert.equal(mid.see,'catalog');await mid.back(2);assert.equal(mid.see,'wall');
 // A hash typed by hand is a step like any other; one we do not know is the home page.
 await mid.typed('#collection');assert.equal(mid.see,'collection');assert.deepEqual(mid.urls,['/','/#collection']);
 await mid.typed('#whatever');assert.equal(mid.see,'wall');assert.equal(mid.url,'/');
 await mid.back();assert.equal(mid.see,'collection');await mid.back();assert.equal(mid.see,'wall');
 assert.deepEqual(mid.unpressed,[]);
});

test('an open dialog is one entry at its tab’s address: Back closes it, on the first page of a visit too',async()=>{
 const opens={rules:g=>g.showRules(),leaders:g=>g.showLeaders(),save:g=>g.openSave(),avatar:g=>g.openAvatar(),quests:g=>g.openQuests(),pay:g=>g.openPay(),report:g=>g.openReport('7tv:1'),case:g=>g.openCase('pepe-1')};
 for(const [name,open] of Object.entries(opens)){
  const p=await started(),d=p.dialogs[name+'Dialog'];
  // The very first entry of the visit: Back has somewhere of ours to go.
  await p.press(open);assert.equal(p.see,`wall [${name}]`);assert.equal(p.length,2);assert.equal(p.url,'/');
  await p.back();assert.equal(p.see,'wall',name+': closed by Back, the game stays');assert.equal(p.at,0);
  await p.forward();assert.equal(p.see,`wall [${name}]`,name+': Forward opens it again');
  await p.back();await p.tab('cases');
  // Closed by ×, Esc, the backdrop or the phone’s own Back (all are close()): the entry is stepped off, once.
  for(let i=0;i<3;i++){await p.press(open);assert.equal(p.url,'/#cases');assert.equal(p.at,2);d.close();await p.settle();assert.equal(p.see,'cases');assert.equal(p.at,1,name+': one step back, by the page itself');}
  assert.equal(p.length,3,'Opened three times, never more than one entry');
  await p.back();assert.equal(p.see,'wall',name+': the next Back is one tab back, not a dialog and not a second press');
  assert.deepEqual(p.unpressed,[],name);
 }
 // What Forward opens again is what was open: this case, this sticker.
 const p=await started({url:'/#catalog'});
 await p.press(g=>g.openReport('7tv:9'));await p.back();await p.forward();assert.deepEqual(p.opened,['report 7tv:9','report 7tv:9']);
 await p.back();await p.press(g=>g.openCase('doge-1'));assert.equal(p.state.arg,'doge-1');await p.back();await p.forward();assert.equal(p.opened.at(-1),'case doge-1');
 // Every dialog the player opens is opened through showDialog; the three other places only put the case dialog back.
 assert.equal(app.match(/\.showModal\(\)/g).length,4);assert.equal(app.match(/showDialog\(/g).length,9,'Eight dialogs and showDialog itself');
 assert.match(app,/function showDialog\(d,arg\)\{if\(d\.open\)return;d\.showModal\(\);/);
 for(const put of ["if(spinState==='spinning'){if(!dialog.open)dialog.showModal();return;}","dialog.addEventListener('close',()=>{if(spinState==='spinning')dialog.showModal();});","sleep(duration+300)]);if(!dialog.open)dialog.showModal();"])assert.ok(app.includes(put),put);
 assert.ok(app.indexOf("dialog.addEventListener('close',")<app.indexOf("d.addEventListener('close',"),'The case dialog is put back before the history hears of its closing');
});

test('a dialog closed by a button that goes elsewhere gives its entry to that place: Back never opens a dialog',async()=>{
 const p=await started();
 await p.tab('cases');await p.press(g=>g.openCase('pepe-1'));assert.equal(p.length,3);
 // «Состав коллекции»: the dialog closes and the catalog of that collection opens.
 await p.press(g=>{p.dialogs.caseDialog.close();g.browseCollection('pepe-1');});
 assert.equal(p.see,'catalog/pepe-1');assert.deepEqual(p.urls,['/','/#cases','/#catalog/pepe-1']);
 await p.back();assert.equal(p.see,'cases','Back: where the player was, without the dialog');
 // «Забрать в коллекцию».
 await p.press(g=>g.openCase('pepe-1'));await p.press(g=>{p.dialogs.caseDialog.close();g.setTab('collection');});
 assert.deepEqual(p.urls,['/','/#cases','/#collection']);await p.back();assert.equal(p.see,'cases');
 // The same place under the dialog (a leader pressed on the wall itself): nothing to write, the closing steps back.
 await p.back();await p.press(g=>g.showLeaders());await p.press(g=>{p.dialogs.leadersDialog.close();g.setTab('wall');});
 assert.equal(p.see,'wall');assert.equal(p.at,0);
 // One dialog for another (the reminder to save, in the case dialog): the entry changes hands.
 await p.tab('cases');await p.press(g=>g.openCase('pepe-1'));await p.press(g=>{p.dialogs.caseDialog.close();g.openSave();});
 assert.equal(p.see,'cases [save]');assert.equal(p.at,2);assert.equal(p.state.dialog,'saveDialog');
 p.dialogs.saveDialog.close();await p.settle();assert.equal(p.see,'cases');assert.equal(p.at,1);
 // A dialog over a dialog (sign-in offered by a message over the rules): two entries, closed one by one.
 await p.press(g=>g.showRules());await p.press(g=>g.openSave());assert.equal(p.see,'cases [rules] [save]');assert.equal(p.at,3);
 await p.back();assert.equal(p.see,'cases [rules]');await p.back();assert.equal(p.see,'cases');await p.back();assert.equal(p.see,'wall');
 assert.deepEqual(p.unpressed,[]);
});

test('while the reel runs Back changes nothing: the case dialog and its entry stay, and afterwards Back closes it as always',async()=>{
 const p=await started();
 await p.tab('collection');await p.tab('cases');await p.press(g=>g.openCase('pepe-1'));
 p.game.spin('spinning');
 await p.back();assert.equal(p.see,'cases [case]');assert.equal(p.at,3,'Back on the entry it left');
 await p.back(2);assert.equal(p.see,'cases [case]','Two entries back at once');assert.equal(p.at,3);
 // Escape twice (or the phone’s Back twice) closes any dialog: it is put back, and its entry is not left.
 p.dialogs.caseDialog.close();await p.settle();assert.equal(p.see,'cases [case]');assert.equal(p.at,3);
 p.game.spin('won');
 await p.back();assert.equal(p.see,'cases','The reel has stopped: Back closes the dialog');await p.back();assert.equal(p.see,'collection');
 // Forward, to what lies ahead, is undone the same way.
 await p.forward();await p.forward();assert.equal(p.see,'cases [case]');p.dialogs.caseDialog.close();await p.settle();assert.equal(p.at,2);
 await p.press(g=>g.openCase('pepe-1'));await p.press(g=>g.openSave());p.dialogs.saveDialog.close();await p.settle();
 assert.equal(p.at,3);assert.equal(p.length,5,'The entry of the sign-in dialog lies ahead');
 p.game.spin('spinning');
 await p.forward();assert.equal(p.at,3);assert.equal(p.see,'cases [case]');await p.back(3);assert.equal(p.at,3);assert.equal(p.see,'cases [case]');
 p.game.spin('won');await p.back();assert.equal(p.see,'cases');
 assert.deepEqual(p.unpressed,[],'Nothing is added in answer to Back');
});

test('a page loaded on the entry of a dialog has no dialog and steps back off that entry',async()=>{
 const entries=[{state:{tab:'wall',i:0},url:'/'},{state:{tab:'cases',i:1},url:'/#cases'},{state:{tab:'cases',dialog:'rulesDialog',i:2},url:'/#cases'}];
 const p=await started({entries});
 assert.equal(p.see,'cases');assert.equal(p.at,1);assert.equal(p.length,3);
 await p.back();assert.equal(p.see,'wall','One Back is one tab');
 await p.forward();await p.forward();assert.equal(p.see,'cases [rules]','Ahead, the dialog is still to be had');
 // Forward onto a dialog that cannot be opened now is undone: left there, the next Back would change nothing.
 const none=await started({entries:[{state:{tab:'wall',i:0},url:'/'},{state:{tab:'wall',dialog:'saveDialog',i:1},url:'/'}],at:0,signIn:false});
 await none.forward();assert.equal(none.see,'wall');assert.equal(none.at,0);
 const gone=await started({entries:[{state:{tab:'cases',i:0},url:'/#cases'},{state:{tab:'cases',dialog:'caseDialog',arg:'retired-9',i:1},url:'/#cases'}],at:0});
 await gone.forward();assert.equal(gone.see,'cases');assert.equal(gone.at,0);
 // A step undone goes back as far as it came: the entries are counted, one made by a hash typed by hand too.
 const far=await started();await far.typed('#cases');await far.press(g=>g.openCase('pepe-1'));far.dialogs.caseDialog.close();await far.settle();
 await far.back();assert.equal(far.see,'wall');far.game.loaded(['doge-1']);
 await far.forward(2);assert.equal(far.see,'wall','Two entries forward onto a case that is no more, two entries back');assert.equal(far.at,0);
 assert.deepEqual([...p.unpressed,...none.unpressed,...gone.unpressed,...far.unpressed],[]);
});

test('a press that comes before the step back has landed is written from where it lands',async()=>{
 // × and, at once, another tab: the closing is heard and the step back is asked for, but has not landed.
 const p=await started();await p.tab('cases');await p.press(g=>g.showRules());
 p.dialogs.rulesDialog.close();await p.step();assert.equal(p.at,2,'Not landed yet');
 await p.press(g=>{g.setTab('catalog');assert.equal(p.length,3,'Nothing is written onto the entry being left');});
 assert.equal(p.see,'catalog','The tab the player pressed, not the one under the dialog');assert.deepEqual(p.urls,['/','/#cases','/#catalog']);
 await p.back();assert.equal(p.see,'cases');await p.back();assert.equal(p.see,'wall');
 // × and at once another dialog.
 const s=await started();await s.tab('cases');await s.press(g=>g.showRules());
 s.dialogs.rulesDialog.close();await s.step();await s.press(g=>g.showLeaders());
 assert.equal(s.see,'cases [leaders]');assert.equal(s.at,2);assert.equal(s.state.dialog,'leadersDialog');assert.equal(s.length,3);
 await s.back();assert.equal(s.see,'cases');await s.back();assert.equal(s.see,'wall');
 // Open, ×, open, × in one breath: one step back, and nothing left behind.
 const q=await started();await q.tab('cases');
 await q.press(g=>{g.showRules();q.dialogs.rulesDialog.close();g.showRules();q.dialogs.rulesDialog.close();});
 assert.equal(q.see,'cases');assert.equal(q.at,1);await q.back();assert.equal(q.see,'wall');
 // A step back that never lands is forgotten after a moment, and the page goes on writing.
 const lost=await started();await lost.tab('cases');await lost.press(g=>g.showRules());
 lost.deaf(true);lost.dialogs.rulesDialog.close();await lost.settle();assert.equal(lost.at,2,'The browser did not move');
 lost.deaf(false);lost.pass(2000);await lost.tab('catalog');
 assert.equal(lost.see,'catalog');assert.deepEqual(lost.urls,['/','/#cases','/#catalog'],'The dead dialog’s entry is taken over');
 // A dialog’s entry with nothing behind it (it cannot be, but a browser may forget): the page takes it as its tab’s.
 const alone=await started({entries:[{state:{tab:'wall',dialog:'rulesDialog',i:1},url:'/'}]});
 assert.equal(alone.see,'wall');assert.equal(alone.state.dialog,undefined);await alone.tab('cases');assert.equal(alone.url,'/#cases');assert.equal(alone.length,2);
 // The two presses above are the only writes made a moment after the press itself, when the step lands: one each.
 assert.deepEqual(p.unpressed.map(w=>w.u),['/#catalog']);assert.deepEqual(s.unpressed.map(w=>w.u),['/#cases']);
 assert.deepEqual([...q.unpressed,...lost.unpressed,...alone.unpressed],[]);
});

test('a browser that refuses a write leaves the game as it was before: no entry, and no step back off an entry that is not there',async()=>{
 const p=await started();
 await p.tab('cases');p.refuse(true);
 await p.tab('catalog');assert.equal(p.see,'catalog','The tab is shown all the same');assert.equal(p.length,2);
 await p.press(g=>g.showRules());assert.equal(p.see,'catalog [rules]');assert.equal(p.length,2);
 p.dialogs.rulesDialog.close();await p.settle();assert.equal(p.at,1,'No step back: the dialog had no entry');
 p.refuse(false);await p.tab('collection');assert.equal(p.url,'/#collection');assert.equal(p.length,3);
 await p.back();assert.equal(p.see,'cases','The browser’s list is followed as it is');
});

test('the catalog of one collection is a step of its own with its own address, and the whole catalog is one more',async()=>{
 const p=await started();
 await p.tab('cases');await p.press(g=>g.browseCollection('pepe-1'));
 assert.equal(p.see,'catalog/pepe-1');assert.equal(p.url,'/#catalog/pepe-1');assert.equal(p.length,3);
 await p.back();assert.equal(p.see,'cases');await p.forward();assert.equal(p.see,'catalog/pepe-1');
 // «← Все коллекции», and «Каталог» in the menu while a collection is shown: the whole catalog, one more step.
 await p.press(g=>g.wholeCatalog());assert.equal(p.see,'catalog');assert.deepEqual(p.urls,['/','/#cases','/#catalog/pepe-1','/#catalog']);
 await p.back();assert.equal(p.see,'catalog/pepe-1','Back from the whole catalog is the collection, not «Кейсы»');
 await p.back();assert.equal(p.see,'cases');await p.forward(2);assert.equal(p.see,'catalog');
 // A collection chosen in the list by hand, and another after it.
 await p.press(g=>g.choose('doge-1'));assert.equal(p.url,'/#catalog/doge-1');await p.press(g=>g.choose('pepe-1'));assert.equal(p.length,6);
 await p.back();assert.equal(p.see,'catalog/doge-1');await p.back();assert.equal(p.see,'catalog');
 // The page of the list starts again when the collection changes, and stays when it does not.
 await p.forward();p.game.page=3;await p.tab('wall');await p.back();assert.equal(p.game.page,3);await p.back();assert.equal(p.game.page,0);
 // A dialog over a collection stands at the collection’s address.
 await p.forward();await p.press(g=>g.openCase('doge-1'));assert.equal(p.url,'/#catalog/doge-1');assert.equal(p.see,'catalog/doge-1 [case]');
 await p.back();assert.equal(p.see,'catalog/doge-1');
 // A collection in the address that is no collection: the whole catalog, and the address says so.
 await p.typed('#catalog/pepe-1');assert.equal(p.see,'catalog/pepe-1');
 await p.typed('#catalog/gone');assert.equal(p.see,'catalog');assert.equal(p.url,'/#catalog');
 await p.back();assert.equal(p.see,'catalog/pepe-1');
 assert.deepEqual(p.unpressed,[]);
 // The page: over the title a plain label for the whole catalog and a real button for one collection; the menu’s
 // «Каталог» and that button do the same.
 assert.match(html,/<span class="eyebrow" id="catalogEyebrow">ВСЕ КОЛЛЕКЦИИ<\/span><button class="catalog-all" id="catalogAll" type="button" hidden>← Все коллекции<\/button><h1 id="catalogTitle">/);
 assert.ok(app.includes("$('#catalogAll').hidden=!c;$('#catalogEyebrow').hidden=!!c;"));assert.ok(app.includes("$('#catalogAll').onclick=wholeCatalog;"));
 assert.ok(app.includes(`if(tab.matches('.nav-link[data-tab="catalog"]')&&$('#catalogCollection').value)wholeCatalog();else setTab(tab.dataset.tab);`));
 assert.ok(app.includes("if(id==='catalogCollection')mark();"),'A collection chosen in the list is a step');
 assert.match(css,/\.catalog-all\{[^}]*min-height:36px[^}]*border:1px solid[^}]*cursor:pointer/,'It looks like a button and takes a finger');
});

test('each version of the game shows the way to the other, as an ordinary link',()=>{
 assert.match(html,/<button class="nav-link" id="headerRules">Правила<\/button><a class="nav-link nav-other" href="\/xp" title="[^"]+" aria-label="XP-версия игры">XP<span>-версия<\/span><\/a><\/nav>/,'The last entry of the menu row');
 assert.match(xp,/<nav class="icons" aria-label="Рабочий стол">[\s\S]*?<a href="\/" title="[^"]+"><i>🏠<\/i><span>Классическая версия<\/span><\/a>\n  <\/nav>/,'An icon on the XP desktop');
 assert.match(xp,/<footer><a href="\/">Классическая версия<\/a><button id="logOff">/,'The Start menu keeps its own');
 // No script stands between a press and the other page: Back from there is the browser’s own.
 assert.ok(!/nav-other|\/xp['"`]/.test(app),'app.js knows nothing of the link');
});
