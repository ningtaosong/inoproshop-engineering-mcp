// Read-only impact proof for an ended resident launch. A fully bound first
// readonly snapshot failure may additionally support an explicit fresh open.
// Never success recovery, memory reconnect or lease release; unknowns stay intact.
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {canonical,digest,pathKey,type Store,type Operation,type Session} from './storage.js';
import {fileIdentity,ownedProject} from './isolation.js';
import {sameProcess,validProcessIdentity,type ProcessProbe} from './lease-process.js';
import {replySchema} from './contracts.js';
import {residentDependencies,residentHash,residentVersion,verifyResidentResult} from './resident.js';
import {verifyTaskBindingState} from './resident-tasks.js';
import {SAVE_POLICY} from './resident-save.js';
import {earlyOpenCandidate,earlyOwnership,closedServiceShutdown,continuedEarlyOpen,type EarlyOpenProof,type ContinuedOpen} from './resident-early-open.js';
import {checkOwnership,closedApplicationBinding,type ReadPendingOperations} from './resident-reopen.js';
import {legacyEarlyCandidate,legacyEarlyOwnership} from './resident-legacy-early.js';

const fail=(s:string):never=>{throw Error('Resident pending scope: '+s);};
const eq=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
const uuid=(v:any)=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)&&!/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(v);
const hash=(v:any)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const commands:Record<string,string>={project_open:'inspect',object_list:'list',object_read:'read',code_apply_change:'change',project_build:'build'};
const appendCommands:Record<string,string>={project_open:'inspect',task_inspect:'tasks',project_structure:'structure',object_read:'read',task_call_append:'task_call_append'};

// A dispatched append may have changed memory and still have a complete,
// single-project footprint. This evidence never establishes a saved edit.
async function checkAppendFootprint(row:Operation,req:any,result:any,before:any,intent:any,identity:any,ipc:string,
 names:string[],read:(p:string)=>Promise<any>){
 const get=(name:string)=>read(path.join(ipc,name+'.json'));
 const a=req.args,data=result.data,e=data.residentEvidence,write=req.command==='task_call_append';
 const owners=write?4:1;
 const originals=['request','request-entered','before','result','completed','service-verification'];
 if(write)originals.push('task-order','task-context','checkpoint','predispatch','dispatch','after','first-error','saved-registration-before');
 if(req.command==='tasks')originals.push('task-order');
 if(req.command==='structure')originals.push('structure');
 const state=before.state,deps=residentDependencies(state),version=residentVersion(deps,req.diskHash);
 if(!eq(req.leases,intent.firstRequest.leases)||e.ownershipRecords?.length!==owners)fail('append launch leases or ownership count differs');
 for(let i=0;i<owners;i++){
  const name='ownership-'+String(i+1).padStart(4,'0'),owner=await get(name);
  originals.push(name);
  checkOwnership(owner,i+1,req,e,intent,state);
  if(!eq(e.ownershipRecords[i],{name:name+'.json',sha256:residentHash(owner)})||
     !eq(owner.attempts,{open:1,read:req.sequence+Math.max(0,i-1),replace:0,build:0}))fail('append ownership hash or attempts differ');
 }
 if(!eq(names,originals.map(n=>n+'.json').sort()))fail('append operation evidence missing or unexpected');
 if(!write){
  if(req.savePolicy!==undefined||req.initialDisk!==undefined||data.saved!==false||data.memoryModified!==false||data.memoryEditsInSession!==0||
     data.snapshot!==residentHash(deps)||data.residentVersion!==version)fail('predecessor was not an unchanged read');
  if(req.command==='tasks')await get('task-order');
  if(req.command==='structure')await get('structure');
  await verifyResidentResult(req,result,ipc,identity);
  return;
 }
 const [checkpoint,pre,dispatch,after,error,registration,order,context]=await Promise.all(
  ['checkpoint','predispatch','dispatch','after','first-error','saved-registration-before','task-order','task-context'].map(get));
 if(req.savePolicy!==SAVE_POLICY||a.expectedDiskHash!==req.diskHash||a.expectedResidentVersion!==version||
    req.initialDisk?.fileIdentity!==req.fileIdentity||req.initialDisk.diskHash!==req.diskHash||pathKey(req.initialDisk.realPath)!==pathKey(req.projectPath)||
    !eq(registration.image,req.initialDisk)||registration.projectId!==a.projectId||registration.sessionId!==row.project?.sessionId||!eq(registration.leases,req.leases)||
    !eq(checkpoint,{request:req,state,diskHash:req.diskHash,residentVersion:version})||!eq(pre,before)||after?.diskHash!==req.diskHash||
    !eq(dispatch,{operationId:req.operationId,requestId:req.requestId,action:'append-task-call'})||
    data.saved!==false||data.saveCalls!==0||data.saveOutcome!=='not-attempted'||data.closed!==false||data.reopened!==false||
    data.recoverableRejection!==false||!eq(data.secondaryErrors,[])||!eq(error,data.firstError)||error.dispatched!==true||error.phase!=='append-task-call')
  fail('unsaved append checkpoint, dispatch or failure evidence differs');
 verifyTaskBindingState(state,after.state,a,order,context,'task_call_append');
}

