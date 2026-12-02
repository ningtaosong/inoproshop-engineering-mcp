// Offline fixtures only. No real historical record or native IDE is used.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {setup,app} from './helpers.mjs';
import {EngineeringService} from '../dist/service.js';
import {FixtureAdapter} from '../dist/fixture-adapter.js';
import {canonical,digest,atomicJson} from '../dist/storage.js';
import {publishProcessEvidence} from '../dist/process-exit.js';
import {assessPending,targetFiles,related} from '../dist/pending-impact.js';
import {probeProcess,sealLease} from '../dist/lease-process.js';
import {planLegacySaveOwner,commitLegacySaveOwner} from '../dist/legacy-save-owner.js';
import {statusWire} from './status-wire-helper.mjs';

const gonePid=2147000001;
test('empty registration status and project list satisfy the real MCP output contracts without native activity',async t=>{
 const env=await setup();let dispatches=0;
 const denied=async()=>{dispatches++;throw Error('native request is forbidden');};
 const service=new EngineeringService({dataDir:env.dataDir,testMode:true,responseWaitMs:10000},{execute:denied,reconcile:denied});t.after(()=>service.store.release());
 const status=await statusWire(service),list=await statusWire(service,'project_list');
 assert.equal(status.data.session,null);assert.equal(status.data.availability,'available');assert.equal(status.data.writeFrozen,false);
 assert.deepEqual(list.data.projects,[]);assert.equal(dispatches,0);
});
test('completion during status observation invalidates only that query, not the operation or global admission',async t=>{
 const env=await setup(),service=new EngineeringService({dataDir:env.dataDir,testMode:true,responseWaitMs:10000},new FixtureAdapter());t.after(()=>service.store.release());
 const opened=await service.call('project_open',{projectPath:env.source,applicationId:app,requestId:'normal-open'});assert.equal(opened.status,'succeeded');
 const operationId=randomUUID(),requestId=randomUUID(),args={projectId:opened.data.session.projectId,applicationId:app};
 const op={schemaVersion:1,operationId,requestId,tool:'object_list',args,fingerprint:digest(canonical({tool:'object_list',args})),status:'running',ownerPid:process.pid,startedAt:new Date().toISOString(),project:opened.data.session};
 await service.store.saveOp(op);service.ownedOperations.add(operationId);service.runningOperations.add(operationId);
 const observe=service.observedProject.bind(service);let once=true;
 service.observedProject=async(...args)=>{const result=await observe(...args);if(once){once=false;op.status='succeeded';op.finishedAt=new Date().toISOString();op.response={contractVersion:'1.0.0',status:'succeeded',operationId,requestId,summary:'offline operation completed'};await service.store.saveOp(op);service.runningOperations.delete(operationId);}return result;};
 const stale=await statusWire(service);assert.equal(stale.status,'conflict');assert.equal(stale.error.code,'STATUS_EVIDENCE_CHANGED');
 assert.equal(stale.data,undefined,'stale observation is not an actionable snapshot');
 const bytes=await fs.readFile(service.store.file('operations/'+operationId+'.json'));
 const fresh=await statusWire(service);assert.equal(fresh.status,'succeeded');assert.equal(fresh.data.globalFrozen,false);assert.equal(fresh.data.writeFrozen,false);
 assert.equal((await service.store.operation(operationId)).status,'succeeded');assert.deepEqual(await fs.readFile(service.store.file('operations/'+operationId+'.json')),bytes);
});
async function context(t){
 const env=await setup(),other=path.join(env.dir,'independent-B.json');await fs.copyFile(env.source,other);
 const adapter=new FixtureAdapter(),config={dataDir:env.dataDir,testMode:true,responseWaitMs:10000};
 const service=new EngineeringService(config,adapter);t.after(()=>service.store.release());
 const a=await service.call('project_open',{projectPath:env.source,applicationId:app,requestId:'open-A'});assert.equal(a.status,'succeeded');
 const session=a.data.session,id=randomUUID(),requestId=randomUUID(),args={projectId:session.projectId,applicationId:app,requestId,expectedSnapshot:session.snapshot};
 const op={schemaVersion:1,registryVersion:1,operationId:id,requestId,tool:'project_save',args,fingerprint:digest(canonical({tool:'project_save',args})),
  project:session,status:'unknown',ownerPid:gonePid,startedAt:new Date().toISOString(),finishedAt:new Date().toISOString(),
  response:{contractVersion:'1.0.0',operationId:id,requestId,status:'unknown',summary:'original timeout',error:{code:'IDE_TIMEOUT',message:'original timeout'}},
  bridge:{directory:service.store.file('ipc/'+id),pid:gonePid,launchId:randomUUID()}};
 await fs.mkdir(op.bridge.directory,{recursive:true});
 const request={operationId:id,requestId,requestFingerprint:op.fingerprint,launchId:op.bridge.launchId,exitEvidenceVersion:1,
  command:'save',projectPath:session.workingPath,args,resultPath:path.join(op.bridge.directory,'result.json')};
 await atomicJson(path.join(op.bridge.directory,'request.json'),request);
 const start={binding:{operationId:id,requestId,requestFingerprint:op.fingerprint,launchId:request.launchId,requestHash:digest(canonical(request))},pid:gonePid,
  process:{state:'running',identity:{version:1,platform:process.platform,host:os.hostname().toLowerCase(),pid:gonePid,startId:'123'}},observedAt:new Date().toISOString()};
 await publishProcessEvidence(path.join(op.bridge.directory,'process-start.json'),start);await service.store.saveOp(op);
 const original=await fs.readFile(service.store.file('operations/'+id+'.json'));
 return {env,other,service,adapter,config,op,request,start,original};
}
test('exited unknown A permits independent B without changing A; status and dispatch agree',async t=>{
 const c=await context(t),s=await c.service.status();assert.equal(s.data.globalFrozen,false);assert.equal(s.data.writeFrozen,true);
 const b=await c.service.call('project_open',{projectPath:c.other,applicationId:app,requestId:'open-B'});assert.equal(b.status,'succeeded');
 assert.equal((await c.service.status()).data.writeFrozen,false);
 assert.deepEqual(await fs.readFile(c.service.store.file('operations/'+c.op.operationId+'.json')),c.original);
 assert.equal((await c.service.call('operation_status',{operationId:c.op.operationId})).status,'unknown');
 const list=await c.service.projects();assert.equal(list.data.projects.find(p=>p.projectId===c.op.project.projectId).availability,'unresolved');
 assert.equal(list.data.projects.find(p=>p.projectId===b.data.session.projectId).availability,'available');
});

