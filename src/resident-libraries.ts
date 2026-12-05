import path from 'node:path';
import {clearTarget,clearResolution} from './library-placeholder-clear.js';
import {DomainError,reply,type Reply} from './contracts.js';
import {catalogResult,completeLibraryInventory,completePlaceholderInventory,LIB_CATALOG_SCHEME,LIB_CONFIG_SCHEME,LIB_PLACEHOLDER_SCHEME,libraryConfigurationVersion,placeholderConfigurationVersion,libraryInventoryResult} from './libraries.js';
import type {ProcessIdentity} from './lease-process.js';
import {boundNativeReply} from './native-output.js';
import {residentDependencies,residentHash,residentVersion,verifyResidentCompletion} from './resident.js';
import {checkOwnership} from './resident-reopen.js';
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

export function deliveredPlaceholderMatches(source:Reply,args:any):boolean {
  const page=boundNativeReply(source);
  if(page.status!=='succeeded')return false;
  const rows=(page.data!.references as any[]).filter(r=>r.managerId===args.managerId&&r.rawFields.id===args.placeholderReferenceId);
  if(rows.length!==1)return false;
  const ref=rows[0],preview=ref.fieldPreviews?.explicit_redirection,value=args.expectedExplicitRedirection;
  // A preview uses null in rawFields. Its digest describes the entire string, including when fieldDetail returns a chunk.
  return preview?typeof value==='string'&&value.length===preview.utf16Length&&digest(value)===preview.sha256:
    ref.rawFields.explicit_redirection===value;
}

// The two query receipts must belong to this launch and expose their respective targets.
export async function verifyLibrarySources(request:any,directory:string,launchId:string,identity:ProcessIdentity){
  const a=request.args;
  const clearing=request.command==='clear_placeholder',sources=[[a.referenceOperationId,'libraries']];
  if(!clearing)sources.push([a.catalogOperationId,'catalog']);
  for(const [id,command] of sources){
    const source=path.join(path.dirname(directory),id);
    const [req,raw,verified]=await Promise.all(['request','result','service-verification'].map(n=>readJson(path.join(source,n+'.json'))));
    if(req?.operationId!==id||req.command!==command||req.launchId!==launchId||req.projectPath!==request.projectPath||
       req.args.applicationId!==a.applicationId||raw?.status!=='succeeded'||raw.data.diskHash!==a.expectedDiskHash||
       raw.data.residentVersion!==a.expectedResidentVersion||verified?.passed!==true||verified.sequence!==req.sequence||
       verified.launchId!==launchId||verified.requestHash!==residentHash(req)||verified.resultHash!==residentHash(raw))
      throw Error('Direct library query evidence belongs to another request, file or session');
    await verifyResidentCompletion(req,raw,source,identity);
    if(clearing&&(req.sequence>=request.sequence||req.fileIdentity!==request.fileIdentity))
      throw Error('Clear reference page belongs to another file or sequence');
    if(command==='libraries'){
      const sourcePage=residentLibraryPage(raw,req.args),page=sourcePage.data as any;
      if(req.args.projectId!==a.projectId||raw.data.libraryCaptureHash!==a.referenceCaptureHash||
         req.args.maxReferences!==a.maxReferences||!completeLibraryInventory(page,true)||
         page.configurationVersion!==a.expectedReferenceVersion||page.managers.length!==1||page.managers[0].managerId!==a.managerId)
        throw Error('Direct reference operation did not confirm the requested manager and version');
      if(clearing)clearTarget(page,a,true,true);
      if((request.command==='resolve_placeholder'||clearing)&&(!completePlaceholderInventory(page,true)||
         page.placeholderConfigurationVersion!==a.expectedPlaceholderVersion||
         !deliveredPlaceholderMatches(sourcePage,a)||page.references.filter((ref:any)=>ref.managerId===a.managerId&&ref.rawFields.id===a.placeholderReferenceId&&
           ref.rawFields.explicit_redirection===a.expectedExplicitRedirection).length!==1))
        throw Error('Submitted reference page did not expose the selected placeholder and current override');
    }else{
      const page=residentCatalogPage(raw,req.args).data as any;
      if(page.scope?.enumerationComplete!==true||page.catalogVersion!==a.expectedCatalogVersion||
         !page.entries.some((r:any)=>r.identity===a.installedIdentity&&(request.command==='resolve_placeholder'||r.defaultNamespace===a.expectedNamespace)))
        throw Error('Installed catalog operation did not expose the requested identity');
    }
  }
}

