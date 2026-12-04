import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
// Isolation anchors are machine-wide under TEMP. Set a private directory in
// this test process before importing any product module that resolves it.
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'bootstrap-isolation-'));
process.env.TEMP=process.env.TMP=process.env.TMPDIR=temp;
const {Store,canonical,digest,atomicJson}=await import('../dist/storage.js');
const {fileIdentity,evaluateIsolation,generatePlan,commitIsolation,assertNotIsolated,isolationState}=await import('../dist/isolation.js');
const {assessPending}=await import('../dist/pending-impact.js');
const {sealLease}=await import('../dist/lease-process.js');
const {publishProcessEvidence}=await import('../dist/process-exit.js');
const {setup}=await import('./helpers.mjs');

const sha=p=>fs.readFile(p).then(digest);
const loaderCommit='fc618194bf46337462b300bad9279cdf20a03790';
async function fixture(){
 const env=await setup(),store=new Store(env.dataDir);
 const target=await fileIdentity(await fs.realpath(env.source)),time=new Date().toISOString();
 const ids=[2147000501,2147000502,2147000503];
 const identity=i=>({version:1,platform:process.platform,host:os.hostname().toLowerCase(),pid:ids[i],startId:String(i+1)});
 const brief=i=>({pid:ids[i],startId:String(i+1)});
 const file=path.join(env.dir,'old-host','bridge','resident_host.py'),core=path.join(path.dirname(file),'resident_core.py');
 await fs.mkdir(path.dirname(file),{recursive:true});
 for(const p of [file,core])await fs.writeFile(p,execFileSync('git',['show',loaderCommit+':bridge/'+path.basename(p)],{maxBuffer:4000000}));
 const launchId=randomUUID(),dir=store.file('resident/'+launchId),operationId=randomUUID(),requestId=randomUUID(),projectId=randomUUID();
 const args={requestId,sessionMode:'resident',projectPath:target.path};
 const error={stage:'entry',error:{type:'ValueError',message:'MutableTuple Item004',
  traceback:"in load_fixed\n    eval(compile(raw.decode('utf-8','strict'),path,'exec'),namespace,namespace)"},ideExitRequested:false};
 const summary=JSON.stringify(error),response={contractVersion:'1.0.0',status:'unknown',summary,error:{code:'RESIDENT_NATIVE_ERROR',message:summary},operationId,requestId};
 const originalSession={projectId,sessionId:randomUUID(),storageMode:'direct',editMode:'direct',sessionMode:'resident',
  sourcePath:target.path,directPath:target.realPath,workingPath:target.path,sourceHash:target.sha256,diskHash:target.sha256};
 const registry=await store.ensureRegistry();
 const scoped=[];
 for(let n=0;n<5;n++){
  const p=path.join(env.dir,'unrelated-'+n+'.project');await fs.copyFile(target.path,p);
  const s={...originalSession,projectId:randomUUID(),sessionId:randomUUID(),sourcePath:p,workingPath:p,directPath:p};
  registry.projects.push(s);
  const id=randomUUID(),rid=randomUUID(),params={requestId:rid,projectId:s.projectId};
  const op={schemaVersion:1,operationId:id,requestId:rid,tool:'project_save',project:s,args:params,status:'unknown',
   startedAt:time,ownerPid:ids[0],fingerprint:digest(canonical({tool:'project_save',args:params})),
   bridge:{directory:store.file('ipc/'+id),launchId:randomUUID(),pid:ids[1]}};
  const binding={operationId:id,requestId:rid,requestFingerprint:op.fingerprint,launchId:op.bridge.launchId};
  const req={...binding,command:'save',args:params,exitEvidenceVersion:1,projectPath:p,resultPath:path.join(op.bridge.directory,'result.json')};
  await atomicJson(path.join(op.bridge.directory,'request.json'),req);
  await publishProcessEvidence(path.join(op.bridge.directory,'process-start.json'),{binding:{...binding,requestHash:digest(canonical(req))},pid:ids[1],process:{state:'running',identity:identity(1)},observedAt:time});
  await store.saveOp(op);scoped.push(op);
 }
 await store.put('registry.json',{...registry,version:2});
 const op={schemaVersion:1,registryVersion:1,operationId,requestId,tool:'project_open',args,status:'unknown',response,startedAt:time,finishedAt:time,
  fingerprint:digest(canonical({tool:'project_open',args})),activation:{revision:registry.revision,previousActiveProjectId:registry.activeProjectId},
  ownerPid:ids[0],ownerIdentity:identity(0),project:originalSession,resident:true,dispatchFiles:[target],bridge:{directory:store.file('ipc/'+operationId)}};
 await store.saveOp(op);
 const opPath=store.file('operations/'+operationId+'.json');
 const locks=[store.file('service.lock'),store.sourceLock(target.path)];
 for(const p of locks)await atomicJson(p,sealLease({leaseId:randomUUID(),leaseVersion:2,pid:ids[0],dataDir:store.root,createdAt:time,processIdentity:identity(0)}));
 const coreHash=await sha(core),scriptHash=await sha(file);
 const intent={directory:dir,launchId,projectPath:target.path,originalFileId:target.fileId,corePath:core,coreHash,scriptHash,deadlineUtc:time};
 const rows={'entry.json':{pid:ids[1],scriptSha256:scriptHash},'intent.json':intent,'first-error.json':error,
  'process-start.json':{launchId,processIdentity:identity(1),entry:file,scriptHash,coreHash},
  'process-exit.json':{launchId,processIdentity:identity(1),pid:ids[1],code:0,signal:null,at:time,lastSequence:0},
  'stop.json':{sequence:0,save:false,close:false,error:{code:'RESIDENT_NATIVE_ERROR',message:summary}}};
 for(const [name,row] of Object.entries(rows))await atomicJson(path.join(dir,name),row);
 await fs.writeFile(path.join(dir,'stdout.log'),'2026/12/4 19:34:17 AddedToUI\r\n');
 await fs.writeFile(path.join(dir,'stderr.log'),'');
 const captureDir=path.join(env.dir,'observations');await fs.mkdir(captureDir);
 const captures={};
 const capture=async(key,value)=>{const p=path.join(captureDir,key+'.txt');await fs.writeFile(p,typeof value==='string'?value:JSON.stringify(value));captures[key]={path:p,sha256:await sha(p)};};
 await capture('held',{at:time,identities:['service','ide','driver'].map((role,i)=>({role,...brief(i),parent:[ids[2],ids[0],99][i]}))});
 for(const [i,role] of ['service','ide','driver'].entries())await capture(role+'Exit',{...brief(i),exitCode:i===2?-1:0,at:time});
 await capture('serviceStart',{identity:brief(0),driverIdentity:brief(2),entry:path.join(path.dirname(core),'../dist/server.js'),dataDir:store.root});
 const req=(id,method,params)=>({event:'request',packet:{jsonrpc:'2.0',id,method,params}});
 const res=(id,result)=>({event:'response',packet:{jsonrpc:'2.0',id,result}});
 const call=(id,name,args)=>req(id,'tools/call',{name,arguments:args}),running={status:'running',operationId,requestId};
 const protocolVersion='2024-11-05';
 const wire=[req(1,'initialize',{protocolVersion}),res(1,{protocolVersion,serverInfo:{name:'inoproshop-engineering',version:'0.58.0'}}),req(undefined,'notifications/initialized',{}),
  req(2,'tools/list',{}),res(2,{tools:Array.from({length:38},(_,i)=>({name:'fixture'+i}))}),
  call(3,'environment_inspect',{}),res(3,{structuredContent:{status:'succeeded'}}),
  call(4,'project_open',args),res(4,{structuredContent:running}),
  call(5,'operation_status',{operationId}),res(5,{structuredContent:running}),call(6,'operation_status',{operationId}),res(6,{structuredContent:response})];
 await capture('wire',wire.map(x=>JSON.stringify(x)).join('\n'));
 const otherScopes=await Promise.all(scoped.map(async o=>({operationId:o.operationId,files:[await fileIdentity(o.project.workingPath)]})));
 otherScopes.sort((a,b)=>a.operationId.localeCompare(b.operationId));
 const receipt={basis:'supplemental-maintenance-association/fixed-entry-loader-v1',dataDir:store.root,projectId,launchId,operationId,
  fileId:target.fileId,operationHash:await sha(opPath),leaseHashes:await Promise.all(locks.map(sha)),captures,native:{},otherScopes};
 for(const name of await fs.readdir(dir))receipt.native[name]=await sha(path.join(dir,name));
 const manifest=path.join(env.dir,'supplemental.json');
 const seal=async()=>{await atomicJson(manifest,receipt);return {path:manifest,sha256:await sha(manifest)};};
 const plan=async()=>generatePlan(store.root,operationId,'Offline test of the selected loader failure',await seal());
 return {env,store,dir,target,op,opPath,scoped,locks,receipt,seal,plan,rows,capture,wire};
}

