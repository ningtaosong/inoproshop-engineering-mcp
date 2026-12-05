import path from 'node:path';
import {pouDeclarationMatches,declarationMatches,arrayBounds,propertyHeader,getterDeclarationMatches,methodDeclarationMatches} from './contracts.js';
import {readJson,codeHash} from './storage.js';
import {residentHash,residentDependencies,residentVersion,residentObject,residentMethod,residentMethodParent,residentPropertyTree,residentEditTarget,residentInitializerPlan} from './resident.js';
import {buildStateView} from './resident-build.js';
import {planStructField,applyStructInsertion} from './struct-field.js';
import {verifyOrganizationChange} from './resident-organization.js';
import {verifyLibraryChange} from './resident-libraries.js';
import {verifyTaskBinding,verifyTaskSetters,verifyTaskUpdate} from './resident-tasks.js';

export const SAVE_POLICY='resident-confirmed-change-save-v1';
const equal=(a:unknown,b:unknown)=>residentHash(a)===residentHash(b);
export const saveReady=(request:any,state:any)=>({scheme:SAVE_POLICY,requestHash:residentHash(request),beforeDisk:request.initialDisk,
 projectPath:state.projectPath,projectHandle:state.projectHandle,stateHash:residentHash(buildStateView(state))});
export const saveAuthorization=(request:any,ready:any,image:any)=>({scheme:SAVE_POLICY,requestHash:residentHash(request),readyHash:residentHash(ready),beforeDisk:image});

