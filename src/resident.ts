import {promises as fs} from 'node:fs';
import path from 'node:path';
import {spawn,execFile,type ChildProcess} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {DomainError,replySchema,pouHeader,pouHeaderParts,declarationMatches,declarationCode,methodHeader,methodDeclarationMatches,propertyHeader,getterDeclarationMatches,type Reply} from './contracts.js';
import {digest,codeHash,pathKey,readJson} from './storage.js';
import {exclusiveJson,errorDetails} from './exit-journal.js';
import {probeProcess,sameProcess,validProcessIdentity,type ProcessIdentity,type ProcessProbe} from './lease-process.js';
import type {BridgeRequest,Config,ResidentStart} from './adapter.js';
import {verifyResidentBuild} from './resident-build.js';
import {residentDisk,guardSavedFileReopen} from './resident-saved.js';
import {SAVE_POLICY,saveReady,saveAuthorization,verifyWrittenState,verifyAutomaticSave} from './resident-save.js';
import {isMemberInitializerAction,planResidentInitializer,planMemberInitializerEdit,rawDeclarationOffset} from './variable-edit.js';
import {PROPERTY_NATIVE,ACCESSOR_NATIVE} from './properties.js';
import {STRUCT_NATIVE,structFields} from './struct-field.js';
import {FOLDER_NATIVE} from './organization.js';
import {verifyResidentCatalog,verifyResidentLibraries,verifyLibrarySources,verifyLibraryChange} from './resident-libraries.js';
import {verifyOrganizationChange,verifyStructurePage} from './resident-organization.js';
import {residentTaskInventory,verifyTaskSetters,verifyTaskUpdate} from './resident-tasks.js';
import {taskConfigurationVersion} from './task-config.js';

export const residentSaveCommands=new Set(['change','add_struct_field','set_initializer','create_pou','create_declaration','create_method','create_property','create_folder','move_object','task_update','task_create','task_call_append','task_call_replace','add_library','resolve_placeholder','clear_placeholder']);

const stable=(v:any):string=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
export const residentHash=(v:unknown)=>digest(stable(v));
export const residentVersion=(dependencies:unknown,diskHash:string)=>residentHash({dependencies,diskHash});
async function publishQueue(file:string,value:unknown){const tmp=file+'.publishing';await exclusiveJson(tmp,value);if(await fs.access(file).then(()=>true,()=>false))throw Error('Resident request already published');await fs.rename(tmp,file);}
const equal=(a:unknown,b:unknown)=>stable(a)===stable(b);
const uuid=(v:any)=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
export function residentDependencies(s:any) {
 if(!s||typeof s.projectPath!=='string'||!Number.isSafeInteger(s.thread)||s.thread<=0||!Array.isArray(s.applications)||!s.nodes||!s.openedProjects||!Number.isSafeInteger(s.projectHandle)||s.projectHandle<0)throw Error('Resident state incomplete');
 const opened=Object.values(s.openedProjects) as any[],owned=s.openedProjects[String(s.projectHandle)];
 for(const [key,r] of Object.entries<any>(s.openedProjects))if(!r||!Number.isSafeInteger(r.handle)||r.handle<0||String(r.handle)!==key||typeof r.primary!=='boolean'||typeof r.library!=='boolean'||typeof r.path!=='string')throw Error('Malformed open-project ownership');
 if(!owned||!owned.primary||owned.library||pathKey(owned.path)!==pathKey(s.projectPath)||opened.some(r=>r!==owned&&(r.primary||!r.library)))throw Error('Owned project evidence differs');
 const selected=new Set<string>();
 for(const [id,r] of Object.entries<any>(s.nodes)){
  if(!uuid(id)||r.objectId!==id||!uuid(r.nativeTypeId)||!Array.isArray(r.path)||r.path.some((p:any)=>typeof p!=='string')||!['declaration','implementation'].every(k=>r[k]===null||typeof r[k]==='string')||!Array.isArray(r.embeddedObjectTypes)||r.embeddedObjectTypes.some((x:any)=>!uuid(x))||!(r.parentId===null||uuid(r.parentId))||!(r.applicationId===null||uuid(r.applicationId)))throw Error('Incomplete native object identity/source');
  if(r.applicationId!==null||r.declaration!==null||r.implementation!==null||r.embeddedObjectTypes.length||'taskFields'in r||'directLibraries'in r)selected.add(id);
 }
 for(let id of [...selected]){const seen=new Set<string>();while(id!==null){if(!s.nodes[id]||seen.has(id))throw Error('Missing/cyclic ancestry');seen.add(id);selected.add(id);id=s.nodes[id].parentId;}}
 if(new Set(s.applications).size!==s.applications.length||s.applications.some((id:any)=>!uuid(id)||!s.nodes[id]))throw Error('Application coverage differs');
 return {scheme:'resident-st-implementation-v1',projectPath:s.projectPath,projectHandle:s.projectHandle,thread:s.thread,applications:s.applications,nodes:Object.fromEntries([...selected].map(id=>[id,s.nodes[id]]))};
}

const ST_PART='3b83b776-fb25-43b8-99f2-3c507c9143fc',VAR_DECL_PART='a9ed5b7e-75c5-4651-af16-d2c27e98cb94';
// Declaration metadata may accompany ST. Raw arrays still participate in strict evidence/version checks.
const supportedStParts=(parts:unknown)=>equal(parts,[ST_PART])||equal(parts,[VAR_DECL_PART,ST_PART])||equal(parts,[ST_PART,VAR_DECL_PART]);
const METHOD_NATIVE='f8a58466-d7f6-439f-bbb8-d4600e41d099';
const plainFb=(d:string)=>/^\s*FUNCTION_BLOCK\s+[A-Za-z_][A-Za-z0-9_]*\s*(?=VAR(?:_INPUT|_OUTPUT|_IN_OUT)?\b|$)/i.test(declarationCode(d)??'');

