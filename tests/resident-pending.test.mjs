import {spawnSync} from 'node:child_process';
import {earlyOwnership} from '../dist/resident-early-open.js';
import {residentPendingScope} from '../dist/resident-pending.js';
import {libraryScopeRequest} from '../dist/resident-library-pending.js';
import {residentDisk} from '../dist/resident-saved.js';
import {SAVE_POLICY,saveReady,saveAuthorization} from '../dist/resident-save.js';
// Synthetic resident record shapes; never opens or edits a real project/ledger.
import{test}from'node:test';import assert from'node:assert/strict';import fs from'node:fs/promises';import path from'node:path';import os from'node:os';import{randomUUID}from'node:crypto';
import{setup,app}from'./helpers.mjs';import{Store,atomicJson,canonical,digest,readJson}from'../dist/storage.js';import{fileIdentity}from'../dist/isolation.js';import{assessPending,related,targetFiles}from'../dist/pending-impact.js';import{residentHash}from'../dist/resident.js';import{EngineeringService}from'../dist/service.js';import{FixtureAdapter}from'../dist/fixture-adapter.js';
import{verifyClosedResident}from'../dist/resident-reopen.js';
import{residentDependencies,residentObject,verifyResidentResult}from'../dist/resident.js';
import{callAndWait}from'./operation-wait.mjs';
import{legacyEarlyOwnership}from'../dist/resident-legacy-early.js';
const nativePid=2147000030,ownerPid=2147000031,identity=pid=>({version:1,platform:process.platform,host:os.hostname().toLowerCase(),pid,startId:String(pid)});
async function fixture(t,{early=false,existingEnv,offset=0}={}){
 const env=existingEnv??await setup(),store=new Store(env.dataDir),f=await fileIdentity(env.source),other=path.join(env.dir,'independent.json');await fs.copyFile(env.source,other);
 const s={projectId:randomUUID(),sessionId:randomUUID(),sourcePath:env.source,workingPath:env.source,directPath:env.source,storageMode:'direct',editMode:'direct',sessionMode:'resident',sourceHash:f.sha256,diskHash:f.sha256,applicationId:app,applications:[{applicationId:app,path:['Device','Application']}]};
 if(!existingEnv)await store.put('registry.json',{version:2,revision:1,activeProjectId:early?null:s.projectId,projects:early?[]:[s]});
 const launchId=randomUUID(),root=store.file('resident/'+launchId),put=async(n,v)=>atomicJson(path.join(root,n),v),native=identity(nativePid+offset*10),owner=identity(ownerPid+offset*10),small={pid:native.pid,startId:native.startId},rows=[];
 const leases=[{path:store.file('service.lock'),sha256:'a'.repeat(64)},{path:store.sourceLock(env.source),sha256:'b'.repeat(64)}];
 for(let sequence=1;sequence<=(early?1:2);sequence++){
  const operationId=randomUUID(),requestId=randomUUID(),tool=sequence===1?'project_open':'project_build',command=sequence===1?'inspect':'build',status=early?'unknown':sequence===1?'succeeded':'unknown';
  const args=sequence===1?{requestId,sessionMode:'resident',projectPath:env.source,applicationId:app}:{requestId,projectId:s.projectId,applicationId:app,expectedResidentVersion:'c'.repeat(64)};
  const ipc=store.file('ipc/'+operationId),op={schemaVersion:1,operationId,requestId,tool,args,fingerprint:digest(canonical({tool,args})),status,resident:true,project:s,ownerPid:owner.pid,ownerIdentity:owner,startedAt:new Date(Date.UTC(2026,10,offset?27:26,offset?4:14)).toISOString(),finishedAt:new Date(Date.UTC(2026,10,offset?27:26,offset?4:14,1)).toISOString(),bridge:{directory:ipc,pid:native.pid,launchId},dispatchFiles:[f]};
  if(early)op.activation={revision:1,previousActiveProjectId:null};
  const req={operationId,requestId,requestFingerprint:op.fingerprint,command,projectPath:env.source,args:{...args,residentLeases:leases},directory:ipc,launchId,sequence,diskHash:f.sha256,fileIdentity:f.fileId,deadlineUtc:'2026-11-26T14:03:00Z',leases};
  const e={launchId,sequence,requestHash:residentHash(req),processIdentity:small,requestCompleted:true,ideExitRequested:false};
  const result={contractVersion:'1.0.0',operationId,requestId,status,summary:'synthetic original record',data:{residentEvidence:e,...(early?{firstError:{dispatched:false,type:'ImportError',message:'No module named _3S.CoDeSys.Core'},secondaryErrors:[],recoverableRejection:false,saved:false,closed:false,reopened:false}:sequence===2?{firstError:{dispatched:true,message:'original compiler conservation failure'}}:{})}};op.response=result;
  await store.saveOp(op);await atomicJson(path.join(ipc,'request.json'),req);await put(`request-${sequence}.json`,req);await atomicJson(path.join(ipc,'result.json'),result);
  await atomicJson(path.join(ipc,'request-entered.json'),{launchId,requestHash:e.requestHash,processIdentity:small});
  await atomicJson(path.join(ipc,'completed.json'),{launchId,sequence,processIdentity:small,requestHash:e.requestHash,resultHash:residentHash(result)});
  await atomicJson(path.join(ipc,'service-verification.json'),{passed:true,launchId,sequence,requestHash:e.requestHash,resultHash:residentHash(result),processIdentity:native,processState:'running',exitRequiredForRequest:false,diskHash:f.sha256});
  if(!early)await atomicJson(path.join(ipc,'before.json'),{diskHash:f.sha256,state:{projectPath:env.source,projectHandle:0,openedProjects:{'0':{handle:0,path:env.source,primary:true,library:false}}}});
  rows.push({op,req,result,ipc});
 }
 await put('intent.json',{directory:root,projectPath:env.source,originalFileId:f.fileId,launchId,corePath:path.join(env.dir,'resident_core.py'),coreHash:'d'.repeat(64),scriptHash:'e'.repeat(64)});
 await put('process-start.json',{launchId,processIdentity:native,entry:path.join(env.dir,'resident_host.py'),coreHash:'d'.repeat(64),scriptHash:'e'.repeat(64)});
 await put('entry.json',{pid:native.pid,scriptSha256:'e'.repeat(64)});await put('modules-loaded.json',{launchId,processIdentity:small,coreHash:'d'.repeat(64)});
 await put('ready.json',{launchId,processIdentity:small,state:{startup:false}});await put('receiver-stopped.json',{completed:rows.length,ideExitRequested:false,projectClosed:false,firstError:null});
 await put('process-exit.json',{launchId,pid:native.pid,processIdentity:native,code:0,signal:null,lastSequence:rows.length,at:new Date(Date.UTC(2026,10,27,1+offset*4)).toISOString()});
 const c={env,store,s,other,root,rows,put,native,owner,launchId,offset,probe:async()=>({state:'exited'})};c.op=rows.at(-1).op;c.ipc=rows.at(-1).ipc;
 c.mutate=async(file,fn)=>{const v=await readJson(file);fn(v);await atomicJson(file,v);};
 c.assess=()=>assessPending(store,{probe:c.probe});return c;
}
async function tree(root){const rows=[];for(const e of await fs.readdir(root,{withFileTypes:true})){const p=path.join(root,e.name);if(e.isDirectory())rows.push(...await tree(p));else rows.push([p,digest(await fs.readFile(p))]);}return rows.sort();}

