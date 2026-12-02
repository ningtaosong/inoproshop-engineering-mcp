// Local maintenance for the reviewed 0.39 single-stdio batch save capture.
// The historical isolation plan is evidence. It is never committed as an isolation.
import {promises as fs} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {canonical,digest,pathKey,readJson,type Operation,type Store} from './storage.js';
import {holdMaintenanceFiles,isolationState,ownedProject,withMaintenanceGate} from './isolation.js';
import {observeLeaseOwner,sealLease,validProcessIdentity,type ProcessIdentity} from './lease-process.js';

export interface OwnerSources {plan:string;capture:string;serviceArchive:string}
const collectorHash='08730fce5e403391c887392ea42ff49c582e90bbc3a3e5bd7f7ebcb802d24072';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
function check(value:unknown,message:string):asserts value {
  if(!value)throw Error('Legacy save owner: '+message);
}
function single<T>(items:T[],label:string):T {
  check(items.length===1,label+' missing or ambiguous');return items[0];
}
async function bytes(file:string) {
  check((await fs.lstat(file)).isFile(),'not an ordinary evidence file: '+path.basename(file));
  return fs.readFile(file);
}

function checkConnection(wire:Buffer,op:Operation) {
  const rows=wire.toString('utf8').trimEnd().split(/\r?\n/).map(s=>JSON.parse(s));
  const requests=rows.filter(r=>r.direction==='client' && r.message.id!==undefined);
  const responses=rows.filter(r=>r.direction==='server' && r.message.id!==undefined);
  check(new Set(requests.map(r=>r.message.id)).size===requests.length,'duplicate request frame');
  const reply=(row:any)=>{
    const response=single(responses.filter(r=>r.message.id===row.message.id),'response');
    check(rows.indexOf(response)>rows.indexOf(row),'response precedes request');
    return response;
  };
  const init=single(requests.filter(r=>r.message.method==='initialize'),'initialize');
  const initialized=reply(init);
  check(equal(init.message.params?.clientInfo,{name:'struct-field-prepare',version:'1.0.0'}) &&
    equal(initialized.message.result?.serverInfo,{name:'inoproshop-engineering',version:'0.39.0'}),'capture endpoint or version');
  const calls=requests.filter(r=>r.message.method==='tools/call');
  const save=single(calls.filter(r=>r.message.params.arguments?.requestId===op.requestId),'original save');
  // The 0.39 project_save schema defaults the omitted targetKind to application.
  const args={targetKind:'application',...save.message.params.arguments};
  check(save.message.params.name==='project_save' && equal(args,op.args),'original request');
  // This collector sends one save, then awaits each poll until the first terminal reply.
  // The timeout stopped this capture. No other tool call may interleave or follow.
  const chain=calls.slice(calls.indexOf(save));
  check(chain.length>1,'missing save polls');
  let last=rows.indexOf(initialized);
  for(const row of chain){
    const index=rows.indexOf(row);
    check(index>last && (row===save || row.message.params.name==='operation_status' &&
      equal(row.message.params.arguments,{operationId:op.operationId})),'poll sequence');
    const response=reply(row),result=response.message.result?.structuredContent;
    check(result?.operationId===op.operationId && result.requestId===op.requestId,'response binding');
    check(row===chain.at(-1)? equal(result,op.response):result.status==='running','original terminal result');
    last=rows.indexOf(response);
  }
}