export function residentMethodParent(state:any,oid:string,aid:string,allowFolder=false){
 const parent=residentObject(state,oid,aid,true,allowFolder);
 if(parent.objectType!=='function_block'||!plainFb(parent.declaration))throw Error('Method requires a plain ST FUNCTION_BLOCK');
 return parent;
}
export function residentMethod(state:any,oid:string,aid:string,explicit=true){
 const r=state.nodes[oid],nodes=Object.values<any>(state.nodes);
 if(!r||r.applicationId!==aid||r.nativeTypeId!==METHOD_NATIVE||!supportedStParts(r.embeddedObjectTypes)||typeof r.declaration!=='string'||typeof r.implementation!=='string'||nodes.some(n=>n.parentId===oid))throw Error('Expected native leaf ST Method');
 const parent=residentMethodParent(state,r.parentId,aid,explicit),h=methodHeader(r.declaration,explicit),name=r.path.at(-1);
 if(!h||h.name.toLowerCase()!==name?.toLowerCase()||!equal(r.path.slice(0,-1),parent.path)||nodes.filter(n=>n.parentId===r.parentId&&n.path.at(-1)?.toLowerCase()===name.toLowerCase()).length!==1)throw Error('Method header, path or sibling name differs');
 return {objectId:oid,applicationId:aid,path:r.path,parentId:r.parentId,parentPath:parent.path,nativeTypeId:r.nativeTypeId,embeddedObjectTypes:r.embeddedObjectTypes,language:'ST',objectType:'method',hasImplementation:true,declaration:r.declaration,implementation:r.implementation,contentHash:codeHash(r.declaration,r.implementation),access:h.access,methodReturnType:h.returnType,methodMetadataSource:'native-method-type-parent-and-declaration-header'};
}
export function residentPropertyTree(state:any,pid:string,aid:string,factory=false){
 const p=state.nodes[pid],nodes=Object.values<any>(state.nodes);
 const fb=residentMethodParent(state,p.parentId,aid,!factory),h=propertyHeader(p.declaration??'',!factory);
 if(p.applicationId!==aid||p.nativeTypeId!==PROPERTY_NATIVE||p.implementation!==null||p.embeddedObjectTypes.length!==0||
    !h||h.name.toLowerCase()!==p.path.at(-1)?.toLowerCase()||!equal(p.path.slice(0,-1),fb.path)||
    nodes.filter(n=>n.parentId===p.parentId&&n.path.at(-1)?.toLowerCase()===h.name.toLowerCase()).length!==1)throw Error('Property header, parent or sibling identity differs');
 const children=nodes.filter(n=>n.parentId===pid).sort((a,b)=>a.objectId.localeCompare(b.objectId));
 const roles=children.map(n=>n.path.at(-1)).sort(),readOnly=equal(roles,['Get']);
 if(!readOnly&&!equal(roles,['Get','Set']))throw Error('Expected Get or Get and Set on a native Property');
 const accessors=children.map(n=>{
  if(n.applicationId!==aid||n.nativeTypeId!==ACCESSOR_NATIVE||!equal(n.path.slice(0,-1),p.path)||!supportedStParts(n.embeddedObjectTypes)||
    typeof n.declaration!=='string'||typeof n.implementation!=='string'||!getterDeclarationMatches(n.declaration)||nodes.some(x=>x.parentId===n.objectId))throw Error('Accessor native ST, path or source differs');
  if(factory&&(n.declaration.replace(/\r\n?/g,'\n')!=='VAR\nEND_VAR\n'||n.implementation!==''))throw Error('Factory accessor is not empty default text');
  return {objectId:n.objectId,parentId:pid,nativeTypeId:ACCESSOR_NATIVE,name:n.path.at(-1),hasDeclaration:true,hasImplementation:true,embeddedObjectTypes:[...n.embeddedObjectTypes].sort(),childIds:[]};
 });
 return {propertyId:pid,scheme:readOnly?'fb-property-accessors-v1':'fb-property-accessors-v2',readOnly,accessors};
}
export function residentProperty(state:any,oid:string,aid:string){
 const r=state.nodes[oid],isProp=r.nativeTypeId===PROPERTY_NATIVE,pid=isProp?oid:r.parentId;
 const p=state.nodes[pid],structure=residentPropertyTree(state,pid,aid);
 const role=structure.accessors.find(x=>x.objectId===oid)?.name;
 if(!isProp&&!role)throw Error('Accessor is outside the verified Property');
 const implementation=isProp?'':r.implementation;
 return {objectId:oid,applicationId:aid,path:r.path,nativeTypeId:r.nativeTypeId,embeddedObjectTypes:r.embeddedObjectTypes,
  language:'ST',objectType:isProp?'property':role==='Get'?'property_get':'property_set',hasImplementation:!isProp,declaration:r.declaration,implementation,
  contentHash:codeHash(r.declaration,implementation),parentId:r.parentId,parentPath:r.path.slice(0,-1),fbId:p.parentId,
  propertyId:pid,propertyPath:p.path,propertyName:p.path.at(-1),propertyType:'DINT',access:'PUBLIC',readOnly:structure.readOnly,
  accessorVersion:residentHash(structure),accessorStructure:structure,propertyContentHash:codeHash(p.declaration,''),propertyMetadataSource:'native-property-accessor-tree-and-declaration'};
}
function readableObject(state:any,oid:string,aid:string){
 if([PROPERTY_NATIVE,ACCESSOR_NATIVE].includes(state.nodes[oid]?.nativeTypeId))return residentProperty(state,oid,aid);
 return state.nodes[oid]?.nativeTypeId===METHOD_NATIVE?residentMethod(state,oid,aid):residentObject(state,oid,aid,true,true);
}
export function movableResidentPou(state:any,oid:string,aid:string){
 const obj=residentObject(state,oid,aid,true,true);
 if(!obj.hasImplementation||!pouHeader(obj.declaration))throw Error('Expected a native ST POU with a complete header');
 for(const child of Object.values<any>(state.nodes).filter(n=>n.parentId===oid)){
  if(child.nativeTypeId===METHOD_NATIVE)residentMethod(state,child.objectId,aid);
  else if(child.nativeTypeId===PROPERTY_NATIVE)residentPropertyTree(state,child.objectId,aid);
  else throw Error('Unsupported child of the POU');
 }
 return obj;
}
export function residentEditTarget(state:any,a:any){
 if(a.objectType===undefined)return state.nodes[a.objectId]?.parentId===a.applicationId?residentObject(state,a.objectId,a.applicationId):movableResidentPou(state,a.objectId,a.applicationId);
 if(a.objectType==='property_get'||a.objectType==='property_set'){
  const obj=residentProperty(state,a.objectId,a.applicationId);
  if(obj.objectType!==a.objectType||a.fbId!==obj.fbId||a.parentId!==obj.propertyId||a.expectedPropertyHash!==obj.propertyContentHash||
     a.expectedAccessorVersion!==obj.accessorVersion||a.expectedSnapshot!==residentHash(residentDependencies(state))||!getterDeclarationMatches(a.declaration))throw Error('Accessor parent chain, version or declaration differs');
  return obj;
 }
 if(a.objectType!=='method')throw Error('Unsupported resident code edit object type');
 const obj=residentMethod(state,a.objectId,a.applicationId);
 if(a.parentId!==obj.parentId||!methodDeclarationMatches(obj.path.at(-1),a.declaration,obj.methodReturnType,obj.access))throw Error('Method edit changes the parent, name, access or return type');
 return obj;
}
export function residentObject(state:any,oid:string,aid:string,readChildren=false,allowFolder=false){
 const r=state.nodes[oid];
 if(r?.applicationId===aid&&r.parentId===aid&&state.applications.includes(aid)&&[STRUCT_NATIVE,'ffbfa93a-b94d-45fc-a329-229860183b1d'].includes(r.nativeTypeId)&&typeof r.declaration==='string'&&r.implementation===null&&r.embeddedObjectTypes.length===0&&!Object.values<any>(state.nodes).some(n=>n.parentId===oid)){
  const name=r.path.at(-1);
  if(!name||!equal(r.path.slice(0,-1),state.nodes[aid].path))throw Error('Declaration path differs from its Application');
  const objectType=r.nativeTypeId===STRUCT_NATIVE?['structure','enum','array'].find(kind=>declarationMatches(kind,name,r.declaration)):'gvl';
  if(!objectType)throw Error('Unsupported native DUT declaration');
  return {objectId:oid,applicationId:aid,path:r.path,nativeTypeId:r.nativeTypeId,embeddedObjectTypes:r.embeddedObjectTypes,language:'ST',objectType,hasImplementation:false,declaration:r.declaration,implementation:'',contentHash:codeHash(r.declaration,'')};
 }
 const parent=state.nodes[r?.parentId];
 if(!r||!parent||r.applicationId!==aid||!state.applications.includes(aid)||!equal(r.path.slice(0,-1),parent.path)||
    (r.parentId!==aid&&!(allowFolder&&parent.isFolder===true&&parent.nativeTypeId===FOLDER_NATIVE&&parent.parentId===aid&&parent.applicationId===aid&&equal(parent.path.slice(0,-1),state.nodes[aid].path)))||
    r.nativeTypeId!=='6f9dac99-8de1-4efc-8465-68ac443b7d08'||!supportedStParts(r.embeddedObjectTypes)||typeof r.declaration!=='string'||typeof r.implementation!=='string'||
    (Object.values<any>(state.nodes).some(n=>n.parentId===oid)&&!(readChildren&&plainFb(r.declaration))))throw Error('Not a supported ST POU under the selected Application');
 const {match:header}=pouHeaderParts(r.declaration);
 if(!header||header[2].toLowerCase()!==r.path.at(-1).toLowerCase())throw Error('POU declaration/name differs');
 return {objectId:oid,applicationId:aid,path:r.path,nativeTypeId:r.nativeTypeId,embeddedObjectTypes:r.embeddedObjectTypes,language:'ST',objectType:header[1].toLowerCase()==='function_block'?'function_block':'st_pou',hasImplementation:true,declaration:r.declaration,implementation:r.implementation,contentHash:codeHash(r.declaration,r.implementation)};
}
// Bind the two current native objects before using a source offset from the member planner.
export function residentInitializerPlan(state:any,obj:ReturnType<typeof residentObject>,a:any){
 if(!isMemberInitializerAction(a.action))return planResidentInitializer(obj,a,[]);
 const dut=residentObject(state,a.typeObjectId,a.applicationId),name=dut.path.at(-1);
 if(obj.objectType!=='gvl'||dut.objectType!=='structure'||dut.contentHash!==a.expectedTypeHash||
    !equal(dut.path.slice(0,-1),state.nodes[a.applicationId].path)||
    Object.values<any>(state.nodes).filter(n=>n.applicationId===a.applicationId&&n.path.at(-1)?.toLowerCase()===name.toLowerCase()).length!==1)
  throw Error('Current unique Application root GVL and STRUCT type binding required');
 structFields(dut.declaration,name);
 const plan=planMemberInitializerEdit(obj.declaration,dut.declaration,obj.path.at(-1),name,a);
 const start=rawDeclarationOffset(obj.declaration,plan.range.startOffset),end=start+plan.before.length;
 if(a.action==='add-member-initializer' ? obj.declaration[start]!==')' : obj.declaration.slice(start,end)!==plan.before)
  throw Error('Native member edit boundary differs');
 const declaration=obj.declaration.slice(0,start)+plan.after+obj.declaration.slice(end);
 return {declaration,patch:{start,before:plan.before,after:plan.after,declarationHash:digest(declaration)}};
}
// Stable completion envelope. Closed-session proofs validate the original
// producer's bound service verification, not today's business classification.
export async function verifyResidentCompletion(request:any,result:Reply,directory:string,identity:ProcessIdentity) {
 const data=result.data as any,e=data?.residentEvidence,completed=await readJson(path.join(directory,'completed.json'));
 if(result.operationId!==request.operationId||result.requestId!==request.requestId||e?.requestHash!==residentHash(request)||e?.launchId!==request.launchId||e?.sequence!==request.sequence||!equal(e?.processIdentity,{pid:identity.pid,startId:identity.startId})||e?.requestCompleted!==true||e?.ideExitRequested!==false||!equal(completed,{launchId:request.launchId,sequence:request.sequence,processIdentity:e.processIdentity,requestHash:e.requestHash,resultHash:residentHash(result)}))throw Error('Resident completion/request/instance binding differs');
 if(result.status!=='succeeded'){if(data?.recoverableRejection===true&&(result.status!=='conflict'||data.firstError?.dispatched!==false||data.secondaryErrors?.length!==0||await readJson(path.join(directory,'dispatch.json'))))throw Error('Unproven zero-dispatch rejection');return;}
 const ownSave=residentSaveCommands.has(request.command)&&request.savePolicy===SAVE_POLICY&&data.memoryModified===true;
 if(data.saved!==ownSave||data.saveCalls!==(ownSave?1:0)||data.closed!==false||data.reopened!==false||['closeCalls','exitCalls'].some(k=>data[k]!==0)||data.compileCalls!==(request.command==='build'?1:0)||data.sessionMode!=='resident')throw Error('Resident lifecycle evidence differs');
}
export async function verifyResidentResult(request:any,result:Reply,directory:string,identity:ProcessIdentity) {
 await verifyResidentCompletion(request,result,directory,identity);
 if(result.status!=='succeeded')return;
 const data=result.data as any;
 const before=await readJson(path.join(directory,'before.json'));if(pathKey(before?.state?.projectPath??'')!==pathKey(request.projectPath))throw Error('Snapshot belongs to another project');const deps=residentDependencies(before?.state),version=residentHash({dependencies:deps,diskHash:before.diskHash});
 if(before.diskHash!==request.diskHash)throw Error('Disk changed between dispatch and native read');
 let final=before.state,finalDeps=deps,finalDisk=before.diskHash;
 if(request.command==='build'){final=await verifyResidentBuild(request,data,directory,before,version);finalDeps=residentDependencies(final);}
 if(request.command==='libraries')await verifyResidentLibraries(request,result,directory,before);
 if(request.command==='catalog')await verifyResidentCatalog(result,directory,before);
 if(request.command==='structure')await verifyStructurePage(request,result,directory,before);
 if(request.command==='tasks'){
  const inventory=residentTaskInventory(before.state,request.args,await readJson(path.join(directory,'task-order.json')));
  if(Object.entries(inventory).some(([k,v])=>!equal(data[k],v))||data.configurationVersion!==taskConfigurationVersion(inventory)||
     data.memoryModified!==false)throw Error('Task query differs from native inventory');
 }
 if(request.command==='add_library'||request.command==='resolve_placeholder'||request.command==='clear_placeholder'){
  if(request.command==='clear_placeholder'||data.changed===true){
   const saved=await verifyAutomaticSave(request,data,directory);final=saved.state;finalDeps=residentDependencies(final);finalDisk=saved.diskHash;
  }else{
   const [checkpoint,pre,after,noop,dispatch,save]=await Promise.all(['checkpoint','predispatch','library-after','no-op','dispatch','save-call'].map(n=>readJson(path.join(directory,n+'.json'))));
   if(!equal(after,before))throw Error('Missing or changed final project state or disk during exact direct library confirmation');
   await verifyLibraryChange(request,before,after,directory,data,false);
   if(!equal(checkpoint,{request,state:before.state,diskHash:before.diskHash,residentVersion:version})||!equal(pre,before)||
      !equal(noop,{requestHash:residentHash(request),stateHash:residentHash(deps),unchanged:true})||dispatch||save||
      data.memoryModified!==false||data.persistedToProject!==false)throw Error('Exact managed reference was not a confirmed no-op');
  }
 }
 if(request.command==='task_create'||request.command==='task_call_append'||request.command==='task_call_replace'){
  const saved=await verifyAutomaticSave(request,data,directory);final=saved.state;finalDeps=residentDependencies(final);finalDisk=saved.diskHash;
  if(data.savedDiskHash!==finalDisk)throw Error('Saved task file differs');
 }
 if(request.command==='create_folder'||request.command==='move_object'||request.command==='task_update'){
  const a=request.args,moving=request.command==='move_object',task=request.command==='task_update';
  const unchanged=task?data.noOp===true:moving&&a.sourceParentId===a.targetParentId;
  if(a.expectedResidentVersion!==version||a.expectedDiskHash!==before.diskHash)throw Error('Write version differs');
  if(unchanged){
   if(task)await verifyTaskSetters(directory,[]);
   const [checkpoint,pre,noop,dispatch,saveCall]=await Promise.all(['checkpoint','predispatch','no-op','dispatch','save-call'].map(n=>readJson(path.join(directory,n+'.json'))));
   if(!equal(checkpoint,{request,state:before.state,diskHash:before.diskHash,residentVersion:version})||!equal(pre,before)||
     !equal(noop,{requestHash:residentHash(request),stateHash:residentHash(deps),unchanged:true})||dispatch||saveCall||data.memoryModified!==false||data.persistedToProject!==false)
    throw Error('Unchanged request was not a verified no-op');
  }else{
   const saved=await verifyAutomaticSave(request,data,directory);final=saved.state;finalDeps=residentDependencies(final);finalDisk=saved.diskHash;
  }
  const expected=task?verifyTaskUpdate(before.state,final,a,await readJson(path.join(directory,'task-order.json'))):verifyOrganizationChange(before.state,final,a,moving);
  if(Object.entries(expected).some(([k,v])=>!equal(data[k],v)))throw Error('Result differs from verified native state');
 }
 if(request.command==='add_struct_field'||request.command==='create_pou'||request.command==='create_declaration'||request.command==='create_method'||request.command==='create_property'){
  const saved=await verifyAutomaticSave(request,data,directory);final=saved.state;finalDeps=residentDependencies(final);finalDisk=saved.diskHash;
 }
 if(request.command==='change'||request.command==='set_initializer'){
  const a=request.args,obj=request.command==='change'?residentEditTarget(before.state,a):residentObject(before.state,a.objectId,a.applicationId);
  if(a.expectedResidentVersion!==version||a.expectedHash!==obj.contentHash)throw Error('Write target version differs');
  let unchanged:boolean;
  if(request.command==='set_initializer'){
   const plan=residentInitializerPlan(before.state,obj,a);
   if(a.expectedSnapshot!==residentHash(deps)||a.expectedDiskHash!==before.diskHash||!equal(a.literalPatch,plan.patch))throw Error('Initializer preconditions differ');
   unchanged=plan.declaration===obj.declaration;
  }else{
   if(!obj.hasImplementation||(!['method','property_get','property_set'].includes(obj.objectType)&&a.declaration!==obj.declaration)||(['property_get','property_set'].includes(a.objectType)&&a.expectedDiskHash!==before.diskHash)||typeof a.implementation!=='string')throw Error('Change preconditions differ');
   unchanged=a.implementation===obj.implementation&&a.declaration===obj.declaration;
  }
  if(unchanged){
   const [checkpoint,pre,noop,dispatch,saveCall]=await Promise.all(['checkpoint','predispatch','no-op','dispatch','save-call'].map(n=>readJson(path.join(directory,n+'.json'))));
   const fullState=request.command==='change'&&(['method','property_get','property_set'].includes(a.objectType)||before.state.nodes[a.objectId].parentId!==a.applicationId);
   if(!equal(checkpoint,{request,state:before.state,diskHash:before.diskHash,residentVersion:version})||!equal(residentDependencies(pre?.state),deps)||(fullState&&!equal(pre.state,before.state))||pre.diskHash!==before.diskHash||!equal(noop,{requestHash:residentHash(request),stateHash:residentHash(deps),unchanged:true})||dispatch||saveCall||data.noOp!==true||data.memoryModified!==false||data.persistedToProject!==false)throw Error('No-op evidence differs');
  }else{
   const saved=await verifyAutomaticSave(request,data,directory);final=saved.state;finalDeps=residentDependencies(final);finalDisk=saved.diskHash;
  }
 }
 if(data.snapshot!==residentHash(finalDeps)||data.residentVersion!==residentVersion(finalDeps,finalDisk)||data.diskHash!==finalDisk||data.projectHandle!==final.projectHandle)throw Error('Result state/version differs');
 const applications=before.state.applications.map((id:string)=>({applicationId:id,path:before.state.nodes[id].path}));
 const aid=request.args.applicationId??(applications.length===1?applications[0].applicationId:undefined);
 if(!aid||data.applicationId!==aid||!equal(data.applications,applications))throw Error('Application identity differs');
 if(['read','change','add_struct_field','set_initializer'].includes(request.command)){const obj=readableObject(final,request.args.objectId,aid);for(const [k,v] of Object.entries(obj))if(!equal(data[k],v))throw Error('Object result differs: '+k);}
 if(request.command==='create_pou'||request.command==='create_declaration'||request.command==='create_method'||request.command==='create_property'){
  const a=request.args,factory=await readJson(path.join(directory,'factory.json'));
  const obj=readableObject(final,factory.objectId,aid);
  const accessors:Record<string,unknown>={};
  if(request.command==='create_property'){
   for(const r of residentPropertyTree(final,factory.objectId,aid).accessors)
    accessors[r.name==='Get'?'getter':'setter']=residentProperty(final,r.objectId,aid);
   if(!('setter' in accessors)&&data.setter!==undefined)throw Error('Unexpected Set in read-only result');
  }
  const expected={...obj,created:true,name:a.name,parentId:a.parentId,beforeSnapshot:a.expectedSnapshot,...(request.command==='create_pou'?{pouType:a.pouType,pouTypeSource:'native-pou-type-id-and-declaration-header'}:request.command==='create_property'?{beforeParentHash:a.expectedParentHash,...accessors}:request.command==='create_method'?{beforeParentHash:a.expectedParentHash}:{objectType:a.objectType})};
  if((request.command==='create_pou'&&data.returnType!==a.returnType)||Object.entries(expected).some(([key,value])=>!equal(data[key],value)))throw Error('Created object result differs from its verified native identity');
 }
 if(request.command==='list'){
  const rows:any[]=[],excluded:any[]=[];for(const id of Object.keys(before.state.nodes).sort()){const r=before.state.nodes[id];if(r.applicationId!==aid)continue;try{rows.push(readableObject(before.state,id,aid));}catch{excluded.push({objectId:id,path:r.path});}}
  if(!Array.isArray(data.excluded)||!equal(data.excluded.map((r:any)=>({objectId:r.objectId,path:r.path})),excluded)||data.excluded.some((r:any)=>typeof r.reason!=='string'||!r.reason))throw Error('Excluded object coverage differs');
  const offset=request.args.offset??0,limit=request.args.limit??50,selected=rows.slice(offset,offset+limit).map(({declaration,implementation,...r})=>r);
  if((offset&&!request.args.expectedResidentVersion)||(request.args.expectedResidentVersion&&request.args.expectedResidentVersion!==version)||!equal(data.objects,selected)||data.total!==rows.length||data.complete!==true||data.nextOffset!==(offset+selected.length<rows.length?offset+selected.length:null))throw Error('List coverage/pagination differs');
 }

}

