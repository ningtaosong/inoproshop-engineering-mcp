import path from 'node:path';
import {DomainError,nativeNodeSchema,pouHeader,type Reply} from './contracts.js';
import {FOLDER_NATIVE,ORGANIZATION_SCHEME,organizationVersion} from './organization.js';
import {ACCESSOR_NATIVE,PROPERTY_NATIVE} from './properties.js';
import {nativeInventoryResult} from './queries.js';
import {movableResidentPou,residentHash} from './resident.js';
import {codeHash,readJson} from './storage.js';

const POU='6f9dac99-8de1-4efc-8465-68ac443b7d08',METHOD='f8a58466-d7f6-439f-bbb8-d4600e41d099';
const equal=(a:unknown,b:unknown)=>residentHash(a)===residentHash(b);
function childrenOf(state:any){
 const children=new Map<string,any[]>();
 for(const node of Object.values<any>(state.nodes)){
  const siblings=children.get(node.parentId);
  if(siblings)siblings.push(node);else children.set(node.parentId,[node]);
 }
 return children;
}

// Match the batch inventory: system branches are leaves. The separate raw
// same-handle state retains all descendants, including ordered task calls.
export function residentOrganization(state:any,projectId:string,applicationId:string){
 const children=childrenOf(state),nodes:any[]=[];
 function visit(n:any,parentId:string|null){
  const isFolder=n.isFolder===true,kind=n.nativeTypeId;
  if(n.applicationId!==applicationId||isFolder!==(kind===FOLDER_NATIVE)||parentId!==null&&!equal(n.path.slice(0,-1),state.nodes[parentId].path))
   throw new DomainError('unsupported','ORGANIZATION_NATIVE_IDENTITY','Incomplete native folder, Application or parent path');
  nodes.push({objectId:n.objectId,parentId,name:n.path.at(-1),path:n.path,nativeTypeId:kind,isFolder,
   sourceHash:n.declaration===null&&n.implementation===null?null:codeHash(n.declaration??'',n.implementation??'')});
  if(parentId===null||isFolder||[METHOD,PROPERTY_NATIVE,ACCESSOR_NATIVE].includes(kind)||kind===POU&&n.declaration!==null&&n.implementation!==null)
   for(const child of children.get(n.objectId)??[])visit(child,n.objectId);
 }
 visit(state.nodes[applicationId],null);
 nodes.sort((a,b)=>a.objectId.localeCompare(b.objectId));
 const inventory={projectId,applicationId,nodes,scheme:ORGANIZATION_SCHEME};
 return {...inventory,version:organizationVersion(inventory)};
}

export function verifyOrganizationChange(before:any,after:any,a:any,moving:boolean){
 const aid=a.applicationId,prior=residentOrganization(before,a.projectId,aid),parentId=moving?a.targetParentId:a.parentId;
 const parent=before.nodes[parentId],expected=structuredClone(before);
 if(prior.version!==a.expectedStructureVersion||!parent||parentId!==aid&&(!moving||parent.parentId!==aid||parent.applicationId!==aid||
   parent.nativeTypeId!==FOLDER_NATIVE||parent.isFolder!==true||!equal(parent.path.slice(0,-1),before.nodes[aid].path)))
  throw Error('Organization version or target parent differs');
 let oid:string,name:string,changed=true;
 if(moving){
  oid=a.objectId;const source=movableResidentPou(before,oid,aid);
  name=source.path.at(-1);changed=a.sourceParentId!==parentId;
  if(before.nodes[oid].parentId!==a.sourceParentId||changed&&a.sourceParentId!==aid&&parentId!==aid)throw Error('Only root-folder moves from the exact source parent are allowed');
  const children=childrenOf(before),next=[...parent.path,name];
  function move(n:any){
   if(!equal(n.path.slice(0,source.path.length),source.path))throw Error('Moved descendant path differs');
   expected.nodes[n.objectId].path=[...next,...n.path.slice(source.path.length)];
   for(const child of children.get(n.objectId)??[])move(child);
  }
  move(before.nodes[oid]);expected.nodes[oid].parentId=parentId;
 }else{
  name=a.name;
  const added=Object.keys(after.nodes).filter(id=>!before.nodes[id]);
  if(parentId!==aid||added.length!==1||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(name))throw Error('Expected one new root folder');
  oid=added[0];
  expected.nodes[oid]={objectId:oid,parentId,applicationId:aid,path:[...parent.path,name],nativeTypeId:FOLDER_NATIVE,
   isFolder:true,declaration:null,implementation:null,embeddedObjectTypes:[]};
 }
 if(Object.values<any>(before.nodes).some(n=>n.parentId===parentId&&n.objectId!==oid&&n.path.at(-1).toLowerCase()===name.toLowerCase()))throw Error('Target sibling name collision');
 if(!equal(expected,after))throw Error('Other nodes, sources, ordered task calls or project state changed');
 const current=residentOrganization(expected,a.projectId,aid);
 let object,action;
 if(moving){
  const pou=movableResidentPou(expected,oid,aid),header=pouHeader(pou.declaration);
  if(!header)throw Error('Invalid moved POU declaration');
  object={...pou,parentId,pouType:header.pouType,pouTypeSource:'native-pou-type-id-and-declaration-header',...(header.returnType?{returnType:header.returnType}:{})};
  action={action:'move',objectId:oid,sourceParentId:a.sourceParentId,targetParentId:parentId,status:'returned'};
 }else{
  object=current.nodes.find(n=>n.objectId===oid);
  action={action:'create_folder',parentId,name,status:'returned'};
 }
 return {projectId:a.projectId,object,changed,noOp:!changed,actions:changed?[action]:[],structureVersion:current.version,structuralEvidence:{
  scheme:ORGANIZATION_SCHEME,beforeVersion:prior.version,afterVersion:current.version,verified:true,sourceAndChildrenPreserved:true,
  readableTasksPreserved:true,beforeNodeCount:prior.nodes.length,afterNodeCount:current.nodes.length}};
}