test('an unsaved append cannot exclude a same-session operation that claims another launch',async t=>{
 const c=await fixture(t),op=c.op;
 op.tool='task_call_append';
 op.fingerprint=digest(canonical({tool:op.tool,args:op.args}));
 await c.store.saveOp(op);
 const first=c.rows[0].op,operationId=randomUUID(),requestId=randomUUID(),args={...first.args,requestId};
 await c.store.saveOp({...first,operationId,requestId,args,resident:false,fingerprint:digest(canonical({tool:first.tool,args})),
  response:{...first.response,operationId,requestId},bridge:{...first.bridge,launchId:randomUUID()}});
 const original=await tree(c.env.dataDir),result=await c.assess();
 assert.equal(result.globalFrozen,true);
 assert.match(result.impacts.find(i=>i.operationId===op.operationId).reason,/operation coverage differs/);
 assert.deepEqual(await tree(c.env.dataDir),original);
});

test('pending clear keeps the visible page and the original full capture as separate request bindings',()=>{
 const tool='library_placeholder_clear',capture={operationId:'first',args:{maxReferences:2000},response:{data:{libraryCaptureHash:'capture'}}};
 const row={tool,args:{referenceOperationId:'visible'},project:{residentVersion:'state'}};
 const request={command:'clear_placeholder',sequence:5};
 const args={...row.args,maxReferences:2000,expectedResidentVersion:'state',referenceCaptureHash:'capture'};
 assert(libraryScopeRequest(row,request,args,capture,{},tool));
 for(const changed of [{referenceOperationId:'first'},{referenceCaptureHash:'visible'},{expectedResidentVersion:'other'}]){
  assert.equal(libraryScopeRequest(row,request,{...args,...changed},capture,{},tool),false);
 }
 assert.equal(libraryScopeRequest(row,{...request,sequence:4},args,capture,{},tool),false);
});

for(const tool of ['task_call_replace','library_reference_add','library_placeholder_resolve','library_placeholder_clear'])test(tool+' without its original read sequence remains globally blocked',async t=>{
 const c=await fixture(t),op=c.op;
 op.tool=tool;
 op.fingerprint=digest(canonical({tool:op.tool,args:op.args}));
 await c.store.saveOp(op);
 const original=await tree(c.env.dataDir),result=await c.assess();
 assert.equal(result.globalFrozen,true);
 assert.match(result.impacts.find(i=>i.operationId===op.operationId).reason,/operation coverage differs/);
 assert.deepEqual(await tree(c.env.dataDir),original);
});

test('first read before snapshot: normal exit, unchanged disk and dispatched=false do not invent ownership or reopen',async t=>{
 const c=await fixture(t,{early:true}),before=await tree(c.env.dataDir),a=await c.assess();
 assert.equal(a.globalFrozen,true);assert.match(a.impacts[0].reason,/early read evidence coverage incomplete/);
 const service=new EngineeringService({dataDir:c.env.dataDir,testMode:true},new FixtureAdapter());service.pendingOptions.probe=c.probe;
 await assert.rejects(()=>service.guardPending('project_open',{projectPath:c.env.source,sessionMode:'resident'}),e=>e.code==='PENDING_UNKNOWN');
 await assert.rejects(()=>verifyClosedResident(c.store,c.s,randomUUID(),c.probe),e=>e.code==='RESIDENT_RECONNECT_UNSUPPORTED');
 assert.deepEqual(await tree(c.env.dataDir),before);
 assert.equal((await c.store.operation(c.op.operationId)).status,'unknown');
});

test('future early ownership receipt alone does not implement an unknown reopening authorization',async t=>{
 const c=await fixture(t,{early:true}),row={handle:0,path:c.env.source,library:false,primary:true};
 await atomicJson(path.join(c.ipc,'ownership-0001.json'),{scheme:'resident-public-ownership-v1',raw:{returned:row,primary:row,all:[row],readErrors:[]},nativeValidation:{passed:true,error:null}});
 const before=await tree(c.env.dataDir);assert.equal((await c.assess()).globalFrozen,true);
 assert.deepEqual(await tree(c.env.dataDir),before);
});

async function readyEarly(t,options={}){
 const c=await fixture(t,{early:true,...options}),r=c.rows[0],small={pid:c.native.pid,startId:c.native.startId},p={handle:0,path:c.env.source,primary:true,library:false};
 const ownership={scheme:'resident-public-ownership-v1',ordinal:1,operationId:c.op.operationId,requestId:c.op.requestId,launchId:c.launchId,sequence:1,requestHash:residentHash(r.req),processIdentity:small,projectPath:c.env.source,scriptHash:'e'.repeat(64),coreHash:'d'.repeat(64),projectHandle:0,attempts:{open:1,read:1,replace:0,build:0},raw:{returned:p,primary:p,all:[p],readErrors:[]},nativeValidation:{passed:true,error:null}};
 r.result.data.firstError.phase='initial-snapshot';
 r.result.data.residentEvidence.ownershipRecords=[{name:'ownership-0001.json',sha256:residentHash(ownership)}];
 await atomicJson(path.join(c.ipc,'ownership-0001.json'),ownership);await atomicJson(path.join(c.ipc,'first-error.json'),r.result.data.firstError);
 c.refresh=async()=>{
  c.op.response=r.result;await c.store.saveOp(c.op);await atomicJson(path.join(c.ipc,'result.json'),r.result);await atomicJson(path.join(c.ipc,'first-error.json'),r.result.data.firstError);
  await c.mutate(path.join(c.ipc,'completed.json'),x=>x.resultHash=residentHash(r.result));
  await c.mutate(path.join(c.ipc,'service-verification.json'),x=>x.resultHash=residentHash(r.result));
 };
 await c.refresh();const runId=randomUUID();c.shutdown=c.store.file('service-lifecycle/'+runId);
 const events=[['shutdown-requested',{reason:'stdin-end'}],['observations-settled',{}],['lease-retained',{reason:'unknown retained'}],['shutdown-completed',{errorCount:0,operationSuccessNotImplied:true}]];
 for(let i=0;i<events.length;i++){
  const [event,data]=events[i],value={binding:{runId,pid:c.owner.pid,processIdentity:c.owner},ordinal:i+1,observedAt:new Date(Date.UTC(2026,10,27,2+c.offset*4,0,i)).toISOString(),event,data};
  await atomicJson(path.join(c.shutdown,String(i+1).padStart(6,'0')+'-'+event+'.json'),{schemaVersion:1,value,checksum:digest(canonical(value))});
 }
 return c;
}

test('unbound predecessor precheck is rejected rather than implicitly trusted',async t=>{
 const c=await readyEarly(t);
 await atomicJson(path.join(c.ipc,'resident-new-open-precheck.json'),{note:'offline stand-in only; a real predecessor chain must be independently verified'});
 const before=await tree(c.env.dataDir),a=await c.assess();
 assert.equal(a.globalFrozen,true);assert.match(a.impacts[0].reason,/predecessor precheck\/operation binding incomplete/);
 assert.deepEqual(await tree(c.env.dataDir),before);assert.equal((await c.store.operation(c.op.operationId)).status,'unknown');
});

