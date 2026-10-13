// Luck that fades (the owner's decision of 12 October 2026): a newcomer is luckier and the luck comes down to the
// usual. Two things, both decided here, on the server, inside the action that opens the case:
//  - the first legendaries of a case price are guaranteed sooner (the ladder);
//  - an account's first paid cases give rare, epic and, from the fourth, legendary stickers more often (the weights),
//    and say nothing of it.
// This file is not among the ones a browser is handed (public/). A page is told what its bar needs (barOf) and the
// weights of the one opening it has just made, so that its reel is drawn by them; never the scheme.
import {RARITIES,GUARANTEE} from '../public/rules.js';
// The ladder, per case price: a legendary no later than the 20th paid case of that price, the next no later than 40
// cases after it, the next 80, and from then on GUARANTEE.legendary, as it was for everyone before. got: how many
// legendaries paid cases of that price have given the account, by luck or by the guarantee: each moves the ladder.
export const LEGENDARY_LADDER=[20,40,80];
export const legendaryWithin=got=>LEGENDARY_LADDER[got||0]??GUARANTEE.legendary;
// The weights paid case number n of an account is drawn by (1 is its first; cases of every price are counted
// together). Cases 1–3: rare 35, epic 17, no legendary, no mythic. Cases 4–20: rare 30, epic 14, legendary 7.8. Cases 21–40: all three come
// down by an even step a case (.5, .3 and .3) and are the usual 20, 8 and 1.8 at the 40th. From the 41st: the usual.
// Cases 1–3 give no legendary and no mythic at all (the owner's decision of 13 October 2026): a new account's coins
// buy three cases, and a script making accounts could open hundreds of those a day until a mythic came. Their two
// weights go to the epic there (17 with them). From the fourth case a mythic has its usual weight at every n; commons
// take up the difference. Counted in tenths,
// in whole numbers, so that every weight is the exact number and the five add up to 100. (7.8 and not a round 8: the
// fall to 1.8 over twenty cases is then three tenths a case.)
export const BOOST_CASES=40,LEGENDARY_EARLY=78;
const TENTHS=Object.fromEntries(Object.entries(RARITIES).map(([r,m])=>[r,Math.round(m.weight*10)]));
export function paidWeights(n){
 const usual=Object.fromEntries(Object.entries(RARITIES).map(([r,m])=>[r,m.weight]));
 if(!(n<=BOOST_CASES))return usual;
 const fall=(from,to)=>from-(from-to)/20*(n-20);
 const top=TENTHS.legendary+TENTHS.mythic;
 if(n<=3)return {...usual,common:(1000-350-150-top)/10,rare:35,epic:(150+top)/10,legendary:0,mythic:0};
 const [rare,epic,legendary]=n<=20?[300,140,LEGENDARY_EARLY]:[fall(300,TENTHS.rare),fall(140,TENTHS.epic),fall(LEGENDARY_EARLY,TENTHS.legendary)];
 return {...usual,common:(1000-rare-epic-legendary-TENTHS.mythic)/10,rare:rare/10,epic:epic/10,legendary:legendary/10};
}
// The account's record (accounts.pity, a JSON text; no column of its own was needed). By case price: [dry, drier, got],
// paid cases of that price since the last legendary, since the last mythic, and the legendaries they have given.
// Under `paid`: the account's paid cases of every price. A record written before 12 October 2026 has two numbers a
// price and no `paid`: such an account is on the first step of every ladder and its cases are counted from nothing.
const whole=v=>Number.isInteger(v)&&v>0?v:0;
export function luckRecord(pity){let all={};try{all=JSON.parse(pity||'{}')||{};}catch{}const {paid,...runs}=all;return {paid:whole(paid),runs};}
export const runOf=(runs,cost)=>{const [dry,drier,got]=Array.isArray(runs[cost])?runs[cost]:[];return [whole(dry),whole(drier),whole(got)];};
// What a page is told of a case price, and all it is told: paid cases opened since the last legendary, and which case
// in the row is the certain one on the step the account is on.
export const barOf=(runs,cost)=>{const [dry,,got]=runOf(runs,cost);return {opened:dry,needed:legendaryWithin(got)};};