test('explicit bootstrap quarantine preserves the unknown, five other scopes, and all file aliases',async t=>{
 const c=await fixture(),before=await fs.readFile(c.opPath);
 assert.equal((await evaluateIsolation(c.store.root,c.op.operationId)).eligible,false);
 const p=await c.plan();
 assert.equal(p.eligible,true,p.blockers.join('\n'));assert.equal(p.canReleaseOtherProjects,true);assert.deepEqual(p.operationIds,[c.op.operationId]);
 assert.equal(p.evidence.bootstrap.nativeRequestBinding,false);assert.equal(p.evidence.bootstrap.serviceEofProven,false);
 const entry=await commitIsolation(p);assert.equal(entry.deduplicated,false);
 assert.equal((await commitIsolation(p)).deduplicated,true);
 const alias=path.join(c.env.dir,'equivalent.project');await fs.link(c.target.path,alias);
 for(const [id,paths] of [[c.op.project.projectId,[]],[undefined,[c.target.path]],[undefined,[alias]]]){
  await assert.rejects(assertNotIsolated(c.store,id,paths),e=>e.code==='PROJECT_ISOLATED');
 }
 const pending=await assessPending(c.store);assert.equal(pending.globalFrozen,false);
 const others=c.receipt.otherScopes.map(i=>i.operationId);
 assert.deepEqual(pending.impacts.map(i=>i.operationId).sort(),others);
 assert.ok(pending.impacts.every(i=>i.scope==='project'));
 assert.deepEqual(await fs.readFile(c.opPath),before);assert.equal((await isolationState(c.store)).own.length,1);
 await assert.rejects(fs.stat(c.op.bridge.directory),{code:'ENOENT'});
 t.diagnostic(JSON.stringify({temp,root:c.store.root,target:c.target.path,alias,projectId:c.op.project.projectId,operationId:c.op.operationId,originalHash:digest(before),others}));
});

