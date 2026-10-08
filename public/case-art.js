import {CASE_ARTWORKS} from './case-art-manifest.js?v=3';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Use the complete raster in all three surfaces. Never rotate, crop or recompose.
// lazy: for a list of many cases, where a picture is fetched only when it comes near the screen (and never while
// its page is hidden). A picture that is on screen at once (a slide, the opening stage) is not lazy.
export function caseArtwork(c,lazy=false){
 const art=CASE_ARTWORKS[c.id]||CASE_ARTWORKS['classic-1'];
 const f=art.frame||{size:100,left:0,top:0};
 return `<span class="case-image-frame"><img class="case-illustration" src="${art.url}" width="1024" height="1024" alt="" aria-hidden="true" decoding="async"${lazy?' loading="lazy"':''} style="--art-size:${f.size}%;--art-left:${f.left}%;--art-top:${f.top}%" data-case-art="${esc(c.id)}" data-case-hero="${esc(art.heroId)}"></span>`;
}
// The address of the picture alone, to fetch it ahead of the slide that will show it.
export function caseArtUrl(c){
 return (CASE_ARTWORKS[c.id]||CASE_ARTWORKS['classic-1']).url;
}
export function caseAccent(c){
 return (CASE_ARTWORKS[c.id]||CASE_ARTWORKS['classic-1']).accent;
}
