import path from 'node:path';
import {promises as fs} from 'node:fs';
import type {ProcessIdentity} from './lease-process.js';
import {boundNativeReply} from './native-output.js';
import {deliveredPlaceholderMatches,residentCatalogPage,residentLibraryPage,verifyClearHandlePaths,verifyClearReferenceChange,verifyLibraryChange,verifyLibrarySources} from './resident-libraries.js';
import {checkOwnership,closedApplicationBinding} from './resident-reopen.js';
import {SAVE_POLICY} from './resident-save.js';
import {residentDependencies,residentHash,residentVersion,verifyResidentResult} from './resident.js';
import {digest,pathKey,type Operation,type Session} from './storage.js';

const addSequence=[['project_open','inspect'],['library_inspect','libraries'],['library_inspect','libraries'],
 ['library_catalog','catalog'],['library_reference_add','add_library']];
const resolveSequence=[...addSequence.slice(0,3),['library_inspect','libraries'],['library_catalog','catalog'],
 ['library_placeholder_resolve','resolve_placeholder']];
const clearSequence=[...resolveSequence.slice(0,4),['library_placeholder_clear','clear_placeholder']];
const equal=(a:unknown,b:unknown)=>residentHash(a)===residentHash(b);

export function libraryScopeRequest(row:Operation,req:any,args:any,reference:Operation|undefined,s:Session,tool:string){
 const sequence=tool==='library_placeholder_clear'?clearSequence:tool==='library_placeholder_resolve'?resolveSequence:addSequence;
 if(!reference||sequence[req.sequence-1]?.[0]!==row.tool||sequence[req.sequence-1][1]!==req.command)return false;
 const capture=reference.response?.data?.libraryCaptureHash;
 let expected=row.args;
 if(req.command==='libraries'&&req.sequence>2)expected={...expected,librarySourceOperationId:reference.operationId,libraryCaptureHash:capture};
 if(req.command==='catalog')expected={...expected,applicationId:s.applicationId};
 if(req.sequence===sequence.length)expected={...expected,maxReferences:reference.args.maxReferences,referenceCaptureHash:capture,expectedResidentVersion:row.project?.residentVersion};
 return equal(args,expected);
}

export type LibraryScopeRow={row:Operation;req:any;result:any;before:any;ipc:string;names:string[]};

// The observed placeholder edits used three public ordinary pages. The third authorized
// the write, while both continuations used the first native capture.
function checkPlaceholderPages(rows:LibraryScopeRow[],args:any){
 const first=rows[1],inventory=first.result.data.libraryInventory;
 let offset:number|null=0;
 for(const [i,{row,req,result}] of rows.slice(1,4).entries()){
  const projected=residentLibraryPage(result,req.args),view=boundNativeReply(projected);
  const data=view.data as any;
  const start=offset;
  if(view.status!=='succeeded'||req.args.fieldRead||start===null||req.args.offset!==start||data.page.offset!==start||
     (i>0&&req.args.expectedVersion!==data.version)||
     !equal(result.data.libraryInventory,inventory)||data.version!==first.row.response!.data?.version||
     data.page.returned!==data.references.length||data.references.length===0||
     !data.references.every((r:any,n:number)=>r.index===start+n)||
     deliveredPlaceholderMatches(projected,args)!==(i===2)||
     (row.operationId===args.referenceOperationId)!==(i===2))throw Error('Placeholder reference pages or visible target differ');
  const end=start+data.references.length;
  if(i===2?data.page.nextOffset!==null||end!==inventory.references.length:data.page.nextOffset!==end)
    throw Error('Placeholder reference pages do not cover the capture');
  offset=data.page.nextOffset;
 }
}