export async function planLegacySaveOwner(store:Store,op:Operation,sources:OwnerSources) {
  check(op.tool==='project_save' && op.status==='unknown' && op.response?.status==='unknown' && op.response.error?.code==='IDE_TIMEOUT' &&
    !Object.hasOwn(op,'ownerIdentity') && !op.resident && op.project && uuid.test(op.operationId),'unsupported operation');
  const project=op.project;
  check(op.fingerprint===digest(canonical({tool:op.tool,args:op.args})) && op.args.requestId===op.requestId,'request fingerprint');
  check(op.args.projectId===project.projectId && op.response.operationId===op.operationId &&
    op.response.requestId===op.requestId,'operation binding');
  check(path.isAbsolute(sources.plan) && path.isAbsolute(sources.capture) && path.isAbsolute(sources.serviceArchive),'absolute evidence paths required');
  const archiveName=path.basename(sources.serviceArchive),prefix='service.lock.stale.';
  check(pathKey(path.dirname(sources.serviceArchive))===pathKey(store.root) &&
    archiveName.startsWith(prefix) && uuid.test(archiveName.slice(prefix.length)),'invalid service lease archive');
  const files={ledger:store.file('operations/'+op.operationId+'.json'),plan:sources.plan,service:sources.serviceArchive,
    source:store.sourceLock(project.sourcePath),start:path.join(sources.capture,'service-start.json'),
    wire:path.join(sources.capture,'protocol.jsonl'),collector:path.join(sources.capture,'..','mcp-common.mjs')};
  const [ledger,planBytes,service,source,startBytes,wire,collector]=await Promise.all(Object.values(files).map(bytes));
  const stored=JSON.parse(ledger.toString());
  check(equal(stored.value,op) && stored.schemaVersion===1 && stored.checksum===digest(canonical(op)),'operation bytes');
  const env=JSON.parse(planBytes.toString()),p=env.value;
  check(env.schemaVersion===1 && env.checksum===digest(canonical(p)) && p.evidenceVersion===digest(canonical(p.evidence)),'historical plan checksum');
  check(p.version===1 && p.kind==='project-isolation' && p.eligible===true && uuid.test(p.planId) &&
    (p.ownershipBasis===undefined || p.ownershipBasis==='registered') &&
    pathKey(p.dataDir)===pathKey(store.root) && pathKey(p.evidence.dataDir)===pathKey(store.root) &&
    p.projectId===project.projectId && p.operationId===op.operationId && equal(p.operationIds,[op.operationId]),'historical plan scope');
  const binding={operationId:op.operationId,requestId:op.requestId,tool:op.tool,fingerprint:op.fingerprint,startedAt:op.startedAt,
    projectId:project.projectId,sessionId:project.sessionId,sourcePath:project.sourcePath,workingPath:project.workingPath};
  check(equal(p.bindings,[binding]),'project or request binding');
  const recorded:any=single(p.evidence.originalRecords.filter((r:any)=>pathKey(r.path)===pathKey(files.ledger)),'original ledger');
  check(recorded.sha256===digest(ledger) && Buffer.from(recorded.base64,'base64').equals(ledger),'original ledger changed');
  const start=JSON.parse(startBytes.toString()),owner:ProcessIdentity=start.identity.identity;
  check(digest(collector)===collectorHash && start.identity.state==='running' && start.pid===op.ownerPid &&
    validProcessIdentity(owner,op.ownerPid) && owner.platform===process.platform && owner.host===os.hostname().toLowerCase() &&
    pathKey(start.dataDir)===pathKey(store.root) && pathKey(start.entry)===pathKey(path.join(sources.capture,'../fixed/dist/server.js')) &&
    pathKey(start.fixed)===pathKey(path.join(sources.capture,'../fixed')),'original service capture');
  for(const [lockPath,raw] of [[store.file('service.lock'),service],[files.source,source]] as const){
    const lease=JSON.parse(raw.toString()),{checksum,...body}=lease;
    const historical:any=single(p.evidence.locks.filter((l:any)=>pathKey(l.path)===pathKey(lockPath)),'original lease');
    check(lease.leaseVersion===2 && uuid.test(lease.leaseId) && lease.pid===op.ownerPid && pathKey(lease.dataDir)===pathKey(store.root) &&
      Number.isFinite(Date.parse(lease.createdAt)) && equal(lease.processIdentity,owner) && checksum===sealLease(body).checksum &&
      equal(lease,historical.owner),'historical lease identity or checksum');
  }
  check(JSON.parse(service.toString()).leaseId!==JSON.parse(source.toString()).leaseId,'duplicate lease');
  checkConnection(wire,op);
  const hashes={ledger:digest(ledger),plan:digest(planBytes),service:digest(service),source:digest(source),
    start:digest(startBytes),wire:digest(wire),collector:digest(collector)};
  const proof={scheme:'legacy-batch-save-owner-v1',dataDir:path.resolve(store.root),binding,owner,sources,hashes,
    historicalPlanId:p.planId,historicalEvidenceVersion:p.evidenceVersion};
  return {proof,approvalDigest:digest(canonical(proof)),files};
}