for(const alias of ['original','hardlink','symlink','registered-id'])test('A still blocked through '+alias,async t=>{
 const c=await context(t);let p=c.env.source;
 if(alias==='hardlink'){p=path.join(c.env.dir,'hardlink-A.json');await fs.link(c.env.source,p);}
 if(alias==='symlink'){p=path.join(c.env.dir,'alias-A.json');await fs.symlink(c.env.source,p,'file');}
 let dispatches=0;c.adapter.execute=async()=>{dispatches++;throw Error('must not dispatch');};
 const tool=alias==='registered-id'?'project_activate':'project_open';
 const args=alias==='registered-id'?{projectId:c.op.project.projectId,requestId:randomUUID()}:{projectPath:p,applicationId:app,requestId:randomUUID()};
 await assert.rejects(()=>c.service.call(tool,args),e=>e.code==='PENDING_UNKNOWN'&&e.status==='conflict');assert.equal(dispatches,0);
 assert.deepEqual(await fs.readFile(c.service.store.file('operations/'+c.op.operationId+'.json')),c.original);
});


// The fixture contains the archived collector's text only. Never execute it.
async function oldSaveCapture(t){
 const c=await context(t),store=c.service.store,{op}=c;
 await store.release();
 const capture=path.join(c.env.dir,'prepare'),serviceArchive=store.file('service.lock.stale.'+randomUUID());
 const sources={capture,serviceArchive,plan:path.join(c.env.dir,'historical-plan.json')};
 await fs.mkdir(capture);
 const collector=await fs.readFile(new URL('./fixtures/legacy-save-owner-collector.txt',import.meta.url),'utf8');
 await fs.writeFile(path.join(c.env.dir,'mcp-common.mjs'),collector.replace(/\r?\n/g,'\r\n'));
 const identity={version:1,platform:process.platform,host:os.hostname().toLowerCase(),pid:op.ownerPid,startId:'1234'};
 const fixed=path.join(c.env.dir,'fixed');
 await atomicJson(path.join(capture,'service-start.json'),{pid:op.ownerPid,identity:{state:'running',identity},dataDir:store.root,fixed,entry:path.join(fixed,'dist/server.js')});
 const lock=()=>sealLease({leaseVersion:2,leaseId:randomUUID(),createdAt:op.startedAt,dataDir:store.root,pid:op.ownerPid,processIdentity:identity});
 const a=lock(),b=lock(),source=store.sourceLock(op.project.sourcePath);
 await atomicJson(serviceArchive,a);await atomicJson(source,b);
 const {operationId,requestId,tool,startedAt}=op,{sessionId,projectId,sourcePath,workingPath}=op.project;
 // Keep the native IDE and the old service independent in the OS observations.
 const nativePid=gonePid-1;op.bridge.pid=nativePid;c.start.pid=nativePid;c.start.process.identity.pid=nativePid;
 const args={...op.args};op.args={...args,targetKind:'application'};op.fingerprint=digest(canonical({tool,args:op.args}));
 await store.saveOp(op);
 const native={...c.request,args:op.args,requestFingerprint:op.fingerprint};
 await atomicJson(path.join(op.bridge.directory,'request.json'),native);
 c.start.binding.requestFingerprint=op.fingerprint;c.start.binding.requestHash=digest(canonical(native));
 await publishProcessEvidence(path.join(op.bridge.directory,'process-start.json'),c.start);
 const ledger=store.file('operations/'+operationId+'.json'),original=await fs.readFile(ledger);
 const evidence={dataDir:store.root,originalRecords:[{path:ledger,base64:original.toString('base64'),sha256:digest(original)}],
  locks:[{path:store.file('service.lock'),owner:a},{path:source,owner:b}]};
 const hist={version:1,kind:'project-isolation',planId:randomUUID(),eligible:true,dataDir:store.root,operationId,projectId,operationIds:[operationId],
  bindings:[{operationId,requestId,tool,fingerprint:op.fingerprint,startedAt,sessionId,projectId,sourcePath,workingPath}],evidence,evidenceVersion:digest(canonical(evidence))};
 await atomicJson(sources.plan,{schemaVersion:1,value:hist,checksum:digest(canonical(hist))});
 const wire=[['client',{id:0,method:'initialize',params:{clientInfo:{name:'struct-field-prepare',version:'1.0.0'}}}],
  ['server',{id:0,result:{serverInfo:{name:'inoproshop-engineering',version:'0.39.0'}}}],
  ['client',{id:1,method:'tools/call',params:{name:tool,arguments:args}}],['server',{id:1,result:{structuredContent:{operationId,requestId,status:'running'}}}],
  ['client',{id:2,method:'tools/call',params:{name:'operation_status',arguments:{operationId}}}],['server',{id:2,result:{structuredContent:op.response}}]];
 const transcript=path.join(capture,'protocol.jsonl');
 await fs.writeFile(transcript,wire.map(([direction,message])=>JSON.stringify({direction,message})).join('\n'));
 const now={...identity,startId:'9999'},probe=async pid=>pid===op.ownerPid?{state:'running',identity:now}:probeProcess(pid);
 return {...c,store,sources,identity,probe,source,ledger,original,transcript,
  assess:(probeOverride=probe)=>assessPending(store,{probe:probeOverride}),
  preview:()=>planLegacySaveOwner(store,op,sources),
  commit:d=>commitLegacySaveOwner(store,op,sources,d)};
}