// Actual archived failure/source bytes, copied only as data into an offline case.
// Never execute the diagnostic entry or add ownership/before to its old IPC.
async function readyLegacy(t){
 const c=await readyEarly(t),assets=new URL('./fixtures/resident-legacy-first-read/',import.meta.url);
 c.fixed=path.join(c.env.dir,'diagnostic-fixed');c.planPath=path.join(c.env.dir,'prepared-plan.json');c.manifestPath=path.join(c.env.dir,'diagnostic-fixed-manifest.json');
 const manifest=JSON.parse(await fs.readFile(new URL('fixed-manifest.json',assets),'utf8'));manifest.fixed=c.fixed;
 const roles={entry:'bridge/resident_host.py',core:'bridge/resident_core.py',host:'bridge/resident_host_original.py',observer:'bridge/resident_save_observer.py',client:'scripts/diagnostics/resident_save_observation_client.mjs'};
 const plan={approvedForLaunch:true,newResidentIntentRequired:true,reuseOldIntent:false,registry:c.store.root,env:{INOPRO_DATA_DIR:c.store.root,INOPRO_SAVE_OBSERVER_PLAN:c.planPath},
  targetProject:c.env.source,expectedProjectSha256:c.s.diskHash,fixedManifest:c.manifestPath,workingDirectory:c.fixed,serverPath:path.join(c.fixed,'dist/server.js'),
  clientDirectory:path.join(c.env.dir,'future-client'),observationDirectory:path.join(c.env.dir,'future-authorized-observation')};
 for(const [role,rel] of Object.entries(roles)){
  const bytes=await fs.readFile(new URL(rel,assets)),p=path.join(c.fixed,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,bytes);
  plan[role+'Path']=p;plan[role+'Hash']=digest(bytes);
 }
 await atomicJson(c.planPath,plan);await atomicJson(c.manifestPath,manifest);c.plan=plan;
 await c.mutate(path.join(c.root,'intent.json'),v=>Object.assign(v,{scriptHash:plan.entryHash,coreHash:plan.coreHash,corePath:plan.corePath}));
 await c.mutate(path.join(c.root,'process-start.json'),v=>Object.assign(v,{scriptHash:plan.entryHash,coreHash:plan.coreHash,entry:plan.entryPath}));
 await c.mutate(path.join(c.root,'entry.json'),v=>v.scriptSha256=plan.entryHash);await c.mutate(path.join(c.root,'modules-loaded.json'),v=>v.coreHash=plan.coreHash);
 const first=JSON.parse(await fs.readFile(new URL('original-first-error.json',assets),'utf8'));
 first.traceback=first.traceback.split(String.raw`D:\InoPro-Resident-UserSave-20261127\diagnostic-fixed`).join(c.fixed);
 // Archive traceback records native Windows paths; portable cases use platform paths.
 if(path.sep!=='\\')first.traceback=first.traceback.replaceAll('\\','/');
 c.rows[0].result.data.firstError=first;c.rows[0].result.error={code:'RESIDENT_PRECONDITION',message:first.message};
 delete c.rows[0].result.data.residentEvidence.ownershipRecords;await fs.unlink(path.join(c.ipc,'ownership-0001.json'));await c.refresh();
 return c;
}

for(const field of ['planPath','manifestPath'])for(const change of ['value','whitespace'])test('legacy helper recheck detects '+field+' '+change+' without an outer read cache',async t=>{
 const c=await readyLegacy(t),r=c.rows[0],intent=await readJson(path.join(c.root,'intent.json')),start=await readJson(path.join(c.root,'process-start.json'));
 const proof=await legacyEarlyOwnership(c.store,r.req,r.result,intent,start,readJson);
 await proof.recheck();
 const before=await tree(c.ipc),old=await fs.readFile(c.store.file('operations/'+c.op.operationId+'.json'));
 if(change==='whitespace')await fs.appendFile(c[field],' ');
 else await c.mutate(c[field],v=>{if(field==='planPath')v.purpose='changed after assessment';else v.sourceProductCommit='f'.repeat(40);});
 await assert.rejects(proof.recheck,/metadata bytes changed/);
 assert.deepEqual(await tree(c.ipc),before);assert.deepEqual(await fs.readFile(c.store.file('operations/'+c.op.operationId+'.json')),old);
});