test('changed original capture invalidates the approved plan under the exclusive gate',async()=>{
 const c=await fixture(),p=await c.plan();assert.equal(p.eligible,true,p.blockers.join('\n'));
 await fs.appendFile(c.receipt.captures.held.path,' ');
 await assert.rejects(commitIsolation(p),e=>e.code==='PLAN_STALE');
 assert.deepEqual((await isolationState(c.store)).own,[]);
});

test('partial, conflicting, and ambiguous bootstrap evidence is refused',async t=>{
 const c=await fixture();
 const base=await c.plan();assert.equal(base.eligible,true,base.blockers.join('\n'));
 const rejected=async(label,change,undo)=>{
  await t.test(label,async()=>{await change();try{const p=await c.plan();assert.equal(p.eligible,false);assert.ok(p.blockers.some(b=>b.startsWith('启动失败补充维护凭据未核准')));}finally{await undo();}});
 };
 const extra=path.join(c.dir,'request-1.json');
 await rejected('a native request exists',()=>fs.writeFile(extra,'{}'),()=>fs.unlink(extra));
 const ready=path.join(c.dir,'ready.json');await rejected('receiver reached ready',()=>fs.writeFile(ready,'{}'),()=>fs.unlink(ready));
 const ipc=c.op.bridge.directory;await rejected('operation IPC appeared',()=>fs.mkdir(ipc,{recursive:true}),()=>fs.rmdir(ipc));
 for(const [name,mutate] of [['duplicate ID',w=>{w[11].packet.id=5;}],['response before request',w=>{[w[9],w[10]]=[w[10],w[9]];}],
  ['wrong initialize product',w=>{w[1].packet.result.serverInfo.version='0.57.0';}]]){
  const wire=structuredClone(c.wire);mutate(wire);
  const put=frames=>c.capture('wire',frames.map(r=>JSON.stringify(r)).join('\n'));
  await rejected(name,()=>put(wire),()=>put(c.wire));
 }
 for(const [file,update] of [['process-exit.json',{lastSequence:1}],['stop.json',{save:true}],['process-start.json',{launchId:randomUUID()}]]){
  const p=path.join(c.dir,file),raw=await fs.readFile(p);
  await rejected(file,async()=>{await atomicJson(p,{...c.rows[file],...update});c.receipt.native[file]=await sha(p);},
   async()=>{await fs.writeFile(p,raw);c.receipt.native[file]=await sha(p);});
 }
 const held=c.receipt.captures.held.path,raw=await fs.readFile(held),changed=JSON.parse(raw);changed.identities[1].parent=42;
 await rejected('held IDE belongs to another parent',()=>c.capture('held',changed),async()=>{await fs.writeFile(held,raw);c.receipt.captures.held.sha256=digest(raw);});
 const p=path.join(c.store.root,'resident',randomUUID(),'intent.json');
 await rejected('second matching intent',()=>atomicJson(p,{...c.rows['intent.json'],launchId:path.basename(path.dirname(p))}),
  async()=>{await fs.unlink(p);await fs.rmdir(path.dirname(p));});
 const leaseRaw=await fs.readFile(c.locks[1]),owner=JSON.parse(leaseRaw);
 await rejected('different owner even with current lease digest',async()=>{
   const {checksum,...record}=owner;record.processIdentity={...record.processIdentity,startId:'777'};
   await atomicJson(c.locks[1],sealLease(record));c.receipt.leaseHashes[1]=await sha(c.locks[1]);
  },async()=>{await fs.writeFile(c.locks[1],leaseRaw);c.receipt.leaseHashes[1]=digest(leaseRaw);});
 const exit=c.receipt.captures.ideExit.path;
 await rejected('missing independent IDE exit',()=>fs.rename(exit,exit+'.original'),()=>fs.rename(exit+'.original',exit));
 const duplicate={...c.op,operationId:randomUUID()};
 await rejected('another original operation claims the file',()=>c.store.saveOp(duplicate),()=>fs.unlink(c.store.file('operations/'+duplicate.operationId+'.json')));
 const otherPath=c.store.file('operations/'+c.scoped[0].operationId+'.json'),old=await fs.readFile(otherPath);
 await rejected('another global impact',()=>c.store.saveOp({...c.scoped[0],fingerprint:'wrong'}),()=>fs.writeFile(otherPath,old));
 const same=c.scoped[0].project.workingPath;
 await rejected('hardlink in another scoped project',async()=>{await fs.rename(same,same+'.original');await fs.link(c.target.path,same);},
  async()=>{await fs.unlink(same);await fs.rename(same+'.original',same);});
});