test('registered old save owner scopes a reused PID to its original project; source, IPC and ledger protections remain',async t=>{
 const f=await oldSaveCapture(t),plan=await f.preview();
 assert.equal((await f.assess()).globalFrozen,true,'preview has no effect');
 await assert.rejects(f.commit('0'.repeat(64)),/approval digest/);
 assert.equal((await f.assess()).globalFrozen,true);
 await f.commit(plan.approvalDigest);
 const state=await f.assess();assert.equal(state.globalFrozen,false);
 assert.equal(related(state.impacts,f.op.project.projectId,await targetFiles([f.env.source])).length,1);
 assert.deepEqual(related(state.impacts,undefined,await targetFiles([f.other])),[]);
 for(const owner of [{state:'running',identity:f.identity},{state:'unconfirmed',reason:'no access'},
  {state:'running',identity:{...f.identity,startId:''}}]){
  assert((await f.assess(async pid=>pid===f.op.ownerPid?owner:probeProcess(pid))).globalFrozen);
 }
 await assert.rejects(f.commit(plan.approvalDigest),/exist/i);
 await fs.unlink(path.join(f.op.bridge.directory,'process-start.json'));assert((await f.assess()).globalFrozen);
 assert.deepEqual(await fs.readFile(f.ledger),f.original);assert.equal((await f.store.operation(f.op.operationId)).status,'unknown');
});