export class ResidentChannel {
 private originalFileId?:string;
 private child?:ChildProcess;private identity?:ProcessIdentity;private root?:string;private launchId?:string;private project?:string;private sequence=0;
 private failure?:unknown;private exited=false;private exitObservation?:Promise<void>;private observationSettled=false;private exitRecord?:any;private busy=false;
 constructor(private config:Config,private productRoot:string,private hooks:{spawn?:typeof spawn;probe?:ProcessProbe;occupancy?:()=>Promise<void>}={}){}
 owned(){return !!this.child;}
 async observe(){if(this.child)await this.exitObservation;}
 async assertReleaseReady(){
  if(!this.child)return;
  const fail=()=>new DomainError('conflict','RESIDENT_LEASE_RETAINED','原IDE正常退出及取证未完整确认；不关闭、保存或释放');
  if(this.busy||this.failure||!this.exited||!this.observationSettled||!this.identity||!this.root||!this.exitRecord)throw fail();
  const [start,exit]=await Promise.all([readJson(path.join(this.root,'process-start.json')),readJson(path.join(this.root,'process-exit.json'))]);
  if(start?.launchId!==this.launchId||!equal(start.processIdentity,this.identity)||!equal(exit,this.exitRecord)||
   exit?.launchId!==this.launchId||exit?.pid!==this.identity.pid||!equal(exit?.processIdentity,this.identity)||exit?.code!==0||exit?.signal!==null||
   exit?.lastSequence!==this.sequence||!Number.isFinite(Date.parse(exit?.at??'')))throw fail();
  // Retain child/ownership: a normal exit permits lease release only during
  // server shutdown, never batch fallback, relaunch or cross-service takeover.
 }
 private async live(){
  if(this.failure)throw this.failure;
  if(this.exited||!this.child?.pid||!this.identity)throw new DomainError('unknown','RESIDENT_INSTANCE_LOST','原IDE实例无法确认；不重开或重放');
  const p=await(this.hooks.probe??probeProcess)(this.child.pid);
  // A process event can arrive while the independent identity probe awaits.
  if(this.failure)throw this.failure;
  if(this.exited||p.state!=='running'||!sameProcess(p.identity,this.identity))throw new DomainError('unknown','RESIDENT_INSTANCE_CHANGED','原IDE创建身份或运行状态不符');
 }
 private async wait(file:string,deadline:number,tick?:()=>Promise<void>){for(;;){await this.live();const fail=await readJson(path.join(this.root!,'first-error.json'));if(fail)throw new DomainError('unknown','RESIDENT_NATIVE_ERROR',JSON.stringify(fail));const value=await readJson(file);if(value)return value;if(tick)await tick();if(await readJson(path.join(this.root!,'receiver-stopped.json')))throw new DomainError('unknown','RESIDENT_RECEIVER_STOPPED','原接收器已停止，保留现场');if(Date.now()>=deadline)throw new DomainError('unknown','RESIDENT_TIMEOUT','本次请求超时，停止派发；不关闭或重放');await new Promise(r=>setTimeout(r,50));}}
 private async launch(request:BridgeRequest,onStart:ResidentStart,ownerIdentity:ProcessIdentity|undefined){
  const {projectPath:project,operationId,requestId,requestFingerprint}=request;
  const leases=request.args.residentLeases;
  if(!ownerIdentity||!requestId||!requestFingerprint||leases?.length!==2)throw Error('First resident request ownership is incomplete');
  if(this.config.noUI)throw new DomainError('unsupported','RESIDENT_REQUIRES_UI','此原生主线程入口需要UI宿主；不自动降级');
  if(this.hooks.occupancy)await this.hooks.occupancy();else {
   if(process.platform!=='win32')throw new DomainError('unsupported','RESIDENT_WINDOWS_ONLY','当前限定本机Windows原生接口');
   const r=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',"@(Get-Process -Name InoProShop -ErrorAction SilentlyContinue).Count"],{windowsHide:true});
   if(r.stdout.trim()!=='0')throw new DomainError('conflict','RESIDENT_IDE_BUSY','已有IDE实例，不能接管或并行启动');
  }
  const original=await fs.stat(project,{bigint:true});this.originalFileId=`${original.dev}:${original.ino}`;
  this.launchId=randomUUID();this.root=path.join(this.config.dataDir,'resident',this.launchId);this.project=project;await fs.mkdir(this.root,{recursive:true});
  const corePath=path.join(this.productRoot,'bridge','resident_core.py'),script=path.join(this.productRoot,'bridge','resident_host.py');
  const intent={directory:this.root,projectPath:project,originalFileId:this.originalFileId,launchId:this.launchId,corePath,coreHash:digest(await fs.readFile(corePath)),libraryReaderHash:digest(await fs.readFile(path.join(path.dirname(corePath),'library_reference.py'))),scriptHash:digest(await fs.readFile(script)),deadlineUtc:new Date(Date.now()+this.config.timeoutMs).toISOString(),
   firstRequest:{operationId,requestId,requestFingerprint,ownerIdentity,leases}};
  const intentPath=path.join(this.root,'intent.json');await exclusiveJson(intentPath,intent);
  await onStart(undefined,this.launchId);
  const option=(k:string,v:string)=>{if(/["\r\n]/.test(v))throw Error('Invalid launch path');return process.platform==='win32'?`--${k}="${v}"`:`--${k}=${v}`;};
  const out=await fs.open(path.join(this.root,'stdout.log'),'wx'),err=await fs.open(path.join(this.root,'stderr.log'),'wx');
  try{this.child=(this.hooks.spawn??spawn)(this.config.executable,[option('profile',this.config.profile),option('runscript',script)],{cwd:path.dirname(this.config.executable),shell:false,windowsHide:true,windowsVerbatimArguments:process.platform==='win32',env:{...process.env,INOPRO_RESIDENT_REQUEST:intentPath},stdio:['ignore',out.fd,err.fd]});}
  catch(e){await Promise.allSettled([out.close(),err.close()]);throw e;}
  // Install handlers synchronously after spawn, before any cleanup await.
  this.exitObservation=new Promise<void>(resolve=>{
   const publications:Promise<void>[]=[];
   const record=(name:string,value:unknown)=>{const pending=exclusiveJson(path.join(this.root!,name),value).catch(e=>{this.failure??=e;});publications.push(pending);return pending;};
   const finish=()=>{void Promise.allSettled(publications).then(()=>{this.observationSettled=true;resolve();});};
   this.child!.once('error',e=>{this.failure??=new DomainError('unknown','RESIDENT_PROCESS_ERROR',e.message);
    record('process-error.json',{launchId:this.launchId,pid:this.child!.pid??null,error:errorDetails(e)});if(!this.child!.pid)finish();});
   this.child!.once('exit',(code,signal)=>{this.exited=true;
    this.exitRecord={launchId:this.launchId,pid:this.child!.pid,processIdentity:this.identity??null,code,signal:signal??null,at:new Date().toISOString(),lastSequence:this.sequence};
    record('process-exit.json',this.exitRecord);finish();});
   this.child!.once('close',()=>{if(!this.exited){this.failure??=new DomainError('unknown','RESIDENT_EXIT_MISSING','close without exit event');
    record('process-close-without-exit.json',{launchId:this.launchId,pid:this.child!.pid??null,processIdentity:this.identity??null,exitCode:null,exitConfirmed:false,error:errorDetails(this.failure)});finish();}});
  });
  const logs=await Promise.allSettled([out.close(),err.close()]);const logError=logs.find(r=>r.status==='rejected');
  if(logError?.status==='rejected'){const first=this.failure??logError.reason;this.failure??=first;try{await exclusiveJson(path.join(this.root!,'log-close-error.json'),{first:errorDetails(first),cleanup:errorDetails(logError.reason)});}catch{};throw first;}
  const observation=this.child.pid?await(this.hooks.probe??probeProcess)(this.child.pid):null;
  if(observation?.state!=='running'||!validProcessIdentity(observation.identity,this.child.pid!)||this.exited)throw new DomainError('unknown','RESIDENT_START_MISSING','原生进程创建身份不可确认');
  this.identity=observation.identity;await exclusiveJson(path.join(this.root,'process-start.json'),{launchId:this.launchId,processIdentity:this.identity,entry:script,scriptHash:intent.scriptHash,coreHash:intent.coreHash});
  await onStart(this.identity.pid,this.launchId);
  const ready=await this.wait(path.join(this.root,'ready.json'),Date.now()+this.config.timeoutMs);
  if(ready.launchId!==this.launchId||!equal(ready.processIdentity,{pid:this.identity.pid,startId:this.identity.startId})||ready.state?.startup!==false)throw Error('Native readiness binding differs');
 }
 async execute(request:BridgeRequest,directory:string,onStart:ResidentStart,ownerIdentity:ProcessIdentity|undefined):Promise<Reply>{
  if(this.busy)throw new DomainError('conflict','RESIDENT_BUSY','已有串行请求，不能并行派发');this.busy=true;
  try{
   const first=!this.child;
   if(first){if(request.command!=='inspect')throw new DomainError('conflict','RESIDENT_NOT_OPEN','需要本服务明确打开resident工程');await this.launch(request,onStart,ownerIdentity);}
   if(pathKey(request.projectPath)!==pathKey(this.project!))throw new DomainError('conflict','RESIDENT_PROJECT_SWITCH','当前工程仍保留，首版不切换工程');
   await this.live();
   if(!first)await onStart(this.identity!.pid,this.launchId!);
   await fs.mkdir(directory,{recursive:true});
   const initialDisk=await residentDisk(request.projectPath),{fileIdentity,diskHash}=initialDisk;
   if(request.command==='add_library'||request.command==='resolve_placeholder'||request.command==='clear_placeholder')
    await verifyLibrarySources({...request,sequence:this.sequence+1,fileIdentity},directory,this.launchId!,this.identity!);
   if(request.fileGuard){
    if(fileIdentity!==request.fileGuard.expectedFileIdentity||diskHash!==request.fileGuard.expectedDiskHash)
     throw new DomainError('conflict','PROJECT_FILE_CHANGED','新开请求派发前，工程文件身份或保存版本已变化');
    await guardSavedFileReopen(request.projectPath);
   }
   if(fileIdentity!==this.originalFileId)throw new DomainError('conflict','RESIDENT_FILE_REPLACED','原工程文件身份跨请求变化，停止此会话');
   const envelope={...request,directory,launchId:this.launchId,sequence:++this.sequence,diskHash,fileIdentity,
    ...(residentSaveCommands.has(request.command)?{savePolicy:SAVE_POLICY,initialDisk}:{}),deadlineUtc:new Date(Date.now()+this.config.timeoutMs).toISOString(),leases:request.args.residentLeases};
   await exclusiveJson(path.join(directory,'request.json'),envelope);await publishQueue(path.join(this.root!,'request-'+this.sequence+'.json'),envelope);
   let authorized=false;
   const authorize=async()=>{
    if(!residentSaveCommands.has(request.command)||authorized)return;
    const ready=await readJson(path.join(directory,'save-ready.json'));if(!ready)return;
    const written=await verifyWrittenState(envelope,directory);
    if(!equal(ready,saveReady(envelope,written)))throw Error('Save-ready binding differs');
    for(const lease of envelope.leases??[])if(digest(await fs.readFile(lease.path))!==lease.sha256)throw Error('Lease changed before save');
    const image=await residentDisk(request.projectPath);
    if(!equal(image,initialDisk))throw Error('Original disk identity/version changed before save');
    await this.live();
    await exclusiveJson(path.join(directory,'save-authorization.json'),saveAuthorization(envelope,ready,image));authorized=true;
   };
   const result=replySchema.parse(await this.wait(path.join(directory,'result.json'),Date.now()+this.config.timeoutMs,authorize));
   await this.wait(path.join(directory,'completed.json'),Date.now()+this.config.timeoutMs);
   try{
    await verifyResidentResult(envelope,result,directory,this.identity!);
    if(result.status==='succeeded'&&result.data?.saved===true&&!authorized)throw Error('Save occurred without this service authorization');
   }catch(first){
    try{await exclusiveJson(path.join(directory,'service-verification-failed.json'),{requestHash:residentHash(envelope),resultHash:residentHash(result),firstError:errorDetails(first)});}
    catch(secondary){try{await exclusiveJson(path.join(this.root!,'verification-publication-error.json'),{sequence:this.sequence,firstError:errorDetails(first),publicationError:errorDetails(secondary)});}catch{};}
    throw first;
   }
   await this.live();
   const finalDisk=await residentDisk(request.projectPath),saved=result.status==='succeeded'&&result.data?.saved===true;
   if(saved){
    if(finalDisk.diskHash!==result.data?.diskHash||finalDisk.diskHash===initialDisk.diskHash)throw Error('Saved final file version differs');
    await exclusiveJson(path.join(directory,'saved-channel-accepted.json'),{scheme:SAVE_POLICY,requestHash:residentHash(envelope),receiptHash:residentHash(result.data?.saveReceipt),beforeDisk:initialDisk,afterDisk:finalDisk});
   }else if(result.status==='succeeded'&&!equal(finalDisk,initialDisk))throw Error('File changed during read/no-op request');
   await exclusiveJson(path.join(directory,'service-verification.json'),{passed:true,launchId:this.launchId,sequence:this.sequence,requestHash:residentHash(envelope),resultHash:residentHash(result),processIdentity:this.identity,processState:'running',exitRequiredForRequest:false,diskHash:finalDisk.diskHash});
   // Disk observation and evidence publication above are asynchronous. Reject
   // an exit already observed before returning; do not wait for a future exit.
   await this.live();
   if(saved)this.originalFileId=finalDisk.fileIdentity;
   if(result.status!=='succeeded'&&result.data?.recoverableRejection!==true)this.failure=new DomainError('unknown','RESIDENT_STOPPED','原请求未成功；此会话停止后续派发');return result;
  }catch(e:any){if(this.child){this.failure??=e;try{await exclusiveJson(path.join(this.root!,'stop.json'),{error:errorDetails(e),sequence:this.sequence,save:false,close:false});}catch{};}throw e instanceof DomainError?e:new DomainError('unknown','RESIDENT_EVIDENCE_ERROR',e.message);}
  finally{this.busy=false;}
 }
}