export async function residentPendingScope(store:Store,op:Operation,s:Session,projects:Session[],read:(p:string)=>Promise<any>,probe:ProcessProbe,context:{ancestors?:string[];proofOnly?:boolean;readOperations?:ReadPendingOperations}={}):Promise<{basis:string;recheck:()=>Promise<void>;earlyProof?:EarlyOpenProof;continuedBy?:ContinuedOpen}>{
 const ancestors=context.ancestors??[];
 const readOperations=context.readOperations??(()=>store.operations());
 if(ancestors.length>=16||ancestors.includes(op.operationId))fail('predecessor chain cycle or depth exceeds bound');
 const launch=op.bridge?.launchId;
 if(op.resident!==true||!uuid(launch)||s.sessionMode!=='resident'||s.storageMode!=='direct'||s.editMode!=='direct'||
  !s.directPath||![s.sourcePath,s.directPath].every(p=>pathKey(p)===pathKey(s.workingPath)))fail('resident/project binding incomplete');
 const root=store.file('resident/'+launch);
 if(pathKey(await fs.realpath(root))!==pathKey(root))fail('launch directory alias');
 const [intent,start,exit,ready,entry,modules,stopped]=await Promise.all(['intent.json','process-start.json','process-exit.json','ready.json','entry.json','modules-loaded.json','receiver-stopped.json'].map(n=>read(path.join(root,n))));
 const identity=start?.processIdentity,native={pid:identity?.pid,startId:identity?.startId};
 if(!validProcessIdentity(identity,op.bridge?.pid??-1)||identity.platform!==process.platform||identity.host!==os.hostname().toLowerCase()||
  start.launchId!==launch||intent?.launchId!==launch||pathKey(intent?.directory??'')!==pathKey(root)||pathKey(intent?.projectPath??'')!==pathKey(s.workingPath)||
  !hash(intent?.scriptHash)||!hash(intent?.coreHash)||start.scriptHash!==intent.scriptHash||start.coreHash!==intent.coreHash||
  !path.isAbsolute(start.entry??'')||!path.isAbsolute(intent.corePath??'')||entry?.pid!==identity.pid||entry.scriptSha256!==intent.scriptHash||
  modules?.launchId!==launch||modules.coreHash!==intent.coreHash||!eq(modules.processIdentity,native)||
  ready?.launchId!==launch||!eq(ready.processIdentity,native)||ready.state?.startup!==false)fail('launch/start/module identity incomplete');
 if(!exit||exit.launchId!==launch||exit.pid!==identity.pid||!eq(exit.processIdentity,identity)||exit.code!==0||exit.signal!==null||
  !Number.isSafeInteger(exit.lastSequence)||exit.lastSequence<1||!Number.isFinite(Date.parse(exit.at))||
  !stopped||stopped.completed!==exit.lastSequence||stopped.ideExitRequested!==false||stopped.projectClosed!==false||stopped.firstError!==null)fail('normal exit or receiver coverage incomplete');
 const gone=async(pid:number,who:any)=>{
  if(!validProcessIdentity(who,pid)||who.platform!==process.platform||who.host!==os.hostname().toLowerCase())fail('process creation identity missing');
  const now=await probe(pid);
  if(now.state==='exited')return;
  if(now.state==='running'&&validProcessIdentity(now.identity,pid)&&now.identity.platform===who.platform&&now.identity.host===who.host&&!sameProcess(now.identity,who))return;
  fail('original process still active or unconfirmed');
 };
 await gone(identity.pid,identity);await gone(op.ownerPid!,op.ownerIdentity);
 const current=await fileIdentity(s.workingPath);
 if(current.missing||!current.realPath||!current.fileId||pathKey(current.realPath)!==pathKey(s.workingPath))fail('original saved file identity/version unavailable');
 const changed=current.fileId!==intent.originalFileId||current.sha256!==s.diskHash;
 if(changed&&!earlyOpenCandidate(op))fail('original saved file identity/version changed');
 const append=op.tool==='task_call_append'&&op.status==='unknown';
 const member=(o:Operation)=>o.bridge?.launchId===launch||append&&o.project?.sessionId===s.sessionId;
 const all=await readOperations(),rows=all.filter(member);
 if(rows.length!==exit.lastSequence||!rows.some(o=>o.operationId===op.operationId))fail('operation coverage differs');
 const queueNames=async()=> (await fs.readdir(root)).filter(n=>/^request-.*\.json$/.test(n)).sort();
 const expected=Array.from({length:rows.length},(_,i)=>`request-${i+1}.json`).sort();
 if(!eq(await queueNames(),expected))fail('queue coverage differs');
 const sequences=new Set<number>(),evidenceNames=new Map<string,string[]>();let earlyProof:EarlyOpenProof|undefined,legacyRecheck:(()=>Promise<void>)|undefined;const predecessorRechecks:(()=>Promise<void>)[]=[];
 let appendBaseline:string|undefined;
 for(const row of rows){
  const ipc=store.file('ipc/'+row.operationId),owned=ownedProject(row,earlyOpenCandidate(row)?[]:projects);
  const entries=await fs.readdir(ipc,{withFileTypes:true});
  evidenceNames.set(ipc,entries.map(e=>e.name).sort());
  if(entries.some(e=>e.isSymbolicLink()||e.isDirectory()))fail('operation evidence aliases or nested requests unsupported');
  if(row.resident!==true||owned.projectId!==s.projectId||owned.sessionId!==s.sessionId||row.ownerPid!==op.ownerPid||!eq(row.ownerIdentity,op.ownerIdentity)||
   row.bridge?.launchId!==launch||row.bridge?.pid!==identity.pid||pathKey(row.bridge?.directory??'')!==pathKey(ipc)||pathKey(await fs.realpath(ipc))!==pathKey(ipc)||
   row.fingerprint!==digest(canonical({tool:row.tool,args:row.args}))||all.filter(o=>o.requestId===row.requestId).length!==1||
   !['succeeded','conflict','unknown'].includes(row.status)||!replySchema.safeParse(row.response).success||row.response?.status!==row.status||row.response?.operationId!==row.operationId||row.response?.requestId!==row.requestId||
   !Number.isFinite(Date.parse(row.finishedAt??''))||Date.parse(row.finishedAt!)>Date.parse(exit.at))fail('operation ownership/status differs');
  const ledger=await read(store.file('operations/'+row.operationId+'.json'));
  if(ledger?.schemaVersion!==1||!eq(ledger.value,row)||ledger.checksum!==digest(canonical(row)))fail('operation ledger differs');
  const [req,result,completion,check,entered,before]=await Promise.all(['request.json','result.json','completed.json','service-verification.json','request-entered.json','before.json'].map(n=>read(path.join(ipc,n))));
  if(before!==undefined&&earlyOpenCandidate(row))ownedProject(row,projects);
  const args={...req?.args};delete args.residentLeases;
  const command=(append?appendCommands:commands)[row.tool];
  const expectedArgs=append&&row.tool==='project_structure'?{...row.args,applicationId:row.project?.applicationId}:
   append&&row.tool==='task_call_append'?{...row.args,expectedResidentVersion:row.project?.residentVersion}:row.args;
  if(!req||req.operationId!==row.operationId||req.requestId!==row.requestId||req.requestFingerprint!==row.fingerprint||req.launchId!==launch||
   req.command!==command||!command||!eq(args,expectedArgs)||!Number.isSafeInteger(req.sequence)||req.sequence<1||req.sequence>rows.length||sequences.has(req.sequence)||
   pathKey(req.directory??'')!==pathKey(ipc)||pathKey(req.projectPath??'')!==pathKey(s.workingPath)||req.fileIdentity!==intent.originalFileId||req.diskHash!==s.diskHash||
   !Array.isArray(req.leases)||req.leases.length!==2||!eq(req.leases,req.args.residentLeases)||req.leases.some((x:any)=>!x||!path.isAbsolute(x.path??'')||!hash(x.sha256))||
   pathKey(req.leases[0].path)!==pathKey(store.file('service.lock'))||pathKey(req.leases[1].path)!==pathKey(store.sourceLock(s.workingPath)))fail('request/file/argument binding differs');
  sequences.add(req.sequence);
  if(!eq(await read(path.join(root,`request-${req.sequence}.json`)),req))fail('queue/request differs');
  const rh=residentHash(req),e=result?.data?.residentEvidence;
  if(!replySchema.safeParse(result).success||result.status!==row.status||result.operationId!==row.operationId||result.requestId!==row.requestId||
   !eq(e,row.response?.data?.residentEvidence)||e?.launchId!==launch||e?.sequence!==req.sequence||e?.requestHash!==rh||!eq(e?.processIdentity,native)||e?.requestCompleted!==true||e?.ideExitRequested!==false||
   !eq(entered,{launchId:launch,requestHash:rh,processIdentity:native})||
   !eq(completion,{launchId:launch,sequence:req.sequence,processIdentity:native,requestHash:rh,resultHash:residentHash(result)})||
   check?.passed!==true||check.launchId!==launch||check.sequence!==req.sequence||check.requestHash!==rh||check.resultHash!==residentHash(result)||!eq(check.processIdentity,identity)||check.processState!=='running'||check.exitRequiredForRequest!==false||check.diskHash!==s.diskHash)fail('request completion/service binding differs');
  const state=before?.state,opened=state?.openedProjects,primary=opened?.[String(state?.projectHandle)];
  if(append){
   const last=req.sequence===exit.lastSequence,first=req.sequence===1;
   if((req.command==='inspect')!==first||(req.command==='task_call_append')!==last||(row.operationId===op.operationId)!==last||
      row.status!==(last?'unknown':'succeeded')||!closedApplicationBinding(row,req,result,s)||
      first&&!eq(intent.firstRequest,{operationId:row.operationId,requestId:row.requestId,requestFingerprint:row.fingerprint,ownerIdentity:row.ownerIdentity,leases:req.leases}))
    fail('append sequence, application or first-request binding differs');
   const baseline=residentHash(before);
   if(appendBaseline!==undefined&&baseline!==appendBaseline)fail('append read/write baselines differ');
   appendBaseline=baseline;
   await checkAppendFootprint(row,req,result,before,intent,identity,ipc,evidenceNames.get(ipc)!,read);
  }
  if(before===undefined&&earlyOpenCandidate(row)&&rows.length===1){
   if(await read(path.join(root,'stop.json'))||await read(path.join(root,'first-error.json')))fail('early launch has conflicting failure/stop evidence');
   const legacy=legacyEarlyCandidate(intent);
   const linked=entries.some(e=>e.name==='resident-new-open-precheck.json');let predecessorIds:string[]|undefined;
   if(linked||row.residentFreshOpen){
    const pre=await read(path.join(ipc,'resident-new-open-precheck.json')),prior=all.find(o=>o.operationId===row.residentFreshOpen?.priorOperationId);
    if(!linked||!prior?.project||!earlyOpenCandidate(prior)||prior.operationId===row.operationId||!eq(pre,{operationId:row.operationId,requestId:row.requestId,proof:pre?.proof})||row.residentFreshOpen?.proofHash!==residentHash(pre.proof)||pre.proof?.operationId!==prior.operationId)fail('predecessor precheck/operation binding incomplete');
    const priorScope=await residentPendingScope(store,prior!,prior!.project!,[],read,probe,{ancestors:[...ancestors,row.operationId],proofOnly:true,readOperations});
    if(!priorScope.earlyProof||!eq(pre.proof,priorScope.earlyProof)||priorScope.earlyProof!.diskHash!==req.diskHash||priorScope.earlyProof!.fileId!==req.fileIdentity||pathKey(priorScope.earlyProof!.projectPath)!==pathKey(req.projectPath)||priorScope.earlyProof!.launchId===launch||!Number.isFinite(Date.parse(row.startedAt))||Date.parse(row.startedAt)<Date.parse(priorScope.earlyProof!.nativeExitAt))fail('predecessor proof/version/time differs');
    await closedServiceShutdown(store,prior!.ownerIdentity,priorScope.earlyProof!.nativeExitAt,read,row.startedAt);
    if(eq(prior!.ownerIdentity,row.ownerIdentity)||prior!.bridge?.pid===identity.pid&&eq((await read(store.file('resident/'+prior!.bridge!.launchId+'/process-start.json')))?.processIdentity,identity))fail('predecessor reused original process instance');
    predecessorRechecks.push(priorScope.recheck);predecessorIds=[...(priorScope.earlyProof!.predecessorOperationIds??[]),prior!.operationId];
   }
   const allowed=['completed.json','first-error.json',...(legacy?[]:['ownership-0001.json']),'request-entered.json','request.json','result.json','service-verification.json',...(linked?['resident-new-open-precheck.json']:[])].sort();
   if(!eq(entries.map(e=>e.name).sort(),allowed))fail('early read evidence coverage incomplete or unexpected');
   if(!eq(await read(path.join(ipc,'first-error.json')),result.data?.firstError))fail('early read first error differs');
   const inferred=legacy?await legacyEarlyOwnership(store,req,result,intent,start,read):undefined;
   legacyRecheck=inferred?.recheck;
   const ownershipHash=inferred?.ownershipHash??earlyOwnership(req,result,await read(path.join(ipc,'ownership-0001.json')),intent,native);
   const serviceShutdownHash=await closedServiceShutdown(store,row.ownerIdentity,exit.at,read);
   earlyProof={operationId:row.operationId,requestId:row.requestId,launchId:launch!,projectId:s.projectId,sessionId:s.sessionId,projectPath:s.workingPath,fileId:intent.originalFileId,diskHash:s.diskHash!,requestHash:rh,resultHash:residentHash(result),ownershipHash,nativeExitHash:residentHash(exit),nativeExitAt:exit.at,serviceShutdownHash,...(predecessorIds?{predecessorOperationIds:predecessorIds}:{}),...(inferred?{ownershipBasis:'legacy-fixed-control-flow' as const,ownershipInference:inferred.evidence}:{})};
  }else if(before?.diskHash!==current.sha256||pathKey(state?.projectPath??'')!==pathKey(s.workingPath)||!Number.isSafeInteger(state?.projectHandle)||state.projectHandle<0||!opened||Array.isArray(opened)||
   !primary||primary.handle!==state.projectHandle||primary.primary!==true||primary.library!==false||pathKey(primary.path??'')!==pathKey(s.workingPath)||
   Object.entries<any>(opened).some(([k,v])=>!v||!Number.isSafeInteger(v.handle)||String(v.handle)!==k||typeof v.path!=='string'||typeof v.primary!=='boolean'||typeof v.library!=='boolean'||(v!==primary&&(v.primary||!v.library))))fail('native project ownership incomplete');
 }
 const recheck=async()=>{
  await gone(identity.pid,identity);await gone(op.ownerPid!,op.ownerIdentity);
  if(!eq(await queueNames(),expected)||!eq(await fileIdentity(s.workingPath),current)||
   !eq((await readOperations(launch,append?s:undefined,append)).filter(member),rows))fail('launch coverage/file/operations changed during assessment');
  for(const [ipc,names] of evidenceNames)if(!eq((await fs.readdir(ipc)).sort(),names))fail('operation evidence coverage changed during assessment');
  if(legacyRecheck)await legacyRecheck();
  for(const check of predecessorRechecks)await check();
  if(earlyProof&&await closedServiceShutdown(store,op.ownerIdentity,exit.at,read)!==earlyProof.serviceShutdownHash)fail('service shutdown changed during assessment');
 };
 await recheck();
 const continuedBy=earlyProof&&!context.proofOnly?await continuedEarlyOpen(store,earlyProof,projects,read,async prior=>{
  if(!prior.project)fail('successor project binding missing');
  const result=await residentPendingScope(store,prior,prior.project!,[],read,probe,{proofOnly:true,readOperations});
  predecessorRechecks.push(result.recheck);return result.earlyProof;
 },probe,[],readOperations):undefined;
 // A verified later open already owns its own current-version guards. Do not
 // turn an ended historical read into a global freeze after a new-session edit.
 // Without that complete handoff, the original file must still be unchanged.
 if(changed&&!continuedBy&&!context.proofOnly)fail('original saved file identity/version changed without verified successor');
 return {basis:append?'resident-ended-unsaved-task-append-v1; current unchanged file identity; outcome remains unknown':earlyProof?.ownershipBasis==='legacy-fixed-control-flow'?'resident-closed-legacy-first-read-v1; legacy-fixed-control-flow inference, no raw native values; explicit fresh open only; old outcome remains unknown':earlyProof?'resident-closed-first-read-v1; explicit fresh open only; old outcome remains unknown':'resident-ended-launch-binding-v1; current unchanged file identity; outcome remains unknown',recheck,earlyProof,continuedBy};
}