function proofDir(store:Store,id:string){return store.file('legacy-save-owners/'+id);}

export async function registeredSaveOwner(store:Store,op:Operation) {
  const dir=proofDir(store,op.operationId);
  // Only one canonical receipt can cover the operation; partial/extra entries fail closed.
  const names=await fs.readdir(dir).catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return undefined;throw e;});
  if(!names)return undefined;
  const name=single(names,'registered proof');
  check(/^[a-f0-9]{64}\.json$/.test(name) && pathKey(await fs.realpath(dir))===pathKey(path.join(await fs.realpath(store.root),'legacy-save-owners',op.operationId)),'invalid proof directory');
  const raw=await bytes(path.join(dir,name)),receipt=JSON.parse(raw.toString());
  const plan=await planLegacySaveOwner(store,op,receipt.proof.sources);
  check(name===plan.approvalDigest+'.json' && equal(receipt,{proof:plan.proof,approvalDigest:plan.approvalDigest}),'registration or evidence changed');
  return {identity:plan.proof.owner,receiptHash:digest(raw)};
}

export async function commitLegacySaveOwner(store:Store,op:Operation,sources:OwnerSources,approved:string) {
  check(/^[a-f0-9]{64}$/.test(approved),'explicit reviewed digest required');
  return withMaintenanceGate(store,op.operationId,async()=>{
    const preview=await planLegacySaveOwner(store,op,sources);
    check(preview.approvalDigest===approved,'approval digest differs');
    const release=await holdMaintenanceFiles(Object.values(preview.files));
    try {
      const {proof,approvalDigest}=await planLegacySaveOwner(store,op,sources);
      check(approvalDigest===approved,'evidence changed under lock');
      const serviceFile=store.file('service.lock'),current=await readJson(serviceFile);
      for(const file of [serviceFile,preview.files.source]){
        const guard=await fs.lstat(file+'.reclaim').catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return undefined;throw e;});
        check(!guard,'lease transfer in progress or unconfirmed');
      }
      check(current===undefined || (current!==null && pathKey(current.dataDir)===pathKey(store.root) &&
        (await observeLeaseOwner(current)).state==='stale'),'active or unconfirmed service lease');
      ownedProject(op,(await store.registry()).projects);
      const ops=await store.operations();
      check(!ops.some(o=>o.status==='running') && ops.filter(o=>o.requestId===op.requestId).length===1,'pending work or ambiguous request');
      check(!(await isolationState(store)).own.some(e=>e.plan.operationIds.includes(op.operationId)),'operation already isolated');
      const original=JSON.parse((await bytes(sources.serviceArchive)).toString());
      check((await observeLeaseOwner(original)).state==='stale','original service alive or unconfirmed');
      const dir=proofDir(store,op.operationId),parent=path.dirname(dir);
      await fs.mkdir(parent,{recursive:true});
      check(pathKey(await fs.realpath(parent))===pathKey(path.join(await fs.realpath(store.root),'legacy-save-owners')),'registration directory alias');
      await fs.mkdir(dir); // Exclusive creation; even an interrupted previous registration blocks a second.
      const file=await fs.open(path.join(dir,approvalDigest+'.json'),'wx');
      try {await file.writeFile(JSON.stringify({proof,approvalDigest}));await file.sync();} finally {await file.close();}
      return {operationId:op.operationId,approvalDigest};
    } finally {await release();}
  });
}