async function readyLinked(t){
 const previous=await readyEarly(t),a=await previous.assess(),proof=a.impacts[0].earlyProof;
 const c=await readyEarly(t,{existingEnv:previous.env,offset:1});
 await atomicJson(path.join(c.ipc,'resident-new-open-precheck.json'),{operationId:c.op.operationId,requestId:c.op.requestId,proof});
 c.op.residentFreshOpen={priorOperationId:previous.op.operationId,proofHash:residentHash(proof)};await c.store.saveOp(c.op);c.previous=previous;return c;
}
for(const [kind,factory] of [['native receipt',readyEarly],['legacy fixed control flow',readyLegacy],['two ended failures with verified precheck',readyLinked]])test('complete early readonly failure '+kind+': new explicit open, following read and changed memory retain old unknown bytes',async t=>{
 const c=await factory(t),before=await tree(c.ipc),oldLedger=await fs.readFile(c.store.file('operations/'+c.op.operationId+'.json'));
 const a=await c.assess();assert.equal(a.globalFrozen,false,JSON.stringify(a.impacts));assert.ok(a.impacts.find(i=>i.operationId===c.op.operationId).earlyProof);
 if(kind.startsWith('legacy')){assert.equal(a.impacts[0].earlyProof.ownershipBasis,'legacy-fixed-control-flow');assert.equal(a.impacts[0].earlyProof.ownershipInference.nativeRawOwnershipAvailable,false);}
 else {assert.equal(Object.hasOwn(a.impacts[0].earlyProof,'ownershipBasis'),false);assert.equal(Object.hasOwn(a.impacts[0].earlyProof,'ownershipInference'),false);}
 const APP=app,OBJ='20000000-0000-4000-8000-000000000001',ST='3b83b776-fb25-43b8-99f2-3c507c9143fc',POU='6f9dac99-8de1-4efc-8465-68ac443b7d08';
 const node=(id,parent,name,typ,d,i)=>({objectId:id,applicationId:APP,parentId:parent,path:parent?['Application',name]:['Application'],nativeTypeId:typ,declaration:d,implementation:i,embeddedObjectTypes:i===null?[]:[ST]});
 const state={projectPath:c.env.source,projectHandle:0,thread:1,applications:[APP],openedProjects:{'0':{handle:0,path:c.env.source,primary:true,library:false}},nodes:{[APP]:node(APP,null,'Application',APP,null,null),[OBJ]:node(OBJ,APP,'Logic',POU,'PROGRAM Logic\nVAR\nx:DINT;\nEND_VAR','x := 1;')}};
 let owned=false,seq=0,writes=0,launch=randomUUID(),native=identity(2147000032);const requests=[];
 const adapter={residentOwned:()=>owned,execute:()=>{throw Error('No batch');},executeResident:async(input,dir,onLaunch)=>{
  owned=true;await onLaunch(native.pid,launch);const f=await fileIdentity(input.projectPath);
  const initialDisk=await residentDisk(input.projectPath);
  const req={...input,launchId:launch,sequence:++seq,directory:dir,diskHash:f.sha256,fileIdentity:f.fileId,leases:input.args.residentLeases,...(input.command==='change'?{savePolicy:SAVE_POLICY,initialDisk}:{})};requests.push(req);
  const put=(n,v)=>atomicJson(path.join(dir,n),v),old=structuredClone(state),dep=residentDependencies(old),version=residentHash({dependencies:dep,diskHash:f.sha256});
  await put('request.json',req);await put('before.json',{state:old,diskHash:f.sha256});
  const data={applications:[{applicationId:APP,path:['Application']}],applicationId:APP,projectPath:f.path,projectHandle:0,snapshot:residentHash(dep),residentVersion:version,diskHash:f.sha256,sessionMode:'resident',saved:false,closed:false,reopened:false,saveCalls:0,closeCalls:0,exitCalls:0,compileCalls:0};
  if(req.command==='change'){
   await put('checkpoint.json',{request:req,state:old,diskHash:f.sha256,residentVersion:version});await put('predispatch.json',{state:old,diskHash:f.sha256});await put('dispatch.json',{operationId:req.operationId,requestId:req.requestId,action:'replace-implementation'});
   state.nodes[OBJ].implementation=req.args.implementation;writes++;const actual=residentDependencies(state);
   await put('after.json',{state,diskHash:f.sha256});await put('verification.json',{equal:true,expected:actual,actual});
   const ready=saveReady(req,state),auth=saveAuthorization(req,ready,initialDisk);
   await put('save-ready.json',ready);await put('save-authorization.json',auth);
   const call={requestHash:residentHash(req),authorizationHash:residentHash(auth),projectHandle:0,projectPath:state.projectPath,method:'ScriptProject.save',attempt:1};
   await put('save-call.json',call);await fs.writeFile(input.projectPath,JSON.stringify(state));
   const returned={requestHash:residentHash(req),callHash:residentHash(call),returned:true};await put('save-returned.json',returned);
   const afterDisk=await residentDisk(input.projectPath),savedRead={state,dirtyBefore:false,dirtyAfter:false,diskHash:afterDisk.diskHash};await put('save-read-first.json',savedRead);await put('save-read-second.json',savedRead);
   const receipt={scheme:SAVE_POLICY,requestHash:residentHash(req),callHash:residentHash(call),returnedHash:residentHash(returned),firstReadHash:residentHash(savedRead),secondReadHash:residentHash(savedRead),beforeDiskHash:req.diskHash,afterDiskHash:afterDisk.diskHash,projectHandle:0,projectPath:state.projectPath,snapshot:residentHash(actual),scope:'all current unsaved project contents',reopened:false};
   await put('save-receipt.json',receipt);await put('saved-channel-accepted.json',{scheme:SAVE_POLICY,requestHash:residentHash(req),receiptHash:residentHash(receipt),beforeDisk:initialDisk,afterDisk});
   Object.assign(data,{snapshot:residentHash(actual),residentVersion:residentHash({dependencies:actual,diskHash:afterDisk.diskHash}),diskHash:afterDisk.diskHash,memoryModified:true,persistedToProject:true,persistedToWorkingCopy:false,saved:true,saveCalls:1,saveReceipt:receipt});
  }
  if(req.command==='read'||req.command==='change')Object.assign(data,residentObject(state,OBJ,APP));
  data.residentEvidence={launchId:launch,sequence:seq,processIdentity:{pid:native.pid,startId:native.startId},requestHash:residentHash(req),requestCompleted:true,ideExitRequested:false};
  const result={contractVersion:'1.0.0',operationId:req.operationId,requestId:req.requestId,status:'succeeded',summary:'offline producer',data};
  await put('result.json',result);await put('completed.json',{launchId:launch,sequence:seq,processIdentity:data.residentEvidence.processIdentity,requestHash:residentHash(req),resultHash:residentHash(result)});
  await verifyResidentResult(req,result,dir,native);
  await put('service-verification.json',{passed:true,launchId:launch,sequence:seq,requestHash:residentHash(req),resultHash:residentHash(result),processIdentity:native,processState:'running',exitRequiredForRequest:false,diskHash:data.diskHash});return result;
 }};
 const service=new EngineeringService({dataDir:c.env.dataDir,testMode:true,responseWaitMs:20},adapter,{probe:c.probe});t.after(()=>service.store.release());
 const call=(tool,args)=>callAndWait(service,tool,args);
 const opened=await call('project_open',{requestId:randomUUID(),projectPath:c.env.source,sessionMode:'resident',applicationId:APP});assert.equal(opened.status,'succeeded',JSON.stringify(opened));
 const target={projectId:opened.data.session.projectId,applicationId:APP,objectId:OBJ};
 const queryBefore=await tree(c.env.dataDir),status=await service.status(),listed=await service.projects();
 await service.guardPending('object_read',target);
 assert.equal(status.data.writeFrozen,false,'status must match the admitted current resident session');
 assert.equal(listed.data.projects.find(s=>s.projectId===target.projectId).availability,'available');
 assert.ok(status.data.pending.some(o=>o.operationId===c.op.operationId&&o.status==='unknown'));
 assert.deepEqual(await tree(c.env.dataDir),queryBefore,'queries are observation only');
 const read=await call('object_read',target);assert.equal(read.status,'succeeded',JSON.stringify(read));
 const changed=await call('code_apply_change',{...target,requestId:randomUUID(),expectedHash:read.data.contentHash,expectedResidentVersion:read.data.residentVersion,declaration:read.data.declaration,implementation:'x := 7; // explicit new-session edit'});assert.equal(changed.status,'succeeded',JSON.stringify(changed));
 const reread=await call('object_read',target);assert.equal(reread.status,'succeeded',JSON.stringify(reread));assert.equal(reread.data.implementation,changed.data.implementation);
 assert.equal(writes,1);assert.deepEqual(requests.map(r=>r.command),['inspect','read','change','read']);
 assert.deepEqual(await tree(c.ipc),before);assert.deepEqual(await fs.readFile(c.store.file('operations/'+c.op.operationId+'.json')),oldLedger);
 assert.equal((await c.store.operation(c.op.operationId)).status,'unknown');assert.notEqual(opened.data.session.sessionId,c.s.sessionId);
 if(kind==='native receipt'){
  const successor=await c.store.operation(opened.operationId),id=randomUUID();
  const scanRows=c.store.operations.bind(c.store);
  let added=false;
  c.store.operations=async scan=>{
   if(scan?.phase==='compare'&&!added){
    await c.store.saveOp({...successor,operationId:id,requestId:randomUUID()});added=true;
   }
   return scanRows(scan);
  };
  try{
   const competing=await c.assess();
   assert.ok(added);assert.equal(competing.globalFrozen,true);
   assert.match(competing.impacts[0].reason,/unique successful successor/);
  }finally{c.store.operations=scanRows;if(added)await fs.unlink(c.store.file('operations/'+id+'.json'));}
 }
 const successorBefore=c.store.file('ipc/'+opened.operationId+'/before.json'),savedBefore=await fs.readFile(successorBefore);
 for(const defect of ['missing','corrupt-owned-path']){
  if(defect==='missing')await fs.unlink(successorBefore);
  else {const bad=JSON.parse(savedBefore);bad.state.openedProjects['0'].path=c.other;await atomicJson(successorBefore,bad);}
  assert.equal((await c.assess()).globalFrozen,true,defect);
  await assert.rejects(()=>service.guardPending('object_read',target),e=>e.code==='PENDING_UNKNOWN');
  await fs.writeFile(successorBefore,savedBefore);
 }
 if(kind.startsWith('two ended')){
  const originalSession=await service.store.session(),firstReq=requests[0],rdir=c.store.file('resident/'+launch);
  await atomicJson(path.join(rdir,'intent.json'),{launchId:launch,projectPath:c.env.source,originalFileId:firstReq.fileIdentity});
  await atomicJson(path.join(rdir,'process-start.json'),{launchId:launch,processIdentity:native});
  await atomicJson(path.join(rdir,'process-exit.json'),{launchId:launch,pid:native.pid,processIdentity:native,code:0,signal:null,lastSequence:seq,at:new Date().toISOString()});
  await service.store.release();owned=false;seq=0;launch=randomUUID();native=identity(2147000042);
  const next=new EngineeringService({dataDir:c.env.dataDir,testMode:true,responseWaitMs:20},adapter,{probe:c.probe});t.after(()=>next.store.release());
  const closedBefore=await tree(c.env.dataDir),closedStatus=await next.status(),closedList=await next.projects();
  assert.equal(closedStatus.data.writeFrozen,false,'trusted saved closed session permits only an explicit fresh open');
  assert.equal(closedStatus.data.availability,'available');
  assert.equal(closedStatus.data.session.residentObservation.memoryAvailable,false);
  assert.equal(closedList.data.projects.find(s=>s.projectId===target.projectId).availability,'explicit-open-required');
  assert.deepEqual(await tree(c.env.dataDir),closedBefore);
  const reopened=await callAndWait(next,'project_open',{requestId:randomUUID(),projectPath:c.env.source,sessionMode:'resident',applicationId:APP});assert.equal(reopened.status,'succeeded',JSON.stringify(reopened));
  assert.notEqual(reopened.data.session.sessionId,originalSession.sessionId);
  const later=await callAndWait(next,'object_read',{...target,projectId:reopened.data.session.projectId});assert.equal(later.status,'succeeded',JSON.stringify(later));
  const scope=await c.assess();assert.equal(scope.globalFrozen,false,JSON.stringify(scope.impacts));assert.ok(scope.impacts.every(i=>i.continuedBy?.sessionId===reopened.data.session.sessionId));
  // Directory enumeration is not business execution order. Change only the
  // read method's returned array, never any raw operation or precheck bytes.
  const readOperations=c.store.operations.bind(c.store),untouched=await tree(c.env.dataDir);
  c.store.operations=async()=>(await readOperations()).reverse();
  const reversed=await c.assess();
  assert.equal(reversed.globalFrozen,false,JSON.stringify(reversed.impacts));
  assert.deepEqual(await tree(c.env.dataDir),untouched);c.store.operations=readOperations;
  const precheck=c.store.file('ipc/'+reopened.operationId+'/resident-reopen-precheck.json'),originalPre=await fs.readFile(precheck);
  const originalIds=JSON.parse(originalPre).operationIds;
  const anchor=await c.store.operation(originalSession.lastStateOperationId);
  const other={...anchor,operationId:randomUUID(),requestId:randomUUID(),bridge:{...anchor.bridge,launchId:randomUUID()},
   project:{...anchor.project,sessionId:randomUUID()}};
  const launchPeer={...other,operationId:randomUUID(),bridge:anchor.bridge};
  const otherFile=c.store.file('operations/'+other.operationId+'.json');
  await c.store.saveOp(other);await c.store.saveOp(launchPeer);
  const originalOther=await fs.readFile(otherFile);
  for(const membership of ['unrelated','already in session','migrates into session']){
   const stableMember=membership==='already in session',migrate=membership==='migrates into session';
   if(stableMember)await c.store.saveOp({...other,project:anchor.project});
   let observed=false;
   c.store.operations=async scan=>{
    if(!scan?.outsideScope?.has(c.op.operationId)||scan.outsideScope.has(anchor.operationId))return readOperations(scan);
    observed=true;
    assert.equal(scan.outsideScope.has(other.operationId),!stableMember);
    assert.ok(!scan.outsideScope.has(launchPeer.operationId),'other session on the same launch must be included');
    if(migrate)await c.store.saveOp({...other,project:anchor.project});
    try{
     const rows=await readOperations(scan);
     assert.equal(rows.some(o=>o.operationId===other.operationId),stableMember||migrate);
     return rows;
    }finally{if(migrate)await fs.writeFile(otherFile,originalOther);}
   };
   try{
    const assessed=await c.assess();
    assert.ok(observed,'historical proof reloaded its anchor, session and launch');
    assert.equal(assessed.globalFrozen,stableMember||migrate,'same session on a different launch must be rejected');
   }finally{c.store.operations=readOperations;if(stableMember)await fs.writeFile(otherFile,originalOther);}
  }
  await fs.unlink(otherFile);await fs.unlink(c.store.file('operations/'+launchPeer.operationId+'.json'));
  for(const ids of [originalIds.slice(1),[...originalIds,originalIds[0]],[...originalIds,originalIds[0].toUpperCase()],[],null,['wrong']]){
   const bad=JSON.parse(originalPre);bad.operationIds=ids;await atomicJson(precheck,bad);
   assert.equal((await c.assess()).globalFrozen,true,'operation ID coverage');await fs.writeFile(precheck,originalPre);
  }
  const reversedPre=JSON.parse(originalPre);reversedPre.operationIds.reverse();await atomicJson(precheck,reversedPre);
  assert.equal((await c.assess()).globalFrozen,false,'historical raw operation set order');await fs.writeFile(precheck,originalPre);
  for(const field of ['priorSessionId','priorLaunchId','fileIdentity','diskHash','newSessionId']){
   const bad=JSON.parse(originalPre);bad[field]='wrong';await atomicJson(precheck,bad);
   assert.equal((await c.assess()).globalFrozen,true,field);await fs.writeFile(precheck,originalPre);
  }
  assert.deepEqual(await tree(c.ipc),before);assert.deepEqual(await fs.readFile(c.store.file('operations/'+c.op.operationId+'.json')),oldLedger);
  return;
 }
 // Subsequent disk changes are guarded by the CURRENT resident session. The
 // ended historical unknown must not become a global freeze again.
 await fs.appendFile(c.env.source,'user changed disk after handoff');
 const changedDisk=await c.assess();assert.equal(changedDisk.globalFrozen,false,JSON.stringify(changedDisk.impacts));assert.ok(changedDisk.impacts[0].continuedBy);
 await service.guardPending('object_read',target);
 const awaitSession=await service.store.session();
 await service.guardPending('project_open',{requestId:randomUUID(),projectPath:c.env.source,sessionMode:'resident'});
 await assert.rejects(()=>verifyClosedResident(service.store,awaitSession,randomUUID(),c.probe),e=>e.code==='RESIDENT_RECONNECT_UNSUPPORTED');
 await service.guardPending('project_open',{requestId:randomUUID(),projectPath:c.other,sessionMode:'resident'});
 assert.equal(requests.length,4,'assessment never sends an engineering request');
 assert.deepEqual(await tree(c.ipc),before);assert.deepEqual(await fs.readFile(c.store.file('operations/'+c.op.operationId+'.json')),oldLedger);
});

