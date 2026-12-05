import path from 'node:path';
import type {ProcessIdentity} from './lease-process.js';
import {boundNativeReply} from './native-output.js';
import {residentCatalogPage,residentLibraryPage,verifyLibraryChange,verifyLibrarySources} from './resident-libraries.js';
import {checkOwnership,closedApplicationBinding} from './resident-reopen.js';
import {SAVE_POLICY} from './resident-save.js';
import {residentDependencies,residentHash,residentVersion,verifyResidentResult} from './resident.js';
import {pathKey,type Operation,type Session} from './storage.js';

const sequence=[['project_open','inspect'],['library_inspect','libraries'],['library_inspect','libraries'],
 ['library_catalog','catalog'],['library_reference_add','add_library']];
const equal=(a:unknown,b:unknown)=>residentHash(a)===residentHash(b);
const fail=(why:string):never=>{throw Error('Unsaved library add: '+why);};

export function libraryScopeRequest(row:Operation,req:any,args:any,reference:Operation|undefined,s:Session){
 if(!reference||sequence[req.sequence-1]?.[0]!==row.tool||sequence[req.sequence-1][1]!==req.command)return false;
 const capture=reference.response?.data?.libraryCaptureHash;
 let expected=row.args;
 if(req.sequence===3)expected={...expected,librarySourceOperationId:reference.operationId,libraryCaptureHash:capture};
 if(req.sequence===4)expected={...expected,applicationId:s.applicationId};
 if(req.sequence===5)expected={...expected,maxReferences:reference.args.maxReferences,referenceCaptureHash:capture,expectedResidentVersion:row.project?.residentVersion};
 return equal(args,expected);
}

export type LibraryScopeRow={row:Operation;req:any;result:any;before:any;ipc:string;names:string[]};

// A failed add left a new direct reference and one selected library handle
// in memory. Prove which file it could affect, without confirming the edit.
export async function checkUnsavedLibraryAdd(rows:LibraryScopeRow[],op:Operation,s:Session,intent:any,identity:ProcessIdentity,read:(p:string)=>Promise<any>){
 const [opening,first,page,catalog,last]=rows;
 const a=last.req.args,baseline=opening.before,version=residentVersion(residentDependencies(baseline.state),baseline.diskHash);
 const reference=first.row.response!,catalogPage=catalog.row.response!;
 const owner=catalog.row.project!;
 if(owner.sessionMode!=='resident'||owner.storageMode!=='direct'||owner.editMode!=='direct'||owner.applicationId!==s.applicationId||
    owner.residentVersion!==version||owner.diskHash!==s.diskHash||owner.sourceHash!==s.sourceHash||
    ![owner.directPath,owner.sourcePath,owner.workingPath].every(p=>p&&pathKey(p)===pathKey(s.workingPath)))
  fail('global catalog resident project binding differs');
 if(last.row.operationId!==op.operationId||first.row.operationId!==a.referenceOperationId||catalog.row.operationId!==a.catalogOperationId||
    first.req.args.expectedVersion!==undefined||first.req.args.fieldRead||first.req.args.offset!==0||page.req.args.fieldRead||
    page.req.args.expectedVersion!==reference.data?.version||page.req.args.offset<=0||
    page.req.args.offset!==(boundNativeReply(reference).data?.page as any)?.nextOffset||
    catalog.req.args.detailIdentity!==a.installedIdentity||catalogPage.data?.catalogVersion!==a.expectedCatalogVersion||
    a.expectedResidentVersion!==version||s.residentVersion!==version||a.projectId!==s.projectId||a.applicationId!==s.applicationId)
  fail('original queries, version or session differ');
 const attempts=[[1],[2,3],[4,5],[6,7],[8,8,8,9,9,9,10]];
 for(const [index,{row,req,result,before,ipc,names}] of rows.entries()){
  const write=index===4,data=result.data,e=data.residentEvidence;
  const file=row.dispatchFiles?.[0];
  if(!file||row.dispatchFiles!.length!==1||file.fileId!==req.fileIdentity||file.sha256!==req.diskHash||
     file.key!==pathKey(req.projectPath)||pathKey(file.path)!==file.key||pathKey(file.realPath!)!==file.key)fail('dispatched file differs');
  if(row.status!==(write?'unknown':'succeeded')||!closedApplicationBinding(row,req,result,s)||!equal(before,baseline)||
     !equal(req.leases,intent.firstRequest.leases)||!index&&!equal(intent.firstRequest,{operationId:row.operationId,requestId:row.requestId,
       requestFingerprint:row.fingerprint,ownerIdentity:row.ownerIdentity,leases:req.leases}))fail('sequence, original state or ownership differs');
  const files=['request','request-entered','before','result','completed','service-verification'];
  if(req.command==='libraries')files.push('library-after');
  if(req.command==='catalog')files.push('catalog-after');
  if(write)files.push('saved-registration-before','checkpoint','library-plan','predispatch','library-predispatch','dispatch','library-added','after','first-error');
  const get=(name:string)=>read(path.join(ipc,name+'.json'));
  const after=write?await get('after'):before;
  if(e.ownershipRecords.length!==attempts[index].length)fail('ownership count differs');
  for(const [i,count] of attempts[index].entries()){
   const name='ownership-'+String(i+1).padStart(4,'0'),owner=await get(name);files.push(name);
   checkOwnership(owner,i+1,req,e,intent,write&&i===6?after.state:before.state);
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
  if(req.savePolicy!==SAVE_POLICY||a.expectedDiskHash!==req.diskHash||req.initialDisk?.diskHash!==req.diskHash||
     req.initialDisk.fileIdentity!==req.fileIdentity||pathKey(req.initialDisk.realPath)!==pathKey(req.projectPath)||
     !equal(registration.image,req.initialDisk)||registration.projectId!==s.projectId||registration.sessionId!==s.sessionId||
     registration.sourceHash!==s.sourceHash||!equal(registration.leases,req.leases)||
     !equal(checkpoint,{request:req,state:before.state,diskHash:req.diskHash,residentVersion:version})||!equal(pre,before)||after.diskHash!==before.diskHash||
     !equal(dispatch,{operationId:req.operationId,requestId:req.requestId,action:'add-library'})||
     !equal(data.firstError,err)||!equal(row.response,result)||result.error?.code!=='RESIDENT_UNCONFIRMED'||err.dispatched!==true||
     err.type!=='ValueError'||err.phase!=='add-library'||err.message!=='Other project state changed during library add'||
     data.saved!==false||data.saveCalls!==0||data.saveOutcome!=='not-attempted'||data.closed!==false||data.reopened!==false||
     data.recoverableRejection!==false||!equal(data.secondaryErrors,[]))fail('unconfirmed dispatch or zero-save evidence differs');
  if(!equal(plan.catalog,catalog.result.data.catalogInventory)||
     !equal(plan.references.inventory,first.result.data.libraryInventory))fail('write plan differs from the two original queries');
  await verifyLibrarySources(req,ipc,req.launchId,identity);
  residentDependencies(after.state);
  if(Object.keys(after.state.openedProjects).length!==Object.keys(before.state.openedProjects).length+1)fail('expected one new selected library handle');
  await verifyLibraryChange(req,before,after,ipc,null,true,read);
 }
}
