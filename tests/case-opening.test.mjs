import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {RARITIES,DAILY_WEIGHTS,BAR_WORDS,barFill,guaranteeBar} from '../public/rules.js';

// The card of a case, the dialog that opens it and the reel. The client is read as text and its own functions are run
// on stand-ins, as in careless-player.test.mjs (which holds the test of where the reel stops).
const app=await readFile('public/app.js','utf8'),html=await readFile('public/index.html','utf8'),css=await readFile('public/cases.css','utf8');
const piece=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a+1);assert.ok(a>=0&&b>a,`The page still has the code between «${from}» and «${to}»`);return app.slice(a,b);};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('ru-RU');
// A random that is the same every time.
const dice=seed=>()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32;
const ODDS={common:70,rare:20,epic:8,legendary:1.8,mythic:.2};
const sticker=(rarity,n)=>({id:`${rarity}-${n}`,name:`${rarity} ${n}`,url:`/s/${rarity}-${n}.webp`,rarity});
const some=(rarity,n)=>Array.from({length:n},(_,i)=>sticker(rarity,i));
function runReel({random=Math.random}={}){
 const track={innerHTML:'',style:{transform:''}},decoded=[],known=new Map();
 const context={Math:Object.assign(Object.create(Math),{random}),$:()=>track,RARITIES,remember:list=>{for(const s of list)known.set(s.id,s);},image:s=>{decoded.push(s.id);return {decode:async()=>{}};},reelItem:s=>`<i>${s.id}</i>`};
 runInNewContext('let casePool={};'+piece('const REEL_TILES=','// A tick, and a twitch of the marker')
  +';this.numbers={REEL_TILES,REEL_START,REEL_STOP,REEL_EDGE,REEL_TIME,REEL_BEAT,REEL_LAST,REEL_KINDS,REEL_PATH};this.at=reelAt;this.frames=reelFrames;this.way=reelWay;this.place=reelPlace;this.draw=reelDraw;this.pool=poolReel;this.lay=layReel;this.strip=()=>reel;this.kinds=()=>casePool;this.index=()=>reelIndex;this.rest=i=>{reelIndex=i;};this.put=(i,s)=>{reel[i]=s;};',context);
 return Object.assign(context,{track,decoded,known});
}

// ---- the card ----------------------------------------------------------------------------------------------------
function cards({daily=null,cheapest=149}={}){
 const collections=[{id:'pepe-2',name:'Pepe & Peepo · Vol. 2',cost:249,count:847,color:'#0f0',hero:{label:'PepeLaugh'},preview:Object.keys(RARITIES).map(r=>sticker(r,0))},
  {id:'long-1',name:'A<b>'+'VeryLongCollectionNameWithoutSpaces'.repeat(3),cost:149,count:5,color:'#00f',hero:null,preview:[sticker('common',1),sticker('rare',1)]}];
 const grid={innerHTML:''};let filled=0;
 const context={$:sel=>sel==='#casesGrid'?grid:{value:''},query:()=>'',collections,esc,num,RARITIES,caseAccent:()=>'#dfc7a5',caseArtwork:(c,lazy)=>`<picture data-lazy="${lazy}"></picture>`,stickersCount:n=>`${n} стикеров`,renderRetention:()=>{filled++;},daily,cheapestCase:cheapest};
 runInNewContext("let activeTab='cases';"+piece('const shieldTimes=','// The guarantee is shown in one place')+piece('function renderCases(){','// The whole catalog again')+';this.draw=renderCases;this.leave=()=>{activeTab="wall";};',context);
 context.draw();
 return {grid,collections,context,filled:()=>filled,list:()=>grid.innerHTML.split('</article>').filter(Boolean)};
}
test('a case card says little: the name, the picture, five stickers, the progress, the shield mark, the price and the button',()=>{
 const c=cards(),[card,long]=c.list();
 assert.equal(c.list().length,2);assert.equal(c.filled(),1,'The progress and the free label are filled in at once');
 // What is written on a card, tags aside: the name, the shield, the price, the button. The progress line is the fifth,
 // filled in by renderRetention. No collection number, no «Внутри», no «Посмотреть все», no sentence about the shield, no guarantee.
 const text=card.replace(/<[^>]*>/g,'|').split('|').map(t=>t.trim()).filter(Boolean);
 assert.deepEqual(text,['Pepe &amp; Peepo · Vol. 2','×1,7','◎','249','Открыть кейс']);
 for(const gone of ['КОЛЛЕКЦИЯ','Гарантия','data-guarantee','case-tier','eyebrow','Посмотреть все 847 стикеров</'])assert.ok(!card.includes(gone),gone);
 // The progress is the way to the whole collection: one button with both.
 assert.match(card,/<div class="case-meta"><button class="text-button" data-browse="pepe-2" title="Посмотреть все 847 стикеров"><span data-progress="pepe-2"><\/span><\/button>/);
 // The shield: a mark for the eye, the whole sentence for a pointer held over it and for a screen reader.
 assert.match(card,/<span class="case-shield" role="img" title="Стикеры из этого кейса: щит ×1,7" aria-label="Стикеры из этого кейса: щит ×1,7"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="[^"]+"\/><\/svg>×1,7<\/span>/);
 assert.ok(long.includes('>×1,0</span>'),'The cheapest case says ×1,0: every card has the mark in the same place');
 // The number is the one the dialog shows: the price over the cheapest price, nothing new.
 assert.match(app,/const shieldTimes=c=>`щит \$\{shieldBy\(c\)\}`,shieldBy=c=>`×\$\{\(c\.cost\/\(cheapestCase\|\|c\.cost\)\)\.toFixed\(1\)\.replace\('\.',','\)\}`;/);
 assert.match(app,/\$\('#caseShield'\)\.innerHTML=shieldMark\(c\);/);
 // A name is text, whatever is in it.
 assert.ok(long.includes('<h2>A&lt;b&gt;VeryLong'));
 // Drawn only while its page is on screen.
 c.grid.innerHTML='kept';c.context.leave();c.context.draw();assert.equal(c.grid.innerHTML,'kept');
});

