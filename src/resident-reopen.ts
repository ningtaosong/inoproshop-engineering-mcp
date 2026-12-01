import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {DomainError} from './contracts.js';
import {type Store,type Session,type Operation,readJson,canonical,digest,pathKey} from './storage.js';
import {probeProcess,sameProcess,validProcessIdentity,type ProcessProbe} from './lease-process.js';
import {residentHash,residentDependencies,verifyResidentCompletion,verifyResidentResult} from './resident.js';
import {SAVE_POLICY} from './resident-save.js';
import {residentDisk} from './resident-saved.js';
export type ReadPendingOperations=(launchId?:string,priorSession?:Session)=>Promise<Operation[]>;
type HistoricalImage={fileIdentity:string;diskHash:string;priorLaunchId?:string};
const equal=(a:unknown,b:unknown)=>residentHash(a)===residentHash(b);
const uuid=(s:any)=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s);

// Only this proof's operation directory is an unordered identity set. Request
// sequences and the save-version chain remain strictly ordered. Preserve the
// original receipt; old directory enumeration order is not a file change.
export function sameClosedResidentProof(a:any,b:any){
 const view=(value:any)=>{
  const ids=value?.operationIds;
  if(!Array.isArray(ids)||!ids.length||ids.some(id=>!uuid(id)||id==='00000000-0000-0000-0000-000000000000')||new Set(ids).size!==ids.length)return;
  return {...value,operationIds:[...ids].sort()};
 };
 const left=view(a),right=view(b);return !!left&&!!right&&equal(left,right);
}

// project_open permits omitting Application only for the original unambiguous
// selection. Keep that request immutable; its published result and registry
// must agree. All completion/service-verification checks still run below.
export function closedApplicationBinding(op:any,request:any,result:any,s:any){
 if(request?.args?.applicationId===s.applicationId)return true;
 if(!request?.args||Object.hasOwn(request.args,'applicationId')||op.tool!=='project_open'||request.command!=='inspect'||request.sequence!==1||!uuid(s.applicationId))return false;
 const apps=result?.data?.applications;
 return Array.isArray(apps)&&apps.length===1&&apps[0]?.applicationId===s.applicationId&&
  Array.isArray(apps[0].path)&&apps[0].path.length>0&&apps[0].path.every((x:any)=>typeof x==='string'&&x.length>0)&&
  result.data.applicationId===s.applicationId&&op.project&&
  (!Object.hasOwn(op.project,'applicationId')||op.project.applicationId===s.applicationId)&&
  op.response?.data?.session?.applicationId===s.applicationId&&
  op.response.data.session.projectId===s.projectId&&op.response.data.session.sessionId===s.sessionId&&
  equal(apps,op.response.data.session.applications)&&equal(apps,s.applications);
}