test('legacy save proof refuses changed evidence, extra receipt or changed ledger bytes; modern owner bypasses compatibility',async t=>{
 const f=await oldSaveCapture(t),plan=await f.preview();await f.commit(plan.approvalDigest);
 for(const file of [f.sources.plan,f.sources.serviceArchive,f.source,f.transcript,f.ledger]){
  const b=await fs.readFile(file);await fs.appendFile(file,' ');
  assert((await f.assess()).globalFrozen,file);await fs.writeFile(file,b);
 }
 const dir=f.store.file('legacy-save-owners/'+f.op.operationId);
 await fs.copyFile(path.join(dir,plan.approvalDigest+'.json'),path.join(dir,'extra.json'));assert((await f.assess()).globalFrozen);
 await f.store.saveOp({...f.op,ownerIdentity:f.identity});assert.equal((await f.assess()).globalFrozen,false);
});

test('legacy save preview rejects wrong operation or ambiguous wire capture; proof is rechecked at the end of an assessment',async t=>{
 const f=await oldSaveCapture(t),raw=await fs.readFile(f.transcript);
 await assert.rejects(planLegacySaveOwner(f.store,{...f.op,requestId:randomUUID()},f.sources),/fingerprint/);
 await fs.appendFile(f.transcript,'\n'+raw.toString().split('\n')[2]);await assert.rejects(f.preview(),/duplicate/);
 const lines=raw.toString().split('\n');
 await fs.writeFile(f.transcript,[...lines,lines[5]].join('\n'));await assert.rejects(f.preview(),/ambiguous/);
 await fs.writeFile(f.transcript,[lines[0],lines[1],lines[2],lines[4],lines[3],lines[5]].join('\n'));await assert.rejects(f.preview(),/poll sequence/);
 await fs.writeFile(f.transcript,raw);
 const plan=await f.preview();await f.commit(plan.approvalDigest);
 let mutated=false;const race=async pid=>{
  if(pid===f.op.bridge.pid&&!mutated){mutated=true;await fs.appendFile(f.sources.serviceArchive,' ');}
  return f.probe(pid);
 };
 await assert.rejects(f.assess(race),/registration or evidence changed/);assert(mutated);
 assert.deepEqual(await fs.readFile(f.ledger),f.original);
});

test('legacy save registration refuses a lease transfer, inconsistent source lease, or another service',async t=>{
 const f=await oldSaveCapture(t),plan=await f.preview();
 await fs.writeFile(f.source+'.reclaim','');
 await assert.rejects(f.commit(plan.approvalDigest),/lease transfer/);
 await fs.unlink(f.source+'.reclaim');
 const original=await fs.readFile(f.source),lease=JSON.parse(original);
 await atomicJson(f.source,{...lease,checksum:'0'.repeat(64)});
 await assert.rejects(f.preview(),/lease identity or checksum/);await fs.writeFile(f.source,original);
 const {identity}=await probeProcess(process.pid);
 await atomicJson(f.store.file('service.lock'),sealLease({leaseVersion:2,leaseId:randomUUID(),pid:process.pid,
  createdAt:f.op.startedAt,dataDir:f.store.root,processIdentity:identity}));
 await assert.rejects(f.commit(plan.approvalDigest),/active or unconfirmed/);
 assert.equal((await f.assess()).globalFrozen,true);
 assert.deepEqual(await fs.readFile(f.ledger),f.original);
});

test('legacy save assessment rejects a completed record newly claiming the same requestId or a changed current process',async t=>{
 const f=await oldSaveCapture(t),plan=await f.preview();await f.commit(plan.approvalDigest);
 let observed=0;
 await assert.rejects(f.assess(async pid=>{
  if(pid!==f.op.ownerPid || ++observed===1)return f.probe(pid);
  return {state:'running',identity:{...f.identity,startId:'99999'}};
 }),/current process changed/);
 let inserted=false;
 await assert.rejects(f.assess(async pid=>{
  if(pid===f.op.bridge.pid&&!inserted){
   inserted=true;await f.store.saveOp({...f.op,operationId:randomUUID(),status:'failed'});
  }
  return f.probe(pid);
 }),/request identity became ambiguous/);
 assert(inserted);assert.deepEqual(await fs.readFile(f.ledger),f.original);
});