for(const [name,edit] of Object.entries({
 'invalid native handle':c=>c.mutate(path.join(c.ipc,'ownership-0001.json'),v=>v.projectHandle=9),
 'wrong native path':c=>c.mutate(path.join(c.ipc,'ownership-0001.json'),v=>v.raw.returned.path=c.other),
 'extra native engineering project':c=>c.mutate(path.join(c.ipc,'ownership-0001.json'),v=>v.raw.all.push({handle:8,path:c.other,library:false,primary:false})),
 'missing ownership':c=>fs.unlink(path.join(c.ipc,'ownership-0001.json')),
 'write attempt':c=>c.mutate(path.join(c.ipc,'ownership-0001.json'),v=>v.attempts.replace=1),
 'build attempt':c=>c.mutate(path.join(c.ipc,'ownership-0001.json'),v=>v.attempts.build=1),
 'ownership read failed':c=>c.mutate(path.join(c.ipc,'ownership-0001.json'),v=>v.raw.readErrors.push({error:'failed'})),
 'extra dispatch marker':c=>atomicJson(path.join(c.ipc,'dispatch.json'),{action:'change'}),
 'missing completed shutdown':c=>fs.unlink(path.join(c.shutdown,'000004-shutdown-completed.json')),
 'service shutdown reports error':async c=>{const file=path.join(c.shutdown,'000004-shutdown-completed.json'),r=await readJson(file);r.value.data.errorCount=1;r.checksum=digest(canonical(r.value));await atomicJson(file,r);},
 'service signal shutdown':async c=>{const file=path.join(c.shutdown,'000001-shutdown-requested.json'),r=await readJson(file);r.value.data.reason='SIGTERM';r.checksum=digest(canonical(r.value));await atomicJson(file,r);},
 'service still active':async c=>{c.probe=async pid=>pid===c.owner.pid?{state:'running',identity:c.owner}:{state:'exited'};},
 'native stop evidence':c=>c.put('stop.json',{reason:'uncertain'}),
 'second launch request':c=>c.put('request-2.json',{command:'build'}),
 'wrong phase':async c=>{c.rows[0].result.data.firstError.phase='snapshot-returned';await c.refresh();},
 'secondary publication failure':async c=>{c.rows[0].result.data.secondaryErrors=[{message:'publish failed'}];await c.refresh();},
 'nonzero IDE exit':c=>c.mutate(path.join(c.root,'process-exit.json'),v=>v.code=1),
 'missing IDE exit':c=>fs.unlink(path.join(c.root,'process-exit.json')),
 'file changed':c=>fs.appendFile(c.env.source,'changed'),
 'unknown registration instead of verified successor':async c=>c.store.put('registry.json',{version:2,revision:2,activeProjectId:c.s.projectId,projects:[{...c.s,sessionId:randomUUID()}]}),
}))test('early fresh open refuses '+name+' without historical rewrite',async t=>{
 const c=await readyEarly(t);await edit(c);
 const ownership=await readJson(path.join(c.ipc,'ownership-0001.json'));
 if(ownership){c.rows[0].result.data.residentEvidence.ownershipRecords[0].sha256=residentHash(ownership);await c.refresh();}
 const before=await tree(c.env.dataDir),a=await c.assess();assert.equal(a.globalFrozen,true,name);
 const adapter=new FixtureAdapter();let dispatch=0;adapter.executeResident=async()=>{dispatch++;throw Error('forbidden');};const service=new EngineeringService({dataDir:c.env.dataDir,testMode:true},adapter,{probe:c.probe});
 await assert.rejects(()=>service.guardPending('project_open',{projectPath:c.env.source,sessionMode:'resident'}),e=>e.code==='PENDING_UNKNOWN');assert.equal(dispatch,0);assert.deepEqual(await tree(c.env.dataDir),before);
});
const legacyEdits={
 'entry byte changed':c=>fs.appendFile(c.plan.entryPath,'\n# changed'),
 'core byte changed':c=>fs.appendFile(c.plan.corePath,'\n# changed'),
 'host byte changed':c=>fs.appendFile(c.plan.hostPath,'\n# changed'),
 'observer byte changed':c=>fs.appendFile(c.plan.observerPath,'\n# changed'),
 'client byte changed':c=>fs.appendFile(c.plan.clientPath,'\n// changed'),
 'source absent':c=>fs.unlink(c.plan.hostPath),
 'plan absent':c=>fs.unlink(c.planPath),
 'manifest absent':c=>fs.unlink(c.manifestPath),
 'plan host selection differs':c=>c.mutate(c.planPath,v=>v.hostPath=c.plan.corePath),
 'plan registry differs':c=>c.mutate(c.planPath,v=>v.registry=c.env.dir),
 'plan target differs':c=>c.mutate(c.planPath,v=>v.targetProject=c.other),
 'plan version differs':c=>c.mutate(c.planPath,v=>v.expectedProjectSha256='f'.repeat(64)),
 'plan unapproved':c=>c.mutate(c.planPath,v=>v.approvedForLaunch=false),
 'manifest row missing':c=>c.mutate(c.manifestPath,v=>v.files.pop()),
 'manifest duplicate':c=>c.mutate(c.manifestPath,v=>v.files.push(v.files[0])),
 'manifest field changed':c=>c.mutate(c.manifestPath,v=>v.sourceProductCommit='0'.repeat(40)),
 'traceback frame missing':c=>{c.rows[0].result.data.firstError.traceback=c.rows[0].result.data.firstError.traceback.replace(/  File.*line 447.*\n.*\n/,'');},
 'traceback statement differs':c=>{c.rows[0].result.data.firstError.traceback=c.rows[0].result.data.firstError.traceback.replace('self._owned();nodes={};objects={};apps=[]','self._owned()');},
 'traceback line differs':c=>{c.rows[0].result.data.firstError.traceback=c.rows[0].result.data.firstError.traceback.replace('line 146','line 147');},
 'traceback path differs':c=>{c.rows[0].result.data.firstError.traceback=c.rows[0].result.data.firstError.traceback.replace(c.plan.observerPath,c.plan.corePath);},
 'same message wrong exception':c=>{c.rows[0].result.data.firstError.type='ValueError';},
 'dispatched true':c=>{c.rows[0].result.data.firstError.dispatched=true;},
 'secondary error':c=>{c.rows[0].result.data.secondaryErrors=[{message:'publication failed'}];},
 'saved true':c=>{c.rows[0].result.data.saved=true;},
 'unexpected result field':c=>{c.rows[0].result.data.saveCalls=1;},
 'unexpected resident evidence field':c=>{c.rows[0].result.data.residentEvidence.nativeRaw=[];},
 'different public error':c=>{c.rows[0].result.error.message='another exception';},
 'extra write evidence':c=>atomicJson(path.join(c.ipc,'dispatch.json'),{action:'replace'}),
 'extra build evidence':c=>atomicJson(path.join(c.ipc,'build-progress.json'),{started:true}),
 'fake new ownership evidence':c=>atomicJson(path.join(c.ipc,'ownership-0001.json'),{}),
 'second request':c=>c.put('request-2.json',{command:'inspect'}),
 'incomplete receiver':c=>c.put('receiver-stopped.json',{completed:0,firstError:null,ideExitRequested:false,projectClosed:false}),
 'native nonzero exit':c=>c.mutate(path.join(c.root,'process-exit.json'),v=>v.code=1),
 'native exit missing':c=>fs.unlink(path.join(c.root,'process-exit.json')),
 'service incomplete exit':c=>fs.unlink(path.join(c.shutdown,'000004-shutdown-completed.json')),
 'old process still running':c=>{c.probe=async pid=>pid===c.native.pid?{state:'running',identity:c.native}:{state:'exited'};},
 'current file changed':c=>fs.appendFile(c.env.source,'different'),
 'source changes during recheck':c=>{let times=0;c.probe=async pid=>{if(pid===c.native.pid&&++times===2)await fs.appendFile(c.plan.hostPath,'changed while reading');return{state:'exited'};};},
 'plan changes during recheck':c=>{let times=0;c.probe=async pid=>{if(pid===c.native.pid&&++times===2)await c.mutate(c.planPath,v=>v.changedAfterRead=true);return{state:'exited'};};},
};
for(const [name,mutate] of Object.entries(legacyEdits))test('legacy fixed control flow refuses '+name+' with no historical rewrite or dispatch',async t=>{
 const c=await readyLegacy(t);await mutate(c);await c.refresh();
 const oldIpc=await tree(c.ipc),oldLedger=await fs.readFile(c.store.file('operations/'+c.op.operationId+'.json'));
 const a=await c.assess();assert.equal(a.globalFrozen,true,JSON.stringify(a.impacts));
 const adapter=new FixtureAdapter();let sends=0;adapter.executeResident=async()=>{sends++;throw Error('forbidden');};
 const service=new EngineeringService({dataDir:c.env.dataDir,testMode:true},adapter,{probe:c.probe});
 await assert.rejects(()=>service.guardPending('project_open',{projectPath:c.env.source,sessionMode:'resident',requestId:randomUUID()}),e=>e.code==='PENDING_UNKNOWN');
 assert.equal(sends,0);assert.deepEqual(await tree(c.ipc),oldIpc);assert.deepEqual(await fs.readFile(c.store.file('operations/'+c.op.operationId+'.json')),oldLedger);
});

