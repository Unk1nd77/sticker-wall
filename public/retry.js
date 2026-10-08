// Start-up that does not give up. `attempt` is run until it succeeds, with a growing pause after every failure:
// 2, 4, 8, 15 seconds, then every 30. One attempt and one timer at a time: run() during an attempt does nothing,
// run() during a pause starts the next attempt at once («Повторить сейчас»), and after the success it does nothing
// for good. `done` gets the answer of the attempt that succeeded, exactly once.
export const RETRY_PAUSES=[2000,4000,8000,15000,30000];
export function createRetry({attempt,done,trying=()=>{},waiting=()=>{},pauses=RETRY_PAUSES,setTimer=setTimeout,clearTimer=clearTimeout}){
 let timer=null,running=false,finished=false,failures=0;
 async function run(){
  if(running||finished)return;
  running=true;
  if(timer!==null){clearTimer(timer);timer=null;}
  trying(failures);
  let answer,error=null;
  try{answer=await attempt();}catch(e){error=e||Error('failed');}
  running=false;
  if(!error){finished=true;done(answer);return;}
  const pause=pauses[Math.min(failures++,pauses.length-1)];
  waiting(error,pause);
  timer=setTimer(()=>{timer=null;run();},pause);
 }
 return {run,get finished(){return finished;},get waiting(){return timer!==null;}};
}