// Independent verification before authorizing public save. Only the specified
// source edit or one requested root object addition may change the snapshot.
export async function verifyWrittenState(request:any,directory:string,resultData?:any) {
 const [before,checkpoint,pre,dispatch,after,check]=await Promise.all(['before','checkpoint','predispatch','dispatch','after','verification'].map(n=>readJson(path.join(directory,n+'.json'))));
 const deps=residentDependencies(before?.state),version=residentVersion(deps,before.diskHash),a=request.args;
 if(request.savePolicy!==SAVE_POLICY||request.initialDisk?.diskHash!==request.diskHash||request.initialDisk?.fileIdentity!==request.fileIdentity||before.diskHash!==request.diskHash||a.expectedResidentVersion!==version)throw Error('Save write request/baseline differs');
 let expected=structuredClone(deps),action:string,insertion:any;
 if(request.command==='add_library'||request.command==='resolve_placeholder'||request.command==='clear_placeholder'){
  if(!equal(pre,before))throw Error('Direct library write baseline changed before dispatch');
  await verifyLibraryChange(request,before,after,directory,resultData,true);
  expected=residentDependencies(after.state);action=request.command==='add_library'?'add-library':request.command==='clear_placeholder'?'clear-placeholder':'resolve-placeholder';
 }else if(request.command==='task_create'||request.command==='task_call_append'||request.command==='task_call_replace'){
  if(a.expectedDiskHash!==before.diskHash||!equal(pre?.state,before.state))throw Error('Task binding preconditions differ');
  const binding=await verifyTaskBinding(before.state,after.state,a,directory,request.command);
  if(resultData&&Object.entries(binding).some(([k,v])=>!equal(resultData[k],v)))throw Error('Task binding result differs');
  expected=residentDependencies(after.state);action=request.command==='task_create'?'create-task':request.command==='task_call_replace'?'replace-task-call':'append-task-call';
 }else if(request.command==='task_update'){
  const update=verifyTaskUpdate(before.state,after.state,a,await readJson(path.join(directory,'task-order.json')));
  if(a.expectedDiskHash!==before.diskHash||!equal(pre?.state,before.state)||!update.changed)throw Error('Task save preconditions differ');
  await verifyTaskSetters(directory,update.actions);
  expected=residentDependencies(after.state);action='update-task-config';
 }else if(request.command==='create_folder'||request.command==='move_object'){
  const moving=request.command==='move_object';
  if(a.expectedDiskHash!==before.diskHash||!equal(pre?.state,before.state)||!verifyOrganizationChange(before.state,after.state,a,moving).changed)
   throw Error('Organization save preconditions differ');
  expected=residentDependencies(after.state);action=moving?'move-object':'create-folder';
 }else if(request.command==='create_property'){
  const fb=residentMethodParent(before.state,a.parentId,a.applicationId),h=propertyHeader(a.declaration,true);
  const writable=a.propertyMode==='read-write';
  if(a.expectedSnapshot!==residentHash(deps)||a.expectedDiskHash!==before.diskHash||a.expectedParentHash!==fb.contentHash||
     ![undefined,'read-only','read-write'].includes(a.propertyMode)||a.access!=='PUBLIC'||a.propertyType!=='DINT'||!h||h.name.toLowerCase()!==a.name.toLowerCase()||
     (writable?typeof a.setDeclaration!=='string'||!getterDeclarationMatches(a.setDeclaration)||typeof a.setImplementation!=='string':'setImplementation' in a||'setDeclaration' in a)||
     !getterDeclarationMatches(a.getDeclaration)||typeof a.getImplementation!=='string'||
     Object.values<any>(before.state.nodes).some(n=>n.parentId===a.parentId&&n.path.at(-1)?.toLowerCase()===a.name.toLowerCase()))throw Error('Property creation target or versions differ');
  const {state,objectId}=await readJson(path.join(directory,'factory.json'));
  residentDependencies(state);
  const p=state.nodes[objectId],tree=residentPropertyTree(state,objectId,a.applicationId,true);
  if(p.parentId!==a.parentId||!equal(p.path,[...fb.path,a.name]))throw Error('Property factory parent differs');
  const nodes={...before.state.nodes};
  for(const id of [objectId,...tree.accessors.map(r=>r.objectId)]){
   const n=state.nodes[id];
   if(id in nodes||!equal(Object.keys(n).sort(),['applicationId','declaration','embeddedObjectTypes','implementation','nativeTypeId','objectId','parentId','path']))throw Error('Unexpected factory node');
   nodes[id]=n;
  }
  if(!equal(pre.state,before.state)||!equal(state,{...before.state,nodes}))throw Error('Property factory changed other state');
  const setter=tree.accessors.find(r=>r.name==='Set')?.objectId??null;
  const intent=await readJson(path.join(directory,'accessor-removal-intent.json'));
  const cleanup=await readJson(path.join(directory,'accessor-cleanup.json'));
  if(writable){
   if(!setter||intent||cleanup)throw Error('Writable Property requires both original accessors without removal');
   nodes[setter]={...nodes[setter],declaration:a.setDeclaration,implementation:a.setImplementation};
   expected.nodes[setter]=nodes[setter];
  }else if(setter){
   if(!equal(intent,{propertyId:objectId,setId:setter,requestHash:residentHash(request)}))throw Error('Default Set removal binding differs');
   delete nodes[setter];
  }else if(intent)throw Error('Unexpected default Set removal intent');
  if(!writable&&!equal(cleanup,{state:{...before.state,nodes},removedSetId:setter}))throw Error('Default Set cleanup changed other state');
  const getter=tree.accessors.find(r=>r.name==='Get')!.objectId;
  nodes[objectId]={...p,declaration:a.declaration};nodes[getter]={...nodes[getter],declaration:a.getDeclaration,implementation:a.getImplementation};
  if(!equal(after.state,{...before.state,nodes}))throw Error('Property or accessor write changed other state');
  expected.nodes[objectId]=nodes[objectId];expected.nodes[getter]=nodes[getter];action='create-property';
 }else if(request.command==='create_pou'||request.command==='create_declaration'||request.command==='create_method'){
  const isPou=request.command==='create_pou',isMethod=request.command==='create_method';
  const {state,objectId}=await readJson(path.join(directory,'factory.json'));
  const parent=before.state.nodes[a.parentId];
  if(!parent||a.expectedSnapshot!==residentHash(deps)||before.state.nodes[objectId])throw Error('Factory target or snapshot differs');
  if(isMethod){
   const obj=residentMethod(state,objectId,a.applicationId,false),fb=residentMethodParent(before.state,a.parentId,a.applicationId);
   if(obj.parentId!==a.parentId||!equal(obj.path,[...fb.path,a.name])||obj.methodReturnType!==a.returnType||fb.contentHash!==a.expectedParentHash||before.diskHash!==a.expectedDiskHash||
      !methodDeclarationMatches(a.name,a.declaration,a.returnType,a.access)||Object.values<any>(before.state.nodes).some(n=>n.parentId===a.parentId&&n.path.at(-1)?.toLowerCase()===a.name.toLowerCase()))throw Error('Method factory, parent version or direct child namespace differs');
  }else{
   const obj=residentObject(state,objectId,a.applicationId);
   if(!equal(obj.path,[...parent.path,a.name]))throw Error('Factory target path differs');
   const collision=Object.values<any>(before.state.nodes).some(n=>n.nativeTypeId!=='f8a58466-d7f6-439f-bbb8-d4600e41d099'&&n.path.at(-1)?.toLowerCase()===a.name.toLowerCase()&&(n.applicationId===a.applicationId||n.applicationId===null&&n.declaration!==null));
   if(a.parentId!==a.applicationId||collision)throw Error('Factory target or snapshot differs');
   if(isPou){
    if(!obj.hasImplementation||!pouDeclarationMatches(a.pouType,a.name,obj.declaration,a.returnType)||!pouDeclarationMatches(a.pouType,a.name,a.declaration,a.returnType))throw Error('POU factory header differs');
   }else if(obj.objectType!==a.objectType||!declarationMatches(a.objectType,a.name,a.declaration,true)||!declarationMatches(a.objectType,a.name,obj.declaration)||
     a.objectType==='array'&&!equal(arrayBounds(a.name,a.declaration),arrayBounds(a.name,obj.declaration)))throw Error('Declaration factory kind or array bounds differ');
  }
  const node=state.nodes[objectId];
  if(!equal(Object.keys(node).sort(),['applicationId','declaration','embeddedObjectTypes','implementation','nativeTypeId','objectId','parentId','path']))throw Error('Unexpected created node fields');
  const factoryState={...before.state,nodes:{...before.state.nodes,[objectId]:node}};
  const written={...node,declaration:a.declaration,implementation:isPou||isMethod?a.implementation:null};
  if(!equal(pre.state,before.state)||!equal(state,factoryState)||!equal(after.state,{...before.state,nodes:{...before.state.nodes,[objectId]:written}}))throw Error('Creation changed other project state');
  action=isMethod?'create-method':isPou?'create-pou':'create-declaration';expected.nodes[objectId]=written;
 }else{
  const object=request.command==='change'?residentEditTarget(before.state,a):residentObject(before.state,a.objectId,a.applicationId);
  if(a.expectedHash!==object.contentHash)throw Error('Save target content differs');
  if(request.command==='add_struct_field'){
   if(object.objectType!=='structure'||a.expectedSnapshot!==residentHash(deps)||a.expectedDiskHash!==before.diskHash)throw Error('Struct target/version differs');
   const plan=planStructField(object.declaration,object.path.at(-1),a);
   insertion={...plan.range,text:plan.after};action='add-struct-field';
   expected.nodes[a.objectId].declaration=applyStructInsertion(object.declaration,plan.declaration,insertion);
  }else if(request.command==='set_initializer'){
   const plan=residentInitializerPlan(before.state,object,a);
   if(a.expectedSnapshot!==residentHash(deps)||a.expectedDiskHash!==before.diskHash||!equal(plan.patch,a.literalPatch)||plan.declaration===object.declaration)throw Error('Initializer write plan differs');
   action=a.action;expected.nodes[a.objectId].declaration=plan.declaration;
  }else if(request.command==='change'&&['method','property_get','property_set'].includes(object.objectType)){
   if(a.objectType!=='method'&&a.expectedDiskHash!==before.diskHash)throw Error('Get disk version differs');
   if(typeof a.implementation!=='string'||(object.declaration===a.declaration&&object.implementation===a.implementation))throw Error('Method save requires changed source');
   const node={...before.state.nodes[a.objectId],declaration:a.declaration,implementation:a.implementation};
   if(!equal(pre.state,before.state)||!equal(after.state,{...before.state,nodes:{...before.state.nodes,[a.objectId]:node}}))throw Error('Method edit changed other project state');
   expected.nodes[a.objectId]=node;action=object.objectType==='method'?'replace-method-text':object.objectType==='property_get'?'replace-get-text':'replace-set-text';
  }else if(request.command==='change'&&object.hasImplementation&&a.declaration===object.declaration&&typeof a.implementation==='string'&&a.implementation!==object.implementation){
   action='replace-implementation';expected.nodes[a.objectId].implementation=a.implementation;
   if(before.state.nodes[a.objectId].parentId!==a.applicationId&&(!equal(pre.state,before.state)||!equal(after.state,{...before.state,nodes:{...before.state.nodes,[a.objectId]:expected.nodes[a.objectId]}})))throw Error('Folder POU edit changed other state');
  }else throw Error('Unsupported resident write');
 }
 if(!equal(checkpoint,{request,state:before.state,diskHash:before.diskHash,residentVersion:version})||!equal(residentDependencies(pre?.state),deps)||pre.diskHash!==before.diskHash||!equal(dispatch,{operationId:request.operationId,requestId:request.requestId,action,...(insertion?{insertion}:{})}))throw Error('Save checkpoint/predispatch differs');
 const actual=residentDependencies(after?.state);
 if(after.diskHash!==before.diskHash||!equal(expected,actual)||!equal(check,{equal:true,expected,actual}))throw Error('Written state cannot authorize save');
 return after.state;
}

