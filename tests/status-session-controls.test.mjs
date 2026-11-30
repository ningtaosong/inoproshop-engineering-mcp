import {test} from 'node:test';import assert from 'node:assert/strict';
import {validateControl,withControlClaim} from '../scripts/lib/status-session-controls.mjs';
const setup=()=>{
 const state={ticket:'ticket',sessionId:'session',sdkExited:false,busy:false,finishDispatched:false,phase:'read-finished-kept-open',firstError:null,sdkIdentity:{pid:1,startId:'one'},serviceIdentity:{pid:2,startId:'two'},projectPath:'D:/case.project',projectHash:'a'.repeat(64)};
 return {state,command:{id:'10000000-0000-4000-8000-000000000001',ticket:state.ticket,sessionId:state.sessionId,kind:'finish',authorization:'explicit user follow-up'},proof:{passed:true,sdkIdentity:state.sdkIdentity,serviceIdentity:state.serviceIdentity,projectPath:state.projectPath,projectHash:state.projectHash,exit:{code:0,signal:null},nativeEvidenceVerified:true,activeOperations:0}};
};
test('controller: valid future finish after task error preserves first error',()=>{const x=setup();x.state.phase='stopped-preserved';x.state.firstError={message:'original model failure'};const before=structuredClone(x);assert.deepEqual(validateControl(x.command,x.state,x.proof),{kind:'finish'});assert.deepEqual(x,before);});
test('controller: invalid request does not consume later authorized finish',()=>{const x=setup();assert.throws(()=>validateControl({...x.command,ticket:'wrong'},x.state,x.proof));assert.equal(x.state.finishDispatched,false);assert.equal(validateControl(x.command,x.state,x.proof).kind,'finish');});
for(const fault of ['authorization','sdk','service','hash','nonzero','signal','missing-evidence','busy','dispatched','active'])test('controller: reject '+fault,()=>{
 const x=setup();if(fault==='authorization')x.command.authorization='';if(fault==='sdk')x.proof.sdkIdentity={pid:1,startId:'reused'};if(fault==='service')x.proof.serviceIdentity={pid:2,startId:'reused'};if(fault==='hash')x.proof.projectHash='b'.repeat(64);if(fault==='nonzero')x.proof.exit.code=1;if(fault==='signal')x.proof.exit.signal='SIGTERM';if(fault==='missing-evidence')x.proof.nativeEvidenceVerified=false;if(fault==='busy')x.state.busy=true;if(fault==='dispatched')x.state.finishDispatched=true;if(fault==='active')x.proof.activeOperations=1;assert.throws(()=>validateControl(x.command,x.state,x.proof));
});
test('controller: continuation is a new explicit prompt; no implicit round',()=>{const x=setup();x.command.kind='next';assert.throws(()=>validateControl(x.command,x.state));x.command.prompt='only an explicitly authorized new instruction';assert.equal(validateControl(x.command,x.state).kind,'next');x.state.firstError={message:'stop'};assert.throws(()=>validateControl(x.command,x.state));});

test('controller: proof observation is serialized before await and reject releases claim',async()=>{
 const gate={busy:false};let release,entries=0;const wait=new Promise(r=>release=r);
 const first=withControlClaim(gate,async()=>{entries++;await wait;throw Error('invalid proof');});
 const second=await withControlClaim(gate,async()=>{entries++;});assert.equal(second.claimed,false);assert.equal(entries,1);
 release();await assert.rejects(first,/invalid proof/);assert.equal(gate.busy,false);
 const valid=await withControlClaim(gate,async()=>{entries++;return 'normal SDK shutdown requested once';});assert.equal(valid.claimed,true);assert.equal(entries,2);
});