function verifyDirectInventory(inventory:any,image:any,a:any){
  verifyLibraryInventory(inventory,image,a);
  if(!completeLibraryInventory(inventory)||inventory.managers.length!==1||inventory.managers[0].managerId!==a.managerId||
     inventory.referenceVersionScheme!==LIB_CONFIG_SCHEME||inventory.configurationVersion!==libraryConfigurationVersion(inventory)||
     inventory.placeholderVersionScheme!==LIB_PLACEHOLDER_SCHEME||inventory.placeholderConfigurationVersion!==placeholderConfigurationVersion(inventory))
    throw Error('Incomplete direct library or manager evidence');
}

function directReference(evidence:any,image:any,a:any,row:any){
  const {inventory,managed}=evidence;
  verifyDirectInventory(inventory,image,a);
  if(!Array.isArray(managed)||managed.length!==inventory.references.length)throw Error('Incomplete managed identity evidence');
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

function verifyLibraryEditState(before:any,after:any,manager:any,row:any){
  const opened={...before.openedProjects};
  const newHandles=Object.keys(after.openedProjects).filter(key=>!Object.hasOwn(opened,key));
  if(newHandles.length===1){
    const key=newHandles[0],library=after.openedProjects[key];
    if(path.isAbsolute(row.repositoryFile)&&path.isAbsolute(library.path)&&pathKey(library.path)===pathKey(row.repositoryFile))
      opened[key]={handle:Number(key),path:library.path,primary:false,library:true};
  }
  if(!equal(after,{...before,nodes:{...before.nodes,[manager.objectId]:manager},openedProjects:opened}))
    throw Error('Unrelated project state changed during library edit');
}

function placeholderOpenedBefore(before:any,after:any,plan:any,row:any){
  const opened=before.openedProjects,remaining=after.openedProjects;
  const removed=Object.keys(opened).filter(key=>!Object.hasOwn(remaining,key));
  if(!removed.length)return opened;
  const added=Object.keys(remaining).filter(key=>!Object.hasOwn(opened,key));
  const f=plan.target.rawFields,explicit=f.explicit_redirection;
  const matches=plan.catalog.entries.filter((r:any)=>r.displayName===explicit&&r.defaultNamespace===f.namespace);
  if(removed.length!==1||added.length!==1||!explicit||explicit!==f.effective_resolution||matches.length!==1)
    throw Error('Unconfirmed previous placeholder library handle');
  // verifyCatalogInventory already bound every identity to all six native fields.
  const previous=matches[0],file=previous.repositoryFile;
  if(!previous.identity||!path.isAbsolute(file)||pathKey(file)===pathKey(row.repositoryFile))
    throw Error('Unconfirmed previous installed library');
  const keys=Object.keys(opened).filter(key=>path.isAbsolute(opened[key].path)&&pathKey(opened[key].path)===pathKey(file));
  const [key]=removed,h=opened[key];
  if(!equal(keys,[key])||String(h.handle)!==key||!equal(h,{handle:Number(key),path:h.path,primary:false,library:true})||
     String(remaining[added[0]].handle)!==added[0])throw Error('Released placeholder handle differs');
  const kept={...opened};delete kept[key];
  return kept;
}

async function verifyPlaceholderChange(plan:any,before:any,after:any,a:any,row:any,changed:boolean,directory:string,read:typeof readJson){
  const original=plan.references.inventory;
  verifyDirectInventory(original,before,a);
  if(!completePlaceholderInventory(original)||a.expectedPlaceholderVersion!==original.placeholderConfigurationVersion)
    throw Error('Placeholder configuration is incomplete or stale');
  const matches=original.references.filter((r:any)=>r.rawFields.id===a.placeholderReferenceId);
  if(matches.length!==1||!equal(matches[0],plan.target))throw Error('Selected placeholder identity differs');
  const target=matches[0],f=target.rawFields,explicit=f.explicit_redirection;
  if(f.is_placeholder!==true||f.is_managed!==false||f.system_library!==false||!f.placeholder_name||
     f.namespace!==row.defaultNamespace||!row.displayName||explicit!==a.expectedExplicitRedirection||
     f.is_redirected!==Boolean(explicit)||(explicit!==null?f.effective_resolution!==explicit:
       ![f.effective_resolution,f.resolution_info].every(value=>[null,'','None'].includes(value))))
    throw Error('Placeholder namespace or application override ownership differs');
  if(changed===(explicit===row.displayName))throw Error('Placeholder setter and previous explicit value disagree');
  let inventory=original,resolved=target;
  if(changed){
    inventory=(await read(path.join(directory,'library-resolved.json'))).inventory;
    verifyDirectInventory(inventory,after,a);
    if(!completePlaceholderInventory(inventory)||!equal(inventory.managers,original.managers))throw Error('Incomplete resolved placeholder inventory');
    resolved=inventory.references[target.index];
    const fields={...f,explicit_redirection:row.displayName,is_redirected:true,effective_resolution:row.displayName,
      resolution_info:resolved.rawFields.resolution_info};
    const refs=[...original.references],manager=before.state.nodes[a.managerId];
    refs[target.index]={...target,rawFields:fields,resolutionStatus:'effective-resolution-reported'};
    if(!equal(inventory.references,refs))throw Error('Placeholder declaration, other references or resolution differs');
    const direct=[...manager.directLibraries];direct[target.order]=fields;
    const openedProjects=placeholderOpenedBefore(before.state,after.state,plan,row);
    verifyLibraryEditState({...before.state,openedProjects},after.state,{...manager,directLibraries:direct},row);
  }
  return {inventory,fields:{placeholderReferenceId:a.placeholderReferenceId,targetBefore:target,targetAfter:resolved,
    beforePlaceholderVersion:original.placeholderConfigurationVersion,placeholderVersion:inventory.placeholderConfigurationVersion}};
}

async function verifyClearHandleRead(request:any,after:any,directory:string,read:typeof readJson,result:any){
  const proof=await read(path.join(directory,'clear-handle-read.json')),requestHash=residentHash(request);
  if(proof?.requestHash!==requestHash||proof.diskHash!==request.diskHash||!equal(proof.state,after.state)||after.diskHash!==proof.diskHash)
    throw Error('Clear catalog read differs from the request, project state or disk');
  const ref=proof.ownershipRecord,match=/^ownership-(\d{4,})\.json$/.exec(ref?.name);
  if(!match)throw Error('Clear catalog ownership receipt missing');
  const ordinal=Number(match[1]),root=path.resolve(directory,'../../resident',request.launchId);
  if(!Number.isSafeInteger(ordinal)||ordinal<1||ref.name!=='ownership-'+String(ordinal).padStart(4,'0')+'.json')throw Error('Invalid clear catalog ownership ordinal');
  const [owner,intent,start]=await Promise.all([read(path.join(directory,ref.name)),read(path.join(root,'intent.json')),read(path.join(root,'process-start.json'))]);
  if(residentHash(owner)!==ref.sha256||intent.launchId!==request.launchId||start.launchId!==request.launchId)
    throw Error('Clear catalog ownership binding differs');
  const {pid,startId}=start.processIdentity;
  checkOwnership(owner,ordinal,request,{requestHash,processIdentity:{pid,startId}},intent,after.state);
  if(result&&!equal(result.residentEvidence.ownershipRecords[ordinal-1],ref))throw Error('Clear catalog owner differs from completed request');
  return proof;
}

export function verifyClearHandlePaths(opened:any,remaining:any,old:any,cleared:any,catalog:any){
  const removed=Object.keys(opened).filter(k=>!Object.hasOwn(remaining,k)),added=Object.keys(remaining).filter(k=>!Object.hasOwn(opened,k));
  if(removed.length!==1||added.length!==1||old.explicit_redirection!==old.effective_resolution||
     cleared.effective_resolution!==old.default_resolution||cleared.resolution_info!=='设备解析')
    throw Error('Unexpected library handle change during placeholder clear');
  verifyCatalogInventory(catalog);
  if(!catalog.enumerationComplete)throw Error('Incomplete installed catalog during placeholder clear');
  const kept={...opened};delete kept[removed[0]];
  const paths=[];
  for(const [table,key,display,version] of [[opened,removed[0],old.explicit_redirection,'3.5.7.0'],[remaining,added[0],cleared.effective_resolution,'3.5.11.0']] as const){
    const h=table[key],file=h.path;
    if(!path.isAbsolute(file)||String(h.handle)!==key||!equal(h,{handle:Number(key),path:file,library:true,primary:false})||
       Object.values<any>(table).filter(p=>pathKey(p.path)===pathKey(file)).length!==1)
      throw Error('Clear requires a unique ordinary library handle');
    const rows=catalog.entries.filter((r:any)=>r.displayName===display);
    const byFile=catalog.entries.filter((r:any)=>path.isAbsolute(r.repositoryFile)&&pathKey(r.repositoryFile)===pathKey(file));
    if(rows.length!==1||!equal(rows,byFile)||rows[0].company!=='CAA Technical Workgroup'||rows[0].title!=='CAA Mathematics'||
       rows[0].version!==version||rows[0].defaultNamespace!=='MATH')throw Error('Clear installed library identity or path differs');
    paths.push(pathKey(file));
  }
  kept[added[0]]=remaining[added[0]];
  if(paths[0]===paths[1]||!equal(kept,remaining))throw Error('Other open project changed during placeholder clear');
}

// Checks the direct references and all state except the separately verified open-handle table.
export function verifyClearReferenceChange(plan:any,before:any,after:any,a:any,post:any){
  const original=plan.references,inventory=original.inventory,nodes=before.state.nodes;
  verifyDirectInventory(inventory,before,a);
  const target=clearTarget(inventory,a,true),manager=nodes[a.managerId],app=nodes[a.applicationId];
  const logic=nodes[app.parentId],device=logic&&nodes[logic.parentId];
  if(!device||device.nativeTypeId!=='225bfe47-7336-4dbc-9419-4105a7c831fa'||manager.parentId!==app.objectId||
     Object.values<any>(nodes).filter(n=>n.nativeTypeId===device.nativeTypeId&&equal(n.path,device.path)).length!==1||
     !equal(logic.path,[...device.path,'Plc Logic'])||!equal(app.path.slice(0,-1),logic.path)||
     !equal(original.context,{ideVersion:'1.9.1.6',controller:{type:4102,id:'10f4 0002',version:'3.5.11.11'},deviceId:device.objectId})||
     !equal(original.target,target)||!equal(plan.target,target)||!equal(original.resolution,clearResolution(target))||
     inventory.placeholderConfigurationVersion!==a.expectedPlaceholderVersion)
    throw Error('Placeholder clear controller, owner or original override differs');
  verifyDirectInventory(post.inventory,after,a);
  const cleared=clearTarget(post.inventory,a,false),resolution=clearResolution(cleared);
  const fields={...target.rawFields};
  for(const key of ['explicit_redirection','is_redirected','effective_resolution','resolution_info'])fields[key]=cleared.rawFields[key];
  const refs=[...inventory.references];refs[target.index]={...target,rawFields:fields,resolutionStatus:cleared.resolutionStatus};
  const direct=[...manager.directLibraries];direct[target.order]=fields;
  if(!equal(post.target,cleared)||!equal(post.context,original.context)||!equal(post.resolution,resolution)||
     !equal(post.inventory,{...inventory,references:refs,configurationVersion:post.inventory.configurationVersion,
       placeholderConfigurationVersion:post.inventory.placeholderConfigurationVersion})||
     !equal(after.state,{...before.state,openedProjects:after.state.openedProjects,nodes:{...nodes,[a.managerId]:{...manager,directLibraries:direct}}}))
    throw Error('Unrelated state or native resolution changed during placeholder clear');
  return {inventory:post.inventory,fields:{cleared:true,buildApplicable:false,placeholderReferenceId:a.placeholderReferenceId,
    targetBefore:target,targetImmediate:cleared,targetAfter:cleared,resolution,
    beforePlaceholderVersion:inventory.placeholderConfigurationVersion,placeholderVersion:post.inventory.placeholderConfigurationVersion}};
}

async function verifyPlaceholderClear(plan:any,before:any,after:any,request:any,directory:string,read:typeof readJson,result:any){
  const post=await read(path.join(directory,'library-cleared.json'));
  const change=verifyClearReferenceChange(plan,before,after,request.args,post);
  if(equal(before.state.openedProjects,after.state.openedProjects))return change;
  const proof=await verifyClearHandleRead(request,after,directory,read,result);
  verifyClearHandlePaths(before.state.openedProjects,after.state.openedProjects,plan.target.rawFields,post.target.rawFields,proof.catalog);
  return {...change,fields:{...change.fields,clearHandleReadHash:residentHash(proof)}};
}

export async function verifyLibraryChange(request:any,before:any,after:any,directory:string,result:any,changed:boolean,read=readJson){
  const a=request.args;
  const [plan,pre]=await Promise.all(['library-plan','library-predispatch'].map(n=>read(path.join(directory,n+'.json'))));
  if(a.expectedDiskHash!==before.diskHash||a.expectedResidentVersion!==residentVersion(residentDependencies(before.state),before.diskHash)||
     !equal(pre,plan))throw Error('Library predispatch evidence differs');
  const original=plan.references,inv=original.inventory;
  if(a.referenceCaptureHash!==residentHash(inv)||a.expectedReferenceVersion!==inv.configurationVersion)throw Error('Direct reference inventory differs from the submitted query');
  let inventory=inv,fields={};
  if(request.command==='clear_placeholder'){
    if(!changed)throw Error('Clear requires an existing explicit override');
    ({inventory,fields}=await verifyPlaceholderClear(plan,before,after,request,directory,read,result));
  }else{
    if(!plan.catalog||plan.catalog.enumerationComplete!==true||plan.catalog.catalogVersion!==a.expectedCatalogVersion)
      throw Error('Library catalog predispatch evidence differs');
    verifyCatalogInventory(plan.catalog);
    const row=plan.catalog.entries.find((r:any)=>r.identity===a.installedIdentity);
    const resolving=request.command==='resolve_placeholder';
    if(!row||!row.defaultNamespace||!resolving&&row.defaultNamespace!==a.expectedNamespace)throw Error('Direct library target differs from installed catalog');
    if(resolving){
      ({inventory,fields}=await verifyPlaceholderChange(plan,before,after,a,row,changed,directory,read));
    }else{
      const exact=directReference(original,before,a,row);
      if(changed){
        const post=await read(path.join(directory,'library-added.json'));
        const added=directReference(post,after,a,row);inventory=post.inventory;
        if(exact||!added||added.rawFields.name!==row.displayName||!equal(inventory.references,[...inv.references,added])||
           !equal(post.managed.slice(0,-1),original.managed)||inv.references.some((r:any)=>r.rawFields.id===added.rawFields.id))
          throw Error('Direct library addition changed earlier references or managed identities');
        const node=before.state.nodes[a.managerId],manager={...node,directLibraries:[...node.directLibraries,added.rawFields]};
        verifyLibraryEditState(before.state,after.state,manager,row);
        fields={addedReference:added};
      }else if(!exact)throw Error('Library no-op does not identify the same installed ManagedLib');
    }
    fields={...fields,installedIdentity:row.identity,installed:row,catalogVersion:plan.catalog.catalogVersion};
  }
  if(result){
    const expected={projectId:a.projectId,applicationId:a.applicationId,managerId:a.managerId,
      before:inv,beforeReferenceVersion:inv.configurationVersion,changed,noOp:!changed,
      after:{...inventory,diskHash:result.diskHash},referenceVersion:inventory.configurationVersion,...fields};
    if(Object.entries(expected).some(([k,v])=>!equal(result[k],v)))throw Error('Direct library result differs from verified state');
  }
}
