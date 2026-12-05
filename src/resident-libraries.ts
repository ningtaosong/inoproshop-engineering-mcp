import path from 'node:path';
import type {Reply} from './contracts.js';
import {libraryInventoryResult} from './libraries.js';
import {residentHash,verifyResidentCompletion} from './resident.js';
import {canonical,digest,readJson} from './storage.js';

const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
const managerType='adb5cb65-8e1d-4a00-b70a-375ea27582f3';

export function residentLibraryPage(raw:Reply,args:any):Reply {
  const {libraryInventory, ...session}=raw.data as {libraryInventory:Record<string,unknown>;readOrigin:unknown};
  const page=libraryInventoryResult({...raw,data:libraryInventory},args,session.readOrigin);
  if(page.status!=='succeeded')return {...raw,data:{...session,libraryPageError:{status:page.status,summary:page.summary,error:page.error}}};
  return {...page,data:{...session,...page.data}};
}

export async function verifyResidentLibraries(request:any,result:Reply,directory:string,before:any) {
  const a=request.args,data=result.data!,inventory=data.libraryInventory as any;
  const state=before.state,app=state.nodes[a.applicationId];
  if(!state.applications.includes(a.applicationId)||inventory.projectId!==a.projectId||inventory.applicationId!==a.applicationId||
     inventory.targetKind!=='application'||inventory.projectPath!==state.projectPath||!equal(inventory.applicationPath,app.path)||
     inventory.diskHash!==before.diskHash||inventory.scope.maxReferences!==a.maxReferences||data.memoryModified!==false||
     !equal(await readJson(path.join(directory,'library-after.json')),before))throw Error('Library inventory ownership or read conservation differs');
  const managers=Object.values<any>(state.nodes).filter(n=>n.applicationId===a.applicationId&&n.nativeTypeId===managerType);
  // IronPython 2.7.7 compares its UTF-16 strings ordinally, then shorter paths first.
  const ordinal=(x:string,y:string)=>x<y?-1:x>y?1:0;
  managers.sort((x,y)=>{
    for(let i=0;i<Math.min(x.path.length,y.path.length);i++){
      const difference=ordinal(x.path[i],y.path[i]);
      if(difference)return difference;
    }
    return x.path.length-y.path.length||ordinal(x.objectId,y.objectId);
  });
  if(!equal(managers.map(n=>n.objectId),inventory.managers.map((m:any)=>m.managerId)))throw Error('Library manager coverage or order differs');
  let index=0,truncated=false;
  for(const m of inventory.managers){
    const node=state.nodes[m.managerId];
    if(!equal(m.path,node.path))throw Error('Library manager path differs');
    const available=Math.min(node.directLibraries.length,a.maxReferences-index);
    if(m.capturedReferences>available||m.capturedReferences<0||!Number.isInteger(m.capturedReferences))throw Error('Library reference count differs');
    if(!m.unavailableFields.length){
      if(m.capturedReferences!==available||m.enumerationComplete!==(available===node.directLibraries.length))throw Error('Library manager coverage differs');
      truncated ||= available<node.directLibraries.length;
    }else if(m.enumerationComplete||m.unavailableFields.length!==1||m.unavailableFields[0].field!=='references'||typeof m.unavailableFields[0].reason!=='string')throw Error('Missing library enumeration failure');
    for(let order=0;order<m.capturedReferences;order++,index++){
      const row=inventory.references[index],observed=node.directLibraries[order];
      if(row.managerId!==m.managerId||row.order!==order)throw Error('Library reference order differs');
      const expected={...observed},failed=new Set<string>();
      if(row.unavailableFields.some((issue:any)=>issue.field==='is_placeholder'))
        for(const k of ['placeholder_name','default_resolution','effective_resolution','resolution_info','resolver_guid','is_redirected','explicit_redirection'])delete expected[k];
      for(const issue of row.unavailableFields){
        if(!Object.hasOwn(expected,issue.field)||typeof issue.reason!=='string'||failed.has(issue.field))throw Error('Invalid library field failure');
        failed.add(issue.field);expected[issue.field]=null;
      }
      if(!equal(row.rawFields,expected))throw Error('Library field differs from the owned reference');
    }
  }
  if(inventory.scope.enumerationFailures.length||inventory.scope.truncated!==truncated||index!==inventory.references.length)throw Error('Library inventory completeness differs');
  const version=digest(canonical({tool:'library_inspect',inventory}));
  const recorded=a.expectedVersion!==undefined,origin=data.readOrigin as {kind:string;inventoryOperationId:string};
  if(data.libraryCaptureHash!==residentHash(inventory)||origin?.kind!==(recorded?'recorded-inventory':'ide'))throw Error('Library inventory version or origin differs');
  if(recorded){
    if(version!==a.expectedVersion||a.libraryCaptureHash!==data.libraryCaptureHash||a.librarySourceOperationId!==origin.inventoryOperationId||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(origin.inventoryOperationId))throw Error('Original library inventory identity differs');
    const original=path.join(path.dirname(directory),origin.inventoryOperationId);
    const [req,first,view,verified]=await Promise.all(['request','result','before','service-verification'].map(n=>readJson(path.join(original,n+'.json'))));
    if(req?.command!=='libraries'||req.operationId!==origin.inventoryOperationId||req.args.expectedVersion!==undefined||req.args.offset!==0||req.args.fieldRead||
       req.args.projectId!==a.projectId||req.args.applicationId!==a.applicationId||req.args.maxReferences!==a.maxReferences||req.launchId!==request.launchId||
       req.sequence>=request.sequence||first?.status!=='succeeded'||!equal(first.data.readOrigin,{kind:'ide',inventoryOperationId:req.operationId})||
       verified?.passed!==true||verified.launchId!==req.launchId||verified.sequence!==req.sequence||verified.requestHash!==residentHash(req)||verified.resultHash!==residentHash(first)||
       !equal(first.data.libraryInventory,inventory)||!equal(view,before))throw Error('Recorded library inventory no longer matches its original request');
    await verifyResidentCompletion(req,first,original,(data.residentEvidence as any).processIdentity);
  }else if(a.offset||a.fieldRead||origin.inventoryOperationId!==request.operationId)throw Error('Expected original library inspection');
  // The batch projector independently checks native coverage, reference paths and both configuration hashes.
  residentLibraryPage(result,a);
}
