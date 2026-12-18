import test from 'node:test';
import assert from 'node:assert/strict';
import {createPvpBuildAccess} from '../ro-survivors-frontend-2026-12-02/standalone-pvp-build-access.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('the preparation gate is held until the new battle build has finished loading',async()=>{
 const events=[];let editor,loaded;
 const access=createPvpBuildAccess({builds:{},prepare:async()=>{events.push('pause');return {launch:1};},
  commit:async(context,build)=>{assert.equal(context.launch,1);assert.equal(build.stats.str,45);events.push('load');await new Promise(r=>loaded=r);events.push('loaded');},
  finish:async()=>events.push('resume'),onError:error=>{throw error;},openEditor:options=>{editor=options;events.push('open');return {close:()=>options.onClose()};}});
 const first=access.open({id:'hero'});await tick();assert.equal(access.open({id:'other'}),first);
 editor.onApply({stats:{str:45}});const closed=first.close();await tick();assert.deepEqual(events,['pause','open','load']);assert.equal(access.opened,true);
 loaded();await closed;assert.deepEqual(events,['pause','open','load','loaded','resume']);assert.equal(access.opened,false);
});
test('closing during the preparation handshake never opens an orphan editor and releases the gate once',async()=>{
 let ready,opened=0,resumed=0;
 const access=createPvpBuildAccess({builds:{},prepare:()=>new Promise(r=>ready=r),commit:async()=>assert.fail('cancelled edit committed'),finish:async()=>resumed++,onError:error=>{throw error;},openEditor:()=>{opened++;}});
 const control=access.open({id:'hero'});await tick();const closed=control.close();ready({});await closed;
 assert.equal(opened,0);assert.equal(resumed,1);assert.equal(access.opened,false);
});
test('failed rebuilds still release preparation and report a recoverable error',async()=>{
 let editor,resumed=0;const errors=[];
 const access=createPvpBuildAccess({builds:{},prepare:async()=>({}),commit:async()=>{throw Error('load failed');},finish:async()=>resumed++,onError:error=>errors.push(error.message),openEditor:options=>{editor=options;return{close:()=>options.onClose()};}});
 const control=access.open({id:'hero'});await tick();editor.onApply({});await control.close();assert.equal(resumed,1);assert.deepEqual(errors,['load failed']);assert.equal(access.opened,false);
});