for(const state of ['active','unconfirmed','throws','pid-reused'])test('bound native process observation '+state,async t=>{
 const c=await context(t),nativePid=gonePid-1;c.start.pid=nativePid;c.start.process.identity.pid=nativePid;c.op.bridge.pid=nativePid;
 await publishProcessEvidence(path.join(c.op.bridge.directory,'process-start.json'),c.start);await c.service.store.saveOp(c.op);
 const probe=async pid=>{if(pid!==nativePid)return probeProcess(pid);if(state==='throws')throw Error('OS evidence unavailable');return state==='unconfirmed'?{state:'unconfirmed',reason:'OS refused'}:
  {state:'running',identity:{...c.start.process.identity,...(state==='pid-reused'?{startId:'999'}:{})}};};
 const service=c.service;service.pendingOptions.probe=probe;
 const assessment=await assessPending(service.store,{probe});assert.equal(assessment.globalFrozen,state!=='pid-reused');
 if(state==='pid-reused')assert.equal(assessment.impacts[0].scope,'project');
 else {let calls=0;c.adapter.execute=async()=>{calls++;};await assert.rejects(()=>service.call('project_open',{projectPath:c.other,applicationId:app,requestId:randomUUID()}),e=>e.code==='PENDING_UNKNOWN');assert.equal(calls,0);}
});
const corruptions={
 'missing start':async c=>fs.unlink(path.join(c.op.bridge.directory,'process-start.json')),
 'damaged start checksum':async c=>atomicJson(path.join(c.op.bridge.directory,'process-start.json'),{schemaVersion:1,checksum:'bad',value:c.start}),
 'wrong launch':async c=>{c.start.binding.launchId=randomUUID();await publishProcessEvidence(path.join(c.op.bridge.directory,'process-start.json'),c.start);},
 'wrong request':async c=>{c.request.requestId=randomUUID();await atomicJson(path.join(c.op.bridge.directory,'request.json'),c.request);},
 'corrupt result':async c=>fs.writeFile(path.join(c.op.bridge.directory,'result.json'),'{'),
 'corrupt exit receipt':async c=>fs.writeFile(path.join(c.op.bridge.directory,'process-exit.json'),'{'),
 'contradictory operation response':async c=>{c.op.response.status='succeeded';await c.service.store.saveOp(c.op);},
 'wrong result identity':async c=>atomicJson(path.join(c.op.bridge.directory,'result.json'),{contractVersion:'1.0.0',operationId:randomUUID(),status:'succeeded',summary:'x'}),
 'owner active without identity':async c=>{c.op.ownerPid=process.pid;await c.service.store.saveOp(c.op);},
 'project missing':async c=>fs.unlink(c.env.source),
 'operation path changed':async c=>{c.op.project={...c.op.project,workingPath:c.other};await c.service.store.saveOp(c.op);},
 'request fingerprint changed':async c=>{c.op.fingerprint='f'.repeat(64);await c.service.store.saveOp(c.op);},
 'missing project binding':async c=>{delete c.op.project;c.op.args.projectId=randomUUID();c.op.fingerprint=digest(canonical({tool:c.op.tool,args:c.op.args}));await c.service.store.saveOp(c.op);},
 'ambiguous request':async c=>{await c.service.store.saveOp({...c.op,operationId:randomUUID()});},
 'invalid dispatch identity':async c=>{c.op.dispatchFiles=[{path:c.env.source,key:c.env.source.toLowerCase(),fileId:null}];await c.service.store.saveOp(c.op);}
};
for(const [name,corrupt] of Object.entries(corruptions))test('global conservative stop: '+name,async t=>{
 const c=await context(t);await corrupt(c);let dispatches=0;c.adapter.execute=async()=>{dispatches++;};
 const s=await statusWire(c.service);assert.equal(s.data.globalFrozen,true,name);
 await assert.rejects(()=>c.service.call('project_open',{projectPath:c.other,applicationId:app,requestId:'blocked-B'}),e=>e.code==='PENDING_UNKNOWN');assert.equal(dispatches,0);
});
test('same request deduplicates to original unknown; does not assess/replay or alter finish time',async t=>{
 const c=await context(t);let calls=0;c.adapter.execute=async()=>{calls++;};
 assert.deepEqual(await c.service.call(c.op.tool,c.op.args),c.op.response);assert.equal(calls,0);
 assert.deepEqual(await fs.readFile(c.service.store.file('operations/'+c.op.operationId+'.json')),c.original);
});
test('damaged operation ledger does not become a scoped exception',async t=>{
 const c=await context(t);await fs.writeFile(c.service.store.file('operations/'+c.op.operationId+'.json'),'{');
 assert.equal((await c.service.status()).status,'unknown');await assert.rejects(()=>c.service.call('project_open',{projectPath:c.other,requestId:'bad',applicationId:app}),e=>e.code==='CORRUPT_RECORD');
});
test('queued successor is conflict/not-dispatched if previous operation becomes unknown',async t=>{
 const env=await setup(),base=new FixtureAdapter(),config={dataDir:env.dataDir,testMode:true,responseWaitMs:5},s=new EngineeringService(config,base);t.after(()=>s.store.release());
 const first=await s.call('project_open',{projectPath:env.source,applicationId:app,requestId:'open'});await s.queue;const session=(await s.store.operation(first.operationId)).response.data.session;
 let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);let calls=0;
 base.execute=async req=>{calls++;entered();await gate;return {contractVersion:'1.0.0',operationId:req.operationId,status:'unknown',summary:'first actual uncertainty'};};
 const args={projectId:session.projectId,applicationId:app,targetKind:'application'};
 const aPromise=s.call('project_structure',args);await started;
 const bPromise=s.call('project_structure',{...args,limit:9});const a=await aPromise,b=await bPromise;assert.equal(b.status,'running');release();await s.queue;
 assert.equal((await s.store.operation(a.operationId)).status,'unknown');const stopped=await s.store.operation(b.operationId);
 assert.equal(stopped.status,'conflict');assert.equal(stopped.response.error.code,'PENDING_UNKNOWN');assert.equal(stopped.bridge,undefined);assert.equal(calls,1);
});
test('changed pending evidence at actual native launch rejects before adapter dispatch',async t=>{
 const c=await context(t),original=c.service.guardPending.bind(c.service);let checks=0,calls=0;
 c.service.guardPending=async(...args)=>{checks++;if(checks===3)await fs.writeFile(path.join(c.op.bridge.directory,'process-start.json'),'{');return original(...args);};
 c.adapter.execute=async()=>{calls++;};
 const b=await c.service.call('project_open',{projectPath:c.other,requestId:'race',applicationId:app});assert.equal(b.status,'conflict');assert.equal(calls,0);assert(checks>=3);
});
test('saved original file identity blocks old hardlink even when original pathname is replaced',async t=>{
 const c=await context(t),oldLink=path.join(c.env.dir,'old-file.json');await fs.link(c.env.source,oldLink);
 c.op.dispatchFiles=await targetFiles([c.env.source]);await c.service.store.saveOp(c.op);
 await fs.unlink(c.env.source);await fs.copyFile(c.other,c.env.source);
 const assessment=await assessPending(c.service.store);assert.equal(assessment.globalFrozen,false);
 assert.equal(related(assessment.impacts,undefined,await targetFiles([oldLink])).length,1);
 await assert.rejects(()=>c.service.call('project_open',{projectPath:oldLink,requestId:'old-alias',applicationId:app}),e=>e.code==='PENDING_UNKNOWN');
});
test('ended historical running record is scoped too; switching does not reintroduce global gate',async t=>{
 const c=await context(t);c.op.status='running';delete c.op.finishedAt;delete c.op.response;await c.service.store.saveOp(c.op);
 const before=await fs.readFile(c.service.store.file('operations/'+c.op.operationId+'.json'));
 assert.equal((await c.service.status()).data.globalFrozen,false);
 const b=await c.service.call('project_open',{projectPath:c.other,applicationId:app,requestId:'new-B'});assert.equal(b.status,'succeeded');
 assert.deepEqual(await fs.readFile(c.service.store.file('operations/'+c.op.operationId+'.json')),before);
});
test('file identity failure after bridge allocation is not a dispatched unknown',async t=>{
 const c=await context(t),save=c.service.store.saveOp.bind(c.service.store);let calls=0,changed=false;
 c.service.store.saveOp=async op=>{await save(op);if(op.requestId==='identity-race'&&op.bridge&&!changed){changed=true;await fs.unlink(c.other);await fs.mkdir(c.other);}};
 c.adapter.execute=async()=>{calls++;};
 const result=await c.service.call('project_open',{projectPath:c.other,applicationId:app,requestId:'identity-race'});
 assert.equal(result.status,'conflict');assert.equal(result.error.code,'NOT_DISPATCHED');assert.equal(calls,0);
 assert.equal((await c.service.store.operation(result.operationId)).status,'conflict');
});
