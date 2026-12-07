// The visible output window owns the sole camera connection when detached.
// The opener sends only control state; no video is transferred between windows.
export function createDetach({onState,onRemoteStatus,onDetached,onReturn,onOutputReady,onRemoteReconnect,onRemoteReset}){
 const origin=location.origin,outputMode=new URLSearchParams(location.search).get('output')==='1';
 let child=null,ready=false,waiting=outputMode&&!!window.opener,closed=false,timer=null,latest=null;
 const post=(target,type,data)=>{try{target?.postMessage({prismaLab:1,type,data},origin);}catch{}};
 function back(){if(!child)return;child=null;ready=false;clearInterval(timer);onReturn();}
 window.addEventListener('message',e=>{
  if(e.origin!==origin||e.data?.prismaLab!==1)return;
  const {type,data}=e.data;
  if(outputMode&&e.source===window.opener){
   if(type==='state'){onState(data);if(waiting){waiting=false;onOutputReady();}}
   if(type==='reconnect'&&!waiting)onRemoteReconnect();
   if(type==='reset'&&!waiting)onRemoteReset();
   if(type==='return'){closed=true;window.close();}
  }else if(child&&e.source===child){
   if(type==='ready'){ready=true;post(child,'state',latest);}
   if(type==='status')onRemoteStatus(data);
   if(type==='controls')onState(data);
   if(type==='return')back();
  }
 });
 if(outputMode&&waiting){post(window.opener,'ready');}
 window.addEventListener('pagehide',()=>{if(outputMode&&!closed)post(window.opener,'return');});
 return {outputMode,get waiting(){return waiting;},get detached(){return !!child;},
  open(state){
   if(outputMode){post(window.opener,'return');closed=true;window.close();return false;}
   if(child&&!child.closed){child.focus();return true;}
   const url=new URL(location.href);url.searchParams.set('output','1');
   const win=window.open(url.href,'prisma-output','popup,width=960,height=720,resizable=yes');
   if(!win)return false;
   child=win;ready=false;latest=state;onDetached();
   timer=setInterval(()=>{if(child?.closed)back();},500);
   return true;
  },
  send(state){latest=state;if(child&&ready)post(child,'state',state);else if(outputMode&&!waiting)post(window.opener,'controls',state);},
  status(data){if(outputMode&&!waiting)post(window.opener,'status',data);},
  reconnect(){if(child&&ready)post(child,'reconnect');},
  reset(){if(child&&ready)post(child,'reset');},
  attach(){if(child){const win=child;post(win,'return');try{win.close();}catch{}back();}},
  returnOutput(){if(outputMode){post(window.opener,'return');closed=true;window.close();}}
 };
}