export async function verifyAutomaticSave(request:any,data:any,directory:string) {
 const written=await verifyWrittenState(request,directory,data);
 const [ready,authorization,call,returned,first,second,receipt]=await Promise.all(['save-ready','save-authorization','save-call','save-returned','save-read-first','save-read-second','save-receipt'].map(n=>readJson(path.join(directory,n+'.json'))));
 if(!equal(ready,saveReady(request,written))||!equal(authorization,saveAuthorization(request,ready,request.initialDisk))||
  !equal(call,{requestHash:residentHash(request),authorizationHash:residentHash(authorization),projectHandle:written.projectHandle,projectPath:written.projectPath,method:'ScriptProject.save',attempt:1})||
  !equal(returned,{requestHash:residentHash(request),callHash:residentHash(call),returned:true}))throw Error('Public save dispatch/return evidence differs');
 const stateView=buildStateView(written);
 const taskBinding=request.command==='task_create'||request.command==='task_call_append'||request.command==='task_call_replace';
 const library=request.command==='add_library'||request.command==='resolve_placeholder'||request.command==='clear_placeholder';
 const libraryEvidence=library?await readJson(path.join(directory,request.command==='add_library'?'library-added.json':request.command==='clear_placeholder'?'library-cleared.json':'library-resolved.json')):undefined;
 const taskContext=taskBinding?await readJson(path.join(directory,'task-context.json')):undefined;
 for(const value of [first,second]) {
  if(value?.dirtyBefore!==false||value?.dirtyAfter!==false||typeof value.diskHash!=='string'||!/^[0-9a-f]{64}$/.test(value.diskHash)||value.diskHash===request.diskHash||!equal(buildStateView(value.state),stateView))throw Error('Saved current readback/dirty/file evidence differs');
  if((request.command==='task_update'||taskBinding)&&!equal(value.state,written))throw Error('Saved task state or open project ownership differs');
  if(library&&(!equal(value.state,written)||!equal(value.libraryEvidence,{...libraryEvidence,inventory:{...libraryEvidence.inventory,diskHash:value.diskHash}})))throw Error('Saved library state, inventory or native identity differs');
  if(taskBinding&&!equal(value.taskContext,taskContext))throw Error('Saved task controller or configuration differs');
  residentDependencies(value.state);
 }
 if(first.diskHash!==second.diskHash)throw Error('Saved file version unstable');
 const expected={scheme:SAVE_POLICY,requestHash:residentHash(request),callHash:residentHash(call),returnedHash:residentHash(returned),firstReadHash:residentHash(first),secondReadHash:residentHash(second),
  beforeDiskHash:request.diskHash,afterDiskHash:second.diskHash,projectHandle:written.projectHandle,projectPath:written.projectPath,snapshot:residentHash(residentDependencies(second.state)),
  scope:'all current unsaved project contents',reopened:false};
 if(!equal(receipt,expected)||!equal(data.saveReceipt,receipt)||data.saved!==true||data.saveCalls!==1||data.memoryModified!==true||data.persistedToProject!==true||data.persistedToWorkingCopy!==false)throw Error('Automatic save receipt/result differs');
 return {state:second.state,diskHash:second.diskHash,receipt};
}

export function verifyRegistrationPreserved(before:any,after:any,finalImage:any){
 if(!before||!after||!equal({...before,image:null},{...after,image:null})||!equal(after.image,finalImage))throw Error('Registry, alias, lease or saved file changed');
}
