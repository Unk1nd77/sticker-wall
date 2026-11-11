// The picture of the payment bot (@BotFather → Edit Bot → Edit Botpic): the site's cat (public/logo-mark.png, 42 px)
// redrawn as crisp pixel art, 640×640, the head kept inside the circle Telegram crops to.
// Run: node scripts/bot-avatar.mjs docs/bot/avatar-purple.png purple   (or dark)
import sharp from 'sharp';
const out=process.argv[2],bgMode=process.argv[3]||'dark';
const HEAD=[
'.XX............XX.',
'.XXX..........XXX.',
'.XXXX........XXXX.',
'.XXXXXXXXXXXXXXXX.',
'.XXXXXXXXXXXXXXXX.',
'XXXXXXXXXXXXXXXXXX',
'XXXXXXXXXXXXXXXXXX',
'XXXXXXXXXXXXXXXXXX',
'XXXXXXXXXXXXXXXXXX',
'XXXXXXXXXXXXXXXXXX',
'XXXXXXXXXXXXXXXXXX',
'.XXXXXXXXXXXXXXXX.',
'.XXXXXXXXXXXXXXXX.',
'..XXXXXXXXXXXXXX..',
'...XXXXXXXXXXXX...',
'.....XXXXXXXX.....'];
const N=24,OX=3,OY=4,CELL=24,PAD=(640-N*CELL)/2;
const inHead=(r,c)=>r>=0&&r<HEAD.length&&c>=0&&c<18&&HEAD[r][c]==='X';
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t)),css=([r,g,b])=>`rgb(${r},${g},${b})`;
const TOP=hex('#f6f1ff'),MID=hex('#ddcdff'),BOT=hex('#a6dcff'),EDGE=hex('#9a6cf2'),OUT=hex('#0d0a1a');
const special={};
const put=(r,c,col)=>{special[r+','+c]=col;special[r+','+(17-c)]=col;};
// Ears inside.
for(const [r,c] of [[1,2],[2,2],[2,3],[3,2],[3,3]])put(r,c,hex('#ff3fb4'));
// Eyes: dark, a glint, a warm rim below.
for(let r=7;r<=9;r++)for(let c=4;c<=6;c++)put(r,c,hex('#15101f'));
put(7,6,hex('#ffffff'));
// Nose and mouth.
put(10,8,hex('#3a2340'));put(11,7,hex('#3a2340'));put(11,8,hex('#e0405a'));
// Cheeks.
put(11,3,hex('#ffb3dc'));
const rects=[];
const cell=(r,c,col)=>rects.push(`<rect x="${PAD+c*CELL}" y="${PAD+r*CELL}" width="${CELL}" height="${CELL}" fill="${css(col)}"/>`);
for(let r=-1;r<=HEAD.length;r++)for(let c=-1;c<=18;c++){
 const R=r+OY,C=c+OX;
 if(inHead(r,c)){
  const t=r/(HEAD.length-1),base=t<.5?mix(TOP,MID,t*2):mix(MID,BOT,(t-.5)*2);
  const edge=!inHead(r-1,c)||!inHead(r+1,c)||!inHead(r,c-1)||!inHead(r,c+1);
  cell(R,C,special[r+','+c]||(edge?mix(base,EDGE,.55):base));
 }else if(inHead(r-1,c)||inHead(r+1,c)||inHead(r,c-1)||inHead(r,c+1))cell(R,C,OUT);
}
// Whiskers.
for(const r of [8,10])for(const c of [-3,-2,19,20])cell(r+OY,c+OX,hex('#e9dcff'));
const bg=bgMode==='purple'
 ?`<radialGradient id="g" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#9b5cff"/><stop offset="1" stop-color="#4a1d9e"/></radialGradient>`
 :`<radialGradient id="g" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#2b2150"/><stop offset="1" stop-color="#11131b"/></radialGradient>`;
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" shape-rendering="crispEdges"><defs>${bg}</defs><rect width="640" height="640" fill="url(#g)"/>${rects.join('')}</svg>`;
await sharp(Buffer.from(svg)).png().toFile(out);
console.log('saved',out);
