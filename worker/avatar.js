// A player's own avatar (the owner's decision of 9 October 2026, after wplace.live): a picture of AVATAR_SIZE by
// AVATAR_SIZE points, bought once for coins and changed for free afterwards. Until then, and whenever the player or
// the owner takes it off, the avatar is the same cat for everyone.
// The file a player chooses never leaves the browser. The page shrinks it there and sends only the colours of the
// points: three bytes each (red, green, blue), row by row from the top, 3 072 bytes written as base64. That text is
// all the server takes and all it keeps: its length is fixed and every character of it is checked, so whatever is
// stored is a picture of this size and nothing else. What others are shown is a file the server writes itself from
// those colours (avatarBmp), never anything a player sent.
// Pure code with no request in it: the game's server and the owner's tools (admin/) both use it.
export const AVATAR_SIZE=32;
// The price of the first picture, in coins, paid once. The pages get it with the account's state and write it nowhere.
export const AVATAR_PRICE=2000;
// New pictures one account may set in a UTC day, the bought one included. Someone trying pictures on sets a few; the
// preview is drawn in the browser and costs nothing. Past this a script would only be writing to the database.
export const AVATAR_PER_DAY=10;
const BYTES=AVATAR_SIZE*AVATAR_SIZE*3,CHARS=BYTES/3*4,TEXT=new RegExp(`^[A-Za-z0-9+/]{${CHARS}}$`);
// The colours as they are sent and stored: exactly CHARS characters of base64. BYTES is a multiple of three, so there
// is no padding and no second way to write the same bytes.
export const avatarPixels=text=>typeof text==='string'&&text.length===CHARS&&TEXT.test(text);
// The picture as a file every browser shows: a BMP of 24 bits a point. Its header is 54 bytes that depend on nothing
// but the size; the rows follow from the bottom one up, each point as blue, green, red. A row of 32 points is 96
// bytes, a multiple of four already, so no row needs filling up.
export function avatarBmp(text){
 const rgb=Uint8Array.from(atob(text),c=>c.charCodeAt(0)),file=new Uint8Array(54+BYTES),head=new DataView(file.buffer);
 file[0]=0x42;file[1]=0x4d;head.setUint32(2,file.length,true);head.setUint32(10,54,true);head.setUint32(14,40,true);head.setInt32(18,AVATAR_SIZE,true);head.setInt32(22,AVATAR_SIZE,true);head.setUint16(26,1,true);head.setUint16(28,24,true);head.setUint32(34,BYTES,true);head.setInt32(38,2835,true);head.setInt32(42,2835,true);
 for(let y=0;y<AVATAR_SIZE;y++)for(let x=0;x<AVATAR_SIZE;x++){const from=(y*AVATAR_SIZE+x)*3,to=54+((AVATAR_SIZE-1-y)*AVATAR_SIZE+x)*3;file[to]=rgb[from+2];file[to+1]=rgb[from+1];file[to+2]=rgb[from];}
 return file;
}
// What the account's state says about its avatar. rev: the number of the picture shown, 0 for the cat. bought: the
// price is paid. A row read from a database that has not had its migration yet has neither column: the cat, not bought.
export const avatarView=a=>({rev:a?.avatar||0,bought:(a?.avatar_made||0)>0,price:AVATAR_PRICE});
