import path from 'node:path';
import {pouDeclarationMatches,declarationMatches,arrayBounds} from './contracts.js';
import {readJson,codeHash} from './storage.js';
import {residentHash,residentDependencies,residentVersion,residentObject,residentInitializerPlan} from './resident.js';
import {buildStateView} from './resident-build.js';
import {planStructField,applyStructInsertion} from './struct-field.js';

export const SAVE_POLICY='resident-confirmed-change-save-v1';
const equal=(a:unknown,b:unknown)=>residentHash(a)===residentHash(b);
export const saveReady=(request:any,state:any)=>({scheme:SAVE_POLICY,requestHash:residentHash(request),beforeDisk:request.initialDisk,
 projectPath:state.projectPath,projectHandle:state.projectHandle,stateHash:residentHash(buildStateView(state))});
export const saveAuthorization=(request:any,ready:any,image:any)=>({scheme:SAVE_POLICY,requestHash:residentHash(request),readyHash:residentHash(ready),beforeDisk:image});

// Independent verification before authorizing public save. Only the specified
// source edit or one requested root object addition may change the snapshot.
export async function verifyWrittenState(request:any,directory:string) {
 const [before,checkpoint,pre,dispatch,after,check]=await Promise.all(['before','checkpoint','predispatch','dispatch','after','verification'].map(n=>readJson(path.join(directory,n+'.json'))));
 const deps=residentDependencies(before?.state),version=residentVersion(deps,before.diskHash),a=request.args;
 if(request.savePolicy!==SAVE_POLICY||request.initialDisk?.diskHash!==request.diskHash||request.initialDisk?.fileIdentity!==request.fileIdentity||before.diskHash!==request.diskHash||a.expectedResidentVersion!==version)throw Error('Save write request/baseline differs');
 const expected=structuredClone(deps);let action:string,insertion:any;
 if(request.command==='create_pou'||request.command==='create_declaration'){
  const isPou=request.command==='create_pou';
  const {state,objectId}=await readJson(path.join(directory,'factory.json'));
  const obj=residentObject(state,objectId,a.applicationId);
  const parent=before.state.nodes[a.applicationId];
  const collision=Object.values<any>(before.state.nodes).some(n=>n.nativeTypeId!=='f8a58466-d7f6-439f-bbb8-d4600e41d099'&&n.path.at(-1)?.toLowerCase()===a.name.toLowerCase()&&(n.applicationId===a.applicationId||n.applicationId===null&&n.declaration!==null));
  if(!parent||a.parentId!==a.applicationId||a.expectedSnapshot!==residentHash(deps)||collision||before.state.nodes[objectId]||!equal(obj.path,[...parent.path,a.name]))throw Error('Factory target or snapshot differs');
  if(isPou){
   if(!obj.hasImplementation||!pouDeclarationMatches(a.pouType,a.name,obj.declaration,a.returnType)||!pouDeclarationMatches(a.pouType,a.name,a.declaration,a.returnType))throw Error('POU factory header differs');
  }else if(obj.objectType!==a.objectType||!declarationMatches(a.objectType,a.name,a.declaration,true)||!declarationMatches(a.objectType,a.name,obj.declaration)||
    a.objectType==='array'&&!equal(arrayBounds(a.name,a.declaration),arrayBounds(a.name,obj.declaration)))throw Error('Declaration factory kind or array bounds differ');
  const node=state.nodes[objectId];
  if(!equal(Object.keys(node).sort(),['applicationId','declaration','embeddedObjectTypes','implementation','nativeTypeId','objectId','parentId','path']))throw Error('Unexpected created node fields');
  const factoryState={...before.state,nodes:{...before.state.nodes,[objectId]:node}};
  const written={...node,declaration:a.declaration,implementation:isPou?a.implementation:null};
  if(!equal(pre.state,before.state)||!equal(state,factoryState)||!equal(after.state,{...before.state,nodes:{...before.state.nodes,[objectId]:written}}))throw Error('Creation changed other project state');
  action=isPou?'create-pou':'create-declaration';expected.nodes[objectId]=written;
 }else{
  const object=residentObject(before.state,a.objectId,a.applicationId);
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
  }else if(request.command==='change'&&object.hasImplementation&&a.declaration===object.declaration&&typeof a.implementation==='string'&&a.implementation!==object.implementation){
   action='replace-implementation';expected.nodes[a.objectId].implementation=a.implementation;
  }else throw Error('Unsupported resident write');
 }
 if(!equal(checkpoint,{request,state:before.state,diskHash:before.diskHash,residentVersion:version})||!equal(residentDependencies(pre?.state),deps)||pre.diskHash!==before.diskHash||!equal(dispatch,{operationId:request.operationId,requestId:request.requestId,action,...(insertion?{insertion}:{})}))throw Error('Save checkpoint/predispatch differs');
 const actual=residentDependencies(after?.state);
 if(after.diskHash!==before.diskHash||!equal(expected,actual)||!equal(check,{equal:true,expected,actual}))throw Error('Written state cannot authorize save');
 return after.state;
}

export async function verifyAutomaticSave(request:any,data:any,directory:string) {
 const written=await verifyWrittenState(request,directory);
 const [ready,authorization,call,returned,first,second,receipt]=await Promise.all(['save-ready','save-authorization','save-call','save-returned','save-read-first','save-read-second','save-receipt'].map(n=>readJson(path.join(directory,n+'.json'))));
 if(!equal(ready,saveReady(request,written))||!equal(authorization,saveAuthorization(request,ready,request.initialDisk))||
  !equal(call,{requestHash:residentHash(request),authorizationHash:residentHash(authorization),projectHandle:written.projectHandle,projectPath:written.projectPath,method:'ScriptProject.save',attempt:1})||
  !equal(returned,{requestHash:residentHash(request),callHash:residentHash(call),returned:true}))throw Error('Public save dispatch/return evidence differs');
 const stateView=buildStateView(written);
 for(const value of [first,second]) {
  if(value?.dirtyBefore!==false||value?.dirtyAfter!==false||typeof value.diskHash!=='string'||!/^[0-9a-f]{64}$/.test(value.diskHash)||value.diskHash===request.diskHash||!equal(buildStateView(value.state),stateView))throw Error('Saved current readback/dirty/file evidence differs');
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
