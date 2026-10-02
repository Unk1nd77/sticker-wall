const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const families={pepe:{hue:135,label:'PEPE'},doge:{hue:35,label:'DOGE'},troll:{hue:355,label:'TROLL'},cats:{hue:195,label:'CATS'},wojak:{hue:215,label:'WOJAK'},classic:{hue:270,label:'CLASSICS'}};
let artworkSequence=0;

// Original vector packaging: a themed shell and an emblem from this case only.
// The same artwork is used by the carousel, case list and opening dialog.
export function caseArtwork(c){
 const family=families[c.family]||families.classic;
 const volume=Number(c.name.match(/Vol\.\s*(\d+)/i)?.[1]||c.number||1);
 const hue=(family.hue+(volume-1)*9)%360;
 const id=`case-${String(c.id).replace(/[^a-z0-9-]/gi,'')}-${++artworkSequence}`;
 const color=(light,saturation=68)=>`hsl(${hue} ${saturation}% ${light}%)`;
 const patterns=[
  '<path d="M0 0 20 20M-10 0 10 20M10 0 30 20"/>',
  '<path d="m0 6 10 6 10-6m-20 8 10 6 10-6"/>',
  '<path d="M0 10h20M10 0v20"/><circle cx="10" cy="10" r="3"/>',
  '<path d="m10 2 8 8-8 8-8-8z"/>'
 ];
 const emblem=c.cover||c.preview?.[0]?.url||'';
 return `<svg class="case-illustration" viewBox="0 0 225 163" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-case-art="${esc(c.id)}">
 <defs>
  <linearGradient id="${id}-front" x2=".8" y2="1"><stop stop-color="${color(34)}"/><stop offset="1" stop-color="${color(13,45)}"/></linearGradient>
  <linearGradient id="${id}-lid" x2=".3" y2="1"><stop stop-color="${color(68)}"/><stop offset="1" stop-color="${color(30)}"/></linearGradient>
  <linearGradient id="${id}-side" x2="0" y2="1"><stop stop-color="${color(24)}"/><stop offset="1" stop-color="${color(9,40)}"/></linearGradient>
  <pattern id="${id}-pattern" width="20" height="20" patternUnits="userSpaceOnUse"><g fill="none" stroke="${color(72)}" stroke-width=".8" opacity=".24">${patterns[(volume-1)%patterns.length]}</g></pattern>
  <clipPath id="${id}-badge"><rect x="62" y="83" width="60" height="57" rx="9"/></clipPath>
 </defs>
 <ellipse cx="112" cy="154" rx="94" ry="7" fill="#000" opacity=".26"/>
 <path d="m8 53 59-36 150 20-59 36z" fill="url(#${id}-lid)" stroke="${color(77)}" stroke-width="1.5"/>
 <path d="m158 73 59-36v86l-59 36z" fill="url(#${id}-side)" stroke="${color(48)}" stroke-width="1.5"/>
 <path d="m8 53 150 20v86L8 139z" fill="url(#${id}-front)" stroke="${color(60)}" stroke-width="1.5"/>
 <path d="m14 64 138 18v68L14 132z" fill="url(#${id}-pattern)"/>
 <path d="m24 44 59-18 105 14-35 21z" fill="#11151d" stroke="${color(75)}" stroke-width="1.5"/>
 <path d="m75 33 15-8 42 6 1 6-10 5-2-7-29-4-10 6z" fill="#202632" stroke="#8f9ba7"/>
 <path d="m8 66 150 20 59-36M8 128l150 20 59-36" fill="none" stroke="${color(73)}" stroke-width="3"/>
 <path d="m26 56 13 2v85l-13-2zM134 70l13 2v84l-13-2z" fill="#131820" stroke="#687480" stroke-width="1"/>
 <path d="m26 72 13 2v17l-13-2zM134 86l13 2v17l-13-2z" fill="#a8b5bd" stroke="#18202a"/>
 <path d="m29 76 7 1v8l-7-1zM137 90l7 1v8l-7-1z" fill="${color(82)}"/>
 <g transform="skewY(7)">
  <rect x="58" y="80" width="68" height="64" rx="11" fill="#0d1118" stroke="${color(79)}" stroke-width="2"/>
  <image href="${esc(emblem)}" x="62" y="83" width="60" height="57" preserveAspectRatio="xMidYMid meet" clip-path="url(#${id}-badge)"/>
 </g>
 <text x="51" y="60" transform="rotate(7 51 60)" fill="#fff" font-family="system-ui,sans-serif" font-size="10" font-weight="800" letter-spacing="1">${family.label}</text>
 <text x="179" y="101" fill="${color(86)}" font-family="system-ui,sans-serif" font-size="16" font-weight="800" transform="rotate(-30 179 101)">${String(volume).padStart(2,'0')}</text>
 <path d="m14 57 8 1M147 75l6 1M164 74l6-4" stroke="#fff" stroke-width="2" opacity=".8"/>
 </svg>`;
}