// This original clear has no catalog of its own. Only the separately recorded
// path mapping is used here; it cannot authorize a save or establish a loaded version.
async function historicalClearCatalog(ipc:string,read:(p:string)=>Promise<any>,evidenceNames:Map<string,string[]>){
 const op='390e27df-3ac4-482f-b9b5-1250de577cb0',launch='2ddcaa8f-e0b4-4bb8-bc4f-f86ac217b3dc';
 const data=path.dirname(path.dirname(ipc)),directory=path.join(data,'ipc',op),root=path.join(data,'resident',launch);
 const names=['before','catalog-after','completed','ownership-0001','ownership-0002','request-entered','request','result','service-verification'].map(n=>n+'.json');
 const entries=await fs.readdir(directory,{withFileTypes:true});
 if(pathKey(await fs.realpath(directory))!==pathKey(directory)||pathKey(await fs.realpath(root))!==pathKey(root)||
    entries.some(e=>!e.isFile())||!equal(entries.map(e=>e.name).sort(),names))throw Error('Historical catalog IPC coverage differs');
 evidenceNames.set(directory,names);
 const paths=[path.join(data,'operations',op+'.json'),...['intent','process-start','request-5'].map(n=>path.join(root,n+'.json')),
  ...names.map(n=>path.join(directory,n))];
 // Register each parsed input for the final read check, then bind both that snapshot
 // and the original file bytes to the reviewed ledger, launch and nine IPC files.
 const originals=new Map(await Promise.all(paths.map(async p=>[p,await read(p)] as const)));
 const hashes=await Promise.all(paths.map(async p=>digest(await fs.readFile(p))));
 if(residentHash([...originals.values()])!=='d1acf52eef0bd667cbc41d96567b4d70b090aec5236414c0465c3d0cd26e7d31'||
    residentHash(hashes)!=='0541f61182aae94dcb4dbb87a84a6516d6af94580aee25ffbb064d079a3f6cb2')throw Error('Historical catalog original evidence differs');
 const start=originals.get(path.join(root,'process-start.json')),request=originals.get(path.join(root,'request-5.json')),result=originals.get(path.join(directory,'result.json'));
 await verifyResidentResult(request,result,directory,start.processIdentity);
 return result.data.catalogInventory;
}

