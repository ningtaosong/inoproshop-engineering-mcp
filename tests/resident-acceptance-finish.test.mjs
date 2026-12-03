import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {checkBeforeShutdown,checkSelectedApplication,AcceptanceFinish,waitForFinishCommand} from '../scripts/lib/resident-acceptance-finish.mjs';
test('finish proof failure leaves only a fresh explicit command eligible, and EOF cannot repeat',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'resident-finish-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const send=(name,review)=>fs.writeFile(path.join(dir,name),JSON.stringify({review}),{flag:'wx'});
 await send('finish.json',1);
 const reviews=[],errors=[];let eof=0;
 await waitForFinishCommand(dir,async(command,markEOF)=>{
  reviews.push(command.review);
  if(command.review===1)throw Error('original proof failed');
  markEOF();eof++;throw Error('exit observation failed');
 },async({name,nextControl,dispatched,error})=>{
  errors.push(error.message);
  if(dispatched){assert.equal(nextControl,null);return;}
  assert.equal(name,'finish.json');assert.equal(eof,0);assert.match(nextControl,/^finish-[0-9a-f-]{36}\.json$/);
  await send(nextControl,2);
 });
 assert.deepEqual(reviews,[1,2]);assert.equal(eof,1);assert.deepEqual(errors,['original proof failed','exit observation failed']);
});
test('first inspect may select the unique registered Application when the original open had none',()=>{
 const applicationId='10000000-0000-4000-8000-000000000001',applications=[{applicationId,path:['Application']}];
 const session={projectId:'p',sessionId:'s',applicationId,applications};
 const request={command:'inspect',sequence:1,args:{}},result={data:{applicationId,applications}};
 const op={tool:'project_open',args:{},project:{projectId:'p',sessionId:'s'},response:{data:{session:structuredClone(session)}}};
 const check=(q=request,r=result,o=op)=>checkSelectedApplication(q,r,o,applicationId,applications,session);
 check();
 assert.equal(Object.hasOwn(op.project,'applicationId'),false);
 assert.equal(Object.hasOwn(request.args,'applicationId'),false);
 for(const q of [{...request,sequence:2},{...request,command:'read'},{...request,args:{applicationId}},{...request,args:{applicationId:null}}])assert.throws(()=>check(q));
 for(const wrong of [{tool:'object_read'},{args:{applicationId}},{project:{...op.project,applicationId:null}},{response:{}}])assert.throws(()=>check(request,result,{...op,...wrong}));
 for(const wrong of [{projectId:'other'},{sessionId:'other'},{applicationId:'other'},{applications:[]}]){
  assert.throws(()=>check(request,result,{...op,response:{data:{session:{...session,...wrong}}}}));
 }
 for(const candidates of [[],[...applications,...applications],[{applicationId,path:[]}],[{applicationId,path:['Other']}]])assert.throws(()=>check(request,{data:{applicationId,applications:candidates}}));
});
const proof=()=>({authorization:'explicit',projectCloseDecision:'discard old test only',activeOperations:0,currentDiskHash:'a'.repeat(64),expectedDiskHash:'a'.repeat(64),currentFileId:'1:2',expectedFileId:'1:2',launchId:'launch',ideIdentity:{pid:1,startId:'123'},serviceIdentity:{pid:2,startId:'456'},ideObservation:{state:'exited'},serviceObservation:{state:'running',identity:{pid:2,startId:'456'}},nativeExit:{launchId:'launch',pid:1,processIdentity:{pid:1,startId:'123'},code:0,signal:null,at:'2026-11-26T12:05:50Z',lastSequence:2},requestCoverageComplete:true,sequences:[1,2],receiverFailure:null,stopRecord:null});
test('pre-shutdown accepts alive owning service after bound normal IDE exit',()=>assert.equal(checkBeforeShutdown(proof()).serviceObservation.state,'running'));
for(const [name,change] of [
 ['IDE running',p=>p.ideObservation.state='running'],['unknown exit',p=>delete p.nativeExit.code],['nonzero exit',p=>p.nativeExit.code=1],['wrong exit identity',p=>p.nativeExit.processIdentity.startId='other'],['active operation',p=>p.activeOperations=1],['wrong service',p=>p.serviceObservation.identity.startId='other'],['disk change',p=>p.currentDiskHash='b'.repeat(64)],['incomplete coverage',p=>p.sequences=[1]],['receiver error',p=>p.receiverFailure={message:'first'}]
])test('refuses before shutdown: '+name,async()=>{const p=proof();change(p);let calls=0;const c=new AcceptanceFinish({before:async()=>p,shutdown:async()=>calls++,record:async()=>{}});await assert.rejects(c.run());assert.equal(calls,0);});
test('legacy full reopen precondition produces circular service-alive failure; fixed sequencing waits until after exit',async()=>{let alive=true;const trace=[];const full=async()=>{trace.push('full-proof');if(alive)throw Error('Prior IDE/service remains alive or cannot be ruled out');return {passed:true};};await assert.rejects(full(),/remains alive/);trace.length=0;const c=new AcceptanceFinish({before:async()=>{trace.push('ide-proof');return proof();},shutdown:async()=>{trace.push('shutdown');alive=false;},observeExit:async()=>{trace.push('exit');return {code:0,signal:null};},reopenProof:full,record:async()=>{}});await c.run();assert.deepEqual(trace,['ide-proof','shutdown','exit','full-proof']);});
test('failure after shutdown retains first error and cannot repeat shutdown',async()=>{let calls=0;const e=Error('exit unknown');const c=new AcceptanceFinish({before:async()=>proof(),shutdown:async()=>calls++,observeExit:async()=>{throw e;},record:async()=>{}});await assert.rejects(c.run(),x=>x===e);await assert.rejects(c.run(),/already attempted/);assert.equal(calls,1);assert.equal(c.firstError,e);});
test('evidence publication failure before shutdown dispatches nothing and retains original error',async()=>{let calls=0;const e=Error('publish first');const c=new AcceptanceFinish({before:async()=>proof(),shutdown:async()=>calls++,record:async()=>{throw e;}});await assert.rejects(c.run(),x=>x===e);assert.equal(calls,0);assert.equal(c.firstError,e);assert.equal(c.recordError,e);});
test('initial optional Application is bound to returned unique list and registered identity; not fabricated in original request',()=>{const q={command:'inspect',sequence:1,args:{}},apps=[{applicationId:'a',path:['Application']}];checkSelectedApplication(q,{data:{applicationId:'a',applications:apps}},{tool:'project_open',project:{applicationId:'a'}},'a',apps);assert.deepEqual(q.args,{});});
test('missing noninitial Application and mismatched selection reject',()=>{const r={data:{applicationId:'a'}},o={project:{applicationId:'a'}};assert.throws(()=>checkSelectedApplication({command:'read',sequence:2,args:{}},r,o,'a'));assert.throws(()=>checkSelectedApplication({command:'inspect',sequence:1,args:{applicationId:null}},r,o,'a'));assert.throws(()=>checkSelectedApplication({command:'inspect',sequence:1,args:{}},{data:{applicationId:'b'}},o,'a'));});
test('inferred selection requires original tool, full unique list and unchanged registered list',()=>{const q={command:'inspect',sequence:1,args:{}},apps=[{applicationId:'a',path:['Application']}],r={data:{applicationId:'a',applications:apps}},o={tool:'project_open',project:{applicationId:'a'}};assert.throws(()=>checkSelectedApplication(q,r,{...o,tool:'object_read'},'a',apps));assert.throws(()=>checkSelectedApplication(q,{data:{applicationId:'a'}},o,'a',apps));assert.throws(()=>checkSelectedApplication(q,{data:{applicationId:'a',applications:[...apps,...apps]}},o,'a',apps));assert.throws(()=>checkSelectedApplication(q,r,o,'a',[]));});
