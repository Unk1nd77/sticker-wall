#!/usr/bin/env node
// Prints the player funnel of the last 30 days as a table.
//   node scripts/funnel.mjs <base url> <admin key>      (or FUNNEL_URL and ADMIN_KEY in the environment)
import {pathToFileURL} from 'node:url';
// One line per day, one column per step, then the total and the share of visitors that reached each step.
export function funnelTable({steps,rows}){
 const used=steps.filter(s=>rows.some(r=>r.step===s)||!['account_linked','purchased'].includes(s)),days=[...new Set(rows.map(r=>r.day))].sort();
 const at=(day,step)=>rows.find(r=>r.day===day&&r.step===step)?.count||0,total=Object.fromEntries(used.map(s=>[s,rows.filter(r=>r.step===s).reduce((n,r)=>n+r.count,0)]));
 const share=s=>total.visited?(total[s]/total.visited*100).toFixed(1)+'%':'-';
 const table=[['day',...used],...days.map(d=>[d,...used.map(s=>String(at(d,s)))]),['total',...used.map(s=>String(total[s]))],['of visited',...used.map(share)]];
 const width=table[0].map((_,i)=>Math.max(...table.map(r=>r[i].length)));
 const line=r=>r.map((c,i)=>i?c.padStart(width[i]):c.padEnd(width[i])).join('  ');
 return [line(table[0]),width.map(w=>'-'.repeat(w)).join('  '),...table.slice(1,-2).map(line),width.map(w=>'-'.repeat(w)).join('  '),...table.slice(-2).map(line)].join('\n');
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){
 const base=(process.argv[2]||process.env.FUNNEL_URL||'').replace(/\/+$/,''),key=process.argv[3]||process.env.ADMIN_KEY||'';
 if(!base||!key){console.error('Usage: node scripts/funnel.mjs <base url> <admin key>');process.exit(2);}
 const r=await fetch(base+'/api/funnel',{headers:{'x-admin-key':key}});
 if(!r.ok){console.error(r.status===404?'404: wrong key, or ADMIN_KEY is not set on the server':'Request failed: '+r.status);process.exit(1);}
 const data=await r.json();
 console.log(`Funnel ${data.since} .. ${data.today} (${data.days} days, UTC)\n`);
 console.log(data.rows.length?funnelTable(data):'No counters yet.');
}