// These ended edits have evidence of their in-memory footprint only.
export async function checkUnsavedLibraryEdit(rows:LibraryScopeRow[],op:Operation,s:Session,intent:any,identity:ProcessIdentity,read:(p:string)=>Promise<any>,evidenceNames:Map<string,string[]>){
 const [opening,first,page]=rows,catalog=rows.at(-2)!,last=rows.at(-1)!;
 const clearing=op.tool==='library_placeholder_clear',resolving=op.tool==='library_placeholder_resolve';
 const action=clearing?'clear-placeholder':resolving?'resolve-placeholder':'add-library';
 const fail=(why:string):never=>{throw Error((clearing?'Unsaved placeholder clear: ':resolving?'Unsaved placeholder resolution: ':'Unsaved library add: ')+why);};
 const a=last.req.args,baseline=opening.before,version=residentVersion(residentDependencies(baseline.state),baseline.diskHash);
 const reference=first.row.response!;
 if(clearing&&!equal(last.row.project,s))fail('current clear project registration differs');
 if(!clearing){
  const owner=catalog.row.project!;
  if(owner.sessionMode!=='resident'||owner.storageMode!=='direct'||owner.editMode!=='direct'||owner.applicationId!==s.applicationId||
     owner.residentVersion!==version||owner.diskHash!==s.diskHash||owner.sourceHash!==s.sourceHash||
     ![owner.directPath,owner.sourcePath,owner.workingPath].every(p=>p&&pathKey(p)===pathKey(s.workingPath)))
   fail('global catalog resident project binding differs');
  if(catalog.row.operationId!==a.catalogOperationId||catalog.req.args.detailIdentity!==a.installedIdentity||
     catalog.row.response!.data?.catalogVersion!==a.expectedCatalogVersion)fail('original queries, version or session differ');
 }
 if(last.row.operationId!==op.operationId||!resolving&&!clearing&&first.row.operationId!==a.referenceOperationId||
    first.req.args.expectedVersion!==undefined||first.req.args.fieldRead||first.req.args.offset!==0||page.req.args.fieldRead||
    page.req.args.expectedVersion!==reference.data?.version||page.req.args.offset<=0||
    page.req.args.offset!==(boundNativeReply(reference).data?.page as any)?.nextOffset||
    a.expectedResidentVersion!==version||s.residentVersion!==version||a.projectId!==s.projectId||a.applicationId!==s.applicationId)
  fail('original queries, version or session differ');
 if(resolving||clearing)checkPlaceholderPages(rows,a);
 const attempts=clearing?[[1],[2,3],[4,5],[6,7],[8,8,8,9,9,10,11]]:
  resolving?[[1],[2,3],[4,5],[6,7],[8,9],[10,10,10,10,11,11,11,12,13]]:[[1],[2,3],[4,5],[6,7],[8,8,8,9,9,9,10]];
 for(const [index,{row,req,result,before,ipc,names}] of rows.entries()){
  const write=index===rows.length-1,data=result.data,e=data.residentEvidence;
  if(clearing){
   const p=row.project!;
   if(p.sessionMode!=='resident'||p.storageMode!=='direct'||p.editMode!=='direct'||p.diskHash!==baseline.diskHash||p.sourceHash!==s.sourceHash||
      ![p.sourcePath,p.directPath,p.workingPath].every(n=>n&&pathKey(n)===pathKey(s.workingPath))||
      index>0&&(p.applicationId!==s.applicationId||p.residentVersion!==version||p.targetKind!=='application'||
       p.snapshot!==opening.result.data.snapshot||!equal(p.applications,s.applications)||p.buildApplicable!==false||
       p.lastStateOperationId!==rows[index-1].row.operationId))fail('clear predecessor project binding differs');
  }
  const file=row.dispatchFiles?.[0];
  if(!file||row.dispatchFiles!.length!==1||file.fileId!==req.fileIdentity||file.sha256!==req.diskHash||
     file.key!==pathKey(req.projectPath)||pathKey(file.path)!==file.key||pathKey(file.realPath!)!==file.key)fail('dispatched file differs');
  if(row.status!==(write?'unknown':'succeeded')||!closedApplicationBinding(row,req,result,s)||!equal(before,baseline)||
     !equal(req.leases,intent.firstRequest.leases)||!index&&!equal(intent.firstRequest,{operationId:row.operationId,requestId:row.requestId,
       requestFingerprint:row.fingerprint,ownerIdentity:row.ownerIdentity,leases:req.leases}))fail('sequence, original state or ownership differs');
  const files=['request','request-entered','before','result','completed','service-verification'];
  if(req.command==='libraries')files.push('library-after');
  if(req.command==='catalog')files.push('catalog-after');
  if(write)files.push('saved-registration-before','checkpoint','library-plan','predispatch','library-predispatch','dispatch',clearing?'library-cleared':resolving?'library-resolved':'library-added','after','first-error');
  const get=(name:string)=>read(path.join(ipc,name+'.json'));
  const after=write?await get('after'):before;
  if(e.ownershipRecords.length!==attempts[index].length)fail('ownership count differs');
  for(const [i,count] of attempts[index].entries()){
   const name='ownership-'+String(i+1).padStart(4,'0'),owner=await get(name);files.push(name);
   checkOwnership(owner,i+1,req,e,intent,write&&i===attempts[index].length-1?after.state:before.state);
   if(!equal(e.ownershipRecords[i],{name:name+'.json',sha256:residentHash(owner)})||
      !equal(owner.attempts,{open:1,read:count,replace:0,build:0}))fail('ownership digest or action count differs');
  }
  if(!equal(names,files.map(f=>f+'.json').sort()))fail('missing or unexpected native records');
  await verifyResidentResult(req,result,ipc,identity);
  if(!write){
   if(req.savePolicy!==undefined||req.initialDisk!==undefined||data.memoryModified!==false||data.memoryEditsInSession!==0||data.residentVersion!==version)
    fail('predecessor was not an unchanged read');
   if(index>0){
    if(!equal(await get(req.command==='catalog'?'catalog-after':'library-after'),before))fail('query changed the project');
    const published=req.command==='catalog'?residentCatalogPage(result,req.args):residentLibraryPage(result,req.args);
    if(!equal(published.data,row.response!.data)||published.data?.libraryPageError)fail('recorded query result differs');
   }
   continue;
  }
  const [registration,checkpoint,pre,dispatch,err,plan]=await Promise.all(
   ['saved-registration-before','checkpoint','predispatch','dispatch','first-error','library-plan'].map(get));
  // The service omits the native reopened flag from the stored clear response.
  const storedData={...data};
  if(clearing)delete storedData.reopened;
  if(req.savePolicy!==SAVE_POLICY||a.expectedDiskHash!==req.diskHash||req.initialDisk?.diskHash!==req.diskHash||
     req.initialDisk.fileIdentity!==req.fileIdentity||pathKey(req.initialDisk.realPath)!==pathKey(req.projectPath)||
     !equal(registration.image,req.initialDisk)||registration.projectId!==s.projectId||registration.sessionId!==s.sessionId||
     registration.sourceHash!==s.sourceHash||!equal(registration.leases,req.leases)||
     !equal(checkpoint,{request:req,state:before.state,diskHash:req.diskHash,residentVersion:version})||!equal(pre,before)||after.diskHash!==before.diskHash||
     !equal(dispatch,{operationId:req.operationId,requestId:req.requestId,action})||
     !equal(data.firstError,err)||!equal(row.response,{...result,data:storedData})||result.error?.code!=='RESIDENT_UNCONFIRMED'||err.dispatched!==true||
     err.type!=='ValueError'||err.phase!==action||err.message!==(clearing?'Other project state changed during placeholder clear':resolving?'Other project state changed during placeholder resolution':'Other project state changed during library add')||
     data.saved!==false||data.saveCalls!==0||data.saveOutcome!=='not-attempted'||data.closed!==false||data.reopened!==false||
     data.recoverableRejection!==false||!equal(data.secondaryErrors,[]))fail('unconfirmed dispatch or zero-save evidence differs');
  if(!clearing&&!equal(plan.catalog,catalog.result.data.catalogInventory)||
     !equal(plan.references.inventory,first.result.data.libraryInventory))fail('write plan differs from the two original queries');
  await verifyLibrarySources(req,ipc,req.launchId,identity);
  residentDependencies(after.state);
  const prior=before.state.openedProjects,current=after.state.openedProjects;
  if(clearing){
   if(!equal(Object.keys(data).sort(),['closed','firstError','recoverableRejection','reopened','residentEvidence','saveCalls','saveOutcome','saved','secondaryErrors'])||
      !equal(plan,await get('library-predispatch'))||!equal(Object.keys(plan).sort(),['references','target'])||
      plan.target.index!==18||plan.references.inventory.references.length!==19||
      !rows.slice(1,4).every(({req},i)=>req.args.offset===i*7&&req.args.limit===7)||
      a.referenceCaptureHash!==residentHash(plan.references.inventory)||a.expectedReferenceVersion!==plan.references.inventory.configurationVersion)
    fail('original clear plan or capture differs');
   const post=await get('library-cleared');
   verifyClearReferenceChange(plan,before,after,a,post);
   verifyClearHandlePaths(prior,current,plan.target.rawFields,post.target.rawFields,await historicalClearCatalog(ipc,read,evidenceNames));
   continue;
  }
  if(resolving){
   if(Object.keys(prior).filter(k=>!Object.hasOwn(current,k)).length!==1||
      Object.keys(current).filter(k=>!Object.hasOwn(prior,k)).length!==1)fail('expected replacement of one placeholder library handle');
  }else if(Object.keys(current).length!==Object.keys(prior).length+1)fail('expected one new selected library handle');
  await verifyLibraryChange(req,before,after,ipc,null,true,read);
 }
}
