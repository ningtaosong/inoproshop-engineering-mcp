import path from 'node:path';
import {DomainError,reply,type Reply} from './contracts.js';
import {catalogResult,completeLibraryInventory,LIB_CATALOG_SCHEME,LIB_CONFIG_SCHEME,LIB_PLACEHOLDER_SCHEME,libraryConfigurationVersion,placeholderConfigurationVersion,libraryInventoryResult} from './libraries.js';
import type {ProcessIdentity} from './lease-process.js';
import {residentDependencies,residentHash,residentVersion,verifyResidentCompletion} from './resident.js';
import {canonical,digest,pathKey,readJson} from './storage.js';

const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
const managerType='adb5cb65-8e1d-4a00-b70a-375ea27582f3';

export function residentCatalogPage(raw:Reply,args:any):Reply {
  const {catalogInventory,...session}=raw.data!;
  let page:Reply;
  try {
    page=catalogResult({...raw,data:catalogInventory as Record<string,unknown>},args);
  }catch(error){
    // Preserve the existing public projector's rejection even after a verified native read.
    if(!(error instanceof DomainError)||error.code!=='INSTALLED_CATALOG_UNCONFIRMED')throw error;
    page={...reply(error.status,error.message),error:{code:error.code,message:error.message}};
  }
  if(page.status!=='succeeded')return {...raw,data:{...session,libraryPageError:{status:page.status,summary:page.summary,error:page.error}}};
  return {...page,data:{...session,...page.data}};
}

export async function verifyResidentCatalog(result:Reply,directory:string,before:any) {
  const data=result.data!,inventory=data.catalogInventory as any;
  if(data.memoryModified!==false||!equal(await readJson(path.join(directory,'catalog-after.json')),before))
    throw Error('Installed catalog read changed project ownership, state or disk');
  verifyCatalogInventory(inventory);
}

function verifyCatalogInventory(inventory:any){
  if(inventory.identityScheme!==LIB_CATALOG_SCHEME||!Array.isArray(inventory.failures)||!Array.isArray(inventory.entries)||
     !Array.isArray(inventory.repositories)||inventory.total!==inventory.entries.length||
     inventory.enumerationComplete!==(inventory.failures.length===0))
    throw Error('Installed library catalog coverage differs');
  const less=(a:string[],b:string[])=>a[0]<b[0]||a[0]===b[0]&&a[1]<b[1];
  let previous:string[]|undefined;
  const identities=new Set<string>(),duplicates=new Set<string>();
  const getters=['displayname','company','title','version','default_namespace','library-file'];
  const missing:string[]=[];
  const versionRows=[];
  for(const row of inventory.entries){
    const fields=[row.displayName,row.company,row.title,row.version,row.defaultNamespace,row.repositoryFile];
    if(fields.some(v=>v!==null&&typeof v!=='string')||row.identity!==(fields.includes(null)?null:residentHash(fields)))
      throw Error('Installed library identity differs from native fields');
    fields.forEach((value,index)=>{if(value===null)missing.push(getters[index]);});
    versionRows.push([row.identity,...fields]);
    const key=[row.identity??'',row.displayName??''];
    if(previous&&less(key,previous))throw Error('Installed library order differs');
    previous=key;
    if(row.identity){if(identities.has(row.identity))duplicates.add(row.identity);identities.add(row.identity);}
  }
  const issues=inventory.failures.filter((f:any)=>f.stage==='identity');
  if(!equal(issues,duplicates.size?[{stage:'identity',reason:'Native catalog contains duplicate exact identity',count:duplicates.size}]:[]))
    throw Error('Installed library duplicate identity evidence differs');
  const failed:string[]=[];
  for(const issue of inventory.failures){
    if(typeof issue.reason!=='string'||!['repositories','enumeration','library-field','library-file','identity'].includes(issue.stage))
      throw Error('Installed library failure provenance differs');
    if(issue.stage==='library-field'){
      if(!getters.slice(0,5).includes(issue.field))throw Error('Unknown installed library getter failure');
      failed.push(issue.field);
    }
    if(issue.stage==='library-file')failed.push(issue.stage);
  }
  if(!equal(missing.sort(),failed.sort()))throw Error('Installed library missing fields differ from recorded getter failures');
  for(const [i,row] of inventory.repositories.entries()){
    if(!Array.isArray(row)||row.length!==2||row.some(v=>typeof v!=='string')||i>0&&less(row,inventory.repositories[i-1]))
      throw Error('Library repository field or order differs');
  }
  // The native digest sorts failure-object keys; the public batch projector uses wire order.
  if(inventory.catalogVersion!==residentHash([LIB_CATALOG_SCHEME,versionRows,inventory.repositories,inventory.failures]))
    throw Error('Installed library native catalog version differs');
}