test('legacy fixed control flow never authorizes batch, alias, old request or old-session operation',async t=>{
 const c=await readyLegacy(t),service=new EngineeringService({dataDir:c.env.dataDir,testMode:true},new FixtureAdapter(),{probe:c.probe});
 const alias=path.join(c.env.dir,'alias.json');await fs.link(c.env.source,alias);
 for(const [tool,args] of [['project_open',{projectPath:c.env.source}],['project_open',{projectPath:alias,sessionMode:'resident',requestId:randomUUID()}],
  ['project_open',{projectPath:c.env.source,sessionMode:'resident',requestId:c.op.requestId}],['object_read',{projectId:c.s.projectId,objectId:app,applicationId:app}]]){
  await assert.rejects(()=>service.guardPending(tool,args),e=>e.code==='PENDING_UNKNOWN');
 }
 const before=await tree(c.env.dataDir);t.after(()=>service.store.release());
 assert.deepEqual(await service.call(c.op.tool,c.op.args),c.op.response);
 await service.store.release();assert.deepEqual(await tree(c.env.dataDir),before);
});

test('ended resident unknown: readonly scoped assessment, original project and hardlink blocked, unrelated target allowed',async t=>{
 const c=await fixture(t),before=await tree(c.env.dataDir),a=await c.assess();assert.equal(a.globalFrozen,false,JSON.stringify(a.impacts));assert.equal(a.impacts[0].scope,'project');
 assert.equal(related(a.impacts,undefined,await targetFiles([c.other])).length,0);assert.equal(related(a.impacts,undefined,await targetFiles([c.env.source])).length,1);
 const alias=path.join(c.env.dir,'hardlink.json');await fs.link(c.env.source,alias);assert.equal(related(a.impacts,undefined,await targetFiles([alias])).length,1);
 assert.deepEqual(await tree(c.env.dataDir),before);assert.equal((await c.store.operation(c.op.operationId)).status,'unknown');
});

