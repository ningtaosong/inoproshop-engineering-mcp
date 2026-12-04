// Explicit maintenance evidence for the fc618194 entry-loader failure, before ready or sequence 1.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { canonical,digest,pathKey,type Operation,type Store } from './storage.js';
import { validProcessIdentity } from './lease-process.js';
import { fileIdentity,processState } from './isolation.js';

export interface BootstrapSource {path:string;sha256:string}
const coreHash='a14cf697f80944d0d8f815868d86f119125022167db2fa447bf0f5f3fb65abef';
const hostHash='dcbdd5d94d35a22d7ef6f1878ab6e3c0809577d5a4c6c332a6e192bf84f55684';
const nativeFiles=['entry.json','first-error.json','intent.json','process-exit.json','process-start.json','stderr.log','stdout.log','stop.json'];
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
function requireProof(ok:unknown,reason:string):asserts ok {if(!ok)throw Error('Bootstrap isolation: '+reason);}

export async function bootstrapIsolationProof(store:Store,op:Operation,ops:Operation[],source:BootstrapSource) {
 const files:Awaited<ReturnType<typeof fileIdentity>>[]=[];
 const bytes=async(p:string,expected:string)=>{
  requireProof(path.isAbsolute(p)&&/^[a-f0-9]{64}$/.test(expected),'absolute source path and SHA-256 required');
  const identity=await fileIdentity(p);
  requireProof(identity.sha256===expected&&identity.realPath&&pathKey(identity.realPath)===pathKey(p),'source identity or digest differs: '+p);
  files.push(identity);
  const raw=await fs.readFile(p);
  requireProof(digest(raw)===expected,'source changed while reading: '+p);
  return raw;
 };
 const receipt=JSON.parse((await bytes(source.path,source.sha256)).toString('utf8'));
 const project=op.project!,launchId=receipt.launchId;
 requireProof(receipt.basis==='supplemental-maintenance-association/fixed-entry-loader-v1'&&
  receipt.operationId===op.operationId&&receipt.projectId===project.projectId&&pathKey(receipt.dataDir)===pathKey(store.root)&&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(launchId),'maintenance credential target differs');
 const dir=store.file('resident/'+launchId),target=await fileIdentity(project.workingPath);
 requireProof(op.status==='unknown'&&op.tool==='project_open'&&op.resident===true&&op.args.sessionMode==='resident'&&
  project.sessionMode==='resident'&&op.response?.error?.code==='RESIDENT_NATIVE_ERROR'&&op.response.status==='unknown'&&
  op.response.operationId===op.operationId&&op.response.requestId===op.requestId&&
  equal(op.bridge,{directory:store.file('ipc/'+op.operationId)})&&!!target.fileId&&
  receipt.fileId===target.fileId&&target.sha256===project.diskHash&&equal(op.dispatchFiles,[target]),'original operation, file or bridge binding differs');
 requireProof(!await fs.lstat(op.bridge!.directory).then(()=>true,(e:any)=>{if(e.code==='ENOENT')return false;throw e;}),'operation IPC exists');
 await bytes(store.file('operations/'+op.operationId+'.json'),receipt.operationHash);
 const sourceLock=store.sourceLock(target.path);
 // TEMP can use Windows' short user-directory name. Resolve the known lock
 // directory; keep the exact basename derived from this project's path.
 const canonicalLock=path.join(await fs.realpath(path.dirname(sourceLock)),path.basename(sourceLock));
 const leases=await Promise.all([store.file('service.lock'),canonicalLock].map(async(p,i)=>
  JSON.parse((await bytes(p,receipt.leaseHashes[i])).toString('utf8'))));
 requireProof(leases[0].leaseId!==leases[1].leaseId&&leases.every(l=>l.leaseVersion===2&&l.pid===op.ownerPid&&
  equal(l.processIdentity,op.ownerIdentity)&&pathKey(l.dataDir)===pathKey(store.root)),'original leases differ');

 requireProof(equal((await fs.readdir(dir)).sort(),nativeFiles)&&equal(Object.keys(receipt.native).sort(),nativeFiles),'unexpected launch file set');
 const native:Record<string,any>={};
 for(const n of nativeFiles){
  const raw=await bytes(path.join(dir,n),receipt.native[n]);
  if(n.endsWith('.json'))native[n]=JSON.parse(raw.toString('utf8'));
  else if(n==='stdout.log')requireProof(/^\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d\d:\d\d AddedToUI\r?\n$/.test(raw.toString('utf8')),'unexpected IDE stdout');
  else requireProof(raw.length===0,'unexpected IDE stderr');
 }
 const intent=native['intent.json'],start=native['process-start.json'],entry=native['entry.json'],error=native['first-error.json'],
  stop=native['stop.json'],exit=native['process-exit.json'];
 requireProof(intent.launchId===launchId&&pathKey(intent.directory)===pathKey(dir)&&pathKey(intent.projectPath)===target.key&&
  intent.originalFileId===target.fileId&&!Object.hasOwn(intent,'firstRequest')&&intent.coreHash===coreHash&&intent.scriptHash===hostHash&&
  start.launchId===launchId&&start.scriptHash===hostHash&&start.coreHash===coreHash&&path.basename(start.entry)==='resident_host.py'&&
  pathKey(intent.corePath)===pathKey(path.join(path.dirname(start.entry),'resident_core.py')),'fixed launch identity differs');
 await bytes(intent.corePath,coreHash);await bytes(start.entry,hostHash);
 requireProof(validProcessIdentity(start.processIdentity,entry.pid)&&start.processIdentity.host===op.ownerIdentity?.host&&
  start.processIdentity.platform===op.ownerIdentity?.platform&&entry.scriptSha256===hostHash&&exit.launchId===launchId&&
  equal(exit.processIdentity,start.processIdentity)&&exit.pid===entry.pid&&exit.lastSequence===0&&exit.code===0&&exit.signal===null&&
  Number.isFinite(Date.parse(exit.at)),'original sequence-zero exit differs');
 requireProof(error.stage==='entry'&&error.ideExitRequested===false&&error.error?.type==='ValueError'&&
  error.error.message.includes('MutableTuple')&&error.error.message.includes('Item004')&&
  error.error.traceback.includes('in load_fixed')&&error.error.traceback.includes("eval(compile(raw.decode('utf-8','strict')")&&
  equal(JSON.parse(op.response.summary),error)&&op.response.error.message===op.response.summary&&
  stop.sequence===0&&stop.save===false&&stop.close===false&&stop.error.code==='RESIDENT_NATIVE_ERROR'&&
  equal(JSON.parse(stop.error.message),error),'entry error or stop evidence differs');

 const otherPath=(p:unknown)=>typeof p==='string'&&path.isAbsolute(p)&&
  [target.key,pathKey(target.realPath!)].includes(pathKey(p));
 requireProof(!ops.some(o=>o.operationId!==op.operationId&&(o.requestId===op.requestId||
  o.dispatchFiles?.some(f=>f.fileId===target.fileId||otherPath(f.path)||otherPath(f.realPath))||
  [o.args.projectPath,o.args.sourcePath,o.project?.workingPath,o.project?.sourcePath,o.creation?.projectPath].some(otherPath))),
  'more than one operation claims the request or file');
 for(const name of await fs.readdir(store.file('resident'),{withFileTypes:true})){
  requireProof(name.isDirectory(),'unexpected resident launch directory entry');
  if(name.name===launchId)continue;
  const p=store.file('resident/'+name.name+'/intent.json');
  const id=await fileIdentity(p);
  requireProof(id.sha256,'missing competing launch intent');
  const other=JSON.parse((await bytes(p,id.sha256)).toString('utf8'));
  requireProof(other.launchId===name.name&&typeof other.originalFileId==='string'&&path.isAbsolute(other.projectPath)&&
   other.originalFileId!==target.fileId&&!otherPath(other.projectPath),'ambiguous launch intent');
 }

 const capture=async(role:string)=>{
  const ref=receipt.captures[role];
  return (await bytes(ref.path,ref.sha256)).toString('utf8');
 };
 const serviceStart=JSON.parse(await capture('serviceStart')),held=JSON.parse(await capture('held'));
 const ids=held.identities,roles=['ide','service','driver'];
 requireProof(Array.isArray(ids)&&equal(ids.map(i=>i.role).sort(),[...roles].sort()),'held process identities incomplete');
 const [ide,service,driver]=roles.map(r=>ids.find(i=>i.role===r));
 requireProof(new Set(ids.map(i=>i.pid)).size===3&&Date.parse(held.at)<=Date.parse(exit.at)&&ide.parent===service.pid&&service.parent===driver.pid&&
  ide.pid===entry.pid&&ide.startId===start.processIdentity.startId&&service.pid===op.ownerPid&&service.startId===op.ownerIdentity!.startId&&
  equal(serviceStart.identity,{pid:service.pid,startId:service.startId})&&equal(serviceStart.driverIdentity,{pid:driver.pid,startId:driver.startId})&&
  pathKey(serviceStart.dataDir)===pathKey(store.root)&&pathKey(serviceStart.entry)===pathKey(path.join(path.dirname(start.entry),'../dist/server.js')),'OS parent or service origin differs');
 for(const r of ids){
  const ended=JSON.parse(await capture(r.role+'Exit'));
  requireProof(ended.pid===r.pid&&ended.startId===r.startId&&ended.exitCode===(r.role==='driver'?-1:0)&&
   Number.isFinite(Date.parse(ended.at))&&Date.parse(ended.at)>=Date.parse(held.at)&&processState(r.pid)==='exited','process exit unconfirmed: '+r.role);
 }
 const wire=(await capture('wire')).trim().split(/\r?\n/).map(line=>JSON.parse(line));
 const ordered=[['initialize',1],['reply',1],['notifications/initialized',undefined],['tools/list',2],['reply',2],
  ['tools/call',3],['reply',3],['tools/call',4],['reply',4],['tools/call',5],['reply',5],['tools/call',6],['reply',6]] as const;
 requireProof(wire.length===ordered.length&&ordered.every(([method,id],i)=>{
  const {event,packet}=wire[i];
  return packet.jsonrpc==='2.0'&&packet.id===id&&(method==='reply'?event==='response'&&packet.result&&!packet.error:
   event==='request'&&packet.method===method);
 }),'formal transcript ordering or request identity differs');
 requireProof(equal(wire[1].packet.result.serverInfo,{name:'inoproshop-engineering',version:'0.58.0'})&&
  wire[0].packet.params.protocolVersion===wire[1].packet.result.protocolVersion&&wire[4].packet.result.tools?.length===38&&
  equal(wire[5].packet.params,{name:'environment_inspect',arguments:{}})&&wire[6].packet.result.structuredContent.status==='succeeded'&&
  equal(wire[7].packet.params,{name:'project_open',arguments:op.args}),'formal product, tool header or open request differs');
 for(const i of [9,11]){
  requireProof(equal(wire[i].packet.params,{name:'operation_status',arguments:{operationId:op.operationId}}),'unexpected status selector');
 }
 for(const i of [8,10]){
  const result=wire[i].packet.result.structuredContent;
  requireProof(result.status==='running'&&result.operationId===op.operationId&&result.requestId===op.requestId,'formal progress identity differs');
 }
 requireProof(equal(wire[12].packet.result.structuredContent,op.response),'formal terminal error differs');
 return {source,files,launchId,basis:receipt.basis,expectedScopes:receipt.otherScopes};
}