export function residentLibraryPage(raw:Reply,args:any):Reply {
  const {libraryInventory, ...session}=raw.data as {libraryInventory:Record<string,unknown>;readOrigin:unknown};
  const page=libraryInventoryResult({...raw,data:libraryInventory},args,session.readOrigin);
  if(page.status!=='succeeded')return {...raw,data:{...session,libraryPageError:{status:page.status,summary:page.summary,error:page.error}}};
  return {...page,data:{...session,...page.data}};
}

export async function verifyResidentLibraries(request:any,result:Reply,directory:string,before:any) {
  const a=request.args,data=result.data!,inventory=data.libraryInventory as any;
  if(data.memoryModified!==false||!equal(await readJson(path.join(directory,'library-after.json')),before))
    throw Error('Library inspection changed project state');
  verifyLibraryInventory(inventory,before,a);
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

function verifyLibraryInventory(inventory:any,before:any,a:any){
  const state=before.state,app=state.nodes[a.applicationId];
  if(!state.applications.includes(a.applicationId)||inventory.projectId!==a.projectId||inventory.applicationId!==a.applicationId||
     inventory.targetKind!=='application'||inventory.projectPath!==state.projectPath||!equal(inventory.applicationPath,app.path)||
     inventory.diskHash!==before.diskHash||inventory.scope.maxReferences!==a.maxReferences)throw Error('Library inventory ownership or read conservation differs');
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
}

// Both authorizing query IDs belong to this native launch. Each public page
// must actually have exposed its requested manager or installed identity.
export async function verifyLibrarySources(request:any,directory:string,launchId:string,identity:ProcessIdentity){
  const a=request.args;
  for(const [id,command] of [[a.referenceOperationId,'libraries'],[a.catalogOperationId,'catalog']]){
    const source=path.join(path.dirname(directory),id);
    const [req,raw,verified]=await Promise.all(['request','result','service-verification'].map(n=>readJson(path.join(source,n+'.json'))));
    if(req?.operationId!==id||req.command!==command||req.launchId!==launchId||req.projectPath!==request.projectPath||
       req.args.applicationId!==a.applicationId||raw?.status!=='succeeded'||raw.data.diskHash!==a.expectedDiskHash||
       raw.data.residentVersion!==a.expectedResidentVersion||verified?.passed!==true||verified.sequence!==req.sequence||
       verified.launchId!==launchId||verified.requestHash!==residentHash(req)||verified.resultHash!==residentHash(raw))
      throw Error('Direct library query evidence belongs to another request, file or session');
    await verifyResidentCompletion(req,raw,source,identity);
    if(command==='libraries'){
      const page=residentLibraryPage(raw,req.args).data as any;
      if(req.args.projectId!==a.projectId||raw.data.libraryCaptureHash!==a.referenceCaptureHash||
         req.args.maxReferences!==a.maxReferences||!completeLibraryInventory(page,true)||
         page.configurationVersion!==a.expectedReferenceVersion||page.managers.length!==1||page.managers[0].managerId!==a.managerId)
        throw Error('Direct reference operation did not confirm the requested manager and version');
    }else{
      const page=residentCatalogPage(raw,req.args).data as any;
      if(page.scope?.enumerationComplete!==true||page.catalogVersion!==a.expectedCatalogVersion||
         !page.entries.some((r:any)=>r.identity===a.installedIdentity&&r.defaultNamespace===a.expectedNamespace))
        throw Error('Installed catalog operation did not expose the requested identity');
    }
  }
}

function directReference(evidence:any,image:any,a:any,row:any){
  const {inventory,managed}=evidence;
  verifyLibraryInventory(inventory,image,a);
  if(!completeLibraryInventory(inventory)||inventory.managers.length!==1||inventory.managers[0].managerId!==a.managerId||
     inventory.referenceVersionScheme!==LIB_CONFIG_SCHEME||inventory.configurationVersion!==libraryConfigurationVersion(inventory)||
     inventory.placeholderVersionScheme!==LIB_PLACEHOLDER_SCHEME||inventory.placeholderConfigurationVersion!==placeholderConfigurationVersion(inventory)||
     !Array.isArray(managed)||managed.length!==inventory.references.length)throw Error('Incomplete direct library or manager evidence');
  const {identity,...fields}=row;
  let match;
  for(const [i,ref] of inventory.references.entries()){
    const f=ref.rawFields,m=managed[i];
    if(f.is_managed?(typeof m?.title!=='string'||typeof m.company!=='string'):m!==null)throw Error('Direct managed library identity is unavailable');
    if(f.name.toLowerCase()===row.displayName.toLowerCase()){
      if(match||!f.is_managed||f.is_placeholder||f.namespace!==row.defaultNamespace||!equal(m,fields))
        throw Error('Conflicting or ambiguous direct reference');
      match=ref;
    }else if(f.namespace.toLowerCase()===row.defaultNamespace.toLowerCase()||
       f.is_managed&&m.company.toLowerCase()===row.company.toLowerCase()&&m.title.toLowerCase()===row.title.toLowerCase()||
       f.is_placeholder&&(f.placeholder_name===null?'None':f.placeholder_name).toLowerCase()===row.title.toLowerCase())throw Error('Existing reference version, namespace or placeholder collision');
  }
  return match;
}

export async function verifyLibraryChange(request:any,before:any,after:any,directory:string,result:any,changed:boolean,read=readJson){
  const a=request.args;
  const [plan,pre]=await Promise.all(['library-plan','library-predispatch'].map(n=>read(path.join(directory,n+'.json'))));
  if(a.expectedDiskHash!==before.diskHash||a.expectedResidentVersion!==residentVersion(residentDependencies(before.state),before.diskHash)||
     !equal(pre,plan)||!plan?.catalog||plan.catalog.enumerationComplete!==true||plan.catalog.catalogVersion!==a.expectedCatalogVersion)
    throw Error('Library add predispatch evidence differs');
  verifyCatalogInventory(plan.catalog);
  const row=plan.catalog.entries.find((r:any)=>r.identity===a.installedIdentity);
  if(!row||!row.defaultNamespace||row.defaultNamespace!==a.expectedNamespace)throw Error('Direct library target differs from installed catalog');
  const original=plan.references,inv=original.inventory;
  if(a.referenceCaptureHash!==residentHash(inv)||a.expectedReferenceVersion!==inv.configurationVersion)throw Error('Direct reference inventory differs from the submitted query');
  const exact=directReference(original,before,a,row);
  let inventory=inv;
  let added:typeof inv.references[number];
  if(changed){
    const post=await read(path.join(directory,'library-added.json'));
    added=directReference(post,after,a,row);inventory=post.inventory;
    if(exact||!added||added.rawFields.name!==row.displayName||!equal(inventory.references,[...inv.references,added])||
       !equal(post.managed.slice(0,-1),original.managed)||inv.references.some((r:any)=>r.rawFields.id===added.rawFields.id))
      throw Error('Direct library addition changed earlier references or managed identities');
    const node=before.state.nodes[a.managerId],manager={...node,directLibraries:[...node.directLibraries,added.rawFields]};
    const opened={...before.state.openedProjects};
    const newHandles=Object.keys(after.state.openedProjects).filter(key=>!Object.hasOwn(opened,key));
    if(newHandles.length===1){
      const key=newHandles[0],library=after.state.openedProjects[key];
      if(path.isAbsolute(row.repositoryFile)&&path.isAbsolute(library.path)&&pathKey(library.path)===pathKey(row.repositoryFile))
        opened[key]={handle:Number(key),path:library.path,primary:false,library:true};
    }
    if(!equal(after.state,{...before.state,nodes:{...before.state.nodes,[a.managerId]:manager},openedProjects:opened}))throw Error('Unrelated project state changed during direct library add');
  }else if(!exact)throw Error('Library no-op does not identify the same installed ManagedLib');
  if(result){
    const expected={projectId:a.projectId,applicationId:a.applicationId,managerId:a.managerId,installedIdentity:row.identity,installed:row,
      catalogVersion:plan.catalog.catalogVersion,before:inv,beforeReferenceVersion:inv.configurationVersion,changed,noOp:!changed,
      after:{...inventory,diskHash:result.diskHash},referenceVersion:inventory.configurationVersion,...(changed?{addedReference:added}:{})};
    if(Object.entries(expected).some(([k,v])=>!equal(result[k],v)))throw Error('Direct library result differs from verified state');
  }
}