test('the picture and the small stickers open the case like the button, and the button is the one stop for the keyboard',()=>{
 const [card]=cards().list();
 // One element holds the picture and the five stickers and carries the case; a press anywhere in it is that case's.
 const zone=card.slice(card.indexOf('<div class="case-open"'),card.indexOf('<div class="case-meta">'));
 assert.match(zone,/^<div class="case-open" data-case="pepe-2" title="Внутри — PepeLaugh\. Нажми, чтобы открыть кейс"><div class="case-art"><picture data-lazy="true"><\/picture><\/div><div class="drop-miniatures">/);
 assert.equal(zone.match(/<img /g).length,5);
 for(const r of Object.keys(RARITIES))assert.ok(zone.includes(`<img loading="lazy" src="/s/${r}-0.webp" alt="${r} 0" title="${r} 0 · ${RARITIES[r].label}" style="--rarity-color:${RARITIES[r].color}">`),r);
 // Nothing in it takes the keyboard's focus or is a second button for a screen reader: no button, no link, no tabindex, no role.
 assert.ok(!/<button|<a |tabindex|role=/.test(zone));
 // The whole card: two stops, the collection and the opening. And the case is named twice: the zone and the button.
 assert.deepEqual(card.match(/<button[^>]*>/g),['<button class="text-button" data-browse="pepe-2" title="Посмотреть все 847 стикеров">','<button class="primary" data-case="pepe-2">']);
 assert.equal(card.match(/data-case="pepe-2"/g).length,2);assert.ok(!/tabindex/.test(card));
 // One listener for the whole page takes the nearest element that carries a case: a press on a sticker inside the
 // zone finds the zone, once. A second press while the case is still being read asks for nothing more.
 assert.match(app,/const open=e\.target\.closest\('\[data-case\]'\);if\(open\)openCase\(open\.dataset\.case\);if\(e\.target\.closest\('\[data-daily\]'\)\)pressDaily\(\);/);
 assert.match(app,/async function openCase\(id\)\{if\(spinState==='spinning'\)\{if\(!dialog\.open\)dialog\.showModal\(\);return;\}if\(spinState==='loading'&&dialog\.open&&currentCase\?\.id===id\)return;/);
 // It looks pressable: a pointer's hand, an answer to the pointer over it, and a ring while the button has the focus.
 assert.match(css,/\.case-open\{[^}]*cursor:pointer/);assert.match(css,/\.case-open:hover \.case-art\{transform:/);
 assert.match(css,/\.case-card:has\(\.case-open:hover\) \.primary\{background:#f3dfba\}/);
 assert.match(css,/\.case-card:has\(\.primary:focus-visible\) \.case-open\{outline:2px solid #b78aff;outline-offset:3px\}/);
 // The picture of the home slide opens its case too.
 assert.ok(app.includes('<div data-case="${esc(c.id)}" class="case-render" aria-hidden="true">${caseArtwork(c)}</div>'));
});

test('the free case of the day is a label on its card, outside the picture, and still its own action',()=>{
 const plain=cards().list(),free=cards({daily:{collectionId:'pepe-2',available:true}}).list();
 assert.ok(!plain.join('').includes('data-daily'));
 assert.ok(!free[1].includes('data-daily'),'Only on the card of the case that is free today');
 // After the zone has closed, before the line under it: a press on the label is not a press on the picture as well.
 assert.match(free[0],/<\/div><\/div><button class="daily-entry" data-daily type="button" hidden><\/button><div class="case-meta">/);
 const zone=free[0].slice(free[0].indexOf('<div class="case-open"'),free[0].indexOf('<button class="daily-entry"'));
 assert.equal(zone.match(/<div/g).length,zone.match(/<\/div>/g).length,'The zone is closed before the label starts');
 // What it says, in each of its three states; the sentence of the home slide is its tooltip.
 const slot=daily=>{const el={dataset:{daily:''},hidden:true,classList:{on:new Set(),toggle(c,v){v?this.on.add(c):this.on.delete(c);}}};
  const context={document:{querySelectorAll:sel=>sel==='[data-daily]'?[el]:[]},daily,collections:[],now:()=>1000,dialog:{open:false},currentCase:null,untilNext:()=>'5 ч 12 мин'};
  runInNewContext(piece('const dailyText=','function pressDaily(){')+';renderRetention();',context);return {text:el.textContent,title:el.title,hidden:el.hidden,cls:[...el.classList.on].join(' ')};};
 assert.deepEqual(slot({collectionId:'pepe-2',available:true}),{text:'Кейс дня · бесплатно',title:'Открыть бесплатный кейс дня',hidden:false,cls:'ready'});
 assert.deepEqual(slot({collectionId:'pepe-2',available:false,needsSignIn:true}),{text:'Кейс дня · нужен вход',title:'Бесплатный кейс дня — войди через Google',hidden:false,cls:''});
 assert.deepEqual(slot({collectionId:'pepe-2',available:false,nextAt:99999}),{text:'Кейс дня · через 5 ч 12 мин',title:'Бесплатный кейс — через 5 ч 12 мин',hidden:false,cls:'waiting'});
 assert.equal(slot(null).hidden,true);
 assert.match(app,/function pressDaily\(\)\{if\(!daily\)return;if\(daily\.needsSignIn\)return openSave\(\);if\(daily\.available\)return openCase\(daily\.collectionId\);toast\(/);
 // It lies on the corner of the picture: it shares the picture's row and adds none.
 assert.match(css,/\.case-card \.daily-entry\{grid-row:2;grid-column:1;z-index:1;align-self:start;justify-self:start;/);assert.match(css,/\.case-open\{grid-row:2;grid-column:1\}/);
});

test('chances are one caption and one bar, in the case dialog and nowhere else; the bar moves when the dialog opens and when a win is shown',()=>{
 // Not on the cards, not on the home slide, and nothing fills such a slot.
 assert.ok(!app.includes('data-guarantee'));assert.ok(!/guarantee/i.test(piece('function renderRetention(){','function pressDaily(){')));
 assert.ok(!/guarantee/i.test(piece('function renderSidebar(){','function shiftFeaturedCase(')));
 // In the dialog the line stands over the buttons, under the prize and a notice: the caption, and the bar under it.
 // The line of odds and the line of the guarantee's counts (the owner's decision of 12 October 2026) are gone.
 const dialog=html.slice(html.indexOf('<dialog id="caseDialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="caseDialog"')));
 const order=['class="roulette-shell"','id="winnerReveal"','id="caseDescription"','id="caseLuck" class="case-luck" role="img"','class="dialog-actions"'].map(part=>dialog.indexOf(part));
 assert.ok(order.every((at,i)=>at>0&&(i===0||at>order[i-1])),'reel, prize, notice, the bar, buttons');
 assert.equal(BAR_WORDS.title,'До гарантированного легендарного');
 assert.ok(dialog.includes(`<div id="caseLuck" class="case-luck" role="img"><span>${BAR_WORDS.title}</span><span class="luck-bar"><i></i></span></div>`));
 for(const gone of ['caseOdds','caseGuarantee','case-odds','case-guarantee','guarantee-word','Гарантия','%'])assert.ok(!dialog.includes(gone),gone);
 for(const gone of ['case-odds','case-guarantee','guarantee-word'])for(const sheet of ['cases.css','game.css','wallfirst.css'])assert.ok(!readFileSync('public/'+sheet,'utf8').includes(gone),`${sheet}: ${gone}`);
 for(const gone of ['renderCaseOdds','guaranteeText','GUARANTEE_HINT','ODDS_NOTE','ODDS_HINT','Гарантия ·','в 8 раз реже','без гарантии','%</'])assert.ok(!app.includes(gone),gone);
 assert.match(app,/^import \{[^}]*\bRARITIES,guaranteeBar,[^}]*\} from '\.\/rules\.js';$/m);assert.ok(!/\bGUARANTEE\b/.test(app));
 // The line on stand-ins. What is drawn is the server's {opened, needed} of this case's price, through guaranteeBar.
 const line=(guarantee,state='loading')=>{const el={attrs:{},title:'',vars:{},on:new Set(),setAttribute(k,v){this.attrs[k]=v;}};el.style={setProperty:(k,v)=>{el.vars[k]=v;}};el.classList={toggle:(c,v)=>{v?el.on.add(c):el.on.delete(c);}};
  const timers=[],cleared=[],context={$:sel=>{assert.equal(sel,'#caseLuck');return el;},guaranteeBar,setTimeout:(run,ms)=>{timers.push({run,ms});return timers.length;},clearTimeout:id=>{cleared.push(id);}};
  runInNewContext(`let guarantee=${JSON.stringify(guarantee)},currentCase={id:'pepe-2',cost:249},spinState='${state}';`+piece('const LUCK_PAUSE=','// What the dialog says in sentences.')+';this.draw=renderCaseLuck;this.set=(g,state)=>{guarantee=g;spinState=state;};this.pause=LUCK_PAUSE;',context);
  return {el,timers,cleared,draw:context.draw,set:context.set,pause:context.pause};};
 // As the dialog opens: where the bar stands, at once (.still: nothing glides from the case shown before).
 let l=line({149:{opened:17,needed:20},249:{opened:5,needed:20}});l.draw();
 assert.equal(l.el.vars['--fill'],barFill(5/19).toFixed(4));assert.ok(l.el.on.has('still'));assert.equal(l.timers.length,0);
 // No number is written: how many cases are left is the tooltip, and what a screen reader says of the line.
 assert.equal(l.el.title,'До гарантированного легендарного осталось платных кейсов этой цены: 15. Бесплатные кейсы не считаются.');assert.equal(l.el.attrs['aria-label'],l.el.title);
 // A win is shown: the bar glides to its new place.
 l.set({249:{opened:6,needed:20}},'won');l.draw();
 assert.equal(l.el.vars['--fill'],barFill(6/19).toFixed(4));assert.ok(!l.el.on.has('still'));assert.ok(Number(l.el.vars['--fill'])>barFill(5/19));
 // Full: the next paid case of this price is the certain one. A mythic on that very case leaves it full.
 for(const opened of [19,20]){l.set({249:{opened,needed:20}},'won');l.draw();assert.equal(l.el.vars['--fill'],'1.0000');assert.equal(l.el.title,'Полоска полная: следующий платный кейс этой цены даст легендарный. Бесплатные кейсы не считаются.');}
 // A legendary from a paid case: the bar fills up, and a moment later it is the bar of the next run. That one is
 // drawn from what was known as the win was shown: the answer of an opening started meanwhile changes nothing in it.
 l.set({249:{opened:0,needed:40}},'won');l.draw(true);
 assert.equal(l.el.vars['--fill'],'1');assert.equal(l.timers.length,1);assert.equal(l.timers[0].ms,l.pause);assert.ok(l.pause>=600&&l.pause<=1500);
 assert.equal(l.el.title,BAR_WORDS.left(40));
 l.set({249:{opened:0,needed:80}},'spinning');l.timers[0].run();assert.equal(l.el.vars['--fill'],'0.0000');assert.equal(l.el.title,BAR_WORDS.left(40));
 // Drawn again before that moment (the dialog opened on another case): the wait is dropped.
 l.draw(true);l.draw();assert.deepEqual(l.cleared.slice(-1),[l.timers.length]);
 // A guest, and a price the server has said nothing of: an empty bar, and the tooltip names no number.
 l=line({});l.draw();assert.equal(l.el.vars['--fill'],'0.0000');assert.equal(l.el.title,'Полоска растёт с каждым платным кейсом этой цены. Бесплатные кейсы не считаются.');assert.ok(!/\d/.test(l.el.title));
 // The bar is the dialog's own: gold, moved by `transform` alone, still when the dialog opens and for reduced motion.
 assert.match(css,/\.luck-bar i\{display:block;height:100%;background:linear-gradient\([^)]*\);transform-origin:0 50%;transform:scaleX\(var\(--fill,0\)\);transition:transform \.6s [^;}]*\}\n\.case-luck\.still \.luck-bar i\{transition:none\}/);
 assert.match(css.slice(css.indexOf('@media(prefers-reduced-motion:reduce){')),/\n  \.luck-bar i\{transition:none\}/);
 // Drawn twice: as the dialog opens and as a win is shown. Not when the server's answer comes, which is before the
 // reel has stopped: a bar back at its start would give a legendary away. A free opening never restarts it.
 assert.equal(app.split('renderCaseLuck(').length-1,3,'The function and its two calls');
 assert.match(app,/\$\('#caseDescription'\)\.textContent='';caseSays\(''\);renderCaseLuck\(\);/);
 assert.match(app,/spinState='won';[^\n]*renderCaseWallet\(\);renderCaseLuck\(win\.rarity==='legendary'&&!d\.free\);\$\('#revealButton'\)\.disabled=false;/);
 assert.ok(!/renderCaseLuck/.test(piece('function acceptAccount(','function refreshState(')));
 // The server's words for a price are kept as they come: an opening's answer for its own price, a state for all.
 assert.ok(app.includes('if(d.guarantee){if(d.guarantee.cost)guarantee[d.guarantee.cost]={opened:d.guarantee.opened,needed:d.guarantee.needed};else guarantee=d.guarantee;}'));
});

test('the bar fills fast at first and then slower: nothing at the start, about 70% half-way, all of it at the certain case',()=>{
 assert.equal(barFill(0),0);assert.equal(barFill(1),1);assert.ok(Math.abs(barFill(.5)-.7)<.005,String(barFill(.5)));
 // Never back and never still on the way, and each case adds less than the one before it.
 const steps=Array.from({length:201},(_,i)=>barFill(i/200));
 for(let i=1;i<steps.length;i++){assert.ok(steps[i]>steps[i-1]);if(i>1)assert.ok(steps[i]-steps[i-1]<steps[i-1]-steps[i-2]);}
 // Out of its range it is empty or full, never more and never a hole.
 assert.equal(barFill(-1),0);assert.equal(barFill(7),1);assert.equal(barFill(NaN),0);assert.equal(barFill(undefined),0);
 // A run of every length the server has: empty before the first case, full when the next one is certain, and one
 // case to go is said in words, with no number.
 for(const needed of [20,40,80,150]){
  let last=-1;for(let opened=0;opened<needed;opened++){const bar=guaranteeBar({opened,needed});assert.ok(bar.fill>last);last=bar.fill;assert.equal(bar.left,needed-opened);assert.equal(bar.hint,opened<needed-1?BAR_WORDS.left(needed-opened):BAR_WORDS.next);}
  assert.equal(guaranteeBar({opened:0,needed}).fill,0);assert.equal(guaranteeBar({opened:needed-1,needed}).fill,1);assert.deepEqual(guaranteeBar({opened:needed,needed}),{fill:1,left:1,hint:BAR_WORDS.next});
  assert.ok(Math.abs(guaranteeBar({opened:(needed-1+(needed-1)%2)/2,needed}).fill-.7)<.03);
 }
 assert.deepEqual(guaranteeBar(undefined),{fill:0,left:0,hint:BAR_WORDS.none});
 // The only numbers among the words are the count of cases left; no percentage and no «Гарантия ·» anywhere in them.
 for(const words of [BAR_WORDS.title,BAR_WORDS.left(12),BAR_WORDS.next,BAR_WORDS.none])assert.ok(!/%|Гарантия ·/.test(words));
 assert.deepEqual(BAR_WORDS.left(12).match(/\d+/g),['12']);assert.ok(!/\d/.test(BAR_WORDS.title+BAR_WORDS.next+BAR_WORDS.none));
});

// ---- what the reel is made of ---------------------------------------------------------------------------------
test('the strip is made of the case as it drops: every sticker but the prize is drawn by the odds of the opening, a luckier newcomer\'s too',()=>{
 const reel=runReel({random:dice(7)}),{REEL_TILES,REEL_START,REEL_STOP,REEL_KINDS}=reel.numbers;
 // What the page was told of this case: its most popular page, where the rare ones are, and its common ones.
 const told=[...some('mythic',1),...some('legendary',4),...some('epic',14),...some('rare',28),...some('common',2),...some('common',48),sticker('common',0)];
 reel.pool(told);
 const kinds=reel.kinds();
 assert.deepEqual(Object.keys(kinds),Object.keys(RARITIES),'Common first');
 for(const [r,list] of Object.entries(kinds)){
  assert.equal(list.length,Math.min(REEL_KINDS[r],new Set(told.filter(s=>s.rarity===r).map(s=>s.id)).size),r);
  assert.equal(new Set(list.map(s=>s.id)).size,list.length,'No sticker twice');
  for(const s of list){assert.equal(s.rarity,r);assert.ok(told.includes(s),'Only stickers of this case');}
 }
 // Their pictures are asked for and decoded as the dialog opens, before anything moves; the page knows them all.
 assert.deepEqual([...reel.decoded].sort(),Object.values(kinds).flat().map(s=>s.id).sort());assert.equal(reel.known.size,new Set(told.map(s=>s.id)).size);
 // A draw: the rarity by the odds, then any sticker of that rarity.
 const share=(odds,n=60000)=>{const seen={};for(let i=0;i<n;i++){const s=reel.draw(odds);assert.ok(kinds[s.rarity].includes(s));seen[s.rarity]=(seen[s.rarity]||0)+1;}return Object.fromEntries(Object.entries(seen).map(([r,k])=>[r,k/n*100]));};
 const paid=share(ODDS);
 for(const [r,p] of Object.entries(ODDS))assert.ok(Math.abs(paid[r]-p)<Math.max(.12,p*.03),`${r}: ${paid[r].toFixed(2)}% drawn, ${p}% in the case`);
 // The free case of the day has its own odds, and its strip is drawn by them.
 const free=share(DAILY_WEIGHTS);
 assert.ok(free.legendary<.4&&(free.mythic||0)<.1,'Eight times rarer on the strip too');
 // A paid opening's odds are its own: an account's first cases give more rare and epic ones (worker/luck.js), and the
 // server says with each answer what that opening was drawn by. The strip of a run is laid by them, once, when the
 // answer has come and before the prize is put on it; a free opening's odds the page knows.
 const lucky=share({common:48,rare:35,epic:15,legendary:1.8,mythic:.2});
 for(const [r,p] of Object.entries({common:48,rare:35,epic:15,legendary:1.8,mythic:.2}))assert.ok(Math.abs(lucky[r]-p)<Math.max(.12,p*.03),`${r}: ${lucky[r].toFixed(2)}% drawn, ${p}% in a first case`);
 assert.match(app,/layReel\(d\.weights\|\|free&&freeOddsOf\(currentCase\)\|\|currentCase\.odds\);/);assert.match(app,/layReel\(freeOddsOf\(c\)\|\|c\.odds\);/);
 assert.equal(app.split('layReel(').length-1,3,'The function, the strip a dialog opens with and the strip of a run');
 assert.ok(app.indexOf("win=d.sticker;")<app.indexOf('layReel(d.weights||')&&app.indexOf('layReel(d.weights||')<app.indexOf('reel[REEL_STOP]=win;'),'After the answer, before the prize');
 // A strip: as long as the numbers say, the same share of each rarity all along it, next to the prize as anywhere.
 const beside={n:0,top:0},all={n:0,top:0};
 for(let k=0;k<4000;k++){reel.rest(-1);reel.lay(ODDS);const strip=reel.strip();assert.equal(strip.length,REEL_TILES);
  for(const [i,s] of strip.entries()){const top=s.rarity==='legendary'||s.rarity==='mythic';all.n++;all.top+=top;if(i===REEL_STOP-1||i===REEL_STOP+1){beside.n++;beside.top+=top;}}}
 assert.ok(Math.abs(all.top/all.n*100-2)<.15,`${(all.top/all.n*100).toFixed(2)}% of all stickers on the strips are legendary or mythic`);
 assert.ok(Math.abs(beside.top/beside.n*100-2)<.6,`${(beside.top/beside.n*100).toFixed(2)}% of the prize's neighbours are: no near miss is staged`);
 // A rarity the page has no sticker of is not drawn, and nothing rarer takes its share.
 const few=runReel({random:dice(11)});few.pool([...some('common',20),...some('rare',5),...some('legendary',2)]);
 let seen={};for(let i=0;i<40000;i++){const r=few.draw(ODDS).rarity;seen[r]=(seen[r]||0)+1;}
 assert.deepEqual(Object.keys(seen).sort(),['common','legendary','rare']);assert.ok(Math.abs(seen.legendary/400-1.8/91.8*100)<.25);
 // The page reads those two pages of the case, and its five previews, as the dialog opens; the strip is laid from them.
 assert.match(app,/const \[top,plain\]=await Promise\.all\(\[api\('catalog\?collection='\+encodeURIComponent\(id\)\),api\(`catalog\?collection=\$\{encodeURIComponent\(id\)\}&rarity=common`\)\]\);if\(seq!==caseSerial\|\|!dialog\.open\)return;poolReel\(\[\.\.\.top\.stickers,\.\.\.plain\.stickers,\.\.\.c\.preview\]\);/);
 // The prize is the server's: named before anything moves, put at its place on the strip, and the run ends there.
 assert.match(app,/const d=await asked\(action\(free==='daily'\?'daily':free\?'quests\/open':'open',\{collectionId:currentCase\.id\}\)\);win=d\.sticker;[^\n]*\n(?:  \/\/[^\n]*\n){3}  layReel\([^\n]*\n(?:  \/\/[^\n]*\n){2}  reel\[REEL_STOP\]=win;track\.children\[REEL_STOP\]\.outerHTML=reelItem\(win\);image\(win\)\?\.decode\(\)\.catch\(\(\)=>\{\}\);/);
 assert.ok(app.indexOf('reel[REEL_STOP]=win;')<app.indexOf('spinAnimation=track.animate('),'Before the reel starts');
});

test('«Открыть ещё»: the reel runs on from where it stood, and the dialog keeps its shape',()=>{
 const reel=runReel({random:dice(3)}),{REEL_TILES,REEL_START,REEL_STOP}=reel.numbers;
 reel.pool([...some('common',30),...some('rare',10),...some('epic',5),...some('legendary',2),...some('mythic',1)]);
 reel.lay(ODDS);
 assert.equal(reel.index(),REEL_START);assert.equal(reel.track.style.transform,reel.at(REEL_START));assert.equal(reel.track.innerHTML.match(/<i>/g).length,REEL_TILES);
 // A win: the prize stands under the marker with four stickers on each side of it in sight.
 const prize=sticker('mythic',9),before=[...reel.strip()];reel.put(REEL_STOP,prize);reel.rest(REEL_STOP);before[REEL_STOP]=prize;
 reel.lay(ODDS);
 const after=reel.strip();
 // The nine around the marker are the first nine of the new strip, in the same order: nothing on screen changes
 // while the server is asked. The strip is back at its start, which is the same place on screen.
 for(let i=0;i<=2*REEL_START;i++)assert.equal(after[i],before[REEL_STOP-REEL_START+i],'place '+i);assert.equal(after[REEL_START],prize);
 assert.equal(after.length,REEL_TILES);assert.equal(reel.index(),REEL_START);assert.equal(reel.track.style.transform,reel.at(REEL_START));
 assert.ok(REEL_STOP+REEL_START===REEL_TILES-1,'Four stickers after the prize are the end of the strip');
 // The dialog: the pressed button stays where it is and says «Открываем…», the chest stays away, the lines of the last
 // prize keep their room; the balance still follows the account, the button's words wait for the stop.
 assert.match(app,/async function spinCurrentCase\(again=false\)\{\n if\(spinState!=='idle'\)return;spinState='spinning';\$\('#openAgainButton'\)\.hidden=!again;\$\('#openAgainButton'\)\.disabled=true;\$\('#revealButton'\)\.disabled=true;\$\('#viewCaseContents'\)\.disabled=true;\$\('#dialogClose'\)\.disabled=true;\$\(again\?'#openAgainButton':'#revealButton'\)\.textContent='Открываем…';dialog\.classList\.add\('spinning'\);dialog\.classList\.toggle\('again',again\);/);
 assert.match(app,/ spinState='idle';win=null;\n dialog\.classList\.remove\('won'\);\n return spinCurrentCase\(true\);\n\};/);
 assert.match(app,/\$\('#caseBalance'\)\.textContent=num\(balance\);\n if\(!currentCase\|\|spinState==='spinning'\)return;/);
 assert.match(css,/\.case-dialog\.again \.case-stage\{height:0;opacity:0\}\n\.case-dialog\.again\.spinning \.winner-reveal\{visibility:hidden\}/);
 // A new case, or an opening the server refused: the dialog is an ordinary one again, with nothing of the last prize in it.
 assert.match(app,/dialog\.classList\.remove\('spinning','won','again'\);\$\('#winnerReveal'\)\.hidden=true;/);
 assert.match(app,/\}catch\(e\)\{spinState='idle';dialog\.classList\.remove\('spinning'\);\$\('#openAgainButton'\)\.hidden=true;\$\('#winnerReveal'\)\.hidden=true;\$\('#caseDescription'\)\.textContent=e\.message;/);
});

// ---- how the reel runs ---------------------------------------------------------------------------------------
test('the run: a push, a blur, then a long slowing down in which the last stickers pass one by one',()=>{
 const reel=runReel(),{REEL_PATH:path,REEL_TIME,REEL_START,REEL_STOP,REEL_EDGE,REEL_BEAT}=reel.numbers;
 assert.equal(path.length,65);assert.equal(path[0],0);assert.ok(Math.abs(path.at(-1)-1)<1e-12);
 const steps=path.slice(1).map((v,i)=>v-path[i]);
 assert.ok(steps.every(s=>s>0),'It never stands still and never goes back before the end');
 assert.ok(steps[1]>steps[0],'A push at first');
 for(let i=4;i<steps.length;i++)assert.ok(steps[i]<steps[i-1],'Then every sixty-fourth of the time it goes less far than in the one before');
 assert.ok(steps.at(-1)<steps[4]/200,'And comes to rest gently');
 // The way between two of the 65 points is a straight line: the same path the animation's frames give the browser.
 assert.equal(reel.way(0),0);assert.equal(reel.way(1),1);assert.equal(reel.way(-1),0);assert.equal(reel.way(7),1);
 assert.ok(Math.abs(reel.way(10.5/64)-(path[10]+path[11])/2)<1e-12);
 const frames=reel.frames(.5);assert.equal(frames.length,65,'A frame for each point, evenly spaced; the browser moves the strip between them');
 // In seconds, for a stop at the middle of the prize: when each sticker's edge passes the marker.
 assert.ok(REEL_TIME>=4500&&REEL_TIME<=6000,'Long enough to wait for, short enough for the tenth case in a row');assert.ok(REEL_BEAT>=150&&REEL_BEAT<=400);
 const edges=stop=>{const out=[];let cell=REEL_START;for(let ms=0;ms<=REEL_TIME;ms++){const at=Math.floor(reel.place(stop,reel.way(ms/REEL_TIME)));if(at!==cell){cell=at;out.push(ms);}}return out;};
 for(const stop of [REEL_EDGE,.5,1-REEL_EDGE]){
  const passed=edges(stop),left=passed.map(ms=>REEL_TIME-ms);
  assert.equal(passed.length,REEL_STOP-REEL_START,'One edge for each sticker on the way');
  assert.ok(passed[Math.floor(passed.length/2)]<REEL_TIME*.3,'Half of the stickers are gone before a third of the time is');
  const late=left.filter(ms=>ms<=2000).length;assert.ok(late>=2&&late<=5,`${late} stickers pass in the last two seconds: each can be seen`);
  assert.ok(left.at(-1)>=250&&left.at(-1)<=1300,`The last edge passes ${left.at(-1)} ms before the stop`);
  const gaps=passed.slice(1).map((ms,i)=>ms-passed[i]);for(let i=6;i<gaps.length;i++)assert.ok(gaps[i]>=gaps[i-1]-2,'The ticks only get further apart (counted in whole milliseconds, so two may differ by one)');
  assert.ok(gaps.at(-1)>gaps[6]*6);
 }
});

test('a tick and a twitch of the marker for each sticker that passes, one a frame at most',()=>{
 const run=frameMs=>{
  const ticks=[],twitches=[],queue=[];
  const context={Math,$:()=>({animate:(frames,options)=>twitches.push({frames,options})}),beep:(...a)=>ticks.push({at:context.clock,a}),requestAnimationFrame:fn=>queue.push(fn),clock:0};
  runInNewContext("let spinState='spinning',spinAnimation={currentTime:0};"+piece('const REEL_TILES=','// What the reel is made of.')+piece('function reelTicks(','// A tap on the running reel')
   +';this.go=()=>reelTicks(.5,REEL_TIME);this.set=ms=>{spinAnimation.currentTime=ms;};this.end=()=>{spinState="won";};this.T=REEL_TIME;this.N=REEL_STOP-REEL_START;',context);
  context.go();let frames=0;
  while(queue.length&&frames<10000){context.clock+=frameMs;context.set(Math.min(context.clock,context.T));frames++;queue.shift()();}
  return {ticks,twitches,frames,context,queue};
 };
 const smooth=run(1000/60);
 assert.equal(smooth.ticks.length,smooth.context.N,'At sixty frames a second: a tick for every sticker');
 assert.equal(smooth.twitches.length,smooth.ticks.length);assert.equal(smooth.queue.length,0,'It ends with the reel');
 assert.deepEqual(JSON.parse(JSON.stringify(smooth.twitches[0])),{frames:[{transform:'scaleX(3.5)'},{transform:'scaleX(1)'}],options:{duration:140,easing:'ease-out'}});
 const gaps=smooth.ticks.slice(1).map((t,i)=>t.at-smooth.ticks[i].at);
 assert.ok(gaps.at(-1)>300&&gaps[3]<70,'Fast at first, slow at the end: the ticks are the stickers');
 // A phone that shows ten frames a second: fewer ticks, never two for one frame, and the last ones are all there.
 const slow=run(100);
 assert.ok(slow.ticks.length<smooth.ticks.length&&slow.ticks.length<=slow.frames);
 assert.equal(new Set(slow.ticks.map(t=>t.at)).size,slow.ticks.length);
 assert.ok(Math.abs(slow.ticks.at(-1).at-smooth.ticks.at(-1).at)<=100);
 // It stops with the reel.
 const cut=(()=>{const ticks=[],queue=[];const context={Math,$:()=>({animate(){}}),beep:()=>ticks.push(1),requestAnimationFrame:fn=>queue.push(fn)};
  runInNewContext("let spinState='spinning',spinAnimation={currentTime:0};"+piece('const REEL_TILES=','// What the reel is made of.')+piece('function reelTicks(','// A tap on the running reel')+';reelTicks(.5,REEL_TIME);this.end=()=>{spinState="won";spinAnimation.currentTime=3000;};',context);
  context.end();queue.shift()();return {ticks,queue};})();
 assert.deepEqual([cut.ticks.length,cut.queue.length],[0,0]);
 // The sound is the player's choice: a tick is a beep, and a beep is silent until the sound is switched on.
 assert.match(app,/function beep\(freq=600,duration=\.018,volume=\.025,wave='sine'\)\{if\(!sound\)return;/);
 assert.match(app,/let currentCase=null,casePool=\{\},caseSerial=0,spinState='idle',win=null,spinAnimation=null,sound=false,audioContext;/);
 assert.match(app,/if\(!reduced\)reelTicks\(stop,duration\);/);
});

test('a tap on the running reel only shortens the wait: the prize, the stop and the shut dialog are the same',()=>{
 const listeners=[];
 const context={$:()=>({parentElement:{addEventListener:(type,fn)=>listeners.push([type,fn])}}),image:()=>context.picture,picture:{complete:true,naturalWidth:128},win:{id:'prize'},spinState:'spinning',REEL_TIME:5200,REEL_LAST:900};
 runInNewContext("let spinAnimation=null;"+piece('function hurryReel(){','// again: the run started by')+';this.tap=hurryReel;this.run=a=>{spinAnimation=a;};',context);
 assert.equal(listeners.length,1);assert.equal(listeners[0][0],'click');assert.equal(listeners[0][1],context.tap);
 const running=(at,duration=5200)=>({currentTime:at,effect:{getComputedTiming:()=>({duration})}});
 // On its way: the reel is taken to its last second and goes on from there by itself.
 let a=running(600);context.run(a);context.tap();assert.equal(a.currentTime,5200-900);
 // A second tap, or one in the last second, changes nothing.
 context.tap();assert.equal(a.currentTime,4300);a=running(4700);context.run(a);context.tap();assert.equal(a.currentTime,4700);
 // Before the server has named the prize there is no run to hurry; after the stop there is none either.
 context.run(null);context.tap();
 a=running(600);context.run(a);context.spinState='won';context.tap();assert.equal(a.currentTime,600);context.spinState='idle';context.tap();assert.equal(a.currentTime,600);context.spinState='spinning';
 // Not before the prize's picture has come.
 context.picture={complete:false,naturalWidth:0};context.tap();assert.equal(a.currentTime,600);context.picture={complete:true,naturalWidth:0};context.tap();assert.equal(a.currentTime,600,'A picture that failed');
 context.picture=null;context.tap();assert.equal(a.currentTime,600);context.picture={complete:true,naturalWidth:64};
 // With reduced motion nothing runs, and a tap moves nothing.
 a=running(100,350);context.run(a);context.tap();assert.equal(a.currentTime,100);
 // All a tap does is move the animation's clock: it does not end the run, show the prize, open the dialog's way out or touch the account.
 const body=piece('function hurryReel(){','\n$(\'#reelTrack\').parentElement.addEventListener');
 assert.deepEqual(body.match(/[\w.$']+\s*=(?!=)[^=>]/g).filter(m=>!/^(?:a|end|picture)=/.test(m)).map(m=>m.replace(/=.*/,'')),['a.currentTime']);
 assert.ok(!/spinState\s*=[^=]|win\s*=[^=]|dialog|finish\(|cancel\(|disabled|api\(|action\(/.test(body));
 // The end of a run does not ask how it came there: the same lines show the prize after a whole run and after a hurried one.
 assert.equal(app.split('spinAnimation.finished').length-1,1);assert.equal(app.split("spinState='won'").length-1,1);
});

test('nothing but `transform` and `opacity` moves while the reel runs, and reduced motion gets a calm reveal',()=>{
 // The run itself: frames of `transform` alone (see careless-player.test.mjs), a linear clock, the path in the frames.
 // The sheet: every animation and transition of the reel is of those two properties.
 const frames=[...css.matchAll(/@keyframes (reel\w+)\{((?:[^{}]*\{[^{}]*\})+)\}/g)];
 assert.deepEqual(frames.map(m=>m[1]).sort(),['reelGlow','reelRays','reelRing','reelSheen']);
 for(const [,name,body] of frames)for(const [,block] of body.matchAll(/\{([^{}]*)\}/g))for(const declaration of block.split(';').filter(Boolean))assert.ok(/^(transform|opacity):/.test(declaration),`${name}: ${declaration}`);
 for(const [rule,selector,body] of css.matchAll(/([^{}\n]*(?:reel|roulette)[^{}\n]*)\{([^{}]*)\}/g)){
  const transition=/(?:^|;)transition:([^;]*)/.exec(body);
  if(transition&&transition[1]!=='none')for(const part of transition[1].split(/,(?![^(]*\))/))assert.ok(/^(transform|opacity) /.test(part.trim()),`${selector}: transition ${part}`);
  assert.ok(!/(?:^|;)filter:(?!none)/.test(body),selector+': no filter on what moves');
 }
 assert.match(css,/\.case-dialog\.spinning \.reel-item\{filter:none\}/);assert.match(css,/\.reel-item img\{[^}]*filter:none/);
 assert.match(css,/\.reel-track\{[^}]*will-change:transform\}/);
 // Pictures are decoded off the page's own thread, and none can be dragged out of the strip.
 assert.match(app,/<img src="\$\{esc\(s\.url\)\}" alt="\$\{esc\(s\.name\)\}" decoding="async" draggable="false">/);
 // Every rarity has its stop: the glow grows with the rarity, a ring from epic up, rays and a sheen for the two rarest.
 for(const r of Object.keys(RARITIES))assert.ok(css.includes(`.reel-item[data-rarity=${r}]`)||['common','rare','epic'].includes(r));
 assert.match(app,/dialog\.dataset\.drop=win\.rarity;dialog\.style\.setProperty\('--drop-color',RARITIES\[win\.rarity\]\.color\);/);
 const glow=r=>Number(new RegExp(r?`\\.case-dialog\\.won\\[data-drop=${r}\\] \\.reel-burst\\{--glow:([\\d.]+)`:'\\.reel-burst\\{[^}]*--glow:([\\d.]+)\\}').exec(css)[1]);
 const glows=[glow(''),glow('rare'),glow('epic'),glow('legendary'),glow('mythic')];assert.deepEqual([...glows].sort((a,b)=>a-b),glows);assert.equal(new Set(glows).size,5);
 assert.match(css,/\.case-dialog\.won:is\(\[data-drop=epic\],\[data-drop=legendary\],\[data-drop=mythic\]\) \.reel-burst::after\{animation:reelRing /);
 assert.match(css,/\.case-dialog\.won:is\(\[data-drop=legendary\],\[data-drop=mythic\]\) \.reel-burst::before\{opacity:\.75;animation:reelRays /);
 assert.match(css,/\.case-dialog\.won \.reel-item\.winning:is\(\[data-rarity=legendary\],\[data-rarity=mythic\]\)::before\{[^}]*animation:reelSheen /);
 // Reduced motion: the script runs nothing past (a fade, 350 ms, no ticks, no beat), and the sheet lifts, turns and sweeps nothing.
 const calm=css.slice(css.indexOf('@media(prefers-reduced-motion:reduce){'));
 for(const rule of ['.case-dialog.won .reel-item.winning{transform:none}','.case-dialog.won .reel-burst{animation:none;opacity:var(--glow)}','.case-dialog.won .reel-burst::before{opacity:0!important}','.case-dialog.won .reel-item.winning::before{content:none!important}'])assert.ok(calm.includes(rule),rule);
 assert.match(calm,/\.case-dialog\.won \.reel-track,\.case-dialog\.won \.reel-item\{transition:none\}/);
 assert.match(app,/const reduced=matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches,duration=reduced\?350:REEL_TIME,/);assert.match(app,/if\(!reduced\)await sleep\(REEL_BEAT\);/);
 // The sheet is one of the page's own, after the older ones, so it has the last word and the build folds it in.
 assert.match(html,/<link rel="stylesheet" href="\/wallfirst\.css\?v=\d+">\n  <link rel="stylesheet" href="\/cases\.css\?v=\d+">/);
});

// ---- the dialog says little --------------------------------------------------------------------------------------
const caseDialog=html.slice(html.indexOf('<dialog id="caseDialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="caseDialog"')));
test('the case dialog says little: marks in its head, three short lines at most under the reel, two buttons',()=>{
 // The head: the name; the sound switch and the cross; then the case's marks and the balance. No word over the name.
 assert.match(caseDialog,/^<dialog id="caseDialog" class="case-dialog"><div class="dialog-head"><h2 id="caseTitle"><\/h2><div class="case-tools"><button class="sound-toggle" id="soundToggle" type="button" aria-pressed="false" aria-label="Включить звук открытия" title="Звук открытия выключен"><svg viewBox="0 0 20 20" aria-hidden="true">(?:<path class="(?:horn|waves|mute)" d="[^"]+"\/>){3}<\/svg><\/button><button class="dialog-close" id="dialogClose" aria-label="Закрыть">×<\/button><\/div><p class="case-marks"><span id="caseShield"><\/span><button class="text-button" id="viewCaseContents" type="button"><span id="caseProgress"><\/span><\/button><span class="case-wallet" aria-live="polite" title="Твой баланс"><span class="sr-only">Твой баланс: <\/span><span id="caseBalance">0<\/span> ◎<\/span><\/p><\/div>/);
 // Between the reel and the buttons: the prize, a notice, the caption of the guarantee with its bar under it, and one
 // line for a screen reader alone. Three short lines at most are in sight: the prize, a notice, the caption.
 assert.ok(caseDialog.includes('</div></div><div id="winnerReveal" class="winner-reveal" hidden></div><div id="caseDescription" class="case-result" role="status"></div><div id="caseLuck" class="case-luck" role="img"><span>До гарантированного легендарного</span><span class="luck-bar"><i></i></span></div><p id="caseStatus" class="sr-only" aria-live="polite"></p><div class="dialog-actions">'));
 // Two buttons: the one that opens, and the one that is «Открыть» before a win and «Забрать» after it.
 assert.ok(caseDialog.endsWith('<div class="dialog-actions"><button class="primary dialog-action" id="openAgainButton" hidden>Открыть ещё</button><button class="primary dialog-action" id="revealButton">Открыть</button></div>'));
 assert.equal(caseDialog.match(/<button/g).length,5,'The sound, the cross, the way to the collection, and the two');
 // The words the page itself carries in the dialog: the cross, the balance's name for a screen reader, the coin, the
 // caption of the bar, the two buttons. Not a number among them but the balance, and no percentage.
 assert.deepEqual(caseDialog.replace(/<[^>]*>/g,'|').split('|').map(t=>t.trim()).filter(Boolean),['×','Твой баланс:','0','◎','До гарантированного легендарного','Открыть ещё','Открыть']);
 // The bar keeps its room whatever is opened, a free case too: it is never hidden, so the dialog does not jump.
 assert.ok(!/\$\('#caseLuck'\)\.hidden|caseLuck[^;\n]*display/.test(app));assert.ok(!/\.case-luck[^{}]*\{[^}]*display:none/.test(css));
 for(const gone of ['КОЛЛЕКЦИЯ','eyebrow','caseSubtitle','Состав коллекции','Звук в','<strong>'])assert.ok(!caseDialog.includes(gone),gone);
 // What is out of sight for a screen reader is not out of its reach.
 assert.match(css,/\.case-dialog \.sr-only\{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset\(50%\);white-space:nowrap;border:0\}/);
 // The head is filled as the dialog opens: the same shield mark as on the card, and the progress, which is the way to
 // the whole collection as on the card and is kept current like every other progress on the page.
 assert.match(app,/\$\('#caseTitle'\)\.textContent=c\.name;\$\('#caseShield'\)\.innerHTML=shieldMark\(c\);\$\('#caseProgress'\)\.dataset\.progress=c\.id;\$\('#caseProgress'\)\.textContent=progress\(c\);\$\('#viewCaseContents'\)\.title=`Посмотреть все \$\{stickersCount\(c\.count\)\}`;/);
 assert.match(app,/ for\(const el of document\.querySelectorAll\('\[data-progress\]'\)\)\{const c=collections\.find\(c=>c\.id===el\.dataset\.progress\);el\.textContent=c\?progress\(c\):'';\}/);
 assert.match(app,/\$\('#viewCaseContents'\)\.onclick=\(\)=>\{if\(spinState==='spinning'\)return;dialog\.close\(\);browseCollection\(currentCase\.id\);\};/);
 assert.match(css,/\.case-marks \.text-button::after\{content:" →"\}/);
 assert.match(css,/\.case-dialog \.case-wallet\{display:inline;margin-left:auto;/);
 // The sentences that stood under the reel are gone from sight. What the reel is doing is said to a screen reader
 // alone; a notice has a line only while there is one, and an opening that failed leaves nothing else said.
 for(const gone of ['Из этого кейса выпадают только стикеры этой коллекции','ТВОЙ СТИКЕР',"'Стикер добавлен в твой инвентарь'","textContent='Кейс открывается'","textContent='Твой стикер уже в этой ленте'"])assert.ok(!app.includes(gone),gone);
 assert.match(app,/const caseSays=text=>\{\$\('#caseStatus'\)\.textContent=text;\};/);
 assert.match(app,/dialog\.classList\.toggle\('again',again\);\$\('#caseDescription'\)\.textContent='';caseSays\('Кейс открывается'\);/);
 assert.match(app,/  caseSays\('Твой стикер уже в этой ленте'\);beep\(180,\.15,\.06\);/);
 assert.match(app,/\n finally\{if\(spinState!=='won'\)caseSays\(''\);\}\n\}/);
 assert.match(css,/\.case-dialog \.case-result:empty\{padding:0\}/);
});

test('a prize is one line: its name, «новый» or the count, the shield and the strength (its rarity is on the winning tile already); the sentences are tooltips',()=>{
 const line=(s,d,inventory={})=>{const context={RARITIES,num,esc,inventory};
  runInNewContext(piece('const hours=','const timeLeft=')+piece('const SHIELD_ICON=','const shieldMark=')+piece('function prizeLine(','// again: the run started by')+';this.made=(s,d)=>prizeLine(s,d);this.hours=hours;',context);
  const made=context.made(s,d);return {...made,text:made.html.replace(/<[^>]*>/g,'|').split('|').filter(Boolean),hours:context.hours};};
 const epic={id:'e1',name:'peepo<b>Tupper',rarity:'epic',shieldHours:40.1,hp:3000},common={id:'c1',name:'whay',rarity:'common',shieldHours:.42,hp:30};
 // The first copy the account has ever had.
 let p=line(epic,{fresh:true},{e1:1});
 assert.deepEqual(p.text,['peepo&lt;b&gt;Tupper','новый',p.hours(40.1),'3 000 HP'.replace(' ',num(3000).slice(1,2))]);
 assert.ok(!p.html.includes('prize-rarity'),'The rarity is on the winning tile, in its colour and its word: not said a second time beside the name');
 assert.ok(p.html.startsWith('<span class="prize-name"><strong>peepo&lt;b&gt;Tupper</strong><span class="prize-badge new" title="Новый стикер в коллекции! Он добавлен в твой инвентарь.">новый</span></span><span class="prize-marks">'));
 // The two marks are the pill of the cards' shield: an icon, a few characters, the sentence as tooltip and for a screen reader.
 const marks=[...p.html.matchAll(/<span class="case-shield" role="img" title="([^"]+)" aria-label="([^"]+)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="[^"]+"\/><\/svg>([^<]+)<\/span>/g)].map(m=>({title:m[1],label:m[2],text:m[3]}));
 assert.deepEqual(marks,[{title:`Щит ${p.hours(40.1)}: столько после наклейки стикер нельзя перекрыть`,label:`Щит ${p.hours(40.1)}: столько после наклейки стикер нельзя перекрыть`,text:p.hours(40.1)},{title:`Сила ${num(3000)} HP: столько выдерживает стикер и столько же снимает его удар`,label:`Сила ${num(3000)} HP: столько выдерживает стикер и столько же снимает его удар`,text:`${num(3000)} HP`}]);
 // The damage is the HP, by the rules: it is not written a second time. No picture either: the prize is on the reel.
 assert.ok(!/урона|ТВОЙ СТИКЕР|<img|<small/.test(p.html));
 assert.equal(p.says,`Epic: peepo<b>Tupper. Новый стикер в коллекции! Он добавлен в твой инвентарь. Щит ${p.hours(40.1)}: столько после наклейки стикер нельзя перекрыть. Сила ${num(3000)} HP: столько выдерживает стикер и столько же снимает его удар.`);
 // A repeat: how many there are now.
 p=line(common,{fresh:false},{c1:3});
 assert.deepEqual(p.text,['whay','×3','25 мин','30 HP']);
 assert.ok(p.html.includes('<span class="prize-badge" title="Стикер добавлен в твой инвентарь. Теперь таких у тебя: 3.">×3</span>'));
 assert.equal(line(common,{},{}).text[1],'×1','A repeat the page has no count of is one');
 // The free one of the day keeps its sentence, as the tooltip.
 p=line(common,{free:true,fresh:true},{c1:1});
 assert.ok(p.html.includes('<span class="prize-badge new" title="Бесплатный стикер дня добавлен в твой инвентарь. Завтра будет ещё один.">новый</span>'));
 assert.ok(p.says.includes('Бесплатный стикер дня добавлен в твой инвентарь. Завтра будет ещё один.'));
 // The line is put up when the reel has stopped, said to a screen reader, and the reminder to save may follow it.
 assert.match(app,/spinState='won';[^\n]*const prize=prizeLine\(win,d\);\$\('#winnerReveal'\)\.hidden=false;\$\('#winnerReveal'\)\.innerHTML=prize\.html;caseSays\(prize\.says\);dropHint\(win\);\$\('#revealButton'\)\.textContent='Забрать';\$\('#revealButton'\)\.title='Забрать в коллекцию: закрыть кейс и перейти к своим стикерам';/);
 // A narrow phone keeps the line one line: the name and the rarity are read on the prize's own sticker, right over it,
 // where the name may take two lines; the line keeps the three marks. While the reel runs again the line keeps its room.
 const narrow=css.slice(css.indexOf('@media(max-width:480px){'),css.indexOf('@media(max-width:340px){'));
 assert.match(narrow,/\n  \.winner-reveal\{flex-wrap:nowrap\}\n  \.prize-name strong\{display:none\}/);
 assert.match(css,/\.case-dialog\.won \.reel-item\.winning span\{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow-wrap:anywhere\}/);
 assert.match(css,/\.case-dialog\.again\.spinning \.winner-reveal\{visibility:hidden\}/);
});

test('the buttons say a few words: the price, how many coins are missing, «Забрать»; the sound switch is an icon',()=>{
 // The opening button, before a win.
 const arm=({guest=false,balance=0,free=false})=>{const b={disabled:null,textContent:'',title:'?'};
  runInNewContext(`let guest=${guest},balance=${balance},currentCase={id:'pepe-1',cost:149};`+piece('function armReveal(){','// The reel. The strip of stickers')+';armReveal();',{$:()=>b,num,freeWay:()=>free===true?'daily':free||'',STREAK_CASE:'Бесплатный кейс за серию',guestNote:()=>'Секунду: проверяем, что ты не робот…'});return b;};
 assert.deepEqual(arm({balance:50000}),{disabled:false,textContent:'Открыть за 149 ◎',title:''});
 assert.deepEqual(arm({balance:100}),{disabled:true,textContent:'Не хватает 49 ◎',title:'Недостаточно монет: кейс стоит 149 ◎, у тебя 100 ◎'});
 assert.deepEqual(arm({balance:0,free:true}),{disabled:false,textContent:'Открыть бесплатно',title:'Бесплатный кейс дня'});
 // The free opening a streak of seven days gives is offered by the same words; the tooltip says which it is.
 assert.deepEqual(arm({balance:0,free:'streak'}),{disabled:false,textContent:'Открыть бесплатно',title:'Бесплатный кейс за серию'});
 assert.deepEqual(arm({guest:true}),{disabled:true,textContent:'Секунду: проверяем, что ты не робот…',title:''});
 // «Открыть ещё», after a win: the same words; while the reel runs the pressed button keeps «Открываем…».
 const again=(state,balance)=>{const b={disabled:null,textContent:'Открываем…',title:''},coins={textContent:''};
  runInNewContext(`let balance=${balance},currentCase={id:'pepe-1',cost:149},spinState='${state}';`+piece('const shortBy=','// The reel. The strip of stickers')+piece('function renderCaseWallet(){',"$('#revealButton').onclick=")+';renderCaseWallet();',{$:sel=>sel==='#caseBalance'?coins:b,num});return {...b,coins:coins.textContent};};
 assert.deepEqual(again('won',5000),{disabled:false,textContent:`Открыть ещё за 149 ◎`,title:'Открыть тот же кейс',coins:num(5000)});
 assert.deepEqual(again('won',3),{disabled:true,textContent:'Не хватает 146 ◎',title:'Недостаточно монет: кейс стоит 149 ◎, у тебя 3 ◎',coins:'3'});
 assert.deepEqual(again('spinning',3),{disabled:null,textContent:'Открываем…',title:'',coins:'3'});
 // The longer wordings are gone from the buttons (the server's refusal «Недостаточно монет» is another matter).
 for(const gone of ["'Недостаточно монет'","'Забрать в коллекцию'","Открыть бесплатно · кейс дня","'Звук вкл.'","'Звук выкл.'"])assert.ok(!app.includes(gone),gone);
 // The sound: one button with an icon, pressed while the sound is on; what it does is its label, what it is its tooltip.
 const b={attrs:{},title:'',setAttribute(k,v){this.attrs[k]=v;},set textContent(v){throw Error('The icon is not written over');}};let beeps=0;
 const context={$:()=>b,beep:()=>{beeps++;}};
 runInNewContext('let sound=false;'+piece("$('#soundToggle').onclick=",'// A sticker of the reel')+";this.press=()=>$('#soundToggle').onclick();this.on=()=>sound;",context);
 context.press();assert.deepEqual([context.on(),b.attrs,b.title,beeps],[true,{'aria-pressed':'true','aria-label':'Выключить звук открытия'},'Звук открытия включён',1]);
 context.press();assert.deepEqual([context.on(),b.attrs,b.title,beeps],[false,{'aria-pressed':'false','aria-label':'Включить звук открытия'},'Звук открытия выключен',1]);
 assert.match(css,/\.case-dialog \.sound-toggle\{display:grid;place-items:center;width:36px;height:36px;/);
 assert.match(css,/\.sound-toggle \.waves,\.sound-toggle\[aria-pressed=true\] \.mute\{display:none\}\n\.sound-toggle\[aria-pressed=true\] \.waves\{display:inline\}/);
 // Words too long for a button (a guest's notice) wrap inside it; a coin sign does not make a button a pixel taller.
 assert.match(css,/\.case-dialog \.dialog-actions \.dialog-action\{flex:0 1 auto;max-width:100%;line-height:20px;white-space:normal\}/);
 assert.match(css,/\.case-dialog \.dialog-actions\{flex-wrap:nowrap;/);
});

test('a low window gets the whole dialog at once: a head of one row, no chest, the low reel',()=>{
 const low=css.slice(css.indexOf('@media(max-height:520px){'),css.indexOf('/* Reduced motion:'));
 for(const rule of ['.case-dialog .dialog-head{flex-wrap:nowrap;','.case-dialog .case-marks{flex:1 1 auto;order:1;flex-wrap:nowrap}','.case-tools{order:2}','.case-dialog .case-stage{display:none}','.case-dialog .roulette-shell{height:146px}','.case-dialog .reel-item{width:108px;height:124px;margin:0 4px;'])assert.ok(low.includes(rule),rule);
 // The old rules for a short screen, which dropped the odds and a word over the name, are not needed any more; the
 // bar of the guarantee stays in sight there, a little closer to its neighbours.
 assert.ok(!/@media\(max-height:(?:600|700)px\)/.test(css));assert.ok(!/case-odds/.test(css));assert.ok(low.includes('.case-luck{gap:5px;padding:8px 16px 8px}'));
});
