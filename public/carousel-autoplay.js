export const CASE_CAROUSEL_INTERVAL=5000;

// One timer at a time; every interaction resumes with a full reading interval.
export function createCarouselAutoplay({blocked,advance,onPlaying=()=>{},setTimer=setTimeout,clearTimer=clearTimeout,interval=CASE_CAROUSEL_INTERVAL}){
 let timer=null;
 function refresh(){
  if(timer!==null)clearTimer(timer);
  timer=null;
  const playing=!blocked();
  onPlaying(playing);
  if(!playing)return;
  timer=setTimer(()=>{timer=null;if(!blocked())advance();refresh();},interval);
 }
 function stop(){if(timer!==null)clearTimer(timer);timer=null;onPlaying(false);}
 return {refresh,stop};
}
