import {openPvpBuildEditor} from "./standalone-pvp-build-ui.js";

// One editor owns the preparation gate until an applied build has finished loading.
// Keeping this lifecycle separate prevents a scene change from releasing the countdown early.
export function createPvpBuildAccess({builds,prepare,commit,finish,onError,openEditor=openPvpBuildEditor}) {
  let active=null;
  function open(character,{onApply=()=>{},onClose=()=>{}}={}) {
    if(active)return active.control;
    const session={editor:null,closed:false,applied:null,finishing:null,context:null};
    const prepared=Promise.resolve().then(()=>prepare(character));
    async function complete(){
      if(session.finishing)return session.finishing;
      session.finishing=(async()=>{
        try{
          const context=await prepared;
          try{if(session.applied)await commit(context,session.applied);}
          finally{await finish(context);}
        }catch(error){onError(error);}
        finally{if(active===session)active=null;onClose();}
      })();
      return session.finishing;
    }
    const close=()=>{
      if(session.closed)return session.finishing;
      session.closed=true;
      if(session.editor)session.editor.close();
      return complete();
    };
    session.control={close};active=session;
    prepared.then(context=>{
      session.context=context;
      if(session.closed)return;
      try{
        session.editor=openEditor({builds,character,notice:context?.notice??"",applyLabel:context?.applyLabel,target:context?.target??"next",
          onApply:build=>{onApply(build);session.applied=build;},
          onClose:()=>{session.closed=true;void complete();}});
      }catch(error){onError(error);session.closed=true;void complete();}
    },()=>{session.closed=true;void complete();});
    return session.control;
  }
  return {open,close:()=>active?.control.close(),get opened(){return !!active;}};
}