export async function verifyStructurePage(request:any,result:Reply,directory:string,before:any){
 const file=await readJson(path.join(directory,'structure.json')),v=file.inventory,a=request.args,state=before.state;
 const originId=file.inventoryOperationId,fromCache=a.expectedVersion!==undefined,scope=v.scope,cap=a.maxNodes;
 if(!Number.isSafeInteger(cap)||cap<=0||cap>20000||v.projectId!==a.projectId||v.projectPath!==state.projectPath||
    v.diskHash!==before.diskHash||v.organizationScheme!==ORGANIZATION_SCHEME)throw Error('Native structure inventory binding differs');
 const rows=v.nodes.map((n:any)=>nativeNodeSchema.parse(n)),count=Object.keys(state.nodes).length,deep=rows.find((r:any)=>r.path.length>128);
 const truncated=!!deep||count>cap,failures=deep?[{path:deep.path,stage:'depth-limit',reason:'Native tree depth exceeds 128'}]:[];
 const complete=!truncated&&rows.every((n:any)=>n.unavailableFields.length===0);
 if(scope.maxNodes!==cap||scope.capturedNodes!==rows.length||(deep?(rows.length>cap||deep!==rows.at(-1)||deep.path.length!==129):rows.length!==Math.min(count,cap))||
    scope.truncated!==truncated||scope.treeComplete!==!truncated||scope.coverageComplete!==complete||!equal(scope.enumerationFailures,failures)||
    new Set(rows.map((r:any)=>r.objectId)).size!==rows.length)throw Error('Native structure inventory coverage differs');
 const kinds:Record<string,string>={[POU]:'pou','ffbfa93a-b94d-45fc-a329-229860183b1d':'gvl','2db5746d-d284-4425-9f7f-2663a34b0ebc':'dut',
  '413e2a7d-adb1-4d2c-be29-6ae6e4fab820':'program-call',[FOLDER_NATIVE]:'folder'};
 const ids=new Set(rows.map((n:any)=>n.objectId)),incomplete=new Set<string>();
 if(truncated)for(const n of Object.values<any>(state.nodes))if(!ids.has(n.objectId)&&ids.has(n.parentId)){
  for(let id=n.parentId;id!==null&&!incomplete.has(id);id=state.nodes[id].parentId)incomplete.add(id);
 }
 if(deep)for(let id=deep.objectId;id!==null;id=state.nodes[id].parentId)incomplete.add(id);
 for(const r of rows){
  const n=state.nodes[r.objectId],pid=r.parentIndex===null?null:rows[r.parentIndex]?.objectId;
  const kind=r.isDevice?'device':n?.taskFields?'task':state.applications.includes(r.objectId)?'application':kinds[r.nativeTypeId]??'unknown';
  const basis=({device:'native-is_device',task:'native-is_task',application:'native-is_application',unknown:'unconfirmed'} as Record<string,string>)[kind]??'native-type-id';
  if(!n||r.parentId!==pid||pid!==n.parentId||!equal(r.path,n.path)||r.name!==n.path.at(-1)||r.nativeTypeId!==n.nativeTypeId||
   !r.pathComplete||r.kind!==kind||r.typeBasis!==basis||r.childrenRead===incomplete.has(r.objectId)||
   (r.isDevice===null?r.unavailableFields.length!==1||r.unavailableFields[0].field!=='isDevice':r.unavailableFields.length!==0))throw Error('Native structure row differs from current tree');
 }
 const versions:Record<string,string>={},failed:string[]=[];
 if(complete)for(const aid of state.applications){
  try{versions[aid]=residentOrganization(state,a.projectId,aid).version;}
  catch(error){
   if(!(error instanceof DomainError)||error.code!=='ORGANIZATION_NATIVE_IDENTITY')throw error;
   failed.push(aid);
  }
 }
 if(!equal(versions,v.organizationVersions)||!equal(failed,(v.organizationFailures??[]).map((r:any)=>r.applicationId)))throw Error('Organization version coverage differs');
 if(fromCache){
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(originId)||originId===request.operationId)throw Error('Invalid original inventory identity');
  const original=path.join(path.dirname(directory),originId);
  const [req,capture,observed]=await Promise.all(['request','structure','before'].map(name=>readJson(path.join(original,name+'.json'))));
  if(req?.command!=='structure'||req.operationId!==originId||req.args.expectedVersion!==undefined||req.launchId!==request.launchId||
    req.sequence>=request.sequence||!equal(file,capture)||!equal(observed,before))throw Error('Recorded inventory no longer matches its original request');
 }else if(a.offset||originId!==request.operationId)throw Error('Expected a first native structure page');
 const projected=nativeInventoryResult({...result,data:v},a,'project_structure',{kind:fromCache?'recorded-inventory':'ide',inventoryOperationId:originId});
 if(projected.status!=='succeeded'||Object.entries(projected.data!).some(([k,value])=>!equal(result.data?.[k],value)))throw Error('Structure page, inventory version or origin differs');
}