// Read-only proof for an EXPLICIT fresh open of unchanged saved bytes. This
// neither reconnects to memory nor resets a previous operation/session record.
export async function verifyClosedResident(store:Store,s:Session,newOperationId:string,probe:ProcessProbe=probeProcess){
 return closedResidentProof(store,s,newOperationId,probe,readJson);
}
// Internal evidence-only validation at a later bound open's recorded file
// version. No admission path can replace a current-file read with this API.
export async function verifyHistoricalClosedResident(store:Store,s:Session,newOperationId:string,image:HistoricalImage,probe:ProcessProbe,read:(p:string)=>Promise<any>,recordedReadOnly=false,readOperations:ReadPendingOperations=()=>store.operations()){
 return closedResidentProof(store,s,newOperationId,probe,read,image,recordedReadOnly,readOperations);
}
// A lost exit receipt supplies neither an exit code nor a last sequence. For
// this path the immutable native queue is the independent dispatch inventory.
async function checkReadOnlyFiles(dir:string,names:string[]){
 const entries=await fs.readdir(dir,{withFileTypes:true});
 if(entries.some(e=>!e.isFile()||!names.includes(e.name))||pathKey(await fs.realpath(dir))!==pathKey(dir))
  throw Error('Unexpected, unfinished or aliased resident evidence in '+dir);
}
async function checkFinishedRead(op:Operation,request:any,result:any,check:any,ipc:string,root:string,intent:any,anchor:Operation,read:(p:string)=>Promise<any>){
 const command=({project_open:'inspect',object_list:'list',object_read:'read'} as Record<string,string>)[op.tool];
 const {residentLeases,...args}=request.args;
 if(!command||command!==request.command||(command==='inspect')!==(request.sequence===1)||op.bridge?.pid!==anchor.bridge?.pid||op.ownerPid!==anchor.ownerPid||!equal(op.ownerIdentity,anchor.ownerIdentity)||
    op.response?.status!==op.status||op.response?.operationId!==op.operationId||op.response?.requestId!==op.requestId||
    op.fingerprint!==digest(canonical({tool:op.tool,args:op.args}))||!equal(args,op.args)||!equal(request.leases,residentLeases)||pathKey(request.directory)!==pathKey(ipc)||
    !equal(await read(path.join(root,`request-${request.sequence}.json`)),request)||check.diskHash!==request.diskHash||check.processState!=='running'||check.exitRequiredForRequest!==false)
  throw Error('Prior dispatch is not a bound read-only request');
 const files=['request.json','request-entered.json','before.json','ownership-0001.json','result.json','completed.json','service-verification.json'];
 if(command==='inspect')files.push('resident-reopen-precheck.json','resident-new-open-precheck.json');
 if(op.status==='conflict')files.push('first-error.json');
 await checkReadOnlyFiles(ipc,files);
 const [entered,before,owner]=await Promise.all(['request-entered.json','before.json','ownership-0001.json'].map(name=>read(path.join(ipc,name))));
 const data=result.data,e=data.residentEvidence,projects=before?.state?.openedProjects,raw=owner?.raw;
 if(!equal(entered,{launchId:request.launchId,requestHash:e.requestHash,processIdentity:e.processIdentity})||
    before?.diskHash!==request.diskHash||pathKey(before.state.projectPath)!==pathKey(request.projectPath)||
    owner?.scheme!=='resident-public-ownership-v1'||owner.ordinal!==1||owner.operationId!==op.operationId||owner.requestId!==op.requestId||owner.sequence!==request.sequence||
    owner.launchId!==request.launchId||owner.requestHash!==e.requestHash||!equal(owner.processIdentity,e.processIdentity)||pathKey(owner.projectPath)!==pathKey(request.projectPath)||
    owner.projectHandle!==before.state.projectHandle||owner.scriptHash!==intent.scriptHash||owner.coreHash!==intent.coreHash||
    !projects||!raw||!equal(raw.readErrors,[])||!equal(raw.returned,projects[owner.projectHandle])||!equal(raw.primary,raw.returned)||
    !Array.isArray(raw.all)||raw.all.length!==Object.keys(projects).length||new Set(raw.all.map((p:any)=>p.handle)).size!==raw.all.length||
    raw.all.some((p:any)=>!equal(p,projects[p.handle]))||
    !equal(owner.nativeValidation,{passed:true,error:null})||!equal(owner.attempts,{open:1,read:request.sequence,replace:0,build:0})||
    !equal(e.ownershipRecords,[{name:'ownership-0001.json',sha256:residentHash(owner)}])||
    data.saved!==false||data.saveCalls!==0||data.closed!==false||data.reopened!==false)
  throw Error('Prior read lacks bound native ownership, snapshot or zero-mutation evidence');
 const deps=residentDependencies(before.state);
 if(op.status==='succeeded'){
  if(data.snapshot!==residentHash(deps)||data.diskHash!==before.diskHash||data.memoryModified!==false||data.memoryEditsInSession!==0)throw Error('Prior read changed memory or differs from its snapshot');
 }else if(command==='inspect'||data.firstError?.type!=='Rejection'||data.firstError.phase!=='snapshot-returned'||data.saveOutcome!=='not-attempted'||
    ('memoryModified' in data&&data.memoryModified!==false)||('compileCalls' in data&&data.compileCalls!==0)||!equal(await read(path.join(ipc,'first-error.json')),data.firstError))
  throw Error('Prior read conflict lacks the original post-snapshot rejection');
}
async function closedResidentProof(store:Store,s:Session,newOperationId:string,probe:ProcessProbe,read:(p:string)=>Promise<any>,historicalImage?:HistoricalImage,recordedReadOnly=false,readOperations:ReadPendingOperations=()=>store.operations()){
 const refuse=(message:string)=>new DomainError('conflict','RESIDENT_RECONNECT_UNSUPPORTED',message);
 try{
  if(s.sessionMode!=='resident'||s.storageMode!=='direct'||!s.lastStateOperationId||!s.diskHash)throw refuse('Missing prior resident registration');
  const expectedLaunch=historicalImage?.priorLaunchId;
  const operations=uuid(expectedLaunch)?await readOperations(expectedLaunch,s):await readOperations();
  const anchor=operations.find(o=>o.operationId===s.lastStateOperationId);
  if(!anchor?.resident||anchor.status!=='succeeded'||anchor.project?.projectId!==s.projectId||anchor.project?.sessionId!==s.sessionId||!uuid(anchor.bridge?.launchId)||
     (expectedLaunch!==undefined&&anchor.bridge?.launchId!==expectedLaunch))throw refuse('Prior session anchor differs');
  const launchId=anchor.bridge!.launchId!,directory=store.file('resident/'+launchId);
  const [intent,start,exit,stop,failed]=await Promise.all(['intent.json','process-start.json','process-exit.json','stop.json','first-error.json'].map(n=>read(path.join(directory,n))));
  const identity=start?.processIdentity,missingExit=exit===undefined;
  if(!validProcessIdentity(identity,anchor.bridge?.pid??-1)||identity.platform!==process.platform||identity.host!==os.hostname().toLowerCase()||start.launchId!==launchId||intent?.launchId!==launchId||pathKey(intent?.projectPath??'')!==pathKey(s.workingPath)||
   (missingExit?historicalImage&&!recordedReadOnly:!exit||exit.launchId!==launchId||exit.pid!==identity.pid||!equal(exit.processIdentity,identity)||exit.code!==0||exit.signal!==null||!Number.isSafeInteger(exit.lastSequence)||exit.lastSequence<1||!Number.isFinite(Date.parse(exit.at)))||stop||failed)throw refuse('Prior normal exit/identity evidence incomplete');
  if(!validProcessIdentity(anchor.ownerIdentity,anchor.ownerPid??-1))throw refuse('Prior service creation identity missing');
  for(const owner of [identity,anchor.ownerIdentity]){
   const observed=await probe(owner.pid);
   if(owner.host!==identity.host||owner.platform!==identity.platform||observed.state==='unconfirmed'||observed.state==='running'&&(!validProcessIdentity(observed.identity,owner.pid)||observed.identity.host!==owner.host||observed.identity.platform!==owner.platform||sameProcess(observed.identity,owner)))throw refuse('Prior IDE/service remains alive or cannot be ruled out');
  }
  const image=historicalImage??await residentDisk(s.workingPath),{fileIdentity,diskHash}=image;
  if(diskHash!==s.diskHash)throw refuse('Saved file version changed');
  const related=operations.filter(o=>o.operationId!==newOperationId&&o.resident&&o.project?.projectId===s.projectId&&o.project?.sessionId===s.sessionId);
  if(!related.length||related.some(o=>o.bridge?.launchId!==launchId||!['succeeded','conflict'].includes(o.status)))throw refuse('Current prior session has unresolved or different launch evidence');
  if(missingExit){
   if(operations.filter(o=>o.bridge?.launchId===launchId).length!==related.length||new Set(related.map(o=>o.requestId)).size!==related.length||pathKey(intent.directory)!==pathKey(directory)||
      ![intent.scriptHash,intent.coreHash].every(h=>typeof h==='string'&&/^[0-9a-f]{64}$/.test(h))||start.scriptHash!==intent.scriptHash||start.coreHash!==intent.coreHash)throw refuse('Prior launch/file coverage differs');
   await checkReadOnlyFiles(directory,['entry.json','modules-loaded.json','intent.json','process-start.json','ready.json','stdout.log','stderr.log',...related.map((_,i)=>`request-${i+1}.json`)]);
  }
  const sequences:number[]=[],chain:any[]=[];
  const ordered=await Promise.all(related.map(async op=>({op,request:await read(store.file('ipc/'+op.operationId+'/request.json'))})));
  ordered.sort((a,b)=>(a.request?.sequence??-1)-(b.request?.sequence??-1));
  let currentFile=intent.originalFileId,currentHash=ordered[0]?.request?.diskHash;
  if(typeof currentFile!=='string'||typeof currentHash!=='string'||!/^[a-f0-9]{64}$/.test(currentHash))throw refuse('Initial saved version missing');
  for(const {op} of ordered){
   const ipc=store.file('ipc/'+op.operationId);
   if(pathKey(op.bridge?.directory??'')!==pathKey(ipc)||pathKey(await fs.realpath(ipc))!==pathKey(ipc))throw refuse('IPC path differs');
   if(historicalImage){for(const entry of await fs.readdir(ipc,{withFileTypes:true})){if(entry.isSymbolicLink()||entry.isDirectory())throw refuse('Historical IPC alias/nesting');if(entry.name.endsWith('.json'))await read(path.join(ipc,entry.name));}}
   const [request,result,check]=await Promise.all(['request.json','result.json','service-verification.json'].map(n=>read(path.join(ipc,n))));
   if(!request||request.operationId!==op.operationId||request.requestId!==op.requestId||request.requestFingerprint!==op.fingerprint||request.launchId!==launchId||request.fileIdentity!==currentFile||request.diskHash!==currentHash||pathKey(request.projectPath)!==pathKey(s.workingPath)||
    !closedApplicationBinding(op,request,result,s)||!result||result.status!==op.status||!equal(result.data?.residentEvidence,op.response?.data?.residentEvidence)||
    check?.passed!==true||check.launchId!==launchId||check.sequence!==request.sequence||!equal(check.processIdentity,identity)||check.requestHash!==residentHash(request)||check.resultHash!==residentHash(result))throw refuse('Prior request/result/verification binding differs');
   // The immutable original service-verification above binds these exact bytes.
   // Do not reclassify an old successful list using a newer supported-object rule.
   await verifyResidentCompletion(request,result,ipc,identity);
   if(op.status==='conflict'&&(result.data?.recoverableRejection!==true||result.data?.firstError?.dispatched!==false||result.data?.secondaryErrors?.length!==0))throw refuse('Prior conflict is not proven zero-dispatch');
   if(!Number.isFinite(Date.parse(op.finishedAt??''))||!missingExit&&Date.parse(op.finishedAt!)>Date.parse(exit.at))throw refuse('Exit precedes completion or completion time missing');
   if(missingExit)await checkFinishedRead(op,request,result,check,ipc,directory,intent,anchor,read);
   if(result.status==='succeeded'&&result.data?.saved===true){
    if(request.savePolicy!==SAVE_POLICY)throw refuse('Unrecognized save producer');
    await verifyResidentResult(request,result,ipc,identity);
    const [accepted,committed]=await Promise.all(['saved-channel-accepted','saved-registration-committed'].map(n=>read(path.join(ipc,n+'.json'))));
    if(accepted?.scheme!==SAVE_POLICY||accepted.requestHash!==residentHash(request)||accepted.receiptHash!==residentHash(result.data.saveReceipt)||!equal(accepted.beforeDisk,request.initialDisk)||accepted.afterDisk?.diskHash!==result.data.diskHash||typeof accepted.afterDisk?.fileIdentity!=='string'||
     !equal(committed,{operationId:op.operationId,requestId:op.requestId,projectId:s.projectId,sessionId:s.sessionId,sourceHash:s.sourceHash,diskHash:result.data.diskHash,residentVersion:result.data.residentVersion,receiptHash:residentHash(result.data.saveReceipt),buildApplicable:false})||check.diskHash!==result.data.diskHash)throw refuse('Own-save version transition receipt incomplete');
    chain.push({operationId:op.operationId,requestHash:residentHash(request),acceptedHash:residentHash(accepted),beforeDisk:accepted.beforeDisk,afterDisk:accepted.afterDisk});
    currentFile=accepted.afterDisk.fileIdentity;currentHash=accepted.afterDisk.diskHash;
   }
   sequences.push(request.sequence);
  }
  sequences.sort((a,b)=>a-b);
  if((!missingExit&&sequences.length!==exit.lastSequence)||sequences.some((n,i)=>n!==i+1))throw refuse('Prior session request coverage incomplete or duplicated');
  if(currentFile!==fileIdentity||currentHash!==diskHash)throw refuse('Saved version chain does not reach current file');
  const identifiers={saveVersionChain:chain,priorSessionId:s.sessionId,priorLaunchId:launchId,anchorOperationId:anchor.operationId,operationIds:ordered.map(row=>row.op.operationId),processIdentity:identity,fileIdentity,diskHash};
  if(missingExit)return {...identifiers,basis:'exited-read-only-session',exit:null,lastRequestFinishedAt:ordered.at(-1)!.op.finishedAt,
   semantics:'old IDE and service instances ended; completed read-only requests only; fresh open of unchanged saved file; prior exit outcome unknown'};
  return {...identifiers,exit,
   semantics:'explicit fresh open of verified saved version chain; not memory reconnect or prior result recovery'};
 }catch(error){if(error instanceof DomainError)throw error;throw refuse('Prior resident reopen proof unavailable: '+(error as Error).message);}
}