for(const kind of ['launch membership','requestId duplicate'])test('middle scan observes a transient change in another ledger: '+kind,async t=>{
 const c=await fixture(t),id=randomUUID(),file=c.store.file('operations/'+id+'.json');
 const other={...c.op,operationId:id,requestId:randomUUID(),status:'succeeded',bridge:{...c.op.bridge,launchId:randomUUID()}};
 await c.store.saveOp(other);
 const saved=await fs.readFile(file),scanRows=c.store.operations.bind(c.store);
 let middle=0,observed=false;
 c.store.operations=async scan=>{
  if(scan?.phase!=='compare'||++middle!==(kind==='launch membership'?2:1))return scanRows(scan);
  if(kind==='launch membership')assert.ok(scan.outsideScope.has(id));
  else assert.equal(scan.outsideScope,undefined); // Request uniqueness requires all rows.
  await c.store.saveOp(kind==='launch membership'?{...other,bridge:c.op.bridge}:{...other,requestId:c.op.requestId});
  try{observed=true;return await scanRows(scan);}finally{await fs.writeFile(file,saved);}
 };
 const state=await c.assess();
 assert.ok(observed);assert.equal(state.globalFrozen,true);
 assert.match(state.impacts[0].reason,kind==='launch membership'?/launch coverage/:/ownership\/status differs/);
 assert.deepEqual(await fs.readFile(file),saved);
});

test('a new unresolved operation is observed by the final uncached scan',async t=>{
 const c=await fixture(t),scanRows=c.store.operations.bind(c.store);
 let final=false;
 c.store.operations=async scan=>{
  if(!scan){final=true;await c.store.saveOp({...c.op,operationId:randomUUID(),requestId:randomUUID()});}
  return scanRows(scan);
 };
 await assert.rejects(c.assess(),/unresolved set changed/);assert.equal(final,true);
});

test('overlapping assessments keep private originals and release them on success or failure',async t=>{
 const c=await fixture(t),scanRows=c.store.operations.bind(c.store),paused=Promise.withResolvers(),resume=Promise.withResolvers();
 const maps=[];let failNext=true;
 c.store.operations=async scan=>{
  const rows=await scanRows(scan);
  if(scan?.phase==='capture'){
   maps.push(scan.originals);
   if(failNext){failNext=false;paused.resolve();await resume.promise;throw Error('first scan interrupted');}
  }
  return rows;
 };
 const first=c.assess();await paused.promise;
 try{
  const next=await c.assess();assert.equal(next.globalFrozen,false);
  assert.notStrictEqual(maps[0],maps[1]);assert.equal(maps[1].size,0);assert.ok(maps[0].size>0);
 }finally{resume.resolve();await assert.rejects(first,/first scan interrupted/);}
 assert.equal(maps[0].size,0);assert.equal((await c.assess()).globalFrozen,false);
 assert.notStrictEqual(maps[0],maps[2]);assert.equal(maps[2].size,0);
});
test('service production guard blocks original and permits unrelated without modifying history',async t=>{
 const c=await fixture(t),service=new EngineeringService({dataDir:c.env.dataDir,testMode:true},new FixtureAdapter());service.pendingOptions.probe=c.probe;
 const before=await tree(c.env.dataDir);await service.guardPending('project_open',{projectPath:c.other});
 await assert.rejects(()=>service.guardPending('project_open',{projectPath:c.env.source}),e=>e.code==='PENDING_UNKNOWN');
 assert.deepEqual(await tree(c.env.dataDir),before);
});
const edits={
 'missing launch exit':c=>fs.unlink(path.join(c.root,'process-exit.json')),
 'nonzero exit':c=>c.mutate(path.join(c.root,'process-exit.json'),v=>v.code=1),
 'exit signal':c=>c.mutate(path.join(c.root,'process-exit.json'),v=>v.signal='SIGTERM'),
 'wrong exit creation identity':c=>c.mutate(path.join(c.root,'process-exit.json'),v=>v.processIdentity.startId='9'),
 'wrong launch':c=>c.mutate(path.join(c.root,'intent.json'),v=>v.launchId=randomUUID()),
 'wrong project':c=>c.mutate(path.join(c.root,'intent.json'),v=>v.projectPath=c.other),
 'wrong file identity':c=>c.mutate(path.join(c.root,'intent.json'),v=>v.originalFileId='123:456'),
 'disk bytes changed':c=>fs.appendFile(c.env.source,' '),
 'request fingerprint changed':c=>c.mutate(path.join(c.ipc,'request.json'),v=>v.requestFingerprint='0'.repeat(64)),
 'request args changed':c=>c.mutate(path.join(c.ipc,'request.json'),v=>v.args.expectedResidentVersion='0'.repeat(64)),
 'wrong request directory':c=>c.mutate(path.join(c.ipc,'request.json'),v=>v.directory=c.root),
 'wrong project in request':c=>c.mutate(path.join(c.ipc,'request.json'),v=>v.projectPath=c.other),
 'duplicate sequence':c=>c.mutate(path.join(c.ipc,'request.json'),v=>v.sequence=1),
 'missing earlier queue':c=>fs.unlink(path.join(c.root,'request-1.json')),
 'extra queue':c=>c.put('request-3.json',{}),
 'nested prior operation request':c=>atomicJson(path.join(c.rows[0].ipc,'other','request.json'),c.rows[0].req),
 'modified queue':c=>c.mutate(path.join(c.root,'request-2.json'),v=>v.diskHash='a'.repeat(64)),
 'missing completion':c=>fs.unlink(path.join(c.ipc,'completed.json')),
 'wrong completion hash':c=>c.mutate(path.join(c.ipc,'completed.json'),v=>v.resultHash='0'.repeat(64)),
 'wrong service hash':c=>c.mutate(path.join(c.ipc,'service-verification.json'),v=>v.requestHash='0'.repeat(64)),
 'service proof missing':c=>fs.unlink(path.join(c.ipc,'service-verification.json')),
 'wrong native entry':c=>c.mutate(path.join(c.ipc,'request-entered.json'),v=>v.processIdentity.startId='9'),
 'missing module sidecar':c=>fs.unlink(path.join(c.root,'modules-loaded.json')),
 'module hash differs':c=>c.mutate(path.join(c.root,'modules-loaded.json'),v=>v.coreHash='f'.repeat(64)),
 'ready identity differs':c=>c.mutate(path.join(c.root,'ready.json'),v=>v.processIdentity.pid=123),
 'receiver incomplete':c=>c.mutate(path.join(c.root,'receiver-stopped.json'),v=>v.completed=1),
 'exit coverage incomplete':c=>c.mutate(path.join(c.root,'process-exit.json'),v=>v.lastSequence=1),
 'native wrong owned path':c=>c.mutate(path.join(c.ipc,'before.json'),v=>v.state.openedProjects['0'].path=c.other),
 'native extra primary':c=>c.mutate(path.join(c.ipc,'before.json'),v=>v.state.openedProjects['1']={handle:1,path:c.other,primary:true,library:false}),
 'unknown result changed to succeeded':c=>c.mutate(path.join(c.ipc,'result.json'),v=>v.status='succeeded'),
 'owner identity missing':async c=>{delete c.op.ownerIdentity;await c.store.saveOp(c.op);},
 'operation wrong project':async c=>{c.op.project={...c.op.project,workingPath:c.other};await c.store.saveOp(c.op);},
 'duplicate request ledger':async c=>{await c.store.saveOp({...c.op,operationId:randomUUID()});},
 'former successful row modified':async c=>{const o=c.rows[0].op;o.args.applicationId=randomUUID();await c.store.saveOp(o);},
 'unconfirmed still-running ledger':async c=>{c.op.status='running';delete c.op.response;await c.store.saveOp(c.op);},
};
for(const[name,fn]of Object.entries(edits))test('global stop without rewrite: '+name,async t=>{const c=await fixture(t);await fn(c);const before=await tree(c.env.dataDir),a=await c.assess();assert.equal(a.globalFrozen,true,name);assert.deepEqual(await tree(c.env.dataDir),before);});
for(const who of ['native','owner'])for(const state of ['running','unconfirmed','reused','invalid-identity'])test(who+' process '+state,async t=>{
 const c=await fixture(t),id=c[who];c.probe=async pid=>pid!==id.pid?{state:'exited'}:state==='unconfirmed'?{state:'unconfirmed',reason:'missing'}:{state:'running',identity:{...id,...(state==='reused'?{startId:'999'}:state==='invalid-identity'?{startId:'new'}:{})}};
 assert.equal((await c.assess()).globalFrozen,state!=='reused');
});
test('late result evidence change during assessment stays global',async t=>{
 const c=await fixture(t);let checks=0;c.probe=async pid=>{if(pid===nativePid&&++checks===2)await c.mutate(path.join(c.ipc,'completed.json'),v=>v.resultHash='0'.repeat(64));return{state:'exited'};};assert.equal((await c.assess()).globalFrozen,true);
});
test('late extra queue during final process observation stays global',async t=>{
 const c=await fixture(t);let checks=0;c.probe=async pid=>{if(pid===nativePid&&++checks===3)await c.put('request-3.json',{});return{state:'exited'};};assert.equal((await c.assess()).globalFrozen,true);
});
test('same request returns original unknown without re-dispatch or changed finish time',async t=>{
 const c=await fixture(t),adapter=new FixtureAdapter();let dispatch=0;adapter.execute=async()=>{dispatch++;throw Error('must not dispatch');};const service=new EngineeringService({dataDir:c.env.dataDir,testMode:true},adapter),before=await tree(c.env.dataDir);
 t.after(()=>service.store.release());assert.deepEqual(await service.call(c.op.tool,c.op.args),c.op.response);assert.equal(dispatch,0);
 // A normal service call acquires its own lease. It does not rewrite history.
 await service.store.release();assert.deepEqual(await tree(c.env.dataDir),before);
});

