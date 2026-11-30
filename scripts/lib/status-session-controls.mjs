// Acceptance-controller validation only. No IDE/API/file/lease mutation.
import assert from 'node:assert/strict';
export function validateControl(command,state,proof){
 assert.match(command?.id??'',/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
 assert.equal(command.ticket,state.ticket);assert.equal(command.sessionId,state.sessionId);
 assert.ok(typeof command.authorization==='string'&&command.authorization.trim());
 assert.equal(state.sdkExited,false);assert.equal(state.busy,false);assert.equal(state.finishDispatched,false);
 if(command.kind==='next'){
  assert.equal(state.phase,'read-finished-kept-open');assert.equal(state.firstError,null);
  assert.ok(typeof command.prompt==='string'&&command.prompt.trim());
  return {kind:'next',prompt:command.prompt};
 }
 assert.equal(command.kind,'finish');
 assert.ok(['read-finished-kept-open','stopped-preserved'].includes(state.phase));
 // A failed task is not a prohibition on a later explicitly authorized clean
 // shutdown. Keep its firstError; do not change the engineering outcome.
 assert.equal(proof?.passed,true);assert.deepEqual(proof.sdkIdentity,state.sdkIdentity);
 assert.deepEqual(proof.serviceIdentity,state.serviceIdentity);
 assert.equal(proof.projectPath,state.projectPath);assert.equal(proof.projectHash,state.projectHash);
 assert.equal(proof.exit?.code,0);assert.equal(proof.exit?.signal,null);
 assert.equal(proof.nativeEvidenceVerified,true);assert.equal(proof.activeOperations,0);
 return {kind:'finish'};
}

// The claim starts before any asynchronous proof read; rejected commands release
// it, accepted finish remains separately consumed by the controller.
export async function withControlClaim(gate,action){
 if(gate.busy)return {claimed:false};gate.busy=true;
 try{return {claimed:true,value:await action()};}finally{gate.busy=false;}
}