for(const fault of ['missing-precheck','wrong-proof-hash','wrong-operation','wrong-file','wrong-source-proof','missing-predecessor-exit','nonzero-predecessor-exit','predecessor-still-alive','service-ended-too-late','start-before-exit','same-service','cycle','extra-evidence'])test('predecessor chain conservatively rejects '+fault,async t=>{
 const c=await readyLinked(t),p=path.join(c.ipc,'resident-new-open-precheck.json');
 if(fault==='missing-precheck')await fs.unlink(p);
 if(fault==='wrong-proof-hash'){c.op.residentFreshOpen.proofHash='a'.repeat(64);await c.store.saveOp(c.op);}
 if(fault==='wrong-operation')await c.mutate(p,v=>v.operationId=randomUUID());
 if(fault==='wrong-file'||fault==='wrong-source-proof'){
  await c.mutate(p,v=>{if(fault==='wrong-file')v.proof.fileId='wrong';else v.proof.ownershipHash='f'.repeat(64);});
  c.op.residentFreshOpen.proofHash=residentHash((await readJson(p)).proof);await c.store.saveOp(c.op);
 }
 if(fault==='missing-predecessor-exit')await fs.unlink(path.join(c.previous.root,'process-exit.json'));
 if(fault==='nonzero-predecessor-exit')await c.mutate(path.join(c.previous.root,'process-exit.json'),v=>v.code=17);
 if(fault==='predecessor-still-alive')c.probe=async pid=>pid===c.previous.native.pid?{state:'running',identity:c.previous.native}:{state:'exited'};
 if(fault==='service-ended-too-late'){
  const file=path.join(c.previous.shutdown,'000004-shutdown-completed.json'),v=await readJson(file);v.value.observedAt='2026-11-27T07:00:00Z';v.checksum=digest(canonical(v.value));await atomicJson(file,v);
 }
 if(fault==='start-before-exit'){c.op.startedAt='2026-11-26T12:00:00Z';await c.store.saveOp(c.op);}
 if(fault==='same-service'){c.op.ownerPid=c.previous.owner.pid;c.op.ownerIdentity=c.previous.owner;await c.store.saveOp(c.op);}
 if(fault==='cycle'){c.op.residentFreshOpen.priorOperationId=c.op.operationId;await c.store.saveOp(c.op);}
 if(fault==='extra-evidence')await atomicJson(path.join(c.ipc,'unexpected.json'),{});
 const before=await tree(c.env.dataDir),a=await c.assess();assert.equal(a.globalFrozen,true,JSON.stringify(a.impacts));assert.deepEqual(await tree(c.env.dataDir),before);
 assert.equal((await c.store.operation(c.op.operationId)).status,'unknown');
});

test('production native first-read error retains zero-save lifecycle for early ownership validator',async t=>{
 const c=await readyEarly(t),req=c.rows[0].req,intent=await readJson(path.join(c.root,'intent.json')),identity={pid:c.native.pid,startId:c.native.startId};
 const run=spawnSync('python',['tests/resident_early_failure_fixture.py'],{input:JSON.stringify({request:req,intent,identity}),encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);const value=JSON.parse(run.stdout);
 assert.equal(value.result.status,'unknown');assert.equal(value.result.data.saved,false);assert.equal(value.result.data.saveCalls,0);assert.equal(value.result.data.saveOutcome,'not-attempted');
 assert.equal(value.attempts.replace,0);assert.equal(value.attempts.build,0);
 const proof=earlyOwnership(req,value.result,value.records['ownership-0001.json'],intent,identity);assert.equal(proof,residentHash(value.records['ownership-0001.json']));
});
test('predecessor recursion bound refuses before touching historical data',async t=>{
 const c=await readyEarly(t),before=await tree(c.env.dataDir);
 await assert.rejects(residentPendingScope(c.store,c.op,c.s,[],readJson,c.probe,{ancestors:Array(16).fill(randomUUID())}),/depth exceeds bound/);
 await assert.rejects(residentPendingScope(c.store,c.op,c.s,[],readJson,c.probe,{ancestors:[c.op.operationId]}),/cycle/);
 assert.deepEqual(await tree(c.env.dataDir),before);
});
