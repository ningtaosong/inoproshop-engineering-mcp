import {planStructField,applyStructInsertion,STRUCT_NATIVE} from '../dist/struct-field.js';
import {readFileSync as readPackageBytes} from 'node:fs';
const currentPackageVersion=JSON.parse(readPackageBytes(new URL('../package.json',import.meta.url),'utf8')).version;
import {test} from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {promises as fs} from 'node:fs';import path from 'node:path';import os from 'node:os';import {randomUUID} from 'node:crypto';
import {ResidentChannel,residentDependencies as deps,residentHash as hash,residentObject,residentMethod,residentProperty,verifyResidentResult} from '../dist/resident.js';
import {SAVE_POLICY,saveReady} from '../dist/resident-save.js';
import {residentTaskInventory,verifyTaskUpdate} from '../dist/resident-tasks.js';
import {taskConfigurationVersion,configuredIntervalMs} from '../dist/task-config.js';
import {residentOrganization,verifyOrganizationChange} from '../dist/resident-organization.js';
import {FOLDER_NATIVE,ORGANIZATION_SCHEME} from '../dist/organization.js';
import {nativeInventoryResult} from '../dist/queries.js';
import {toolOutput} from '../dist/native-output.js';
import {placeholderClearDelivery} from '../dist/placeholder-clear-delivery.js';
import {LIB_CONFIG_SCHEME,LIB_PLACEHOLDER_SCHEME,catalogVersion,libraryConfigurationVersion,placeholderConfigurationVersion} from '../dist/libraries.js';
import {deliveredPlaceholderMatches,verifyLibraryChange,verifyLibrarySources,verifyResidentCatalog,verifyResidentLibraries} from '../dist/resident-libraries.js';
import {continuedEarlyOpen} from '../dist/resident-early-open.js';
import {ServiceLifecycle,releaseObservedLease} from '../dist/service-lifecycle.js';
import {ownProcessIdentity} from '../dist/lease-process.js';
import {buildConservation,buildSourceVersion,checkedDiagnostics} from '../dist/resident-build.js';
import {verifyClosedResident,verifyHistoricalClosedResident,sameClosedResidentProof,closedApplicationBinding} from '../dist/resident-reopen.js';
import {EngineeringService} from '../dist/service.js';import {canonical,digest,readJson} from '../dist/storage.js';import {exclusiveJson} from '../dist/exit-journal.js';import {DomainError,schemas,outputSchemas,VERSION} from '../dist/contracts.js';
import {waitForOperation} from './operation-wait.mjs';
import {statusWire} from './status-wire-helper.mjs';
const APP='10000000-0000-4000-8000-000000000001',OBJ='20000000-0000-4000-8000-000000000001',ST='3b83b776-fb25-43b8-99f2-3c507c9143fc',POU='6f9dac99-8de1-4efc-8465-68ac443b7d08';
function readNativeFixture(state,id){
 const type=state.nodes[id].nativeTypeId;
 if(type==='f8a58466-d7f6-439f-bbb8-d4600e41d099')return residentMethod(state,id,APP);
 if(type==='5a3b8626-d3e9-4f37-98b5-66420063d91e'||type==='792f2eb6-721e-4e64-ba20-bc98351056db')return residentProperty(state,id,APP);
 return residentObject(state,id,APP,true,true);
}
function state(file){const row=(id,parent,name,type,d,i)=>({objectId:id,applicationId:APP,parentId:parent,path:parent?['Application',name]:['Application'],nativeTypeId:type,declaration:d,implementation:i,embeddedObjectTypes:i===null?[]:[ST]});return {projectPath:file,projectHandle:0,thread:9,applications:[APP],openedProjects:{'0':{handle:0,path:file,library:false,primary:true}},nodes:{[APP]:row(APP,null,'Application',APP,null,null),[OBJ]:row(OBJ,APP,'Logic',POU,'PROGRAM Logic\nVAR\nx: DINT;\nEND_VAR','x := 1; // 中文')}};}
test('archived native declaration and ST pair is a supported root PROGRAM',async()=>{
 const archive=JSON.parse(await fs.readFile(new URL('./fixtures/resident-first-list-20261126.json',import.meta.url),'utf8'));
 for(const {dependencies:s} of archive.snapshots){const id='76817b8e-cf3d-4b51-82a0-fb6e8bc7c778',raw=structuredClone(s),r=residentObject(s,id,s.applications[0]);assert.equal(r.objectId,id);assert.equal(r.implementation,s.nodes[id].implementation);assert.deepEqual(r.embeddedObjectTypes,s.nodes[id].embeddedObjectTypes);assert.deepEqual(s,raw);}
});
async function fixture(t,{omitApplication=false,onOpening,readReceipts=false,initialDeclaration,prepareState}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'InoPro resident ')),file=path.join(root,'case.project');await fs.writeFile(file,'fixed project');
 const identity={version:1,platform:process.platform,host:os.hostname().toLowerCase(),pid:12345,startId:'987654321'};
 const n={state:state(file),writes:0,saves:0,builds:0,requests:[],launches:0,fault:null,child:null,loops:[],running:true};
 if(prepareState)prepareState(n.state);
 if(initialDeclaration)n.state.nodes[OBJ].declaration=initialDeclaration;
 const config={dataDir:path.join(root,'data'),executable:process.execPath,profile:'InoProShop(V1.9.1.6)',noUI:false,timeoutMs:1000,responseWaitMs:5000,testMode:true};
 const spawnHook=(_e,_a,options)=>{
  n.launches++;const child=new EventEmitter();child.pid=identity.pid;n.child=child;
  void(async()=>{
   const intent=await readJson(options.env.INOPRO_RESIDENT_REQUEST);n.intent=intent;
   // Consume the dispatched project path just as the host opens that exact request.
   // Keep the caller's original short TEMP path in `file` for same-file assertions.
   n.state.projectPath=intent.projectPath;n.state.openedProjects['0'].path=intent.projectPath;
   await exclusiveJson(path.join(intent.directory,'ready.json'),{launchId:intent.launchId,processIdentity:{pid:identity.pid,startId:identity.startId},state:{startup:false}});
   let seq=1,busy=false,ownershipReads=0,ownershipWrites=0,ownershipBuilds=0;const loop=setInterval(async()=>{if(busy)return;busy=true;try{
    const req=await readJson(path.join(intent.directory,`request-${seq}.json`));if(!req)return;n.requests.push(req);seq++;
    if(n.fault==='timeout')return;
    const before=structuredClone(n.state),d=deps(before),version=hash({dependencies:d,diskHash:req.diskHash}),put=(name,v)=>exclusiveJson(path.join(req.directory,name),v);
    await put('before.json',{state:before,diskHash:req.diskHash});
    const data={applications:[{applicationId:APP,path:before.nodes[APP].path}],applicationId:APP,projectPath:intent.projectPath,projectHandle:0,snapshot:hash(d),residentVersion:version,diskHash:req.diskHash,sessionMode:'resident',saved:false,reopened:false,closed:false,saveCalls:0,compileCalls:0,closeCalls:0,exitCalls:0,memoryModified:false,memoryEditsInSession:n.writes};
    let status='succeeded',clearOwner;
    const organizing=['create_folder','move_object'].includes(req.command),moving=req.command==='move_object';
    const taskUpdate=req.command==='task_update',taskCreate=req.command==='task_create',taskAppend=req.command==='task_call_append',taskReplace=req.command==='task_call_replace',taskChanges=[];
    const taskOrder=Object.keys(before.nodes);
    if(taskUpdate||taskCreate||taskAppend||taskReplace||req.command==='tasks')await put('task-order.json',taskOrder);
    if(taskUpdate){
     const fields=before.nodes[req.args.taskId].taskFields;
     if(req.args.intervalMs!==undefined&&req.args.intervalMs!==configuredIntervalMs({interval:fields.interval.value,interval_unit:fields.interval_unit.value}))taskChanges.push(['interval','t#'+req.args.intervalMs+'ms']);
     if(req.args.priority!==undefined&&req.args.priority!==Number(fields.priority.value))taskChanges.push(['priority',String(req.args.priority)]);
    }
    if(req.command==='tasks'){
     const inventory=residentTaskInventory(before,req.args,taskOrder);
     Object.assign(data,inventory,{configurationVersion:taskConfigurationVersion(inventory),configurationVersionScheme:'task-configuration-v1',configurationOnly:true,runtimeObserved:false});
    }
    const resolving=req.command==='resolve_placeholder',clearing=req.command==='clear_placeholder',library=resolving||clearing||req.command==='add_library';
    let libraryPlan,libraryPost;
    if(library){
     const catalog=clearing?undefined:n.captureCatalog(),inventory=n.captureLibraries(before,req.args,req.diskHash);
     libraryPlan=clearing?{references:n.clearEvidence(inventory)}:{catalog,references:resolving?{inventory}:{inventory,managed:n.managedLibraries(inventory)}};
     if(resolving||clearing){
      libraryPlan.target=inventory.references.find(r=>r.rawFields.id===req.args.placeholderReferenceId);
      Object.assign(data,{placeholderReferenceId:req.args.placeholderReferenceId,targetBefore:libraryPlan.target,
       beforePlaceholderVersion:inventory.placeholderConfigurationVersion});
     }
     await put('library-plan.json',libraryPlan);await put('library-predispatch.json',libraryPlan);
     Object.assign(data,{projectId:req.args.projectId,managerId:req.args.managerId,...(clearing?{}:{installedIdentity:n.installed.identity,
      installed:n.installed,catalogVersion:catalog.catalogVersion}),before:inventory,beforeReferenceVersion:inventory.configurationVersion});
    }
    if(library||organizing||taskUpdate||taskCreate||taskAppend||taskReplace||['change','add_struct_field','set_initializer','create_pou','create_declaration','create_method','create_property'].includes(req.command)){
     if(req.args.expectedResidentVersion!==version){status='conflict';Object.assign(data,{firstError:{dispatched:false},secondaryErrors:[],recoverableRejection:true});}
     else {
      await put('checkpoint.json',{request:req,state:before,diskHash:req.diskHash,residentVersion:version});await put('predispatch.json',{state:before,diskHash:req.diskHash});
      const patch=req.args.literalPatch;
      if(library&&!clearing&&(resolving?libraryPlan.target.rawFields.explicit_redirection===n.installed.displayName:libraryPlan.references.managed.length)||taskUpdate&&!taskChanges.length||moving&&req.args.sourceParentId===req.args.targetParentId||req.command==='change'&&req.args.implementation===before.nodes[req.args.objectId].implementation&&req.args.declaration===before.nodes[req.args.objectId].declaration||patch&&patch.declarationHash===digest(before.nodes[OBJ].declaration)){
       await put('no-op.json',{requestHash:hash(req),stateHash:hash(d),unchanged:true});Object.assign(data,{noOp:true,persistedToProject:false,persistedToWorkingCopy:false});
       if(library){
        const finalRead={state:structuredClone(n.state),diskHash:digest(await fs.readFile(file))};
        if(n.fault==='noop-source')finalRead.state.nodes[OBJ].implementation+='changed';
        if(n.fault==='noop-disk')finalRead.diskHash='c'.repeat(64);
        if(n.fault!=='noop-missing')await put('library-after.json',finalRead);
        Object.assign(data,{changed:false,after:data.before,referenceVersion:data.beforeReferenceVersion});
        if(resolving)Object.assign(data,{targetAfter:data.targetBefore,placeholderVersion:data.beforePlaceholderVersion});
       }
       if(moving)Object.assign(data,verifyOrganizationChange(before,before,req.args,true));
       if(taskUpdate)Object.assign(data,verifyTaskUpdate(before,before,req.args,taskOrder));
      }else{
       const struct=req.command==='add_struct_field',plan=struct?planStructField(before.nodes[OBJ].declaration,'ST_Config',req.args):null;
       await put('dispatch.json',{operationId:req.operationId,requestId:req.requestId,action:clearing?'clear-placeholder':resolving?'resolve-placeholder':library?'add-library':taskCreate?'create-task':taskAppend?'append-task-call':taskReplace?'replace-task-call':taskUpdate?'update-task-config':organizing?(moving?'move-object':'create-folder'):req.command==='create_property'?'create-property':req.command==='change'&&req.args.objectType==='property_get'?'replace-get-text':req.command==='change'&&req.args.objectType==='property_set'?'replace-set-text':req.command==='create_method'?'create-method':req.command==='change'&&req.args.objectType==='method'?'replace-method-text':req.command==='create_pou'?'create-pou':req.command==='create_declaration'?'create-declaration':struct?'add-struct-field':patch?req.args.action:'replace-implementation',...(struct?{insertion:{...plan.range,text:plan.after}}:{})});
       if(library){
        const manager=n.state.nodes[req.args.managerId];
        if(clearing){
         Object.assign(manager.directLibraries[libraryPlan.target.order],{explicit_redirection:null,is_redirected:false,
          effective_resolution:n.clearCatalog?clearDefault:'device-selected version',resolution_info:'设备解析'});
         if(n.clearCatalog){
          delete n.state.openedProjects['81'];
          n.state.openedProjects['82']={handle:82,path:n.clearCatalog.entries.find(r=>r.version==='3.5.11.0').repositoryFile,library:true,primary:false};
          const owner={scheme:'resident-public-ownership-v1',ordinal:1,operationId:req.operationId,requestId:req.requestId,sequence:req.sequence,
           launchId:req.launchId,requestHash:hash(req),processIdentity:{pid:identity.pid,startId:identity.startId},projectPath:req.projectPath,
           projectHandle:0,scriptHash:intent.scriptHash,coreHash:intent.coreHash,nativeValidation:{passed:true,error:null},
           attempts:{open:1,read:++ownershipReads,replace:++ownershipWrites,build:0},
           raw:{returned:n.state.openedProjects['0'],primary:n.state.openedProjects['0'],all:Object.values(n.state.openedProjects),readErrors:[]}};
          clearOwner={name:'ownership-0001.json',sha256:hash(owner)};await put(clearOwner.name,owner);
          const proof={requestHash:hash(req),catalog:n.clearCatalog,ownershipRecord:clearOwner,state:structuredClone(n.state),diskHash:req.diskHash};
          if(n.fault==='clear-catalog-disk')proof.diskHash='b'.repeat(64);
          if(n.fault!=='missing-clear-catalog')await put('clear-handle-read.json',proof);
          data.clearHandleReadHash=hash(proof);
         }
        }else if(resolving){
         Object.assign(manager.directLibraries[libraryPlan.target.order],{explicit_redirection:n.installed.displayName,is_redirected:true,
          effective_resolution:n.installed.displayName,resolution_info:'占位符重定向解析'});
        }else manager.directLibraries.push({id:'123',name:n.installed.displayName,namespace:n.installed.defaultNamespace,
         is_placeholder:false,is_managed:true,system_library:false,optional:false,qualified_only:false});
        if(resolving&&n.releaseLibraryOnResolve)delete n.state.openedProjects[n.releaseLibraryOnResolve];
        if(n.openLibraryOnAdd)n.state.openedProjects['77']={handle:77,path:n.installed.repositoryFile,library:true,primary:false};
        const inventory=n.captureLibraries(n.state,req.args,req.diskHash);
        libraryPost=clearing?n.clearEvidence(inventory):resolving?{inventory}:{inventory,managed:n.managedLibraries(inventory)};
        await put(clearing?'library-cleared.json':resolving?'library-resolved.json':'library-added.json',libraryPost);
        Object.assign(data,{changed:true,noOp:false,referenceVersion:inventory.configurationVersion});
        if(clearing)Object.assign(data,{cleared:true,buildApplicable:false,resolution:libraryPost.resolution,targetImmediate:libraryPost.target,targetAfter:libraryPost.target,placeholderVersion:inventory.placeholderConfigurationVersion});
        else if(resolving)Object.assign(data,{targetAfter:inventory.references[libraryPlan.target.order],placeholderVersion:inventory.placeholderConfigurationVersion});
        else data.addedReference=inventory.references.at(-1);
       }else if(taskReplace)await simulateTaskReplace(n,req,before,put,data);
       else if(taskCreate||taskAppend)await simulateTaskBinding(n,req,before,put,data);
       else if(taskUpdate){
        for(const [field,value] of taskChanges){
         const event={field,nativeValue:value,status:'started'};
         await put('task-set-'+field+'-start.json',event);
         n.state.nodes[req.args.taskId].taskFields[field].value=value;
         if(n.fault!=='setter-evidence')await put('task-set-'+field+'-end.json',{...event,status:'succeeded',readback:value});
        }
        Object.assign(data,verifyTaskUpdate(before,n.state,req.args,taskOrder));
        if(n.fault==='task-call-order')n.state.nodes[req.args.taskId].calls.reverse();
       }else if(organizing){
        const a=req.args,nodes=n.state.nodes;
        if(moving){
         const target=nodes[a.targetParentId],source=nodes[a.objectId];
         source.parentId=a.targetParentId;source.path=[...target.path,source.path.at(-1)];
        }else{
         const id=randomUUID();
         nodes[id]={objectId:id,parentId:APP,applicationId:APP,nativeTypeId:FOLDER_NATIVE,isFolder:true,path:['Application',a.name],embeddedObjectTypes:[],declaration:null,implementation:null};
        }
        Object.assign(data,verifyOrganizationChange(before,n.state,a,moving));
        if(n.fault==='organization-extra')nodes[OBJ].implementation+=' unexpected';
       }else if(req.command==='create_pou'){
        const a=req.args,id=randomUUID(),header=a.pouType.toUpperCase()+' '+a.name+(a.returnType?' : '+a.returnType:'');
        n.state.nodes[id]={...before.nodes[OBJ],objectId:id,path:['Application',a.name],declaration:header,implementation:''};
        await put('factory.json',{objectId:id,state:structuredClone(n.state)});
        n.state.nodes[id].declaration=a.declaration;n.state.nodes[id].implementation=a.implementation;
        if(n.fault==='create-extra')n.state.nodes[OBJ].implementation+='extra';
        Object.assign(data,residentObject(n.state,id,APP),{created:true,parentId:APP,name:a.name,beforeSnapshot:a.expectedSnapshot,pouType:a.pouType,pouTypeSource:'native-pou-type-id-and-declaration-header',...(a.returnType?{returnType:a.returnType}:{})});
       }else if(req.command==='create_property'){
        const a=req.args,id=randomUUID(),[setter,getter]=[randomUUID(),randomUUID()].sort(),fb=before.nodes[a.parentId],writable=a.propertyMode==='read-write';
        const prop={...fb,objectId:id,parentId:a.parentId,path:[...fb.path,a.name],nativeTypeId:'5a3b8626-d3e9-4f37-98b5-66420063d91e',
         declaration:'PROPERTY '+a.name+' : DINT',implementation:null,embeddedObjectTypes:[]};
        n.state.nodes[id]=prop;
        for(const [oid,name] of [[getter,'Get'],[setter,'Set']])n.state.nodes[oid]={...fb,objectId:oid,parentId:id,path:[...prop.path,name],
         nativeTypeId:'792f2eb6-721e-4e64-ba20-bc98351056db',declaration:'VAR\r\nEND_VAR\r\n',implementation:''};
        const factory=structuredClone(n.state);
        if(n.fault==='nonempty-set')factory.nodes[setter].implementation='// existing source';
        if(n.fault==='wrong-property-fb')factory.nodes[id].parentId=APP;
        await put('factory.json',{objectId:id,state:factory});
        if(!writable||n.fault==='unexpected-removal')await put('accessor-removal-intent.json',{propertyId:id,setId:n.fault==='wrong-intent'?getter:setter,requestHash:hash(req)});
        if(!writable){delete n.state.nodes[setter];await put('accessor-cleanup.json',{state:structuredClone(n.state),removedSetId:setter});}
        else Object.assign(n.state.nodes[setter],{declaration:a.setDeclaration,implementation:a.setImplementation});
        prop.declaration=a.declaration;Object.assign(n.state.nodes[getter],{declaration:a.getDeclaration,implementation:a.getImplementation});
        if(n.fault==='property-extra')n.state.nodes[a.parentId].implementation+='extra';
        Object.assign(data,residentProperty(n.state,id,APP),{created:true,name:a.name,beforeSnapshot:a.expectedSnapshot,beforeParentHash:a.expectedParentHash,getter:residentProperty(n.state,getter,APP),...(writable?{setter:residentProperty(n.state,setter,APP)}:{})});
       }else if(req.command==='create_method'){
        const a=req.args,id=randomUUID(),parent=before.nodes[a.parentId];
        n.state.nodes[id]={...parent,objectId:id,parentId:a.parentId,path:[...parent.path,a.name],nativeTypeId:'f8a58466-d7f6-439f-bbb8-d4600e41d099',
         declaration:'METHOD '+a.name+(a.returnType==='void'?'':' : DINT'),implementation:''};
        if(n.fault==='factory-language')n.state.nodes[id].embeddedObjectTypes=[];
        if(n.fault==='factory-return-type')n.state.nodes[id].declaration='METHOD '+a.name;
        if(n.fault==='factory-parent')n.state.nodes[id].parentId=APP;
        await put('factory.json',{objectId:id,state:structuredClone(n.state)});
        n.state.nodes[id].declaration=a.declaration;n.state.nodes[id].implementation=a.implementation;
        if(n.fault==='factory-language')n.state.nodes[id].embeddedObjectTypes=[ST];
        if(n.fault==='factory-parent')n.state.nodes[id].parentId=a.parentId;
        if(n.fault==='create-extra')n.state.nodes[a.parentId].implementation+='extra';
        Object.assign(data,residentMethod(n.state,id,APP),{created:true,name:a.name,beforeSnapshot:a.expectedSnapshot,beforeParentHash:a.expectedParentHash});
       }else if(req.command==='change'&&['property_get','property_set','method'].includes(req.args.objectType)){
        Object.assign(n.state.nodes[req.args.objectId],{implementation:req.args.implementation,declaration:req.args.declaration});
        if(n.fault==='other-accessor-changed'){
         const sibling=Object.values(n.state.nodes).find(x=>x.parentId===req.args.parentId&&x.objectId!==req.args.objectId);
         sibling.implementation+='// unrelated';
        }
        if(n.fault==='method-parent-changed')n.state.nodes[req.args.parentId].implementation+='extra';
       }else if(req.command==='create_declaration'){
        const a=req.args,id=randomUUID(),factory={gvl:'VAR_GLOBAL\nEND_VAR',structure:'TYPE '+a.name+' : STRUCT\nEND_STRUCT END_TYPE',
         enum:"{attribute 'strict'} TYPE "+a.name+' : (enum_member := 0); END_TYPE',array:'TYPE '+a.name+' : ARRAY [2..5] OF DINT; END_TYPE'};
        n.state.nodes[id]={...before.nodes[OBJ],objectId:id,path:['Application',a.name],nativeTypeId:a.objectType==='gvl'?'ffbfa93a-b94d-45fc-a329-229860183b1d':'2db5746d-d284-4425-9f7f-2663a34b0ebc',
         embeddedObjectTypes:[],declaration:factory[a.objectType],implementation:null};
        if(n.fault==='factory-bounds')n.state.nodes[id].declaration=factory.array.replace('2..5','1..5');
        await put('factory.json',{objectId:id,state:structuredClone(n.state)});
        n.state.nodes[id].declaration=a.declaration;
        if(n.fault==='create-extra')n.state.nodes[OBJ].implementation+='extra';
        Object.assign(data,residentObject(n.state,id,APP),{created:true,parentId:APP,name:a.name,beforeSnapshot:a.expectedSnapshot});
       }else if(patch){
        const raw=before.nodes[OBJ].declaration,{expectedOldType,type}=req.args;
        let prefix=raw.slice(0,patch.start);
        if(req.args.action==='set-type'&&type!==expectedOldType)
         prefix=raw.slice(0,patch.typeStart)+type+raw.slice(patch.typeStart+expectedOldType.length,patch.start);
        n.state.nodes[OBJ].declaration=prefix+patch.after+raw.slice(patch.start+patch.before.length);
       }
       else if(struct)n.state.nodes[OBJ].declaration=applyStructInsertion(before.nodes[OBJ].declaration,plan.declaration,{...plan.range,text:plan.after});else n.state.nodes[OBJ].implementation=req.args.implementation;
       if(n.fault==='struct-extra')n.state.nodes[OBJ].declaration=n.state.nodes[OBJ].declaration.replace('7','8');n.writes++;if(n.fault==='after-embedded')n.state.nodes[OBJ].embeddedObjectTypes=[ST];
       if(n.fault==='after-dut')n.state.nodes[req.args.typeObjectId].declaration+=' // unexpected';
       const after=structuredClone(n.state),actual=deps(after);
       await put('after.json',{state:after,diskHash:req.diskHash});await put('verification.json',{equal:true,expected:actual,actual});
       if(n.beforeSave)await n.beforeSave(req);
       const ready=saveReady(req,after);await put('save-ready.json',ready);
       let authorization;const deadline=Date.now()+1500;
       while(!(authorization=await readJson(path.join(req.directory,'save-authorization.json')))){
        if(Date.now()>deadline||await readJson(path.join(intent.directory,'stop.json')))return;
        await new Promise(r=>setTimeout(r,5));
       }
       const call={requestHash:hash(req),authorizationHash:hash(authorization),projectHandle:after.projectHandle,projectPath:after.projectPath,method:'ScriptProject.save',attempt:1};await put('save-call.json',call);n.saves++;
       if(n.fault==='save-throw'){status='unknown';Object.assign(data,{firstError:{dispatched:true,message:'native save fault'},secondaryErrors:[],recoverableRejection:false,saveOutcome:'unconfirmed',saveCalls:1});}
       else{
        if(n.fault!=='save-unchanged'){
         if(n.replaceFile)await fs.rename(file,file+'.previous-'+n.saves);
         await fs.writeFile(file,JSON.stringify(n.state));
        }
        const returned={requestHash:hash(req),callHash:hash(call),returned:true};if(n.fault!=='save-return-missing')await put('save-returned.json',returned);
        const newHash=digest(await fs.readFile(file)),first={state:structuredClone(n.state),dirtyBefore:false,dirtyAfter:false,diskHash:newHash},second=structuredClone(first);
        if(library){
         data.after={...libraryPost.inventory,diskHash:newHash};
         first.libraryEvidence={...libraryPost,inventory:data.after};second.libraryEvidence=structuredClone(first.libraryEvidence);
         if(n.fault==='saved-library-identity')second.libraryEvidence.managed[0].repositoryFile='other.library';
         if(n.fault==='saved-library-handle')second.state.openedProjects['77'].path=path.resolve('different.library');
        }
        if(taskCreate||taskAppend||taskReplace){first.taskContext=await readJson(path.join(req.directory,'task-context.json'));second.taskContext=structuredClone(first.taskContext);}
        if(n.fault==='saved-controller')second.taskContext.controller.version='changed after save';
        if(n.fault==='saved-call-id'){
         const nodes=second.state.nodes,leaf=Object.values(nodes).find(r=>r.parentId===req.args.taskId&&r.path.at(-1)===(taskReplace?'Logic':'Keep'));
         const id=randomUUID();
         delete nodes[leaf.objectId];nodes[id]={...leaf,objectId:id};
        }
        if(n.fault==='save-dirty')second.dirtyAfter=true;
        if(n.fault==='save-missing-dirty')delete first.dirtyBefore;
        if(n.fault==='save-dirty-type')first.dirtyBefore=0;
        if(n.fault==='save-read-mismatch')second.state.nodes[OBJ].implementation='unrequested';
        if(n.fault==='save-hash-unstable')second.diskHash='c'.repeat(64);
        await put('save-read-first.json',first);await put('save-read-second.json',second);
        const receipt={scheme:SAVE_POLICY,requestHash:hash(req),callHash:hash(call),returnedHash:hash(returned),firstReadHash:hash(first),secondReadHash:hash(second),beforeDiskHash:req.diskHash,afterDiskHash:newHash,projectHandle:after.projectHandle,projectPath:after.projectPath,snapshot:hash(actual),scope:'all current unsaved project contents',reopened:false};
        if(n.fault!=='save-receipt-missing')await put('save-receipt.json',receipt);
        Object.assign(data,{snapshot:hash(actual),residentVersion:hash({dependencies:actual,diskHash:newHash}),diskHash:newHash,memoryModified:true,memoryEditsInSession:n.writes,persistedToProject:true,persistedToWorkingCopy:false,saved:true,saveCalls:1,saveReceipt:receipt});
        if(taskCreate||taskAppend||taskReplace)data.savedDiskHash=newHash;
        if(n.onSaved)await n.onSaved(req,data);
       }
      }
     }
    }
    if(req.command==='build'){
     const context=s=>{const children=Object.fromEntries(['$project',...Object.keys(s.nodes)].map(k=>[k,[]]));for(const [id,r]of Object.entries(s.nodes))children[r.parentId??'$project'].push(id);return {scheme:'resident-build-context-v1',children,devices:{}};};
     const ctx=context(before),pre=structuredClone(before);
     if(n.fault==='background-library')pre.openedProjects['7']={handle:7,path:'background.library',primary:false,library:true};
     if(n.fault==='foreign-project')pre.openedProjects['7']={handle:7,path:'foreign.project',primary:false,library:false};
     await put('build-context-before.json',ctx);await put('checkpoint.json',{request:req,state:before,diskHash:req.diskHash,residentVersion:version});await put('predispatch.json',{state:pre,diskHash:req.diskHash,buildContext:ctx});
     await put('dispatch.json',{operationId:req.operationId,requestId:req.requestId,action:'build-application',applicationId:APP,inputResidentVersion:version,sourceVersion:buildSourceVersion(before,APP)});
     await put('diagnostics-cleared.json',{categories:['c']});await put('build-call.json',{applicationId:APP});const input=structuredClone(pre);if(n.fault==='build-input-change')input.nodes[OBJ].implementation='changed during clearing';await put('build-input.json',{state:input,diskHash:req.diskHash,buildContext:ctx});n.builds++;n.built=structuredClone(n.state);
     await put('build-returned.json',{applicationId:APP});
     const rows=n.fault==='compiler-error'?[{severity:'error',text:'真实替身错误',category:'c'}]:[],compiler={applicationId:APP,completed:true,diagnosticsComplete:true,diagnostics:rows,categories:[{category:'c',count:rows.length,endObserved:true}]};
     if(n.fault==='diagnostic-gap')compiler.diagnosticsComplete=false;
     await put('compiler-result.json',compiler);
     if(n.fault==='source-change')n.state.nodes[OBJ].implementation='unauthorized';
     const after=structuredClone(n.state),post=context(after);await put('build-after-state.json',{state:after,diskHash:req.diskHash});await put('after.json',{state:after,diskHash:req.diskHash,buildContext:post});
     // A dishonest producer is intentionally tested; the Node verifier must independently reject.
     const proof={passed:true,addedDeviceIds:[],sourceUnchanged:true,directLibrariesUnchanged:true,taskCallsUnchanged:true};await put('verification.json',proof);
     Object.assign(data,{completed:true,diagnosticsComplete:true,diagnostics:rows,targetKind:'application',errorCount:rows.length,warningCount:0,buildPassed:!rows.length,compileCalls:1,buildEvidenceScope:'resident-memory',buildInputResidentVersion:version,builtSourceVersion:buildSourceVersion(before,APP),compilerResultHash:hash(compiler),buildConservation:proof,persistedToProject:false,persistedToWorkingCopy:false,snapshot:hash(deps(after)),residentVersion:hash({dependencies:deps(after),diskHash:req.diskHash})});
     if(n.fault==='wrong-build-version')data.buildInputResidentVersion='f'.repeat(64);
     if(n.fault==='wrong-source-version')data.builtSourceVersion='f'.repeat(64);
     if(n.fault==='false-pass')data.buildPassed=false;
     if(n.fault==='extra-build')data.compileCalls=2;
    }
    if(['read','change','add_struct_field','set_initializer'].includes(req.command)&&status==='succeeded')Object.assign(data,readNativeFixture(n.state,req.args.objectId));
    if(req.command==='libraries'){
     const a=req.args;
     if(!a.expectedVersion)n.libraryCapture={inventory:n.captureLibraries(before,a,req.diskHash),id:req.operationId};
     const {inventory,id}=n.libraryCapture;
     data.libraryInventory=inventory;data.libraryCaptureHash=hash(inventory);
     data.readOrigin={kind:a.expectedVersion?'recorded-inventory':'ide',inventoryOperationId:id};
     await put('library-after.json',{state:before,diskHash:req.diskHash});
    }
    if(req.command==='catalog'){
     data.catalogInventory=n.captureCatalog();
     await put('catalog-after.json',{state:before,diskHash:req.diskHash});
    }
    if(req.command==='structure'){
     const a=req.args;
     if(!a.expectedVersion){
      const all=Object.values(before.nodes),shown=all.slice(0,a.maxNodes),truncated=shown.length!==all.length;
      const nodes=shown.map((row,index)=>({index,objectId:row.objectId,parentId:row.parentId,parentIndex:row.parentId===null?null:shown.findIndex(p=>p.objectId===row.parentId),
       path:row.path,name:row.path.at(-1),nativeTypeId:row.nativeTypeId,pathComplete:true,kind:index===0?'application':'pou',typeBasis:index===0?'native-is_application':'native-type-id',
       isDevice:false,childrenRead:!truncated,unavailableFields:[]}));
      const inventory={projectId:a.projectId,projectPath:req.projectPath,diskHash:req.diskHash,nodes,scope:{description:'Native fixture tree',maxNodes:a.maxNodes,capturedNodes:shown.length,
       treeComplete:!truncated,coverageComplete:!truncated,truncated,enumerationFailures:[]},identityLimitations:'fixture',organizationScheme:ORGANIZATION_SCHEME,
       organizationVersions:truncated?{}:{[APP]:residentOrganization(before,a.projectId,APP).version}};
      n.structureCapture={inventory,inventoryOperationId:req.operationId};
     }
     const capture=n.structureCapture,projected=nativeInventoryResult({status:'succeeded',operationId:req.operationId,data:capture.inventory},a,'project_structure',
      {kind:a.expectedVersion?'recorded-inventory':'ide',inventoryOperationId:capture.inventoryOperationId});
     if(projected.status==='succeeded'){
      await put('structure.json',capture);Object.assign(data,projected.data);
     }else{status='conflict';Object.assign(data,{firstError:{dispatched:false},secondaryErrors:[],recoverableRejection:true});}
    }
    if(req.command==='list'){
     const objects=[],excluded=[];
     for(const [id,row] of Object.entries(n.state.nodes).sort(([a],[b])=>a.localeCompare(b))){
      if(row.applicationId!==APP)continue;
      try{const {declaration,implementation,...obj}=readNativeFixture(n.state,id);objects.push(obj);}
      catch(e){excluded.push({objectId:id,path:row.path,reason:e.message});}
     }
     Object.assign(data,{objects,total:objects.length,complete:true,nextOffset:null,excluded});
    }
    if(n.fault==='wrong-path')data.path=['wrong'];if(n.fault==='saved')data.saved=true;if(n.fault==='list-row')data.objects=[];if(n.fault==='embedded-mismatch')data.embeddedObjectTypes=[ST];
    data.residentEvidence={launchId:intent.launchId,sequence:req.sequence,processIdentity:{pid:identity.pid,startId:identity.startId},requestHash:hash(req),requestCompleted:true,ideExitRequested:false};
    if(clearOwner)data.residentEvidence.ownershipRecords=[clearOwner];
    if(readReceipts){
     const entered={launchId:intent.launchId,requestHash:hash(req),processIdentity:data.residentEvidence.processIdentity};
     await put('request-entered.json',entered);
     const records=[];
     async function sample(state){
      const ordinal=records.length+1,name='ownership-'+String(ordinal).padStart(4,'0')+'.json';
      const row={...entered,scheme:'resident-public-ownership-v1',ordinal,operationId:req.operationId,requestId:req.requestId,sequence:req.sequence,projectPath:req.projectPath,
       projectHandle:0,raw:{returned:state.openedProjects['0'],primary:state.openedProjects['0'],all:Object.values(state.openedProjects),readErrors:[]},
       scriptHash:intent.scriptHash,coreHash:intent.coreHash,nativeValidation:{passed:true,error:null},attempts:{open:1,read:++ownershipReads,replace:ownershipWrites,build:ownershipBuilds}};
      await put(name,row);records.push({name,sha256:hash(row)});
     }
     await sample(before);
     if(data.saved||req.command==='build'){
      if(req.command==='build')ownershipBuilds++;
      else if(req.command==='create_property')ownershipWrites+=req.args.propertyMode==='read-write'?5:3;
      else if(req.command==='change'&&['property_get','property_set'].includes(req.args.objectType)){
       const old=before.nodes[req.args.objectId];ownershipWrites+=Number(old.declaration!==req.args.declaration)+Number(old.implementation!==req.args.implementation);
      }else ownershipWrites++;
      await sample(n.state);
     }
     data.residentEvidence.ownershipRecords=records;
     if(n.fault==='readonly-conflict'){
      status='conflict';const firstError={dispatched:false,phase:'snapshot-returned',type:'Rejection',message:'Object listing version changed; restart first page'};
      for(const key of Object.keys(data))if(key!=='residentEvidence')delete data[key];
      Object.assign(data,{saved:false,reopened:false,closed:false,saveCalls:0,saveOutcome:'not-attempted',recoverableRejection:true,secondaryErrors:[],firstError});
      await put('first-error.json',firstError);
     }
    }
    const result={contractVersion:'1.0.0',operationId:req.operationId,requestId:req.requestId,status,summary:'fixture-only',data};await put('result.json',result);
    if(n.fault==='missing-completion')return;
    await put('completed.json',{launchId:intent.launchId,sequence:req.sequence,processIdentity:data.residentEvidence.processIdentity,requestHash:hash(req),resultHash:hash(result)});
    if(n.fault==='exit'){n.running=false;child.emit('exit',1,null);}
   }catch(e){n.error=e;}finally{busy=false;}},5);n.loops.push(loop);
  })().catch(e=>n.error=e);return child;
 };
 const channel=new ResidentChannel(config,path.resolve('.'),{spawn:spawnHook,probe:async()=>n.running?{state:'running',identity}:{state:'exited'},occupancy:async()=>{}});
 const adapter={residentOwned:()=>channel.owned(),assertResidentRelease:()=>channel.assertReleaseReady(),waitForObservations:()=>channel.observe(),executeResident:(...a)=>channel.execute(...a),execute:()=>{throw Error('Forbidden batch fallback');},reconcile:()=>{throw Error('Forbidden exit reconcile');}};
 const service=new EngineeringService(config,adapter);
 t.after(async()=>{n.loops.forEach(clearInterval);if(n.child&&n.running){n.running=false;n.child.emit('exit',0,null);}await channel.observe();if(n.retainChangedLease)await assert.rejects(service.store.release(),e=>e.code==='LOCK_CHANGED');else await service.store.release();});
 const done=r=>waitForOperation(service.call.bind(service),r);
 const call=async(name,args)=>{try{return await done(await service.call(name,args));}catch(e){if(typeof e.status!=='string'||typeof e.code!=='string')throw e;return {status:e.status,error:{code:e.code,message:e.message}};}};
 const opening=call('project_open',{requestId:'open',projectPath:file,...(omitApplication?{}:{applicationId:APP}),sessionMode:'resident'});
 if(onOpening)await onOpening({service,n,opening});
 const opened=await opening;assert.equal(opened.status,'succeeded',JSON.stringify(opened));const target={projectId:opened.data.session.projectId,applicationId:APP,targetKind:'application'};
 const read=()=>call('object_read',{...target,objectId:OBJ});
 const change=(r,requestId,implementation='x := 8; // 改动')=>call('code_apply_change',{...target,objectId:OBJ,requestId,expectedHash:r.data.contentHash,expectedResidentVersion:r.data.residentVersion,declaration:r.data.declaration,implementation});
 return {root,file,n,config,channel,service,call,target,read,change,opened,spawnHook,identity};
}
test('resident service: five independent edits, same owned process/handle, one save per modification and request dedup',async t=>{
 const f=await fixture(t),original=await fs.readFile(f.file);for(let i=0;i<5;i++){const r=await f.read(),text=`x := ${i+2}; // 中文`;const changed=await f.change(r,'change-'+i,text);assert.equal(changed.status,'succeeded',JSON.stringify(changed));assert.equal(changed.data.saved,true);assert.equal(changed.data.reopened,false);assert.equal((await f.change(r,'change-'+i,text)).operationId,changed.operationId);assert.equal((await f.read()).data.implementation,text);}
 assert.equal(f.n.launches,1);assert.equal(f.n.writes,5);assert.notDeepEqual(await fs.readFile(f.file),original);assert.equal(f.n.requests.length,16);assert.equal(f.n.error,undefined);
});
test('resident dispatched path: raw TEMP spelling follows owned intent through two edits',async t=>{
 const f=await fixture(t),original=await fs.readFile(f.file),canonical=await fs.realpath(f.file);
 assert.equal(f.n.intent.projectPath,canonical);assert.equal(f.n.state.projectPath,canonical);assert.equal(f.n.state.openedProjects['0'].path,canonical);
 let r=await f.read();for(const [id,text] of [['path-edit-1','x := 7; // 中文'],['path-edit-2','x := 8; // 中文']]){
  const changed=await f.change(r,id,text);assert.equal(changed.status,'succeeded',JSON.stringify(changed));r=await f.read();assert.equal(r.data.implementation,text);
 }
 assert.equal(f.n.writes,2);assert.equal(f.n.launches,1);assert.equal(f.n.error,undefined);assert.equal(f.n.requests.length,6);
 assert.ok(f.n.requests.every(x=>x.projectPath===canonical));assert.notDeepEqual(await fs.readFile(f.file),original);
});
test('first startup intent remains bound to open while the next read has its own operation and sequence',async t=>{
 const f=await fixture(t),before=await fs.readFile(path.join(f.n.intent.directory,'intent.json'));
 const result=await f.read();assert.equal(result.status,'succeeded');
 assert.deepEqual(f.n.requests.map(r=>[r.operationId,r.sequence]),[[f.opened.operationId,1],[result.operationId,2]]);
 const intent=JSON.parse(before);
 assert.equal(intent.firstRequest.operationId,f.opened.operationId);
 for(const r of f.n.requests){
  const op=await f.service.store.operation(r.operationId);
  assert.equal(op.bridge.launchId,intent.launchId);assert.equal(op.bridge.pid,f.identity.pid);
 }
 assert.deepEqual(await fs.readFile(path.join(intent.directory,'intent.json')),before);
});
test('resident dispatched path: genuinely different file snapshot still freezes without writing',async t=>{
 const f=await fixture(t),other=path.join(f.root,'different.project');await fs.copyFile(f.file,other);
 assert.notEqual((await fs.stat(f.file)).ino,(await fs.stat(other)).ino);
 f.n.state.projectPath=other;f.n.state.openedProjects['0'].path=other;
 const r=await f.read();assert.equal(r.status,'unknown');assert.equal(r.error.code,'RESIDENT_EVIDENCE_ERROR');assert.match(r.error.message,/another project/);
 const count=f.n.requests.length;await f.read();assert.equal(f.n.requests.length,count);assert.equal(f.n.writes,0);
});
test('resident service: stale memory is zero-write rejection; later new read and explicit change supported',async t=>{const f=await fixture(t),r=await f.read();f.n.state.nodes[OBJ].implementation='x := 3;';assert.equal((await f.change(r,'stale')).status,'conflict');assert.equal(f.n.writes,0);assert.equal((await f.change(await f.read(),'new')).status,'succeeded');});
test('resident service: unadapted save/create/copy/variables never use batch path',async t=>{const f=await fixture(t);for(const name of ['project_save','project_create','project_open_copy','variable_edit','device_catalog']){const r=await f.call(name,{...f.target,requestId:name});assert.equal(r.status,'unsupported',JSON.stringify(r));assert.equal(r.error.code,'RESIDENT_TOOL_NOT_ADAPTED');}assert.equal(f.n.requests.length,1);});
test('resident same-path file replacement is blocked even with identical bytes',async t=>{const f=await fixture(t);await fs.rename(f.file,f.file+'.original');await fs.copyFile(f.file+'.original',f.file);const r=await f.read();assert.equal(r.error.code,'RESIDENT_FILE_REPLACED');assert.equal(f.n.requests.length,1);});
for(const fault of ['wrong-path','saved','missing-completion','exit'])test('resident evidence failure freezes without retry: '+fault,async t=>{const f=await fixture(t);f.n.fault=fault;const r=await f.read();assert.equal(r.status,'unknown',JSON.stringify(r));const count=f.n.requests.length;await f.read();assert.equal(f.n.requests.length,count);assert.equal(f.n.launches,1);});
test('resident list independent result identity check',async t=>{const f=await fixture(t);f.n.fault='list-row';const r=await f.call('object_list',{...f.target,offset:0,limit:50});assert.equal(r.status,'unknown');});

const VAR_DECL='a9ed5b7e-75c5-4651-af16-d2c27e98cb94';
for(const parts of [[ST],[VAR_DECL,ST],[ST,VAR_DECL]])test('resident service known ST parts list/read/change retains raw evidence: '+parts.join(','),async t=>{
 const f=await fixture(t);f.n.state.nodes[OBJ].embeddedObjectTypes=parts;const before=structuredClone(f.n.state);
 const listed=await f.call('object_list',{...f.target,offset:0,limit:50});assert.equal(listed.status,'succeeded',JSON.stringify(listed));assert.deepEqual(listed.data.objects[0].embeddedObjectTypes,parts);
 const r=await f.read();assert.equal(r.status,'succeeded');assert.deepEqual(r.data.embeddedObjectTypes,parts);
 const changed=await f.change(r,'known-st');assert.equal(changed.status,'succeeded',JSON.stringify(changed));assert.deepEqual(changed.data.embeddedObjectTypes,parts);
 const expected=structuredClone(before);expected.nodes[OBJ].implementation=changed.data.implementation;assert.deepEqual(f.n.state,expected);assert.equal(f.n.writes,1);assert.equal(changed.data.saved,true);assert.equal(changed.data.compileCalls,0);
});
for(const parts of [null,[],[VAR_DECL],[ST,ST],[ST,VAR_DECL,VAR_DECL],[ST,APP],[ST,VAR_DECL,APP],[ST,null],ST,[ST,VAR_DECL.toUpperCase()]])test('resident rejects incomplete/unknown/duplicate ST parts '+JSON.stringify(parts),()=>{const s=state('x');s.nodes[OBJ].embeddedObjectTypes=parts;assert.throws(()=>residentObject(s,OBJ,APP));});
test('supported ST metadata change still invalidates old write version',async t=>{const f=await fixture(t),r=await f.read();f.n.state.nodes[OBJ].embeddedObjectTypes=[VAR_DECL,ST];assert.equal((await f.change(r,'metadata-stale')).status,'conflict');assert.equal(f.n.writes,0);});
for(const fault of ['embedded-mismatch','after-embedded'])test('resident independent ST metadata evidence mismatch freezes: '+fault,async t=>{
 const f=await fixture(t);f.n.state.nodes[OBJ].embeddedObjectTypes=[VAR_DECL,ST];const r=await f.read();assert.equal(r.status,'succeeded');f.n.fault=fault;
 const result=fault==='after-embedded'?await f.change(r,'metadata-after'):await f.read();assert.equal(result.status,'unknown',JSON.stringify(result));const count=f.n.requests.length;await f.read();assert.equal(f.n.requests.length,count);assert.equal(f.n.writes,fault==='after-embedded'?1:0);assert.equal(f.n.launches,1);
});

test('normal resident exit followed by EOF permits lifecycle release, without losing owned routing',async t=>{
 const f=await fixture(t);let released=0,closed=0;const errors=[];
 const lifecycle=new ServiceLifecycle({stopAdmission:()=>f.service.stopAdmission(),drain:()=>f.service.drain(),
  observe:()=>f.channel.observe(),status:async()=>({status:'succeeded',data:{writeFrozen:false,pending:[]}}),
  release:()=>releaseObservedLease({residentOwned:()=>f.channel.owned(),assertResidentRelease:()=>f.channel.assertReleaseReady()},async()=>{released++;}),
  close:async()=>{closed++;},record:async()=>{},failed:e=>errors.push(e)});
 const ending=lifecycle.request('stdin-end');await new Promise(r=>setTimeout(r,20));assert.equal(released,0);assert.equal(closed,0);
 f.n.running=false;f.n.child.emit('exit',0,null);await ending;
 assert.equal(released,1,JSON.stringify(errors.map(e=>e.message)));assert.equal(closed,1);assert.deepEqual(errors,[]);
 assert.equal(f.channel.owned(),true,'ownership remains a routing barrier after exit');
 await assert.rejects(f.channel.execute({operationId:randomUUID(),requestId:'no-reopen',command:'inspect',projectPath:f.file,args:{}},path.join(f.root,'no-reopen'),async()=>{}));
 assert.equal(f.n.launches,1);
});

for(const fault of ['live','nonzero','signal','null-code','close-without-exit','exit-publication','missing-start','changed-exit','changed-start','prior-unknown'])test('resident lease retained: '+fault,async t=>{
 const f=await fixture(t);let released=0;
 if(fault==='prior-unknown'){f.n.fault='wrong-path';assert.equal((await f.read()).status,'unknown');}
 if(fault==='exit-publication')await fs.mkdir(path.join(f.n.intent.directory,'process-exit.json'));
 if(fault==='live'){
  await assert.rejects(releaseObservedLease({residentOwned:()=>true,assertResidentRelease:()=>f.channel.assertReleaseReady()},async()=>{released++;}));
 }else{
  f.n.running=false;
  if(fault==='close-without-exit')f.n.child.emit('close',null,null);
  else f.n.child.emit('exit',fault==='nonzero'?23:fault==='null-code'?null:0,fault==='signal'?'SIGTERM':null);
  await f.channel.observe();
  if(fault==='missing-start')await fs.unlink(path.join(f.n.intent.directory,'process-start.json'));
  if(fault==='changed-exit'){const p=path.join(f.n.intent.directory,'process-exit.json'),r=await readJson(p);r.processIdentity.startId='different';await fs.writeFile(p,JSON.stringify(r));}
  if(fault==='changed-start'){const p=path.join(f.n.intent.directory,'process-start.json'),r=await readJson(p);r.launchId=randomUUID();await fs.writeFile(p,JSON.stringify(r));}
  await assert.rejects(releaseObservedLease({residentOwned:()=>true,assertResidentRelease:()=>f.channel.assertReleaseReady()},async()=>{released++;}));
 }
 assert.equal(released,0);assert.equal(f.channel.owned(),true);assert.equal(f.n.launches,1);
});

test('exit receipt while a resident request is in flight cannot authorize release',async t=>{
 const f=await fixture(t);f.n.fault='timeout';const pending=f.read();
 for(let i=0;i<100&&f.n.requests.length<2;i++)await new Promise(r=>setTimeout(r,5));
 assert.equal(f.n.requests.length,2);f.n.running=false;f.n.child.emit('exit',0,null);
 await assert.rejects(f.channel.assertReleaseReady());assert.equal((await pending).status,'unknown');await f.channel.observe();await assert.rejects(f.channel.assertReleaseReady());
});

test('lifecycle pending or frozen state retains lease even with normal resident exit',async t=>{
 const f=await fixture(t);f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();
 for(const data of [{writeFrozen:true,pending:[]},{writeFrozen:false,pending:[{operationId:'pending'}]}]){
  let released=0;const lifecycle=new ServiceLifecycle({stopAdmission:()=>{},drain:async()=>{},observe:()=>f.channel.observe(),status:async()=>({status:'succeeded',data}),
   release:()=>releaseObservedLease({residentOwned:()=>true,assertResidentRelease:()=>f.channel.assertReleaseReady()},async()=>{released++;}),close:async()=>{},record:async()=>{},failed:()=>{}});
  await lifecycle.request('stdin-end');assert.equal(released,0);
 }
});

test('owned adapter without an exit release verifier remains retained',async()=>{
 let released=0;await assert.rejects(releaseObservedLease({residentOwned:()=>true},async()=>{released++;}));assert.equal(released,0);
});

test('explicit new service project_open reaches native fresh open only after proven closed unchanged session',async t=>{
 const f=await fixture(t);f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();await f.service.store.release();
 const oldSession=await f.service.store.session();let calls=0,newRequest;
 const next=new EngineeringService(f.config,{residentOwned:()=>false,executeResident:async req=>{calls++;newRequest=req;throw Error('offline fixture stops before new native launch');},execute:async()=>{throw Error('batch forbidden');},reconcile:async()=>{throw Error('reconcile forbidden');}},
  {probe:async()=>({state:'exited'})});
 let result=await next.call('project_open',{requestId:'explicit-reopen',projectPath:f.file,applicationId:APP,sessionMode:'resident'});
 while(result.status==='running'){await new Promise(r=>setTimeout(r,5));result=await next.call('operation_status',{operationId:result.operationId});}
 assert.equal(calls,1,JSON.stringify(result));assert.equal(newRequest.command,'inspect');
 const op=await next.store.operation(result.operationId);assert.equal(op.project.projectId,oldSession.projectId);assert.notEqual(op.project.sessionId,oldSession.sessionId);
 assert.equal((await next.store.session()).sessionId,oldSession.sessionId,'failed new open must not rewrite prior registry');await next.store.release();
});

test('closed resident proof accepts original legal initial open with inferred unique Application',async t=>{
 const f=await fixture(t,{omitApplication:true});f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();
 const s=await f.service.store.session(),original=f.n.requests[0];assert.equal(Object.hasOwn(original.args,'applicationId'),false);
 const p=await verifyClosedResident(f.service.store,s,'new-explicit',async()=>({state:'exited'}));
 assert.equal(p.priorSessionId,s.sessionId);assert.equal(p.operationIds.length,1);assert.equal(f.n.launches,1);assert.equal(f.n.writes,0);assert.equal(Object.hasOwn(original.args,'applicationId'),false);
});

// The old service and native process are simulated; all request/ledger verification uses production paths.
for(const fault of ['none','partial-publish','extra-request','missing-request','queue-mismatch','foreign-owner','foreign-probe-domain','explicit-null-exit','process-error','unrecorded-save','missing-entered','missing-first-error','missing-owner-row','wrong-snapshot','prior-write','live-service','live-ide','unconfirmed','disk-change','nonzero','signal','unknown','running']){
 test('fresh disk open after exited read-only session without exit receipt: '+fault,async t=>{
  const f=await fixture(t,{omitApplication:true,readReceipts:true});
  if(fault==='prior-write')await f.change(await f.read(),'old-write');
  f.n.fault='readonly-conflict';
  const listed=await f.call('object_list',{...f.target,limit:1,expectedResidentVersion:'e'.repeat(64)});
  assert.equal(listed.status,'conflict',JSON.stringify(listed));
  f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();await f.service.store.release();
  const dir=f.n.intent.directory,req=f.n.requests.at(-1),ipc=req.directory,exitFile=path.join(dir,'process-exit.json');
  await fs.unlink(exitFile);
  if(fault==='partial-publish')await fs.writeFile(path.join(dir,'request-3.json.publishing'),'{}');
  if(fault==='extra-request')await fs.copyFile(path.join(dir,'request-2.json'),path.join(dir,'request-3.json'));
  if(fault==='missing-request')await fs.unlink(path.join(dir,'request-2.json'));
  if(fault==='queue-mismatch')await fs.writeFile(path.join(dir,'request-2.json'),JSON.stringify({...req,command:'change'}));
  if(fault==='foreign-owner'){const op=await f.service.store.operation(req.operationId);op.ownerIdentity.startId='23';await f.service.store.saveOp(op);}
  if(fault==='explicit-null-exit')await fs.writeFile(exitFile,'null');
  if(fault==='process-error')await fs.writeFile(path.join(dir,'process-error.json'),'{}');
  if(fault==='unrecorded-save')await fs.writeFile(path.join(ipc,'save-call.json'),'null');
  if(fault==='missing-entered')await fs.unlink(path.join(ipc,'request-entered.json'));
  if(fault==='missing-first-error')await fs.unlink(path.join(ipc,'first-error.json'));
  if(fault==='missing-owner-row')await fs.unlink(path.join(ipc,'ownership-0001.json'));
  if(fault==='wrong-snapshot'){const b=await readJson(path.join(ipc,'before.json'));b.diskHash='0'.repeat(64);await fs.writeFile(path.join(ipc,'before.json'),JSON.stringify(b));}
  const op=await f.service.store.operation(req.operationId),start=await readJson(path.join(dir,'process-start.json'));
  if(fault==='unknown'||fault==='running'){op.status=fault;await f.service.store.saveOp(op);}
  if(fault==='disk-change')await fs.appendFile(f.file,'external change');
  if(fault==='nonzero'||fault==='signal')await fs.writeFile(exitFile,JSON.stringify({launchId:req.launchId,processIdentity:start.processIdentity,pid:start.processIdentity.pid,code:fault==='nonzero'?2:null,signal:fault==='signal'?'SIGTERM':null,lastSequence:2,at:new Date().toISOString()}));
  const probe=async pid=>{
   if(fault==='foreign-probe-domain')return {state:'running',identity:{version:1,platform:process.platform,host:'different-machine',pid,startId:'7'}};
   if(fault==='live-service'&&pid===op.ownerPid)return {state:'running',identity:op.ownerIdentity};
   if(fault==='live-ide'&&pid===start.processIdentity.pid)return {state:'running',identity:start.processIdentity};
   if(fault==='unconfirmed')return {state:'unconfirmed',reason:'fixture'};
   return {state:'exited'};
  };
  const s=await f.service.store.session();
  if(fault!=='none'){await assert.rejects(verifyClosedResident(f.service.store,s,'next-open',probe));return;}
  const proof=await verifyClosedResident(f.service.store,s,'next-open',probe);
  assert.equal(proof.basis,'exited-read-only-session');assert.equal(proof.exit,null);assert.equal(proof.operationIds.length,2);
  const recorded={fileIdentity:proof.fileIdentity,diskHash:proof.diskHash};
  await assert.rejects(verifyHistoricalClosedResident(f.service.store,s,'later',recorded,probe,readJson));
  await assert.rejects(verifyHistoricalClosedResident(f.service.store,s,'later',recorded,probe,readJson,'exited-saved-file-session'));
  const historical=await verifyHistoricalClosedResident(f.service.store,s,'later',recorded,probe,readJson,true);
  assert.ok(sameClosedResidentProof(proof,historical));assert.equal(sameClosedResidentProof({...proof,lastRequestFinishedAt:'changed'},historical),false);
  const bound={...recorded,priorLaunchId:proof.priorLaunchId};
  const verify=()=>verifyHistoricalClosedResident(f.service.store,s,'later',bound,probe,readJson,true,async(launch,scope)=>{
   assert.equal(launch,proof.priorLaunchId);assert.equal(scope.lastStateOperationId,s.lastStateOperationId);
   return f.service.store.operations();
  });
  assert.ok(sameClosedResidentProof(proof,await verify()));
  await assert.rejects(verifyHistoricalClosedResident(f.service.store,s,'later',{...bound,priorLaunchId:randomUUID()},probe,readJson,true),/anchor differs/);
  const peer={...op,operationId:randomUUID(),project:{...op.project,sessionId:randomUUID()}};
  await f.service.store.saveOp(peer);
  await assert.rejects(verify(),/coverage differs/); // Missing exit requires all operations on that launch.
  await f.service.store.saveOp({...peer,project:op.project}); // Same session, duplicate requestId.
  await assert.rejects(verify(),/coverage differs/);
  await fs.unlink(f.service.store.file('operations/'+peer.operationId+'.json'));
  let requests=0;const next=new EngineeringService(f.config,{residentOwned:()=>false,executeResident:async req=>{requests++;assert.equal(req.command,'inspect');throw Error('test stop at new native dispatch');}},{probe});
  try{
   const observed=await next.call('session_status',{});assert.equal(observed.data.session.residentObservation.state,'exited-read-only-session');assert.equal(requests,0);
   const response=await waitForOperation(next.call.bind(next),await next.call('project_open',{sessionMode:'resident',projectPath:f.file,requestId:'fresh-disk-open'}));
   const fresh=await next.store.operation(response.operationId);
   assert.equal(requests,1);assert.notEqual(fresh.project.sessionId,s.sessionId);
   assert.equal((await readJson(path.join(fresh.bridge.directory,'resident-reopen-precheck.json'))).exit,null);
   assert.equal(await readJson(exitFile),undefined);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
  }finally{await next.store.release();}
 });
}

// Production query + production closed-session proof; the IDE is a synthetic
// producer in fixture(), never a real process or a copy of a historical ledger.
for(const defect of ['none','missing-exit','abnormal-exit','missing-request','changed-result','changed-disk','different-session','missing-anchor','duplicate-path','old-service-active','probe-unconfirmed','registry-concurrent'])test('resident query fresh-open evidence: '+defect,async t=>{
 const f=await fixture(t);f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();await f.service.store.release();
 const original=await f.service.store.session(),anchor=await f.service.store.operation(original.lastStateOperationId),dir=f.n.requests[0].directory;
 const edit=async(p,fn)=>{const v=JSON.parse(await fs.readFile(p,'utf8'));fn(v);await fs.writeFile(p,JSON.stringify(v));};
 if(defect==='missing-exit')await fs.unlink(path.join(f.n.intent.directory,'process-exit.json'));
 if(defect==='abnormal-exit')await edit(path.join(f.n.intent.directory,'process-exit.json'),v=>v.code=17);
 if(defect==='missing-request')await fs.unlink(path.join(dir,'request.json'));
 if(defect==='changed-result')await edit(path.join(dir,'result.json'),v=>v.summary='unbound changed result');
 if(defect==='changed-disk')await fs.appendFile(f.file,'external bytes');
 if(['different-session','missing-anchor','duplicate-path'].includes(defect)){
  const r=await f.service.store.registry();
  if(defect==='different-session')r.projects[0].sessionId=randomUUID();
  if(defect==='missing-anchor')delete r.projects[0].lastStateOperationId;
  if(defect==='duplicate-path')r.projects.push({...r.projects[0],projectId:randomUUID(),sessionId:randomUUID()});
  await f.service.store.put('registry.json',r);
 }
 let calls=0;const denied=async()=>{calls++;throw Error('No native request in query');};
 const next=new EngineeringService(f.config,{residentOwned:()=>false,execute:denied,executeResident:denied,reconcile:denied},{probe:async pid=>
  defect==='old-service-active'&&pid===anchor.ownerPid?{state:'running',identity:anchor.ownerIdentity}:defect==='probe-unconfirmed'?{state:'unconfirmed'}:{state:'exited'}});
 if(defect==='registry-concurrent'){
  let reads=0;const originalRead=next.store.registry.bind(next.store);
  next.store.registry=async()=>{const r=await originalRead();r.revision+=++reads;return r;};
 }
 const tree=async dir=>{const out=[];for(const e of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())out.push(...await tree(p));else out.push([p,hash(await fs.readFile(p))]);}return out.sort();};
 const before=await tree(f.root),status=await statusWire(next);
 let listed;
 try{listed=await next.projects();}catch(e){assert.ok(['registry-concurrent','duplicate-path'].includes(defect));assert.equal(e.code,defect==='duplicate-path'?'CORRUPT_REGISTRY':'STATUS_EVIDENCE_CHANGED');}
 if(defect==='none'){
  const wireList=await statusWire(next,'project_list');assert.deepEqual(wireList,listed);
  assert.equal(status.data.availability,'available');assert.equal(status.data.writeFrozen,false);
  assert.equal(status.data.session.residentObservation.memoryAvailable,false);assert.equal(status.data.session.residentObservation.explicitOpenRequired,true);
  assert.equal(status.data.session.residentObservation.priorSessionId,original.sessionId);
  assert.equal(listed.data.projects[0].availability,'explicit-open-required');
  const {residentObservation,...registration}=status.data.session;
  assert.deepEqual(registration,original,'raw registration is retained, not rewritten as an active IDE');
 }else if(defect==='registry-concurrent'){
  assert.equal(status.status,'conflict');assert.equal(status.error.code,'STATUS_EVIDENCE_CHANGED');
  assert.equal(status.data,undefined,'stale snapshot exposes no usable session or availability');
 }else{
  assert.equal(status.data.writeFrozen,true,defect);assert.notEqual(status.data.availability,'explicit-open-required');
  if(listed)assert.ok(listed.data.projects.every(p=>p.writeFrozen===true));
 }
 assert.equal(calls,0);assert.deepEqual(await tree(f.root),before);
});

test('resident owned-channel status travels through the public MCP output contract without claiming memory verification',async t=>{
 const f=await fixture(t),raw=await f.service.store.registry(),writes=f.n.writes,saves=f.n.saves;
 const status=await statusWire(f.service),listed=await statusWire(f.service,'project_list');
 assert.equal(status.status,'succeeded');assert.equal(status.data.availability,'available');assert.equal(status.data.writeFrozen,false);
 assert.equal(status.data.session.residentObservation.state,'owned-channel');assert.equal(status.data.session.residentObservation.memoryHealthVerified,false);
 assert.equal(listed.data.projects[0].residentObservation.memoryHealthVerified,false);
 assert.deepEqual(await f.service.store.registry(),raw);assert.equal(f.n.writes,writes);assert.equal(f.n.saves,saves);
});

test('fresh-open query is not cached authorization when current disk subsequently changes',async t=>{
 const f=await fixture(t);f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();await f.service.store.release();
 let launches=0;const no=async()=>{launches++;throw Error('must not launch');};
 const next=new EngineeringService(f.config,{residentOwned:()=>false,execute:no,executeResident:no,reconcile:no},{probe:async()=>({state:'exited'})});t.after(()=>next.store.release());
 assert.equal((await statusWire(next)).data.session.residentObservation.explicitOpenRequired,true);
 await fs.appendFile(f.file,'changed after query');
 const r=await waitForOperation(next.call.bind(next),await next.call('project_open',{requestId:'fresh-open-after-disk-change',projectPath:f.file,applicationId:APP,sessionMode:'resident'}));
 assert.equal(r.status,'conflict');assert.equal(r.error.code,'RESIDENT_RECONNECT_UNSUPPORTED');assert.equal(launches,0);
});
test('archived legal inferred Application projection retains original absence and matches published selection',async()=>{
 const f=JSON.parse(await fs.readFile(new URL('./fixtures/resident-inferred-open-20261126.json',import.meta.url),'utf8'));
 const before=JSON.stringify(f);assert.equal(Object.hasOwn(f.request.args,'applicationId'),false);assert.equal(closedApplicationBinding(f.operation,f.request,f.result,f.session),true);assert.equal(JSON.stringify(f),before);
});

for(const fault of ['none','preselection-project','different-tool','different-command','later-sequence','explicit-null','explicit-other','missing-list','multiple-apps','selected-other','registered-other','anchor-list-other','missing-path','missing-response-session','different-response-session'])test('original inferred Application binding '+fault,()=>{
 const q={command:'inspect',sequence:1,args:{}},r={data:{applicationId:APP,applications:[{applicationId:APP,path:['Application']}]}},s={projectId:OBJ,sessionId:APP,applicationId:APP,applications:structuredClone(r.data.applications)},op={tool:'project_open',project:{applicationId:APP},response:{data:{session:structuredClone(s)}}};
 if(fault==='preselection-project')delete op.project.applicationId;
 if(fault==='different-tool')op.tool='object_read';if(fault==='different-command')q.command='read';if(fault==='later-sequence')q.sequence=2;
 if(fault==='explicit-null')q.args.applicationId=null;if(fault==='explicit-other')q.args.applicationId=OBJ;
 if(fault==='missing-list')delete r.data.applications;if(fault==='multiple-apps')r.data.applications.push({applicationId:OBJ,path:['Other']});
 if(fault==='selected-other')r.data.applicationId=OBJ;if(fault==='registered-other')op.project.applicationId=OBJ;
 if(fault==='anchor-list-other')s.applications=[{applicationId:OBJ,path:['Other']}];if(fault==='missing-path')delete r.data.applications[0].path;
 if(fault==='missing-response-session')delete op.response.data.session;if(fault==='different-response-session')op.response.data.session.sessionId=OBJ;
 const before=JSON.stringify([op,q,r,s]);assert.equal(closedApplicationBinding(op,q,r,s),['none','preselection-project'].includes(fault));assert.equal(JSON.stringify([op,q,r,s]),before);
});

for(const fault of ['none','live-ide','live-service','unconfirmed','missing-exit','nonzero','missing-start','exit-identity','disk-change','file-replaced','unknown','different-launch','sequence-gap','missing-completion','missing-verification','request-fingerprint','root-stop'])test('closed resident fresh-open proof '+fault,async t=>{
 const f=await fixture(t);f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();
 const s=await f.service.store.session(),anchor=await f.service.store.operation(s.lastStateOperationId),dir=f.n.intent.directory,ipc=anchor.bridge.directory;
 const change=async(file,fn)=>{const v=await readJson(file);fn(v);await fs.writeFile(file,JSON.stringify(v));};
 if(fault==='missing-exit')await fs.unlink(path.join(dir,'process-exit.json'));
 if(fault==='nonzero')await change(path.join(dir,'process-exit.json'),x=>x.code=23);
 if(fault==='missing-start')await fs.unlink(path.join(dir,'process-start.json'));
 if(fault==='exit-identity')await change(path.join(dir,'process-exit.json'),x=>x.processIdentity.startId='123');
 if(fault==='disk-change')await fs.appendFile(f.file,'changed');
 if(fault==='file-replaced'){await fs.rename(f.file,f.file+'.old');await fs.copyFile(f.file+'.old',f.file);}
 if(fault==='unknown'){anchor.status='unknown';await f.service.store.saveOp(anchor);}
 if(fault==='different-launch'){const other=structuredClone(anchor);other.operationId=randomUUID();other.requestId=randomUUID();other.bridge.launchId=randomUUID();await f.service.store.saveOp(other);}
 if(fault==='sequence-gap')await change(path.join(dir,'process-exit.json'),x=>x.lastSequence++);
 if(fault==='missing-completion')await fs.unlink(path.join(ipc,'completed.json'));
 if(fault==='missing-verification')await fs.unlink(path.join(ipc,'service-verification.json'));
 if(fault==='request-fingerprint')await change(path.join(ipc,'request.json'),x=>x.requestFingerprint='wrong');
 if(fault==='root-stop')await fs.writeFile(path.join(dir,'stop.json'),'{}');
 const probe=async pid=>fault==='unconfirmed'?{state:'unconfirmed',reason:'fixture'}:fault==='live-ide'&&pid===anchor.bridge.pid?{state:'running',identity:(await readJson(path.join(dir,'process-start.json'))).processIdentity}:fault==='live-service'&&pid===anchor.ownerPid?{state:'running',identity:anchor.ownerIdentity}:{state:'exited'};
 if(fault==='none'){const proof=await verifyClosedResident(f.service.store,s,'new-explicit',probe);assert.equal(proof.priorSessionId,s.sessionId);assert.equal(proof.diskHash,s.diskHash);}
 else await assert.rejects(verifyClosedResident(f.service.store,s,'new-explicit',probe),e=>e.code==='RESIDENT_RECONNECT_UNSUPPORTED');
 assert.equal(f.n.launches,1);assert.equal(f.n.writes,0);
});
test('resident write completion missing remains unknown, duplicate and reconcile do not rewrite',async t=>{const f=await fixture(t),r=await f.read();f.n.fault='missing-completion';const changed=await f.change(r,'uncertain');assert.equal(changed.status,'unknown');assert.equal(f.n.writes,1);assert.equal((await f.change(r,'uncertain')).operationId,changed.operationId);await f.call('operation_status',{operationId:changed.operationId,reconcile:true});assert.equal(f.n.writes,1);});
test('resident request timeout creates stop evidence, no automatic retry',async t=>{const f=await fixture(t);f.n.fault='timeout';assert.equal((await f.read()).error.code,'RESIDENT_TIMEOUT');assert.ok(await readJson(path.join(f.n.intent.directory,'stop.json')));assert.equal(f.n.writes,0);});
test('resident lifecycle observer waits for real exit and does not request it',async t=>{const f=await fixture(t);let done=false;const pending=f.channel.observe().then(()=>done=true);await new Promise(r=>setTimeout(r,30));assert.equal(done,false);assert.equal(f.n.running,true);f.n.running=false;f.n.child.emit('exit',0,null);await pending;assert.equal(done,true);});
test('resident input contract: explicit mode, version only additive; no new tools',()=>{assert.equal(VERSION,currentPackageVersion);assert.equal(Object.keys(schemas).length,38);assert.equal(schemas.project_open.parse({requestId:'x',projectPath:'x'}).sessionMode,undefined);assert.equal(schemas.project_open.parse({requestId:'x',projectPath:'x',sessionMode:'resident'}).sessionMode,'resident');assert.equal(Object.keys(outputSchemas).length,38);});
for(const change of ['wrong-app','not-root','mixed-st','child','wrong-header','wrong-type'])test('independent native whitelist rejects '+change,()=>{const s=state('x');if(change==='wrong-app')s.nodes[OBJ].applicationId=OBJ;if(change==='not-root')s.nodes[OBJ].parentId=null;if(change==='mixed-st')s.nodes[OBJ].embeddedObjectTypes.push(APP);if(change==='child')s.nodes.extra={parentId:OBJ};if(change==='wrong-header')s.nodes[OBJ].declaration='PROGRAM Another';if(change==='wrong-type')s.nodes[OBJ].nativeTypeId=APP;assert.throws(()=>residentObject(s,OBJ,APP));});
for(const event of ['spawn-error','immediate-exit','close-without-exit'])test('resident early process event is observed: '+event,async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'Resident early ')),file=path.join(root,'case.project');await fs.writeFile(file,'fixture');
 let launches=0,intentPath;const channel=new ResidentChannel({dataDir:root,executable:process.execPath,profile:'fixture',noUI:false,timeoutMs:300},path.resolve('.'),{
  occupancy:async()=>{},probe:async()=>({state:'exited'}),spawn:(_e,_a,opt)=>{launches++;intentPath=opt.env.INOPRO_RESIDENT_REQUEST;const child=new EventEmitter();if(event!=='spawn-error')child.pid=23456;
   queueMicrotask(()=>{if(event==='spawn-error'){child.emit('error',Error('fixture spawn failure'));child.emit('close');}else if(event==='immediate-exit')child.emit('exit',23,null);else child.emit('close');});return child;}
 });
 const req={operationId:randomUUID(),requestId:'early',requestFingerprint:digest('early'),command:'inspect',projectPath:file,
  args:{residentLeases:['service.lock','source.lock'].map(name=>({path:path.join(root,name),sha256:digest(name)}))}};
 const starts=[];
 await assert.rejects(channel.execute(req,path.join(root,'op'),async(pid,id)=>{starts.push([pid,id]);},await ownProcessIdentity()));await channel.observe();assert.equal(launches,1);
 const intent=await readJson(intentPath);if(event==='spawn-error'){for(let i=0;i<50&&!await readJson(path.join(intent.directory,'process-error.json'));i++)await new Promise(r=>setTimeout(r,2));assert.match((await readJson(path.join(intent.directory,'process-error.json'))).error.message,/fixture spawn failure/);}
 if(event==='immediate-exit')assert.equal((await readJson(path.join(intent.directory,'process-exit.json'))).code,23);
 assert.deepEqual(starts,[[undefined,intent.launchId]]);
 await assert.rejects(channel.execute(req,path.join(root,'other'),async()=>{}));assert.equal(launches,1);
});

test('main 0.38 input projection and pre-0.43.3 object output retain earlier contracts',async()=>{
 const {beforeEmbeddedObjectTypes}=await import('./contract-projection.mjs');
 const {z}=await import('zod'),{withoutResidentExtension}=await import('./contract-compatibility.mjs');
 const base=JSON.parse(await fs.readFile('tests/fixtures/resident-main-0380-contracts.json','utf8'));
 for(const row of base.tools){assert.equal(hash(withoutResidentExtension(z.toJSONSchema(schemas[row.name],{io:'input'}))),row.input,row.name+' input');assert.equal(hash(beforeEmbeddedObjectTypes(row.name,z.toJSONSchema(outputSchemas[row.name]))),row.output,row.name+' output');}
});

for(const mutate of [s=>s.openedProjects['0'].handle=2,s=>s.openedProjects['0'].primary='true',s=>s.thread=null,s=>s.nodes[OBJ].declaration=4,s=>s.applications.push(APP)])test('malformed ownership/source coverage never produces dependency version',()=>{const s=state('x');mutate(s);assert.throws(()=>deps(s));});

test('resident service build binds current memory and later change invalidates lastBuild, dedup compiles once',async t=>{
 const f=await fixture(t),disk=await fs.readFile(f.file);const changed=await f.change(await f.read(),'change-before-build','x := 7; // 未保存');assert.equal(changed.status,'succeeded');
 const args={...f.target,requestId:'memory-build',expectedResidentVersion:changed.data.residentVersion};
 const built=await f.call('project_build',args);assert.equal(built.status,'succeeded',JSON.stringify(built));assert.equal(built.data.buildPassed,true);assert.equal(built.data.buildEvidenceScope,'resident-memory');
 assert.equal(f.n.built.nodes[OBJ].implementation,changed.data.implementation);assert.equal((await f.service.store.session()).buildApplicable,true);
 assert.equal((await f.call('project_build',args)).operationId,built.operationId);assert.equal(f.n.builds,1);
 assert.equal((await f.read()).data.implementation,changed.data.implementation);
 assert.equal((await f.change(await f.read(),'next-memory-change','x := 8;')).status,'succeeded');assert.equal((await f.service.store.session()).buildApplicable,false);
 assert.notDeepEqual(await fs.readFile(f.file),disk);assert.equal(f.n.saves,2);assert.equal(f.n.launches,1);assert.equal(f.n.running,true);
});
test('resident service compiler errors are succeeded with failed build, allow later authorized correction',async t=>{
 const f=await fixture(t);f.n.fault='compiler-error';const r=await f.call('project_build',{...f.target,requestId:'bad-source-build',expectedResidentVersion:(await f.read()).data.residentVersion});
 assert.equal(r.status,'succeeded',JSON.stringify(r));assert.equal(r.data.buildPassed,false);assert.equal(r.data.errorCount,1);assert.equal(r.data.diagnosticsComplete,true);
 f.n.fault=null;assert.equal((await f.change(await f.read(),'correct-source')).status,'succeeded');assert.equal((await f.service.store.session()).buildApplicable,false);
});
test('resident build stale/missing version rejected before native dispatch',async t=>{
 const f=await fixture(t);for(const v of [undefined,'b'.repeat(64)]){const r=await f.call('project_build',{...f.target,requestId:'bad-'+v,...(v?{expectedResidentVersion:v}:{})});assert.equal(r.status,'conflict',JSON.stringify(r));}
 assert.equal(f.n.builds,0);assert.equal(f.n.requests.length,1);
});
test('resident project_open cannot revive same-version build from another launch',async t=>{
 const f=await fixture(t),r=await f.read();const b=await f.call('project_build',{...f.target,requestId:'built',expectedResidentVersion:r.data.residentVersion});assert.equal(b.status,'succeeded');
 const current=await f.service.store.session();assert.equal(current.buildApplicable,true);current.lastBuild.residentEvidence.launchId=randomUUID();await f.service.store.saveSession(current);
 const opened=await f.call('project_open',{requestId:'inspect-again',projectPath:f.file,applicationId:APP,sessionMode:'resident'});
 assert.equal(opened.status,'succeeded',JSON.stringify(opened));assert.equal(opened.data.session.buildApplicable,false);assert.equal(opened.data.session.lastBuild,undefined);assert.equal(f.n.builds,1);assert.equal(f.n.launches,1);
});
test('resident build permits public background library before compile, not foreign engineering project',async t=>{
 const f=await fixture(t);f.n.fault='background-library';const r=await f.call('project_build',{...f.target,requestId:'library-load',expectedResidentVersion:(await f.read()).data.residentVersion});assert.equal(r.status,'succeeded',JSON.stringify(r));
});
for(const fault of ['foreign-project','build-input-change','source-change','diagnostic-gap','wrong-build-version','wrong-source-version','false-pass','extra-build','saved','missing-completion','exit'])test('resident build independent verifier freezes '+fault,async t=>{
 const f=await fixture(t),read=await f.read();f.n.fault=fault;const args={...f.target,requestId:'build-fault',expectedResidentVersion:read.data.residentVersion},r=await f.call('project_build',args);
 assert.equal(r.status,'unknown',JSON.stringify(r));assert.equal((await f.call('project_build',args)).operationId,r.operationId);assert.equal((await f.call('operation_status',{operationId:r.operationId,reconcile:true})).status,'unknown');const count=f.n.requests.length;await f.read();assert.equal(f.n.requests.length,count);assert.equal(f.n.builds,1);
 if(!['missing-completion','exit'].includes(fault))assert.ok((await readJson(path.join(f.config.dataDir,'ipc',r.operationId,'service-verification-failed.json')))?.firstError);
});

async function protectedFiles(f){
 const s=await f.service.store.session(),op=await f.service.store.operation(f.opened.operationId);
 return Object.fromEntries(await Promise.all([path.join(f.n.intent.directory,'intent.json'),f.service.store.file('service.lock'),f.service.store.sourceLock(s.sourcePath),f.service.store.file('operations/'+op.operationId+'.json'),path.join(op.bridge.directory,'request.json')].map(async p=>[p,digest(await fs.readFile(p))])));
}
for(const replaceFile of [false,true])test('autosave own file version chain permits second change and explicit fresh open: '+replaceFile,async t=>{
 const f=await fixture(t),old=await f.service.store.session(),prior=await protectedFiles(f);f.n.replaceFile=replaceFile;
 for(const [i,text]of ['x := 7; // 中文','x := 8; // 中文'].entries()){
  const r=await f.read(),result=await f.change(r,'auto-'+i,text);assert.equal(result.status,'succeeded',JSON.stringify(result));
  assert.equal(result.data.saved,true);assert.equal(result.data.saveCalls,1);assert.equal(result.data.reopened,false);
  const op=await f.service.store.operation(result.operationId),receipt=await readJson(path.join(op.bridge.directory,'saved-registration-committed.json'));
  assert.equal(receipt.sourceHash,old.sourceHash);assert.equal(receipt.diskHash,digest(await fs.readFile(f.file)));
  assert.equal((await f.change(r,'auto-'+i,text)).operationId,result.operationId);assert.equal(f.n.saves,i+1);
 }
 assert.deepEqual(await protectedFiles(f),prior);assert.equal(f.n.launches,1);
 f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();
 const proof=await verifyClosedResident(f.service.store,await f.service.store.session(),'new-open',async()=>({state:'exited'}));assert.equal(proof.saveVersionChain.length,2);
 assert.equal(proof.diskHash,digest(await fs.readFile(f.file)));
});
test('autosave no-op keeps unsaved user memory and disk unchanged, saves zero',async t=>{
 const f=await fixture(t);f.n.state.nodes[OBJ].implementation='user unsaved content';const r=await f.read(),disk=await fs.readFile(f.file);
 const no=await f.change(r,'noop',r.data.implementation);assert.equal(no.status,'succeeded',JSON.stringify(no));assert.equal(no.data.noOp,true);assert.equal(no.data.saved,false);
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);assert.deepEqual(await fs.readFile(f.file),disk);
});
for(const fault of ['save-throw','save-unchanged','save-dirty','save-missing-dirty','save-dirty-type','save-read-mismatch','save-hash-unstable','save-return-missing','save-receipt-missing','missing-completion','exit'])test('autosave incomplete evidence freezes without repeat '+fault,async t=>{
 const f=await fixture(t),r=await f.read(),prior=await protectedFiles(f);f.n.fault=fault;
 const result=await f.change(r,'save-failure');assert.equal(result.status,'unknown',JSON.stringify(result));assert.equal(f.n.writes,1);assert.equal(f.n.saves,1);
 assert.deepEqual(await protectedFiles(f),prior);const count=f.n.requests.length;
 assert.equal((await f.change(r,'save-failure')).operationId,result.operationId);await f.read();assert.equal(f.n.requests.length,count);
 const op=await f.service.store.operation(result.operationId);await f.call('operation_status',{operationId:result.operationId,reconcile:true});assert.deepEqual(await f.service.store.operation(result.operationId),op);
});
for(const mutation of ['bytes','same-bytes-replacement','mtime','lease'])test('autosave pre-save external change blocks actual save '+mutation,async t=>{
 const f=await fixture(t),r=await f.read();f.n.beforeSave=async()=>{
  if(mutation==='bytes')await fs.appendFile(f.file,'outside');
  if(mutation==='same-bytes-replacement'){const b=await fs.readFile(f.file);await fs.rename(f.file,f.file+'.outside');await fs.writeFile(f.file,b);}
  if(mutation==='mtime')await fs.utimes(f.file,new Date(0),new Date(10000));
  if(mutation==='lease'){f.n.retainChangedLease=true;await fs.appendFile(f.service.store.sourceLock((await f.service.store.session()).sourcePath),' ');}
 };
 const result=await f.change(r,'external');assert.equal(result.status,'unknown',JSON.stringify(result));assert.equal(f.n.writes,1);assert.equal(f.n.saves,0);
});
for(const stage of ['registry-change','registry-publication','file-change','lease-change'])test('autosave result commit uncertainty cannot become success '+stage,async t=>{
 const f=await fixture(t),r=await f.read();f.n.onSaved=async req=>{
  if(stage==='registry-change'){const s=await f.service.store.session();s.extra='outside';await f.service.store.saveSession(s);}
  if(stage==='registry-publication')await fs.mkdir(path.join(req.directory,'saved-registration-committed.json'));
  if(stage==='file-change')await fs.appendFile(f.file,'outside');
  if(stage==='lease-change'){f.n.retainChangedLease=true;await fs.appendFile(f.service.store.sourceLock((await f.service.store.session()).sourcePath),' ');}
 };
 const result=await f.change(r,'commit');assert.equal(result.status,'unknown',JSON.stringify(result));const count=f.n.requests.length;await f.read();assert.equal(f.n.requests.length,count);assert.equal(f.n.saves,1);
});
for(const fault of ['missing-save-return','missing-channel-receipt','changed-receipt','changed-commit','wrong-chain','unknown','stopped','file-replaced'])test('closed own-save chain rejects '+fault,async t=>{
 const f=await fixture(t);f.n.replaceFile=true;const result=await f.change(await f.read(),'save-before-close');assert.equal(result.status,'succeeded');
 const op=await f.service.store.operation(result.operationId),dir=op.bridge.directory;
 f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();
 if(fault==='missing-save-return')await fs.unlink(path.join(dir,'save-returned.json'));
 if(fault==='missing-channel-receipt')await fs.unlink(path.join(dir,'saved-channel-accepted.json'));
 for(const [name,file]of [['changed-receipt','saved-channel-accepted'],['changed-commit','saved-registration-committed']])if(fault===name){const p=path.join(dir,file+'.json'),v=await readJson(p);v.receiptHash='f'.repeat(64);await fs.writeFile(p,JSON.stringify(v));}
 if(fault==='wrong-chain'){const p=path.join(dir,'request.json'),v=await readJson(p);v.fileIdentity='wrong';await fs.writeFile(p,JSON.stringify(v));}
 if(fault==='unknown'){op.status='unknown';await f.service.store.saveOp(op);}
 if(fault==='stopped')await fs.writeFile(path.join(f.n.intent.directory,'stop.json'),'{}');
 if(fault==='file-replaced'){const b=await fs.readFile(f.file);await fs.rename(f.file,f.file+'.external');await fs.writeFile(f.file,b);}
 await assert.rejects(verifyClosedResident(f.service.store,await f.service.store.session(),'future',async()=>({state:'exited'})),e=>e.code==='RESIDENT_RECONNECT_UNSUPPORTED');
});

test('autosave preserves and saves other current user-unsaved source without reverting it',async t=>{
 const f=await fixture(t),other='20000000-0000-4000-8000-000000000002';
 f.n.state.nodes[other]={...structuredClone(f.n.state.nodes[OBJ]),objectId:other,path:['Application','Other'],declaration:'PROGRAM Other',implementation:'(* 用户未保存的中文 *)'};
 const old=structuredClone(f.n.state.nodes[other]);const result=await f.change(await f.read(),'save-all');assert.equal(result.status,'succeeded',JSON.stringify(result));
 assert.deepEqual(f.n.state.nodes[other],old);const saved=JSON.parse(await fs.readFile(f.file,'utf8'));assert.deepEqual(saved.nodes[other],old);assert.equal(f.n.saves,1);
 assert.equal(result.data.saveReceipt.scope,'all current unsaved project contents');
});

async function libraryFixture(t,reverse=false){
 const ids=[randomUUID(),randomUUID()],names=['\u{10000}','\ue000'];
 const fields={id:'1',name:'中文😀'.repeat(100),namespace:null,is_placeholder:false,is_managed:false,system_library:false,optional:false,qualified_only:false};
 const f=await fixture(t,{prepareState(s){
  ids.forEach((id,i)=>{s.nodes[id]={...s.nodes[OBJ],objectId:id,parentId:APP,path:[...s.nodes[APP].path,names[i]],nativeTypeId:'adb5cb65-8e1d-4a00-b70a-375ea27582f3',directLibraries:[fields],declaration:null,implementation:null,embeddedObjectTypes:[]};});
 }});
 f.n.captureLibraries=(s,a,disk)=>{
  const inventory={projectId:a.projectId,applicationId:APP,targetKind:'application',projectPath:s.projectPath,applicationPath:s.nodes[APP].path,diskHash:disk,
   managers:[],references:[],scope:{description:'fixture direct references',maxReferences:a.maxReferences,capturedReferences:2,enumerationComplete:true,fieldReadComplete:true,truncated:false,enumerationFailures:[]},
   unavailableMetadata:[],limitations:[],referenceVersionScheme:LIB_CONFIG_SCHEME,placeholderVersionScheme:LIB_PLACEHOLDER_SCHEME};
  for(const id of reverse?[...ids].reverse():ids){
   const n=s.nodes[id];
   const available=inventory.references.length<a.maxReferences;
   inventory.managers.push({managerId:id,path:n.path,nativeTypeId:n.nativeTypeId,enumerationComplete:available,capturedReferences:Number(available),unavailableFields:[]});
   if(!available){Object.assign(inventory.scope,{truncated:true,enumerationComplete:false});continue;}
   inventory.references.push({index:inventory.references.length,parentIndex:null,managerId:id,managerPath:n.path,order:0,path:[...n.path,'references','0'],rawFields:fields,
    unavailableFields:[],resolutionStatus:'unknown',resolutionBasis:'getter',installedStatus:'not-queried'});
  }
  inventory.scope.capturedReferences=inventory.references.length;
  inventory.configurationVersion=libraryConfigurationVersion(inventory);inventory.placeholderConfigurationVersion=placeholderConfigurationVersion(inventory);
  return inventory;
 };
 return f;
}
async function addLibraryFixture(t,placeholder=false,prepareReferences){
 const id=randomUUID(),installed={displayName:'数学, 1.0 (试验)',company:'试验',title:'数学',version:'1.0',defaultNamespace:'MATH',repositoryFile:path.resolve('数学.library')};
 const entry={identity:hash(Object.values(installed)),...installed};
 const f=await fixture(t,{prepareState(s){
  s.nodes[id]={...s.nodes[OBJ],objectId:id,parentId:APP,path:['Application','Library Manager'],nativeTypeId:'adb5cb65-8e1d-4a00-b70a-375ea27582f3',
   directLibraries:placeholder?[{id:'3607926379',name:'#Demo',namespace:'MATH',is_placeholder:true,is_managed:false,system_library:false,
    optional:false,qualified_only:false,placeholder_name:'Demo',default_resolution:'original default',explicit_redirection:null,is_redirected:false,
    effective_resolution:'None',resolution_info:null,resolver_guid:'original resolver'}]:[],declaration:null,implementation:null,embeddedObjectTypes:[]};
  if(prepareReferences)prepareReferences(s.nodes[id].directLibraries,entry,s);
 }});
 f.n.installed=entry;
 f.n.captureCatalog=()=>{
  const c={identityScheme:'installed-libraries-v1',entries:[entry],repositories:[['system','repo']],failures:[],total:1,enumerationComplete:true};
  return {...c,catalogVersion:catalogVersion(c)};
 };
 f.n.captureLibraries=(s,a,diskHash)=>{
  const m=s.nodes[id],references=m.directLibraries.map((fields,i)=>({index:i,parentIndex:null,managerId:id,managerPath:m.path,order:i,
   path:[...m.path,'references',String(i)],rawFields:structuredClone(fields),unavailableFields:[],resolutionStatus:fields.effective_resolution?'effective-resolution-reported':'unknown',resolutionBasis:'getter',installedStatus:'not-queried'}));
  const c={projectId:a.projectId,applicationId:APP,targetKind:'application',projectPath:s.projectPath,applicationPath:s.nodes[APP].path,diskHash,
   managers:[{managerId:id,path:m.path,nativeTypeId:m.nativeTypeId,enumerationComplete:true,capturedReferences:references.length,unavailableFields:[]}],references,
   scope:{description:'Fixture direct references',maxReferences:a.maxReferences,capturedReferences:references.length,enumerationComplete:true,fieldReadComplete:true,truncated:false,enumerationFailures:[]},
   unavailableMetadata:[],limitations:[],referenceVersionScheme:LIB_CONFIG_SCHEME,placeholderVersionScheme:LIB_PLACEHOLDER_SCHEME};
  return {...c,configurationVersion:libraryConfigurationVersion(c),placeholderConfigurationVersion:placeholderConfigurationVersion(c)};
 };
 f.n.managedLibraries=inv=>inv.references.map(()=>({...installed}));
 async function evidence(){
  const refs=await f.call('library_inspect',schemas.library_inspect.parse(f.target));
  const cat=await f.call('library_catalog',schemas.library_catalog.parse({detailIdentity:entry.identity}));
  assert.equal(refs.status,'succeeded',JSON.stringify(refs));assert.equal(cat.status,'succeeded',JSON.stringify(cat));
  return {...f.target,managerId:id,expectedDiskHash:refs.data.diskHash,referenceOperationId:refs.operationId,
   expectedReferenceVersion:refs.data.configurationVersion,catalogOperationId:cat.operationId,expectedCatalogVersion:cat.data.catalogVersion,
   installedIdentity:entry.identity,...(placeholder?{placeholderReferenceId:'3607926379',expectedPlaceholderVersion:refs.data.placeholderConfigurationVersion,
    expectedExplicitRedirection:refs.data.references[0].rawFields.explicit_redirection}:{expectedNamespace:entry.defaultNamespace})};
 }
 const tool=placeholder?'library_placeholder_resolve':'library_reference_add';
 return {...f,evidence,add:(a,requestId)=>f.call(tool,schemas[tool].parse({...a,requestId}))};
}
function resolutionFromPage(f,ref,cat,expected){
 const d=ref.data;
 return {...f.target,managerId:d.managers[0].managerId,expectedDiskHash:d.diskHash,
  referenceOperationId:ref.operationId,expectedReferenceVersion:d.configurationVersion,
  expectedPlaceholderVersion:d.placeholderConfigurationVersion,placeholderReferenceId:'3607926379',
  expectedExplicitRedirection:expected,catalogOperationId:cat.operationId,expectedCatalogVersion:cat.data.catalogVersion,
  installedIdentity:f.n.installed.identity};
}
const clearDefault='CAA Mathematics, 3.5.11.0 (CAA Technical Workgroup)',clearOverride='CAA Mathematics, 3.5.7.0 (CAA Technical Workgroup)';
async function clearFixture(t,hidden=false,switchHandles=false){
 const device=randomUUID(),logic=randomUUID();
 const f=await addLibraryFixture(t,true,(refs,entry,s)=>{
  Object.assign(refs[0],{name:'#CAA Mathematics',placeholder_name:'CAA Mathematics',default_resolution:clearDefault,
   explicit_redirection:clearOverride,is_redirected:true,effective_resolution:clearOverride,resolution_info:'application override'});
  if(switchHandles)s.openedProjects['81']={handle:81,path:path.resolve('math-3.5.7.0.library'),primary:false,library:true};
  if(hidden)refs.unshift(...Array.from({length:32},(_,i)=>({...refs[0],name:'#Extra'+i,placeholder_name:'Extra'+i,id:String(i),namespace:'Extra'+i})));
  for(const n of Object.values(s.nodes))n.path=['AM610','Plc Logic',...n.path];
  s.nodes[APP].parentId=logic;
  s.nodes[device]={...s.nodes[APP],objectId:device,parentId:null,applicationId:null,path:['AM610'],nativeTypeId:'225bfe47-7336-4dbc-9419-4105a7c831fa'};
  s.nodes[logic]={...s.nodes[device],objectId:logic,parentId:device,nativeTypeId:randomUUID(),path:['AM610','Plc Logic']};
 });
 if(switchHandles){
  const entries=['3.5.7.0','3.5.11.0'].map(version=>{
   const fields={displayName:version==='3.5.7.0'?clearOverride:clearDefault,company:'CAA Technical Workgroup',title:'CAA Mathematics',
    version,defaultNamespace:'MATH',repositoryFile:path.resolve('math-'+version+'.library')};
   return {identity:hash(Object.values(fields)),...fields};
  }).sort((a,b)=>a.identity<b.identity?-1:1);
  f.n.clearCatalog={identityScheme:'installed-libraries-v1',entries,repositories:[],failures:[],total:2,enumerationComplete:true};
  f.n.clearCatalog.catalogVersion=catalogVersion(f.n.clearCatalog);
 }
 f.n.clearEvidence=inventory=>{
  const target=inventory.references.find(r=>r.rawFields.id==='3607926379'),r=target.rawFields;
  return {inventory,target,context:{ideVersion:'1.9.1.6',controller:{type:4102,id:'10f4 0002',version:'3.5.11.11'},deviceId:device},
   resolution:{status:'native-resolution-reported',effectiveResolution:r.effective_resolution,resolutionInfo:r.resolution_info,
    resolverGuid:r.resolver_guid,valueState:'text',source:'native effective_resolution / resolution_info / resolver_guid',loadedStatus:'not-independently-verified'}};
 };
 const read=schemas.library_inspect.parse({...f.target,limit:50,maxReferences:2000});
 const clear=(page,requestId)=>f.call('library_placeholder_clear',schemas.library_placeholder_clear.parse({...f.target,
  managerId:page.data.managers[0].managerId,expectedDiskHash:page.data.diskHash,referenceOperationId:page.operationId,
  expectedReferenceVersion:page.data.configurationVersion,expectedPlaceholderVersion:page.data.placeholderConfigurationVersion,
  placeholderReferenceId:'3607926379',expectedExplicitRedirection:clearOverride,requestId}));
 return {...f,read,clear};
}
test('resident placeholder clear binds the visible page and rejects an already cleared new request',async t=>{
 const f=await clearFixture(t,true);
 const page=async args=>toolOutput(await f.call('library_inspect',args)).structuredContent;
 const first=await page(f.read);assert(first.data.delivery.pageReduced);
 let visible=first;const visibleTarget=p=>p.data.references.some(r=>r.rawFields.id==='3607926379');
 assert(!visibleTarget(first));const count=f.n.requests.length;
 const hidden=await f.clear(first,'clear-hidden');assert.equal(hidden.error?.code,'PLACEHOLDER_CLEAR_REFERENCE_EVIDENCE');
 assert.equal(f.n.requests.length,count);assert.deepEqual([f.n.writes,f.n.saves],[0,0]);
 while(!visibleTarget(visible)){
  assert.notEqual(visible.data.page.nextOffset,null);
  visible=await page({...f.read,expectedVersion:first.data.version,offset:visible.data.page.nextOffset});
 }
 const changed=await f.clear(visible,'clear-visible');assert.equal(changed.status,'succeeded',JSON.stringify(changed));
 const raw=f.n.requests.at(-1),native=await readJson(path.join(raw.directory,'result.json'));assert.equal(native.data.reopened,false);
 const summary=v=>toolOutput(placeholderClearDelivery(v,path.dirname(path.dirname(raw.directory)))).structuredContent;
 const out=summary(changed);outputSchemas.library_placeholder_clear.parse(out);
 assert(!Object.hasOwn(out.data,'reopened'));assert.equal(out.data.saved,true);assert.equal(out.data.closed,false);
 assert.equal(out.data.resolution.effectiveResolution,'device-selected version');assert.equal(out.data.resolution.loadedStatus,'not-independently-verified');
 assert.equal(out.data.targetAfter.rawFields.default_resolution,clearDefault);assert.equal(out.data.targetAfter.rawFields.explicit_redirection,null);
 assert.deepEqual(summary(await f.call('operation_status',{operationId:changed.operationId})),out);
 assert.equal((await f.clear(visible,'clear-visible')).operationId,changed.operationId);
 const current=await page({...f.read,offset:0,limit:1});
 const endPage=await page({...f.read,offset:32,expectedVersion:current.data.version});assert(visibleTarget(endPage));
 const fresh=await f.clear(endPage,'new-clear');assert.equal(fresh.error?.code,'PLACEHOLDER_CLEAR_REFERENCE_EVIDENCE');
 assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[1,1,0]);
 await assert.rejects(verifyLibrarySources({...raw,args:{...raw.args,referenceOperationId:first.operationId}},raw.directory,f.n.intent.launchId,f.identity));
 await closedFixture(f);const ended=retainedLifecycle(f);await ended.life.request('stdin-end');
 assert.equal(ended.errors[0]?.code,'SHUTDOWN_OPERATION_UNCONFIRMED');
});
test('resident placeholder clear saves once and confirms original read, write and final inspection through EOF',async t=>{
 const f=await clearFixture(t),page=await f.call('library_inspect',f.read);
 const result=await f.clear(page,'clear-once');assert.equal(result.status,'succeeded',JSON.stringify(result));
 assert.equal((await f.clear(page,'clear-once')).operationId,result.operationId);
 const last=await f.call('library_inspect',f.read);assert.equal(last.status,'succeeded');
 assert.equal(last.data.references[0].rawFields.explicit_redirection,null);
 assert.equal(last.data.references[0].rawFields.effective_resolution,'device-selected version');
 await closedFixture(f);const ended=retainedLifecycle(f);await ended.life.request('stdin-end');
 assert.deepEqual(ended.errors,[]);assert.equal(ended.events[2].data.operations.length,4);
 assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[1,1,0]);
});
test('resident placeholder clear binds switched files and the catalog read through save and normal EOF',async t=>{
 const f=await clearFixture(t,false,true),page=await f.call('library_inspect',f.read),result=await f.clear(page,'clear-switch');
 assert.equal(result.status,'succeeded',JSON.stringify(result));
 const req=f.n.requests.at(-1),dir=req.directory;
 const [before,after,record]=await Promise.all(['before','after','clear-handle-read'].map(n=>readJson(path.join(dir,n+'.json'))));
 for(const fault of ['request','read-state','disk','owner','completed-owner','digest','version','duplicate-name','duplicate-path','catalog-gap']){
  const proof=structuredClone(record),data=structuredClone(result.data);
  const entries=proof.catalog.entries,entry=entries.find(r=>r.version==='3.5.11.0');
  if(fault==='request')proof.requestHash='f'.repeat(64);
  if(fault==='read-state')proof.state.nodes[OBJ].implementation+=' other';
  if(fault==='disk')proof.diskHash='c'.repeat(64);
  if(fault==='owner')proof.ownershipRecord.name='ownership-0002.json';
  if(fault==='completed-owner')data.residentEvidence.ownershipRecords=[];
  if(fault==='version')entry.version='4.0';
  if(fault==='duplicate-name')entries.push({...entry,repositoryFile:path.resolve('another.library')});
  if(fault==='duplicate-path')entries.push({...entry,displayName:'another'});
  if(fault==='catalog-gap'){proof.catalog.failures.push({stage:'enumeration',reason:'aborted'});proof.catalog.enumerationComplete=false;}
  for(const r of entries)r.identity=hash([r.displayName,r.company,r.title,r.version,r.defaultNamespace,r.repositoryFile]);
  entries.sort((a,b)=>a.identity<b.identity?-1:1);proof.catalog.total=entries.length;proof.catalog.catalogVersion=catalogVersion(proof.catalog);
  data.clearHandleReadHash=fault==='digest'?'0'.repeat(64):hash(proof);
  await assert.rejects(verifyLibraryChange(req,before,after,dir,data,true,
   file=>path.basename(file)==='clear-handle-read.json'?Promise.resolve(proof):readJson(file)),undefined,fault);
 }
 assert.equal((await f.clear(page,'clear-switch')).operationId,result.operationId);
 assert.equal((await f.call('library_inspect',f.read)).status,'succeeded');
 await closedFixture(f);const ended=retainedLifecycle(f);await ended.life.request('stdin-end');
 assert.deepEqual(ended.errors,[]);assert.equal(ended.events[2].data.operations.length,4);
 assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[1,1,0]);
});
for(const fault of ['missing-clear-catalog','clear-catalog-disk'])test('resident placeholder clear refuses save with '+fault,async t=>{
 const f=await clearFixture(t,false,true);f.n.fault=fault;
 const result=await f.clear(await f.call('library_inspect',f.read),'clear-bad-evidence');
 assert.equal(result.status,'unknown');assert.equal(f.n.writes,1);assert.equal(f.n.saves,0);
 assert.equal(await readJson(path.join(f.n.requests.at(-1).directory,'save-authorization.json')),undefined);
});
test('resident placeholder clear rejects altered native scope, whole state, saved evidence and derived output',async t=>{
 const f=await clearFixture(t),page=await f.call('library_inspect',f.read);
 const done=await f.clear(page,'clear-proof');assert.equal(done.status,'succeeded',JSON.stringify(done));
 const req=f.n.requests.at(-1),dir=req.directory;
 const [before,after,post]=await Promise.all(['before','after','library-cleared'].map(n=>readJson(path.join(dir,n+'.json'))));
 const verify=(view,evidence,data)=>verifyLibraryChange(req,before,view,dir,data,true,
  file=>path.basename(file)==='library-cleared.json'?Promise.resolve(evidence):readJson(file));
 await verify(after,post,done.data);
 for(const kind of ['controller','source','extra-handle','default','resolution','false-noop']){
  const v=structuredClone(after),e=structuredClone(post),d=structuredClone(done.data);
  if(kind==='controller')e.context.controller.version='other';
  if(kind==='source')v.state.nodes[OBJ].implementation+=' unrelated';
  if(kind==='extra-handle')v.state.openedProjects['9']={handle:9,primary:false,library:true,path:'another.library'};
  if(kind==='resolution')d.resolution.loadedStatus='loaded';
  if(kind==='false-noop')d.noOp=true;
  if(kind==='default'){
   const row=e.inventory.references[0];row.rawFields.default_resolution='other';e.target=structuredClone(row);
   v.state.nodes[req.args.managerId].directLibraries[0]=row.rawFields;
   e.inventory.configurationVersion=libraryConfigurationVersion(e.inventory);e.inventory.placeholderConfigurationVersion=placeholderConfigurationVersion(e.inventory);
  }
  await assert.rejects(verify(v,e,d),undefined,kind);
 }
 const bad=await clearFixture(t);bad.n.fault='save-read-mismatch';
 const unconfirmed=await bad.clear(await bad.call('library_inspect',bad.read),'save-read-changed');
 assert.equal(unconfirmed.status,'unknown');assert.equal(bad.n.saves,1);
});
test('resident placeholder requires a delivered row for changes and exact confirmations',async t=>{
 for(const exact of [false,true])await t.test(exact?'exact':'change',async t=>{
  const f=await addLibraryFixture(t,true,(refs,entry)=>{
   const target=refs[0];
   if(exact)Object.assign(target,{explicit_redirection:entry.displayName,effective_resolution:entry.displayName,resolution_info:'explicit',is_redirected:true});
   refs.unshift(...Array.from({length:32},(_,i)=>({...target,id:String(i),name:'Other-'+i,namespace:'NS'+i})));
  });
  const args=schemas.library_inspect.parse({...f.target,limit:50,maxReferences:2000});
  const first=await f.call('library_inspect',args),initial=toolOutput(first).structuredContent;
  const cat=await f.call('library_catalog',schemas.library_catalog.parse({detailIdentity:f.n.installed.identity}));
  const expected=exact?f.n.installed.displayName:null;
  assert.equal(first.data.references.length,33);assert.equal(initial.data.delivery.pageReduced,true);
  assert(!initial.data.references.some(r=>r.rawFields.id==='3607926379'));
  const count=f.n.requests.length;
  const denied=await f.add(resolutionFromPage(f,first,cat,expected),'hidden-target');
  assert.equal(denied.error?.code,'PLACEHOLDER_REFERENCE_EVIDENCE');assert.equal(f.n.requests.length,count);
  assert.deepEqual([f.n.writes,f.n.saves],[0,0]);
  let current=initial;
  while(current.data.page.nextOffset!==null&&!current.data.references.some(r=>r.rawFields.id==='3607926379')){
   const offset=current.data.page.nextOffset;assert(offset>current.data.page.offset);
   current=toolOutput(await f.call('library_inspect',{...args,offset,expectedVersion:initial.data.version})).structuredContent;
  }
  assert(current.data.references.some(r=>r.rawFields.id==='3607926379'));
  const accepted=await f.add(resolutionFromPage(f,current,cat,expected),'visible-target');
  assert.equal(accepted.status,'succeeded',JSON.stringify(accepted));
  assert.deepEqual([f.n.writes,f.n.saves,accepted.data.noOp],[Number(!exact),Number(!exact),exact]);
  const req=f.n.requests.at(-1),verify=r=>verifyLibrarySources(r,req.directory,f.n.intent.launchId,f.identity);
  await verify(req);
  await assert.rejects(verify({...req,args:{...req.args,referenceOperationId:first.operationId}}),/did not expose the selected placeholder/);
 });
});
test('resident placeholder preview and field fragments bind only the complete explicit value',async t=>{
 const expected='原显式覆盖𠀀'.repeat(80);
 const f=await addLibraryFixture(t,true,refs=>Object.assign(refs[0],{explicit_redirection:expected,
  effective_resolution:expected,resolution_info:'explicit',is_redirected:true}));
 const args=schemas.library_inspect.parse({...f.target,maxReferences:2000});
 const first=toolOutput(await f.call('library_inspect',args)).structuredContent;
 const cat=await f.call('library_catalog',schemas.library_catalog.parse({detailIdentity:f.n.installed.identity}));
 const read=async offset=>toolOutput(await f.call('library_inspect',{...args,offset:0,expectedVersion:first.data.version,
  fieldRead:{referenceIndex:0,field:'explicit_redirection',offset,limit:120}})).structuredContent;
 const parts=[];let offset=0,last;
 do{last=await read(offset);parts.push(last.data.fieldDetail.text);offset=last.data.fieldDetail.nextOffset;}while(offset!==null);
 assert(parts.length>1);assert.equal(parts.join(''),expected);
 for(const page of [first,last]){
  const row=page.data.references[0],a=resolutionFromPage(f,page,cat,expected);
  assert.equal(row.rawFields.explicit_redirection,null);assert.equal(row.fieldPreviews.explicit_redirection.sha256,digest(expected));
  for(const incomplete of [null,row.fieldPreviews.explicit_redirection.text,parts.at(-1),'X'+expected.slice(1)]){
   assert.equal(deliveredPlaceholderMatches(page,{...a,expectedExplicitRedirection:incomplete}),false);
  }
  assert(deliveredPlaceholderMatches(page,a));
 }
 const accepted=await f.add(resolutionFromPage(f,last,cat,parts.join('')),'full-value');
 assert.equal(accepted.status,'succeeded',JSON.stringify(accepted));assert.deepEqual([f.n.writes,f.n.saves],[1,1]);
 const req=f.n.requests.at(-1);
 for(const incomplete of [null,parts[0],parts.at(-1),'X'+expected.slice(1)]){
  await assert.rejects(verifyLibrarySources({...req,args:{...req.args,expectedExplicitRedirection:incomplete}},req.directory,f.n.intent.launchId,f.identity),
   /did not expose the selected placeholder/);
 }
 await closedFixture(f);const ended=retainedLifecycle(f);await ended.life.request('stdin-end');assert.deepEqual(ended.errors,[]);
});
test('resident placeholder rejects a preview, null, or a different full value before native dispatch',async t=>{
 const full='长显式覆盖'.repeat(90);
 const f=await addLibraryFixture(t,true,refs=>Object.assign(refs[0],{explicit_redirection:full,effective_resolution:full,is_redirected:true}));
 const page=toolOutput(await f.call('library_inspect',schemas.library_inspect.parse(f.target))).structuredContent;
 const cat=await f.call('library_catalog',schemas.library_catalog.parse({detailIdentity:f.n.installed.identity}));
 const count=f.n.requests.length;
 for(const value of [null,page.data.references[0].fieldPreviews.explicit_redirection.text,'X'+full.slice(1)]){
  const result=await f.add(resolutionFromPage(f,page,cat,value),randomUUID());
  assert.equal(result.error?.code,'PLACEHOLDER_REFERENCE_EVIDENCE');
 }
 assert.equal(f.n.requests.length,count);assert.deepEqual([f.n.writes,f.n.saves],[0,0]);
});
test('resident placeholder resolution saves once, confirms an exact repeat, then closes through EOF',async t=>{
 const f=await addLibraryFixture(t,true);f.n.openLibraryOnAdd=true;
 const prior=await f.evidence(),changed=await f.add(prior,'set-override');
 assert.equal(changed.status,'succeeded',JSON.stringify(changed));
 const d=changed.data;assert.equal(d.saved,true);assert.equal(d.reopened,false);
 assert.equal(d.targetBefore.rawFields.explicit_redirection,null);
 assert.equal(d.targetAfter.rawFields.explicit_redirection,f.n.installed.displayName);
 assert.equal(d.targetAfter.rawFields.default_resolution,d.targetBefore.rawFields.default_resolution);
 const view=toolOutput(changed).structuredContent;outputSchemas.library_placeholder_resolve.parse(view);
 assert.deepEqual(toolOutput(await f.call('operation_status',{operationId:changed.operationId})).structuredContent,view);
 assert.equal((await f.add(prior,'set-override')).operationId,changed.operationId);
 const repeat=await f.add(await f.evidence(),'verify-override');
 assert.equal(repeat.status,'succeeded',JSON.stringify(repeat));assert.equal(repeat.data.noOp,true);
 assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[1,1,0]);
 await closedFixture(f);const end=retainedLifecycle(f);await end.life.request('stdin-end');
 assert.deepEqual(end.errors,[]);assert.equal(end.events[2].data.operations.length,7);
});
test('resident placeholder verification independently rejects other reference, source and opened project changes',async t=>{
 const f=await addLibraryFixture(t,true),result=await f.add(await f.evidence(),'verify-result');
 assert.equal(result.status,'succeeded');
 const req=f.n.requests.at(-1),dir=req.directory;
 const [before,after,post]=await Promise.all(['before','after','library-resolved'].map(n=>readJson(path.join(dir,n+'.json'))));
 const verify=(view,evidence=post)=>verifyLibraryChange(req,before,view,dir,result.data,true,
  file=>path.basename(file)==='library-resolved.json'?Promise.resolve(evidence):readJson(file));
 await verify(after);
 for(const k of ['id','default_resolution','namespace','resolver_guid','effective_resolution']){
  const view=structuredClone(after),evidence=structuredClone(post),fields=view.state.nodes[req.args.managerId].directLibraries[0];
  fields[k]='unrelated';evidence.inventory.references[0].rawFields=fields;
  evidence.inventory.configurationVersion=libraryConfigurationVersion(evidence.inventory);
  evidence.inventory.placeholderConfigurationVersion=placeholderConfigurationVersion(evidence.inventory);
  await assert.rejects(verify(view,evidence));
 }
 for(const mutate of [
  state=>{state.nodes[OBJ].implementation='other code';},
  state=>{state.openedProjects['77']={handle:77,path:path.resolve('other-version.library'),primary:false,library:true};},
  state=>{state.openedProjects['0'].path='unowned.project';}
 ]){
  const view=structuredClone(after);mutate(view.state);await assert.rejects(verify(view));
 }
});
test('resident placeholder version switch binds the released old handle and preserves the saved state through EOF',async t=>{
 const fields={displayName:'数学, 0.9 (试验)',company:'试验',title:'数学',version:'0.9',defaultNamespace:'MATH',repositoryFile:path.resolve('数学-0.9.library')};
 const prior={identity:hash(Object.values(fields)),...fields};
 const f=await addLibraryFixture(t,true,(refs,entry,state)=>{
  Object.assign(refs[0],{explicit_redirection:prior.displayName,effective_resolution:prior.displayName,is_redirected:true});
  state.openedProjects['76']={handle:76,path:prior.repositoryFile,primary:false,library:true};
 });
 const catalog=f.n.captureCatalog;
 f.n.captureCatalog=()=>{
  const c=catalog();c.entries.push(prior);c.entries.sort((a,b)=>a.identity.localeCompare(b.identity));c.total=c.entries.length;
  return {...c,catalogVersion:catalogVersion(c)};
 };
 f.n.releaseLibraryOnResolve='76';f.n.openLibraryOnAdd=true;
 const changed=await f.add(await f.evidence(),'switch-version');assert.equal(changed.status,'succeeded',JSON.stringify(changed));
 const req=f.n.requests.at(-1),dir=req.directory;
 const [before,after]=await Promise.all(['before','after'].map(n=>readJson(path.join(dir,n+'.json'))));
 const verify=(b,a)=>verifyLibraryChange(req,b,a,dir,changed.data,true);
 await verify(before,after);
 for(const mutate of [
  (b,a)=>{b['76'].path=f.n.installed.repositoryFile;},(b,a)=>{b['76'].primary=true;},(b,a)=>{b['76'].library=false;},
  (b,a)=>{a['77'].path=prior.repositoryFile;},(b,a)=>{a['77'].primary=true;},(b,a)=>{a['77'].library=false;},
  (b,a)=>{b['71']=a['71']={...b['76'],handle:71};},(b,a)=>{delete a['77'];},
  (b,a)=>{a['76']={...a['77'],handle:76};delete a['77'];},(b,a)=>{a['78']={...a['77'],handle:78};}
 ]){
  const b=structuredClone(before),a=structuredClone(after);mutate(b.state.openedProjects,a.state.openedProjects);
  await assert.rejects(verify(b,a));
 }
 assert.equal((await f.add(await f.evidence(),'verify-switch')).data.noOp,true);
 assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[1,1,0]);
 await closedFixture(f);const end=retainedLifecycle(f);await end.life.request('stdin-end');assert.deepEqual(end.errors,[]);
});
test('resident placeholder resolution binds the target/version and rejects unconfirmed save or no-op',async t=>{
 for(const fault of ['saved-library-handle','save-receipt-missing','noop-source','noop-disk','noop-missing'])await t.test(fault,async t=>{
  const f=await addLibraryFixture(t,true);f.n.openLibraryOnAdd=true;
  const args=await f.evidence();
  for(const edit of [{placeholderReferenceId:'absent'},{expectedPlaceholderVersion:'d'.repeat(64)},{expectedExplicitRedirection:'other'}]){
   assert.equal((await f.add({...args,...edit},randomUUID())).error.code,'PLACEHOLDER_REFERENCE_EVIDENCE');
  }
  assert.equal(f.n.requests.length,3);
  if(fault.startsWith('noop')){
   assert.equal((await f.add(args,'first')).status,'succeeded');const next=await f.evidence();
   f.n.fault=fault;assert.equal((await f.add(next,'repeat')).status,'unknown');
  }else{
   f.n.fault=fault;assert.equal((await f.add(args,'first')).status,'unknown');
  }
  assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[1,1,0]);
 });
});
test('resident library addition saves once, confirms the exact ManagedLib without a second add and closes through EOF',async t=>{
 const f=await addLibraryFixture(t);f.n.openLibraryOnAdd=true;
 const prior=await f.evidence(),changed=await f.add(prior,'add-math');
 assert.equal(changed.status,'succeeded',JSON.stringify(changed));assert.equal(changed.data.changed,true);
 assert.equal(changed.data.after.references.length,1);assert.equal(changed.data.before.references.length,0);
 assert.equal(changed.data.saved,true);assert.equal(changed.data.reopened,false);
 assert.equal(changed.data.diskHash,digest(await fs.readFile(f.file)));assert.equal(changed.data.addedReference.rawFields.namespace,'MATH');
 const view=toolOutput(changed).structuredContent;outputSchemas.library_reference_add.parse(view);
 const status=await f.call('operation_status',{operationId:changed.operationId});assert.deepEqual(toolOutput(status).structuredContent,view);
 assert.equal((await f.add(prior,'add-math')).operationId,changed.operationId);
 const current=await f.evidence(),again=await f.add(current,'confirm-math');
 assert.equal(again.status,'succeeded',JSON.stringify(again));assert.equal(again.data.noOp,true);
 assert.equal(again.data.saved,false);assert.equal(again.data.referenceVersion,current.expectedReferenceVersion);
 assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[1,1,0]);
 await closedFixture(f);const end=retainedLifecycle(f);await end.life.request('stdin-end');
 assert.deepEqual(end.errors,[]);assert.equal(end.events[2].data.operations.length,7);
});
test('resident library add cannot confirm an exact repeat with missing or changed final readback',async t=>{
 for(const fault of ['noop-missing','noop-source','noop-disk'])await t.test(fault,async t=>{
  const f=await addLibraryFixture(t);
  assert.equal((await f.add(await f.evidence(),'initial')).status,'succeeded');
  const current=await f.evidence();f.n.fault=fault;
  const result=await f.add(current,'repeat');
  assert.equal(result.status,'unknown',JSON.stringify(result));
  const directory=f.n.requests.at(-1).directory;
  const failure=await readJson(path.join(directory,'service-verification-failed.json'));
  assert.match(failure.firstError.message,/final project state or disk/);
  assert.equal((await readJson(path.join(directory,'result.json'))).data.noOp,true);
  for(const name of ['dispatch','save-call','service-verification'])assert.equal(await readJson(path.join(directory,name+'.json')),undefined);
  assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[1,1,0]);
 });
});
test('resident library add requires both authorizing queries on this version before dispatch',async t=>{
 const f=await addLibraryFixture(t),a=await f.evidence();
 for(const [edit,code] of [
  [{referenceOperationId:a.catalogOperationId},'LIBRARY_REFERENCE_EVIDENCE'],[{catalogOperationId:a.referenceOperationId},'INSTALLED_LIBRARY_EVIDENCE'],
  [{expectedReferenceVersion:'a'.repeat(64)},'LIBRARY_REFERENCE_EVIDENCE'],[{expectedCatalogVersion:'b'.repeat(64)},'INSTALLED_LIBRARY_EVIDENCE'],
  [{expectedNamespace:'other'},'INSTALLED_LIBRARY_EVIDENCE'],[{expectedDiskHash:'0'.repeat(64)},'LIBRARY_DISK_CHANGED']
 ]){
  const rejected=await f.add({...a,...edit},randomUUID());assert.equal(rejected.error?.code,code,JSON.stringify(rejected));
 }
 assert.equal(f.n.requests.length,3);assert.deepEqual([f.n.writes,f.n.saves],[0,0]);
});
test('resident library add leaves changed saved identity and missing save receipt unconfirmed',async t=>{
 for(const fault of ['saved-library-identity','save-receipt-missing','saved-library-handle'])await t.test(fault,async t=>{
  const f=await addLibraryFixture(t),a=await f.evidence();f.n.fault=fault;f.n.openLibraryOnAdd=fault==='saved-library-handle';
  const r=await f.add(a,fault);assert.equal(r.status,'unknown',JSON.stringify(r));assert.deepEqual([f.n.writes,f.n.saves],[1,1]);
  assert.equal((await f.add(a,fault)).operationId,r.operationId);assert.equal(f.n.requests.length,4);
 });
});
test('resident library add rejects altered source receipts and changes outside the exact reference',async t=>{
 const f=await addLibraryFixture(t),a=await f.evidence(),added=await f.add(a,'verify-add');
 assert.equal(added.status,'succeeded',JSON.stringify(added));
 const req=f.n.requests.at(-1),dir=req.directory;
 const sources=()=>verifyLibrarySources(req,dir,f.n.intent.launchId,f.identity);
 await sources();
 for(const [id,name,change] of [
  [a.referenceOperationId,'request',o=>{o.launchId=randomUUID();}],
  [a.catalogOperationId,'result',o=>{o.data.catalogInventory.entries[0].repositoryFile='other.library';}],
  [a.catalogOperationId,'completed',o=>{o.resultHash='e'.repeat(64);}],
  [a.referenceOperationId,'service-verification',o=>{o.sequence++;}]
 ]){
  const file=path.join(path.dirname(dir),id,name+'.json'),original=await fs.readFile(file),value=JSON.parse(original);
  change(value);await fs.writeFile(file,JSON.stringify(value));
  try{await assert.rejects(sources);}finally{await fs.writeFile(file,original);}
 }
 const before=await readJson(path.join(dir,'before.json')),after=await readJson(path.join(dir,'after.json'));
 const check=image=>verifyLibraryChange(req,before,image,dir,added.data,true);
 await check(after);
 const opened=structuredClone(after);
 opened.state.openedProjects['77']={handle:77,path:f.n.installed.repositoryFile,primary:false,library:true};
 await check(opened);
 for(const mutate of [
  s=>{s.openedProjects['77'].path=path.resolve('another-version.library');},
  s=>{s.openedProjects['77'].primary=true;},
  s=>{s.openedProjects['77'].library=false;},
  s=>{s.openedProjects['78']={...s.openedProjects['77'],handle:78};},
  s=>{s.openedProjects[String(s.projectHandle)].path='different.project';},
  s=>{s.nodes[OBJ].implementation+='outside the library manager';}
 ]){
  const bad=structuredClone(opened);mutate(bad.state);
  await assert.rejects(check(bad),/Unrelated project state/);
 }
 for(const change of [
  s=>{s.nodes[OBJ].implementation+='other';},
  s=>{s.openedProjects['1']={handle:1,path:'unexpected.library',library:true,primary:false};},
  s=>{s.nodes[a.managerId].directLibraries[0].namespace='OTHER';}
 ]){
  const modified=structuredClone(after);change(modified.state);await assert.rejects(check(modified));
 }
});
test('resident installed catalog keeps global input, fresh versions, exact rows and public refusals through EOF',async t=>{
 const f=await fixture(t),rows=[];
 const row=(title)=>{const fields=[title+', 1','厂商',title,'1','',title+'.library'];return {identity:hash(fields),displayName:fields[0],company:fields[1],title,version:'1',defaultNamespace:'',repositoryFile:fields[5]};};
 rows.push(row('甲😀'),row('乙'));
 let captures=0;
 f.n.captureCatalog=()=>{
  captures++;
  const entries=structuredClone(rows).sort((a,b)=>a.identity<b.identity?-1:a.identity>b.identity?1:0);
  const count=entries.length-new Set(entries.map(r=>r.identity)).size;
  const failures=count?[{count,reason:'Native catalog contains duplicate exact identity',stage:'identity'}]:[];
  const inv={identityScheme:'installed-libraries-v1',entries,repositories:[['库','目录']],failures,total:entries.length,enumerationComplete:!count};
  return {...inv,catalogVersion:catalogVersion(inv)};
 };
 const read=async a=>{
  const r=await f.call('library_catalog',schemas.library_catalog.parse(a));
  assert.equal(r.status,'succeeded',JSON.stringify(r));
  const op=await f.service.store.operation(r.operationId);assert.equal(op.project.sessionId,f.opened.data.session.sessionId);assert(op.resident);
  const view=toolOutput(r).structuredContent;outputSchemas.library_catalog.parse(view);
  const status=await f.call('operation_status',{operationId:r.operationId});assert.deepEqual(toolOutput(status).structuredContent,view);
  return view;
 };
 const first=await read({limit:1}),v=first.data.catalogVersion;
 assert.equal(first.data.page.nextOffset,1);
 const op=await f.service.store.operation(first.operationId),dir=op.bridge.directory;
 const before=await readJson(path.join(dir,'before.json')),raw=await readJson(path.join(dir,'result.json'));
 for(const mutate of [
  d=>{d.entries[0].identity='f'.repeat(64);},
  d=>{d.entries.reverse();},
  d=>{d.repositories.push(['A','repository']);},
  d=>{d.total++;},
  d=>{d.entries[0].title=null;d.entries[0].identity=null;},
  d=>{d.failures=[{reason:'not observed',stage:'library-file'}];d.enumerationComplete=false;}
 ]){
  const forged=structuredClone(raw),d=forged.data.catalogInventory;mutate(d);d.catalogVersion=catalogVersion(d);
  await assert.rejects(verifyResidentCatalog(forged,dir,before));
 }
 const changed=structuredClone(before);changed.state.nodes[OBJ].implementation+='changed';
 await assert.rejects(verifyResidentCatalog(raw,dir,changed),/changed project/);
 assert.equal((await read({offset:1})).data.entries.length,1);
 assert.equal((await read({query:'😀',expectedVersion:v})).data.entries[0].title,'甲😀');
 assert.deepEqual((await read({detailIdentity:rows[1].identity})).data.entries,[rows[1]]);
 assert.equal((await read({maxEntries:1})).data.scope.truncated,true);
 assert.equal((await read({offset:3})).error.code,'CATALOG_PAGE_OUT_OF_RANGE');
 assert.equal((await read({detailIdentity:'0'.repeat(64)})).error.code,'LIBRARY_IDENTITY_NOT_FOUND');
 rows.pop();assert.equal((await read({expectedVersion:v})).error.code,'INSTALLED_CATALOG_CHANGED');
 rows.push(rows[0]);assert.equal((await read({})).error.code,'INSTALLED_CATALOG_UNCONFIRMED');
 rows.splice(0,2,row('长'.repeat(5800)));assert.equal((await read({})).error.code,'INSTALLED_CATALOG_UNCONFIRMED');
 assert.equal(captures,10);assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[0,0,0]);
 await closedFixture(f);const end=retainedLifecycle(f);await end.life.request('stdin-end');
 assert.deepEqual(end.errors,[]);assert.equal(end.events[2].data.operations.length,11);
});
test('installed catalog cannot take over another service resident session or read after disk change',async t=>{
 const f=await fixture(t),a=schemas.library_catalog.parse({});
 const other=new EngineeringService(f.config,{residentOwned:()=>false,execute:()=>{throw Error('Unexpected batch launch');}});
 const registry=await f.service.store.registry(),session=registry.projects.find(s=>s.projectId===f.target.projectId);
 const result=()=>other.execute({tool:'library_catalog',args:a,project:session});
 await assert.rejects(result(),e=>e.code==='RESIDENT_RECONNECT_UNSUPPORTED');
 const switched={...session,sessionId:randomUUID()};
 await assert.rejects(f.service.execute({tool:'library_catalog',args:a,project:switched}),e=>e.code==='RESIDENT_RECONNECT_UNSUPPORTED');
 await fs.appendFile(f.file,'external change');
 const changed=await f.call('library_catalog',a);assert.equal(changed.error.code,'READ_DISK_CHANGED');
 assert.equal(f.n.requests.length,1);assert.equal(f.n.saves,0);
});
test('resident library pages, raw field delivery errors and status preserve normal EOF',async t=>{
 const f=await libraryFixture(t),read=a=>f.call('library_inspect',schemas.library_inspect.parse({...f.target,limit:1,...a}));
 const first=await read({});assert.equal(first.status,'succeeded',JSON.stringify(first));
 const publicFirst=toolOutput(first).structuredContent;outputSchemas.library_inspect.parse(publicFirst);
 assert.equal(publicFirst.data.references.length,1);assert.equal(publicFirst.data.references[0].rawFields.name,null);
 assert.equal(publicFirst.data.references[0].fieldPreviews.name.complete,false);
 const page=await read({expectedVersion:first.data.version,offset:1});assert.equal(page.data.readOrigin.inventoryOperationId,first.operationId);
 const detail=await read({expectedVersion:first.data.version,fieldRead:{referenceIndex:0,field:'name',offset:0,limit:4}});
 assert.equal(detail.data.fieldDetail.text,'中文😀');
 for(const [args,code,status] of [
  [{fieldRead:{referenceIndex:0,field:'namespace',offset:0,limit:4}},'LIBRARY_FIELD_UNAVAILABLE','unsupported'],
  [{offset:3},'NATIVE_PAGE_OUT_OF_RANGE','conflict'],
  [{fieldRead:{referenceIndex:0,field:'name',offset:3,limit:4}},'VALUE_OFFSET_INVALID','conflict']
 ]){
  const invalid=await read({expectedVersion:first.data.version,...args});
  assert.equal(toolOutput(invalid).structuredContent.error.code,code);
  const queried=await f.call('operation_status',{operationId:invalid.operationId});
  assert.equal(toolOutput(queried).structuredContent.status,status);
  assert.equal((await f.service.store.operation(invalid.operationId)).status,'succeeded');
 }
 assert.deepEqual([f.n.writes,f.n.saves,f.n.builds],[0,0,0]);
 await closedFixture(f);const end=retainedLifecycle(f);await end.life.request('stdin-end');
 assert.deepEqual(end.errors,[]);assert.equal(end.events[2].data.operations.length,7);
});
test('resident library cap is shared across managers and a getter gap stays explicit',async t=>{
 const f=await libraryFixture(t),capture=f.n.captureLibraries;
 f.n.captureLibraries=(...args)=>{
  const inventory=capture(...args),row=inventory.references[0];
  row.unavailableFields.push({field:'name',reason:''});row.rawFields={...row.rawFields,name:null};
  inventory.scope.fieldReadComplete=false;
  inventory.configurationVersion=libraryConfigurationVersion(inventory);inventory.placeholderConfigurationVersion=placeholderConfigurationVersion(inventory);
  return inventory;
 };
 const page=await f.call('library_inspect',schemas.library_inspect.parse({...f.target,maxReferences:1}));
 assert.equal(page.status,'succeeded',JSON.stringify(page));
 assert.deepEqual(page.data.managers.map(m=>m.capturedReferences),[1,0]);
 assert.equal(page.data.page.total,null);assert.equal(page.data.scope.truncated,true);assert.equal(page.data.scope.fieldReadComplete,false);
 assert.deepEqual(page.data.references[0].unavailableFields,[{field:'name',reason:''}]);
 assert.equal(page.data.references[0].rawFields.name,null);
});
test('resident library continuation binds source, launch, original complete inventory and first state',async t=>{
 const f=await libraryFixture(t),read=a=>f.call('library_inspect',schemas.library_inspect.parse({...f.target,...a}));
 const first=await read({limit:1}),page=await read({offset:1,expectedVersion:first.data.version});
 assert.equal(page.status,'succeeded',JSON.stringify(page));
 const original=path.join(f.config.dataDir,'ipc',first.operationId),dir=path.join(f.config.dataDir,'ipc',page.operationId);
 const [request,result,before]=await Promise.all(['request','result','before'].map(k=>readJson(path.join(dir,k+'.json'))));
 for(const key of ['libraryCaptureHash','librarySourceOperationId']){
  const changed=structuredClone(request);changed.args[key]=key==='libraryCaptureHash'?'0'.repeat(64):randomUUID();
  await assert.rejects(verifyResidentLibraries(changed,result,dir,before),/inventory identity differs/);
 }
 for(const [file,change] of [
  ['request',value=>{value.launchId=randomUUID();}],
  ['result',value=>{value.data.libraryInventory.references[0].resolutionBasis='changed';}],
  ['before',value=>{value.state.nodes[OBJ].implementation+=' ';}],
  ['completed',value=>{value.sequence++;}]
 ]){
  const filename=path.join(original,file+'.json'),prior=await fs.readFile(filename),v=JSON.parse(prior);
  const receipt=path.join(original,'service-verification.json'),oldReceipt=await fs.readFile(receipt),verified=JSON.parse(oldReceipt);
  change(v);await fs.writeFile(filename,JSON.stringify(v));
  if(file==='result'||file==='request'){verified[file+'Hash']=hash(v);await fs.writeFile(receipt,JSON.stringify(verified));}
  try{await assert.rejects(verifyResidentLibraries(request,result,dir,before),/inventory no longer matches|completion\/request\/instance binding differs/);}
  finally{await fs.writeFile(filename,prior);await fs.writeFile(receipt,oldReceipt);}
 }
 await verifyResidentLibraries(request,result,dir,before);
});
test('resident library manager and reference groups cannot be reordered with recomputed versions',async t=>{
 const f=await libraryFixture(t,true);
 const result=await f.call('library_inspect',schemas.library_inspect.parse(f.target));
 assert.equal(result.status,'unknown');assert.equal(f.n.saves,0);
});
function retainedLifecycle(f){
 const events=[],errors=[],counts={status:0,release:0,close:0};
 const life=new ServiceLifecycle({stopAdmission:()=>f.service.stopAdmission(),drain:()=>f.service.drain(),observe:()=>f.channel.observe(),
  withoutLease:()=>f.service.shutdownWithoutLease(),retain:()=>f.service.shutdownRetained(),
  status:async()=>{counts.status++;throw Error('Historical scan forbidden in this owned shutdown');},release:async()=>{counts.release++;},
  close:async()=>{counts.close++;},record:async(event,data)=>events.push({event,data}),failed:e=>errors.push(e)});
 return {life,events,errors,counts};
}
async function closedFixture(f,code=0,signal=null){f.n.running=false;f.n.child.emit('exit',code,signal);await f.channel.observe();}
const taskConfigId='6a8b8732-dbc4-4e45-92a6-811a6a01a0fe',deviceId='bae96937-5e0e-48a6-8b2a-2ca00576a271';
async function taskCreateFixture(t,mode='create'){
 const existing=mode!=='create',oldProgramId=randomUUID();
 const archived=JSON.parse(await fs.readFile(new URL('./fixtures/resident-first-list-20261126.json',import.meta.url),'utf8'));
 const rows=Object.values(archived.snapshots[1].dependencies.nodes),task=rows.find(n=>n.taskFields);
 const f=await fixture(t,{prepareState(s){
  for(const id of [deviceId,taskConfigId,task.objectId]){
   const row=structuredClone(rows.find(n=>n.objectId===id));s.nodes[id]=row;
   if(id!==deviceId)row.applicationId=APP;
  }
  const logic=structuredClone(rows.find(n=>n.objectId===rows.find(r=>r.objectId===task.applicationId).parentId));
  s.nodes[logic.objectId]=logic;s.nodes[APP].parentId=logic.objectId;s.nodes[APP].path=[...logic.path,'Application'];
  s.nodes[OBJ].path=[...s.nodes[APP].path,'Logic'];
  s.nodes[taskConfigId].parentId=APP;s.nodes[task.objectId].calls=existing?[['Keep','保留备注\r\n第二行'],['Application.Keep','None']]:[['Logic','保留备注'],['Logic','']];
  if(mode==='replace'){
   s.nodes[oldProgramId]={...structuredClone(s.nodes[OBJ]),objectId:oldProgramId,path:[...s.nodes[APP].path,'Old'],declaration:'PROGRAM Old',implementation:'// old source'};
   s.nodes[task.objectId].calls=[['First','None'],['Old','第二条：保留此备注'],['Last','']];
  }
  if(existing)for(const [label] of s.nodes[task.objectId].calls){
   const id=randomUUID();s.nodes[id]={objectId:id,parentId:task.objectId,applicationId:APP,nativeTypeId:'413e2a7d-adb1-4d2c-be29-6ae6e4fab820',path:[...s.nodes[task.objectId].path,label],declaration:null,implementation:null,embeddedObjectTypes:[]};
  }
 }});
 const q=await f.call('task_inspect',f.target),program=await f.read();
 assert.equal(q.status,'succeeded',JSON.stringify(q));assert.equal(program.status,'succeeded',JSON.stringify(program));
 const original=mode==='replace'?await f.call('object_read',{...f.target,objectId:oldProgramId}):undefined;
 return {f,args:{...f.target,...(existing?{taskId:task.objectId,requestId:mode+'-once',...(original?{oldProgramId,expectedOldProgramHash:original.data.contentHash,expectedCallOrder:1,expectedCall:['Old','第二条：保留此备注']}:{})}:{name:'CycleProof058',requestId:'create-task-once',intervalMs:50}),taskConfigurationId:taskConfigId,
  expectedTaskVersion:q.data.configurationVersion,expectedDiskHash:q.data.diskHash,programId:OBJ,expectedProgramHash:program.data.contentHash}};
}
async function simulateTaskBinding(n,req,before,put,data){
 const a=req.args,s=n.state,config=s.nodes[a.taskConfigurationId],p=residentObject(s,a.programId,APP);
 const creating=req.command==='task_create',id=creating?randomUUID():a.taskId,cid=randomUUID();
 const controller={type:4102,id:'10f4 0002',version:'3.5.11.11'};
 await put('task-context.json',{configurationId:a.taskConfigurationId,deviceId,controller:{...controller,...(n.fault==='controller'?{version:'other'}:{})}});
 if(creating){
  const added=structuredClone(Object.values(s.nodes).find(row=>row.taskFields));
  Object.assign(added,{objectId:id,parentId:a.taskConfigurationId,path:[...config.path,a.name],calls:[]});
  added.taskFields.priority.value='7';s.nodes[id]=added;
  await put('factory.json',{objectId:n.fault==='factory-id'?a.programId:id,state:structuredClone(s)});
  added.taskFields.interval.value='t#'+a.intervalMs+'ms';
  if(n.fault==='factory-default')added.watchdog.enabled.value=!added.watchdog.enabled.value;
  await put('task-period.json',structuredClone(s));
 }
 const added=s.nodes[id],index=added.calls.length;
 const label=p.path.at(-1);
 if(!creating){
  const old=Object.values(s.nodes).find(r=>r.parentId===id&&r.path.at(-1)==='Keep'),next=randomUUID();
  delete s.nodes[old.objectId];s.nodes[next]={...old,objectId:next};
  if(n.fault==='missing-leaf')delete s.nodes[next];
  if(n.fault==='proxy-source')s.nodes[next].declaration='unexpected';
  if(n.fault==='proxy-parent')s.nodes[next].parentId=APP;
 }
 added.calls.push([label,'']);
 if(n.fault==='edited-comment')added.calls[0][1]='modified';
 if(n.fault==='reordered')added.calls.reverse();
 s.nodes[cid]={objectId:cid,parentId:id,applicationId:APP,nativeTypeId:'413e2a7d-adb1-4d2c-be29-6ae6e4fab820',path:[...added.path,label],declaration:null,implementation:null,embeddedObjectTypes:[]};
 if(n.fault==='extra-node'){const extra=randomUUID();s.nodes[extra]={...s.nodes[cid],objectId:extra};}
 await put('task-bound-order.json',Object.keys(s.nodes));
 await put('task-bound-context.json',{configurationId:a.taskConfigurationId,deviceId,controller:{...controller,...(n.fault==='bound-controller'?{version:'changed after bind'}:{})}});
 const prior=residentTaskInventory(before,a,Object.keys(before.nodes)),after=residentTaskInventory(s,a,Object.keys(s.nodes)),v=taskConfigurationVersion(after);
 Object.assign(data,{projectId:a.projectId,taskConfigurationId:a.taskConfigurationId,taskConfigurationPath:config.path,taskId:id,
  program:{objectId:p.objectId,applicationId:APP,path:p.path,contentHash:p.contentHash},controller,
  before:prior,after,configurationVersion:v,taskConfigurationVersion:v,configurationVersionScheme:'task-configuration-v1',configurationOnly:true,runtimeObserved:false});
 if(creating)Object.assign(data,{task:after.tasks.find(row=>row.taskId===id),calls:[{order:0,applicationId:APP,programId:p.objectId,raw:[label,'']}],created:true,intervalMs:a.intervalMs});
 else Object.assign(data,{afterAppend:after,appendedCall:{order:index,programId:p.objectId,raw:[label,'']},programEmbeddedObjectTypes:s.nodes[p.objectId].embeddedObjectTypes});
}
async function simulateTaskReplace(n,req,before,put,data){
 const a=req.args,s=n.state,task=s.nodes[a.taskId],context={configurationId:a.taskConfigurationId,deviceId,
  controller:{type:4102,id:'10f4 0002',version:'3.5.11.11'},ideVersion:n.fault==='ide-version'?'1.9.1.5':'1.9.1.6'};
 await put('task-context.json',context);
 const evidence=id=>{
  const {objectId,applicationId,path,contentHash}=residentObject(before,id,APP);
  return {objectId,applicationId,path,contentHash};
 };
 const oldProgram=evidence(a.oldProgramId),program=evidence(a.programId),label=program.path.at(-1);
 const original=structuredClone(task.calls[1]),raw=[label,original[1]];
 task.calls[1]=raw;
 const leaf=Object.values(s.nodes).find(r=>r.parentId===a.taskId&&r.path.at(-1)===original[0]);
 delete s.nodes[leaf.objectId];
 const id=n.fault==='stable-target'?leaf.objectId:randomUUID();
 s.nodes[id]={...leaf,objectId:id,path:[...task.path,label]};
 if(n.fault==='all-fresh'||n.fault==='crossed-ids'){
  const neighbors=task.calls.filter((_,i)=>i!==1).map(([name])=>Object.values(s.nodes).find(r=>r.parentId===a.taskId&&r.path.at(-1)===name));
  for(const prior of neighbors)delete s.nodes[prior.objectId];
  neighbors.forEach((prior,i)=>{
   const next=n.fault==='all-fresh'?randomUUID():neighbors[1-i].objectId;
   s.nodes[next]={...prior,objectId:next};
  });
 }
 if(n.fault==='remark')task.calls[1][1]='';
 if(n.fault==='old-source')s.nodes[a.oldProgramId].implementation+='modified';
 await put('task-bound-order.json',Object.keys(s.nodes));
 await put('task-bound-context.json',{...context,ideVersion:n.fault==='bound-version'?'1.9.1.5':context.ideVersion});
 const prior=residentTaskInventory(before,a,Object.keys(before.nodes)),after=residentTaskInventory(s,a,Object.keys(s.nodes)),v=taskConfigurationVersion(after);
 Object.assign(data,{projectId:a.projectId,taskId:a.taskId,taskConfigurationId:a.taskConfigurationId,
  taskConfigurationPath:s.nodes[a.taskConfigurationId].path,program,oldProgram,controller:context.controller,
  programEmbeddedObjectTypes:s.nodes[a.programId].embeddedObjectTypes,oldProgramEmbeddedObjectTypes:s.nodes[a.oldProgramId].embeddedObjectTypes,
  before:prior,afterReplace:after,after,replacedCall:{order:1,oldProgramId:a.oldProgramId,programId:a.programId,previousRaw:original,raw},
  configurationVersion:v,taskConfigurationVersion:v,configurationVersionScheme:'task-configuration-v1',configurationOnly:true,runtimeObserved:false});
}
for(const fault of [null,'stable-target','all-fresh'])test('resident task replace preserves neighboring calls and completes EOF '+fault,async t=>{
 const {f,args}=await taskCreateFixture(t,'replace');f.n.fault=fault;
 const result=await f.call('task_call_replace',schemas.task_call_replace.parse(args));
 assert.equal(result.status,'succeeded',JSON.stringify(result));outputSchemas.task_call_replace.parse(result);
 assert.equal(Object.hasOwn(result.data,'reopened'),false);
 const ipc=path.join(f.config.dataDir,'ipc',result.operationId),native=await readJson(path.join(ipc,'result.json'));
 assert.equal(native.data.reopened,false);assert.equal((await readJson(path.join(ipc,'completed.json'))).resultHash,hash(native));
 assert.deepEqual(result.data.replacedCall,{order:1,previousRaw:['Old','第二条：保留此备注'],raw:['Logic','第二条：保留此备注'],
   programId:OBJ,oldProgramId:args.oldProgramId});
 assert.deepEqual((await f.service.call('operation_status',{operationId:result.operationId})).data,result.data);
 assert.equal((await f.call('task_call_replace',args)).operationId,result.operationId);
 const last=await f.call('task_inspect',f.target);
 assert.deepEqual(last.data.tasks.find(row=>row.taskId===args.taskId).calls.map(row=>row.raw),[['First','None'],['Logic','第二条：保留此备注'],['Last','']]);
 assert.equal(last.data.configurationVersion,result.data.configurationVersion);
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,1);
 await closedFixture(f);const end=retainedLifecycle(f);await end.life.request('stdin-end');
 assert.deepEqual(end.errors,[]);assert.equal(end.events[2].data.operations.length,6);
});
for(const fault of ['crossed-ids','remark','old-source','bound-version','ide-version','saved-controller','saved-call-id','save-receipt-missing']){
 test('resident task replace rejects '+fault,async t=>{
  const {f,args}=await taskCreateFixture(t,'replace');f.n.fault=fault;
  const r=await f.call('task_call_replace',args);assert.equal(r.status,'unknown',JSON.stringify(r));
  assert.equal(f.n.saves,['saved-controller','saved-call-id','save-receipt-missing'].includes(fault)?1:0);
 });
}
test('resident task create: single saved first call, status, fresh task inventory and normal EOF',async t=>{
 const {f,args}=await taskCreateFixture(t),before=structuredClone(f.n.state),result=await f.call('task_create',schemas.task_create.parse(args));
 assert.equal(result.status,'succeeded',JSON.stringify(result));outputSchemas.task_create.parse(result);
 assert.equal(Object.hasOwn(result.data,'reopened'),false);
 const ipc=path.join(f.config.dataDir,'ipc',result.operationId),native=await readJson(path.join(ipc,'result.json'));
 assert.equal(native.data.reopened,false);
 assert.equal((await readJson(path.join(ipc,'completed.json'))).resultHash,hash(native));
 assert.equal(result.data.saveCalls,1);assert.equal(result.data.task.rawFields.priority,'7');
 assert.deepEqual(result.data.calls,[{order:0,programId:OBJ,applicationId:APP,raw:['Logic','']}]);
 assert.deepEqual((await f.service.call('operation_status',{operationId:result.operationId})).data,result.data);
 assert.equal((await f.call('task_create',args)).operationId,result.operationId);
 const last=await f.call('task_inspect',f.target);assert.equal(last.data.configurationVersion,result.data.configurationVersion);
 for(const [id,row] of Object.entries(before.nodes))assert.deepEqual(f.n.state.nodes[id],row);
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,1);
 await closedFixture(f);const end=retainedLifecycle(f);await end.life.request('stdin-end');
 assert.deepEqual(end.errors,[]);assert.equal(end.events[2].data.operations.length,5);
});
for(const fault of ['controller','bound-controller','saved-controller','factory-id','extra-node','factory-default','save-receipt-missing']){
 test('resident task create rejects '+fault,async t=>{
  const {f,args}=await taskCreateFixture(t);f.n.fault=fault;
  const r=await f.call('task_create',args);assert.equal(r.status,'unknown',JSON.stringify(r));
  assert.equal(f.n.saves,['save-receipt-missing','saved-controller'].includes(fault)?1:0);
 });
}
test('resident task append: ordered remarks, one save, original status, deduplication and normal EOF',async t=>{
 const {f,args}=await taskCreateFixture(t,'append'),before=structuredClone(f.n.state);
 const r=await f.call('task_call_append',schemas.task_call_append.parse(args));
 assert.equal(r.status,'succeeded',JSON.stringify(r));outputSchemas.task_call_append.parse(r);
 assert.deepEqual(r.data.appendedCall,{order:2,programId:OBJ,raw:['Logic','']});
 assert.deepEqual(f.n.state.nodes[args.taskId].calls,[...before.nodes[args.taskId].calls,['Logic','']]);
 assert.deepEqual(r.data.afterAppend,r.data.after);assert.equal(Object.hasOwn(r.data,'reopened'),false);
 const ipc=path.join(f.config.dataDir,'ipc',r.operationId),native=await readJson(path.join(ipc,'result.json'));
 assert.equal(native.data.reopened,false);assert.equal((await readJson(path.join(ipc,'completed.json'))).resultHash,hash(native));
 assert.deepEqual((await f.service.call('operation_status',{operationId:r.operationId})).data,r.data);
 assert.equal((await f.call('task_call_append',args)).operationId,r.operationId);
 const last=await f.call('task_inspect',f.target);
 assert.equal(last.data.configurationVersion,r.data.configurationVersion);
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,1);
 await closedFixture(f);const end=retainedLifecycle(f);await end.life.request('stdin-end');
 assert.deepEqual(end.errors,[]);assert.equal(end.events[2].data.operations.length,5);
});
for(const fault of ['edited-comment','reordered','extra-node','missing-leaf','proxy-source','proxy-parent','bound-controller','save-receipt-missing','saved-call-id']){
 test('resident task append rejects '+fault,async t=>{
  const {f,args}=await taskCreateFixture(t,'append');f.n.fault=fault;
  const r=await f.call('task_call_append',args);assert.equal(r.status,'unknown',JSON.stringify(r));
  assert.equal(f.n.saves,['save-receipt-missing','saved-call-id'].includes(fault)?1:0);
 });
}
async function existingTaskFixture(t){
 const f=await fixture(t);
 const archived=JSON.parse(await fs.readFile(new URL('./fixtures/resident-first-list-20261126.json',import.meta.url),'utf8'));
 const task=Object.values(archived.snapshots[1].dependencies.nodes).find(n=>n.taskFields);
 Object.assign(task,{parentId:APP,applicationId:APP,path:['Application','MainTask'],calls:[['Logic',''],['Logic','保留备注']]});
 f.n.state.nodes[task.objectId]=task;
 const inspect=()=>f.call('task_inspect',f.target);
 const update=(query,id,patch)=>f.call('task_config_update',{...f.target,taskId:task.objectId,requestId:id,
  expectedDiskHash:query.data.diskHash,expectedTaskVersion:query.data.configurationVersion,...patch});
 return {f,task,inspect,update};
}
test('resident task config: inspection, sparse updates, zero-setter no-op and normal EOF',async t=>{
 const {f,inspect,update,task}=await existingTaskFixture(t),original=structuredClone(task);
 const q=await inspect();assert.equal(q.status,'succeeded',JSON.stringify(q));
 outputSchemas.task_inspect.parse(q);
 assert.deepEqual(q.data.tasks[0].calls.map(c=>c.resolution.status),['resolved','unresolved']);
 assert.equal(q.data.tasks[0].watchdog.enabled,'False');assert.equal(q.data.tasks[0].rawFields.core_binding,'-2');
 const noop=await update(q,'noop',{intervalMs:20});assert.equal(noop.data.noOp,true);assert.deepEqual(noop.data.actions,[]);
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
 const changed=await update(q,'changed',{intervalMs:10,priority:0});assert.equal(changed.status,'succeeded',JSON.stringify(changed));
 assert.equal((await update(q,'changed',{intervalMs:10,priority:0})).operationId,changed.operationId);
 assert.equal(changed.data.saved,true);assert.equal(changed.data.reopened,false);
 assert.deepEqual(changed.data.actions.map(a=>[a.field,a.readback]),[['interval','t#10ms'],['priority','0']]);
 const updated=await inspect();assert.equal(updated.data.configurationVersion,changed.data.configurationVersion);
 original.taskFields.interval.value='t#10ms';original.taskFields.priority.value='0';
 assert.deepEqual(task,original);assert.equal(f.n.saves,1);
 const sparse=await update(updated,'sparse',{intervalMs:60000});assert.equal(sparse.status,'succeeded',JSON.stringify(sparse));
 assert.deepEqual(sparse.data.actions.map(a=>a.field),['interval']);assert.equal(f.n.saves,2);
 const last=await inspect();assert.equal(last.data.tasks[0].rawFields.priority,'0');assert.equal(last.data.tasks[0].rawFields.interval,'t#60000ms');
 await closedFixture(f);const shutdown=retainedLifecycle(f);await shutdown.life.request('stdin-end');
 assert.deepEqual(shutdown.errors,[]);assert.equal(shutdown.events[2].data.operations.length,7);
});
test('resident task config: stale version rejected before native dispatch',async t=>{
 const {f,inspect,update}=await existingTaskFixture(t),q=await inspect(),count=f.n.requests.length;
 const r=await update(q,'stale',{priority:0,expectedTaskVersion:'a'.repeat(64)});
 assert.equal(r.error.code,'TASK_VERSION_CHANGED');assert.equal(f.n.requests.length,count);assert.equal(f.n.saves,0);
});
for(const fault of ['task-call-order','setter-evidence','save-receipt-missing']){
 test('resident task config: '+fault+' stops the write chain',async t=>{
  const {f,inspect,update}=await existingTaskFixture(t),q=await inspect();
  f.n.fault=fault;
  const r=await update(q,'fault',{priority:0});
  assert.equal(r.status,'unknown',JSON.stringify(r));
  assert.equal(f.n.saves,fault==='save-receipt-missing'?1:0);
 });
}
test('resident organization: captured page continuation, root folder, move, same-position and EOF',async t=>{
 const f=await fixture(t),query={projectId:f.target.projectId,offset:0,limit:1,maxNodes:100};
 const checked=async(name,args)=>{const r=await f.call(name,args);assert.equal(r.status,'succeeded',JSON.stringify(r));return r;};
 const first=await checked('project_structure',query),second=await checked('project_structure',{...query,offset:first.data.page.nextOffset,expectedVersion:first.data.version});
 assert.deepEqual(second.data.readOrigin,{kind:'recorded-inventory',inventoryOperationId:first.operationId});
 assert.equal(second.data.nodes[0].objectId,OBJ);assert.notEqual(first.data.version,first.data.organizationVersions[APP]);
 const folder=await checked('folder_create',{...f.target,requestId:'folder',parentId:APP,name:'Blocks',expectedDiskHash:first.data.diskHash,expectedStructureVersion:first.data.organizationVersions[APP]});
 const targetParentId=folder.data.object.objectId,move={...f.target,objectId:OBJ,sourceParentId:APP,targetParentId};
 const moved=await checked('object_move',{...move,requestId:'move',expectedDiskHash:folder.data.diskHash,expectedStructureVersion:folder.data.structureVersion});
 assert.equal(moved.data.object.parentId,targetParentId);assert.deepEqual((await f.read()).data.path,['Application','Blocks','Logic']);
 const noop=await checked('object_move',{...move,requestId:'noop',sourceParentId:targetParentId,expectedDiskHash:moved.data.diskHash,expectedStructureVersion:moved.data.structureVersion});
 assert.equal(noop.data.noOp,true);assert.equal(noop.data.saveCalls,0);assert.equal(f.n.writes,2);assert.equal(f.n.saves,2);
 assert.equal(f.n.requests.filter(r=>r.command==='structure').length,2);
 await closedFixture(f);const shutdown=retainedLifecycle(f);await shutdown.life.request('stdin-end');
 assert.deepEqual(shutdown.errors,[]);assert.deepEqual(shutdown.events.map(e=>e.event),['shutdown-requested','observations-settled','lease-retained','shutdown-completed']);
 assert.equal(shutdown.events[2].data.operations.length,7);
});
test('resident organization: partial inventory and expired page cannot authorize a write',async t=>{
 const f=await fixture(t),query={projectId:f.target.projectId,offset:0,limit:1,maxNodes:1};
 const partial=await f.call('project_structure',query);assert.equal(partial.status,'succeeded',JSON.stringify(partial));assert.deepEqual(partial.data.organizationVersions,{});
 const refused=await f.call('folder_create',{...f.target,requestId:'partial',parentId:APP,name:'Blocks',expectedDiskHash:partial.data.diskHash,expectedStructureVersion:partial.data.version});
 assert.equal(refused.error.code,'ORGANIZATION_VERSION_REQUIRED');assert.equal(f.n.requests.length,2);
 const stale=await f.call('project_structure',{...query,offset:1,expectedVersion:'f'.repeat(64)});
 assert.equal(stale.status,'conflict');assert.equal(f.n.saves,0);
});
test('resident organization: unexpected source change prevents save authorization',async t=>{
 const f=await fixture(t),s=await f.call('project_structure',{projectId:f.target.projectId,offset:0,limit:10,maxNodes:100});
 f.n.fault='organization-extra';
 const r=await f.call('folder_create',{...f.target,requestId:'changed-source',parentId:APP,name:'Blocks',expectedStructureVersion:s.data.organizationVersions[APP],expectedDiskHash:s.data.diskHash});
 assert.equal(r.status,'unknown');assert.equal(f.n.writes,1);assert.equal(f.n.saves,0);
});
test('resident organization: indivisible oversized structure metadata reports delivery failure and permits verified EOF',async t=>{
 const f=await fixture(t);
 f.n.state.nodes[OBJ].path=['Application','路'.repeat(16000)];
 const q={projectId:f.target.projectId,offset:0,limit:1,maxNodes:100},first=await f.call('project_structure',q);
 const r=await f.call('project_structure',{...q,offset:1,expectedVersion:first.data.version});
 const response=toolOutput(r).structuredContent;
 assert.equal(response.status,'unsupported');assert.equal(response.error.code,'NATIVE_METADATA_TOO_LARGE');
 const operation=await f.service.store.operation(r.operationId),native=await readJson(path.join(operation.bridge.directory,'result.json'));
 assert.equal(native.status,'succeeded');assert.equal(native.data.saveCalls,0);
 await closedFixture(f);const shutdown=retainedLifecycle(f);await shutdown.life.request('stdin-end');
 assert.deepEqual(shutdown.errors,[]);assert.equal(shutdown.events[2].data.operations.length,3);
 assert.equal(operation.status,'succeeded');
});
test('retained shutdown: production current operations and normal exit avoid history without releasing leases',async t=>{
 const f=await fixture(t);assert.equal((await f.read()).status,'succeeded');await f.service.drain();
 const locks=await f.service.store.retainedLeaseEvidence(),images=await Promise.all(locks.map(x=>fs.readFile(x.file)));
 f.service.store.operations=async()=>{throw Error('Unrelated history must not be scanned');};
 const x=retainedLifecycle(f),ending=x.life.request('stdin-end');await new Promise(r=>setTimeout(r,20));
 assert.equal(x.counts.close,0,'live IDE/observation is still awaited');await closedFixture(f);await ending;
 assert.deepEqual(x.counts,{status:0,release:0,close:1});assert.deepEqual(x.errors,[]);
 assert.deepEqual(x.events.map(e=>e.event),['shutdown-requested','observations-settled','lease-retained','shutdown-completed']);
 assert.equal(x.events[2].data.operations.length,2);assert.equal(x.events[2].data.historicalStatusRead,false);
 for(let i=0;i<locks.length;i++)assert.deepEqual(await fs.readFile(locks[i].file),images[i]);
});
test('retained shutdown: unsupported resident search before dispatch permits EOF after normal IDE exit',async t=>{
 const f=await fixture(t),read=await f.read();
 assert.equal(read.status,'succeeded');
 const nativeCount=f.n.requests.length;
 const rejected=await f.call('project_search',{...f.target,query:'Logic'});
 assert.equal(rejected.status,'unsupported');
 assert.equal(rejected.error.code,'RESIDENT_TOOL_NOT_ADAPTED');
 const op=await f.service.store.operation(rejected.operationId);
 assert.deepEqual(op.response,rejected);
 assert.equal(op.resident,undefined);
 assert.equal(op.bridge,undefined);
 assert.equal(f.n.requests.length,nativeCount);
 await assert.rejects(fs.lstat(f.service.store.file('ipc/'+op.operationId)),{code:'ENOENT'});
 await closedFixture(f);
 const x=retainedLifecycle(f);await x.life.request('stdin-end');
 assert.deepEqual(x.errors,[]);
 assert.deepEqual(x.counts,{status:0,release:0,close:1});
 const rows=x.events.find(e=>e.event==='lease-retained').data.operations;
 assert.deepEqual(rows.map(row=>row.operationId),[f.opened.operationId,read.operationId,op.operationId]);
 assert(rows.slice(0,2).every(row=>/^[0-9a-f]{64}$/.test(row.evidenceHash)));
 assert.deepEqual(rows[2],{operationId:op.operationId,operationHash:digest(canonical(op)),rejectedBeforeDispatch:true});
});
for(const fault of ['terminal row changed','bridge','resident','running','unknown','late IPC','missing native receipt'])
 test('retained shutdown refuses unsupported search with '+fault,async t=>{
  const f=await fixture(t),read=await f.read();
  const rejected=await f.call('project_search',{...f.target,query:'Logic'});
  assert.equal(rejected.error.code,'RESIDENT_TOOL_NOT_ADAPTED');
  const store=f.service.store,op=await store.operation(rejected.operationId);
  const directory=store.file('ipc/'+op.operationId);
  if(fault==='late IPC')await fs.mkdir(directory);
  else if(fault==='missing native receipt'){
   const native=await store.operation(read.operationId);
   await fs.rename(path.join(native.bridge.directory,'completed.json'),path.join(f.root,'removed-completion.json'));
  }else{
   if(fault==='terminal row changed')op.response.summary+=' altered';
   if(fault==='bridge')op.bridge={directory};
   if(fault==='resident')op.resident=true;
   if(fault==='running'||fault==='unknown')op.status=fault;
   await store.saveOp(op);
  }
  await closedFixture(f);
  const x=retainedLifecycle(f);await x.life.request('stdin-end');
  assert.equal(x.errors[0]?.code,fault==='missing native receipt'?'SHUTDOWN_EVIDENCE_UNCONFIRMED':'SHUTDOWN_OPERATION_UNCONFIRMED');
  assert.equal(x.counts.release,0);
 });
test('retained shutdown refuses the same unsupported code after native dispatch',async t=>{
 const f=await fixture(t),execute=f.service.adapter.executeResident;
 f.service.adapter.executeResident=async(...args)=>{
  await execute(...args);
  throw new DomainError('unsupported','RESIDENT_TOOL_NOT_ADAPTED','test error after dispatch');
 };
 const result=await f.read(),op=await f.service.store.operation(result.operationId);
 assert.equal(result.error.code,'RESIDENT_TOOL_NOT_ADAPTED');
 assert.equal(op.status,'unsupported');
 assert.equal(op.resident,true);
 assert(f.n.requests.some(req=>req.operationId===op.operationId));
 await fs.access(path.join(op.bridge.directory,'completed.json'));
 await closedFixture(f);
 const x=retainedLifecycle(f);await x.life.request('stdin-end');
 assert.equal(x.errors[0]?.code,'SHUTDOWN_OPERATION_UNCONFIRMED');
 assert.equal(x.counts.release,0);
});
test('retained shutdown does not infer pre-dispatch proof from an error code and absent IPC',async t=>{
 const f=await fixture(t),guard=f.service.guardPending.bind(f.service);
 f.service.guardPending=async(tool,args,exclude,...rest)=>{
  if(tool==='project_search'&&exclude)throw new DomainError('unsupported','RESIDENT_TOOL_NOT_ADAPTED','test error outside the resident tool guard');
  return guard(tool,args,exclude,...rest);
 };
 const result=await f.call('project_search',{...f.target,query:'Logic'});
 const op=await f.service.store.operation(result.operationId);
 assert.equal(op.response.error.code,'RESIDENT_TOOL_NOT_ADAPTED');
 assert.equal(op.status,'unsupported');
 assert.equal(op.bridge,undefined);
 assert.equal(op.resident,undefined);
 await assert.rejects(fs.lstat(f.service.store.file('ipc/'+op.operationId)),{code:'ENOENT'});
 await closedFixture(f);
 const x=retainedLifecycle(f);await x.life.request('stdin-end');
 assert.equal(x.errors[0]?.code,'SHUTDOWN_OPERATION_UNCONFIRMED');
 assert.equal(x.counts.release,0);
});
test('retained shutdown refuses unpublished unsupported search',async t=>{
 const f=await fixture(t),store=f.service.store,save=store.saveOp.bind(store);
 store.saveOp=async op=>{
  if(op.tool==='project_search'&&op.status==='unsupported')throw Error('test terminal publication failure');
  await save(op);
 };
 const result=await f.call('project_search',{...f.target,query:'Logic'});
 assert.equal(result.status,'unknown');
 assert.equal(result.error.code,'PERSISTENCE_ERROR');
 assert.equal((await store.operation(result.operationId)).status,'running');
 assert.equal(f.service.shutdownCompleted.has(result.operationId),false);
 await closedFixture(f);
 const x=retainedLifecycle(f);await x.life.request('stdin-end');
 assert.equal(x.errors[0]?.code,'SHUTDOWN_OPERATION_UNCONFIRMED');
 assert.equal(x.counts.release,0);
});
test('retained shutdown: autosaved file and published save-chain remain unchanged',async t=>{
 const f=await fixture(t),changed=await f.change(await f.read(),'shutdown-save');assert.equal(changed.status,'succeeded');
 const op=await f.service.store.operation(changed.operationId),raw=await fs.readFile(f.service.store.file('operations/'+op.operationId+'.json'));
 await closedFixture(f);const x=retainedLifecycle(f);await x.life.request('stdin-end');assert.deepEqual(x.errors,[]);
 assert.equal(f.n.saves,1);assert.equal(f.n.writes,1);assert.deepEqual(await fs.readFile(f.service.store.file('operations/'+op.operationId+'.json')),raw);
});
for(const fault of ['operation','ipc','missing-ipc','extra-ipc','registry','disk','lease','cache-missing','nonzero','signal','missing-exit'])
 test('retained shutdown refuses changed or incomplete evidence: '+fault,async t=>{
  const f=await fixture(t),r=await f.read(),op=await f.service.store.operation(r.operationId);await f.service.drain();
  if(fault==='operation'){op.finishedAt='2000-01-01T00:00:00.000Z';await f.service.store.saveOp(op);}
  if(fault==='ipc')await fs.appendFile(path.join(op.bridge.directory,'result.json'),' ');
  if(fault==='missing-ipc')await fs.rename(path.join(op.bridge.directory,'completed.json'),path.join(f.root,'removed-completion.json'));
  if(fault==='extra-ipc')await fs.writeFile(path.join(op.bridge.directory,'late.json'),'{}');
  if(fault==='registry'){const registry=await f.service.store.registry();registry.revision++;await f.service.store.put('registry.json',registry);}
  if(fault==='disk')await fs.appendFile(f.file,'external');
  if(fault==='lease'){await fs.appendFile(f.service.store.file('service.lock'),' ');f.n.retainChangedLease=true;}
  if(fault==='cache-missing')f.service.shutdownCompleted.delete(op.operationId);
  await closedFixture(f,fault==='nonzero'?1:0,fault==='signal'?'SIGTERM':null);
  if(fault==='missing-exit')await fs.rename(path.join(f.n.intent.directory,'process-exit.json'),path.join(f.root,'removed-exit.json'));
  const x=retainedLifecycle(f);await x.life.request('stdin-end');assert(x.errors.length>0);assert.equal(x.counts.release,0);assert.equal(x.counts.status,0);
  assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);assert.equal((await f.service.store.operation(r.operationId)).status,'succeeded');
  assert.equal(x.events.at(-1).data.errorCount,x.errors.length);
 });
test('retained shutdown cache failure after success preserves business reply, ledger and first cause',async t=>{
 const f=await fixture(t),saveOp=f.service.store.saveOp.bind(f.service.store);let firstOp;
 f.service.store.saveOp=async op=>{await saveOp(op);if(op.status==='succeeded'&&op.tool==='object_read'){
  firstOp=op.operationId;await fs.mkdir(path.join(op.bridge.directory,'not-an-immutable-file'));
 }};
 const result=await f.read();assert.equal(result.status,'succeeded');assert.equal(result.operationId,firstOp);
 const file=f.service.store.file('operations/'+firstOp+'.json'),raw=await fs.readFile(file),cause=f.service.shutdownFailure;
 assert.equal(cause.code,'SHUTDOWN_CACHE_UNCONFIRMED');assert.equal(cause.cause.code,'SHUTDOWN_EVIDENCE_UNCONFIRMED');
 assert.equal(f.service.persistencePoison,undefined);assert.equal((await f.read()).status,'succeeded');assert.equal(f.service.shutdownFailure,cause);
 await closedFixture(f);const x=retainedLifecycle(f);await x.life.request('stdin-end');
 assert.equal(x.errors[0],cause);assert.equal(x.counts.release,0);assert.equal(x.counts.status,0);assert.deepEqual(await fs.readFile(file),raw);
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
test('retained shutdown failed lease transition cannot be converted to normal EOF',async t=>{
 const f=await fixture(t),lock=path.join(f.root,'uncertain.lock');await fs.writeFile(lock+'.reclaim','preserved marker');
 await assert.rejects(f.service.store.lease(lock),e=>e.code==='LOCK_RECLAIM_BUSY');await closedFixture(f);
 const x=retainedLifecycle(f);await x.life.request('stdin-end');assert.equal(x.errors[0].code,'LOCK_RECLAIM_BUSY');assert.equal(x.counts.release,0);assert.equal(x.counts.status,0);
 assert.equal(await fs.readFile(lock+'.reclaim','utf8'),'preserved marker');
});
test('archived lifecycle still scans history after current resident completed and exited', {skip:!process.env.INOPRO_OLD_LIFECYCLE},async t=>{
 const {ServiceLifecycle:Old}=await import(process.env.INOPRO_OLD_LIFECYCLE);const f=await fixture(t);await f.read();await closedFixture(f);
 let status=0,retained=0;await new Old({stopAdmission:()=>f.service.stopAdmission(),drain:()=>f.service.drain(),observe:()=>f.channel.observe(),
  withoutLease:()=>f.service.shutdownWithoutLease(),retain:async()=>{retained++;return f.service.shutdownRetained();},
  status:async()=>{status++;return {status:'unknown',data:{writeFrozen:true,pending:[{status:'unknown'}]}};},
  release:async()=>{throw Error('must retain');},close:async()=>{},record:async()=>{},failed:e=>{throw e;}}).request('stdin-end');
 assert.equal(status,1);assert.equal(retained,0,'old production path ignores current completion proof and enters global status');
});

// The archived real query (8260a6ed, 2026-11-30) overlapped successful open.
// Synthetic timing, real service/admission/finish and native evidence verifier.
function barrier(){let release;const promise=new Promise(r=>release=r);return {promise,release};}
test('status consistency: production open completes during pending assessment',async t=>{
 let status;
 const f=await fixture(t,{onOpening:async({service,opening})=>{
  const reached=barrier(),resume=barrier(),finish=service.finish.bind(service);
  service.finish=async(...a)=>{reached.release();await resume.promise;return finish(...a);};
  await reached.promise;
  const operations=service.store.operations.bind(service.store);let once=true;
  service.store.operations=async()=>{const rows=await operations();if(once){once=false;resume.release();await opening;}return rows;};
  status=await statusWire(service);
 }});
 assert.equal(status.status,'succeeded',JSON.stringify(status));
 assert.equal(status.data.session.projectId,f.opened.data.session.projectId);
 assert.equal(status.data.globalFrozen,false);assert.equal(status.data.writeFrozen,false);
 assert.equal(status.data.pending.length,0);assert.equal(f.n.launches,1);assert.equal(f.n.requests.length,1);
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);assert.equal(f.n.builds,0);
});

for(const fault of ['late-final-check','missing-witness','witness-read-failed','registry-field','operation-field','foreign-running','corrupt-registry','second-change','isolation-drift'])
 test('status consistency: bounded observation '+fault,async t=>{
 let status,attempts=0,record,recordFile,firstCapture;
 const f=await fixture(t,{onOpening:async({service,n,opening})=>{
  const reached=barrier(),resume=barrier(),finish=service.finish.bind(service);
  service.finish=async(...a)=>{reached.release();await resume.promise;
   if(fault==='witness-read-failed'){
    const registry=service.store.registry.bind(service.store);let once=true;
    service.store.registry=async()=>{if(once){once=false;firstCapture=Error('optional capture failed');throw firstCapture;}return registry();};
   }
   return finish(...a);
  };
  await reached.promise;
  const observe=service.observedStatus.bind(service);service.observedStatus=async(...a)=>{attempts++;
   if(fault==='second-change'&&attempts===2){const r=await service.store.registry();r.extra='second drift';await service.store.put('registry.json',r);}
   return observe(...a);
  };
  const change=async()=>{
   resume.release();const opened=await opening;assert.equal(opened.status,'succeeded');
   recordFile=service.store.file('operations/'+opened.operationId+'.json');
   if(fault==='missing-witness')service.statusProgress.completion=undefined;
   if(fault==='registry-field'){const r=await service.store.registry();r.unrelated='changed';await service.store.put('registry.json',r);}
   if(fault==='operation-field'){const op=await service.store.operation(opened.operationId);op.unrelated='changed';await service.store.saveOp(op);}
   if(fault==='foreign-running'){const op=await service.store.operation(opened.operationId);await service.store.saveOp({...op,operationId:randomUUID(),requestId:randomUUID(),status:'running',ownerPid:2147000001});}
   if(fault==='corrupt-registry')await fs.writeFile(service.store.file('registry.json'),'{');
   record=await fs.readFile(recordFile);
  };
  if(fault==='late-final-check'){
   const unchanged=service.observationUnchanged.bind(service);let once=true;
   service.observationUnchanged=async(...a)=>{if(once){once=false;await change();}return unchanged(...a);};
  }else{
   const operations=service.store.operations.bind(service.store);let once=true;
   service.store.operations=async()=>{const rows=await operations();if(once){once=false;await change();}return rows;};
  }
  if(fault==='isolation-drift'){
   // Simulated read bundle drift, without modifying real global isolation files.
   const explains=service.observedOwnProgress.bind(service);
   service.observedOwnProgress=(b,a,r)=>explains(b,{...a,isolation:{...a.isolation,untrustedField:'changed'}},r);
  }
  status=await statusWire(service);
 }});
 if(fault==='late-final-check'){assert.equal(status.status,'succeeded',JSON.stringify(status));assert.equal(attempts,2);}
 else {assert(['conflict','unknown'].includes(status.status),JSON.stringify(status));if(status.status==='conflict')assert.equal(status.data,undefined);assert(attempts<=2);}
 if(fault==='second-change'){assert.equal(attempts,2);assert.equal(status.error.code,'STATUS_EVIDENCE_CHANGED');}
 if(fault==='witness-read-failed'){assert(firstCapture);assert.equal(f.service.persistencePoison,undefined);assert.equal(f.service.statusProgress.completion,undefined);}
 assert.deepEqual(await fs.readFile(recordFile),record,'status must not republish completion/finishedAt');
 assert.equal(f.n.requests.length,1);assert.equal(f.n.launches,1);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);assert.equal(f.n.builds,0);
});

test('status consistency: open launch publication occurs after original status read',async t=>{
 let status;
 const f=await fixture(t,{omitApplication:true,onOpening:async({service,opening})=>{
  const reached=barrier(),resume=barrier(),execute=service.adapter.executeResident.bind(service.adapter);
  service.adapter.executeResident=async(...args)=>{reached.release();await resume.promise;return execute(...args);};
  await reached.promise;
  const operations=service.store.operations.bind(service.store);let once=true;
  service.store.operations=async()=>{const rows=await operations();if(once){once=false;resume.release();await opening;}return rows;};
  status=await statusWire(service);
 }});
 assert.equal(status.status,'succeeded',JSON.stringify(status));assert.equal(status.data.session.projectId,f.opened.data.session.projectId);
 assert.equal(f.n.requests.length,1);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});

for(const mutation of ['missing-request','wrong-request','wrong-owner','unknown-field','array-change','null-string','bridge-path','terminal-on-running'])
 test('status consistency: launch progress does not hide '+mutation,async t=>{
 let status,committed,file;
 const f=await fixture(t,{omitApplication:true,onOpening:async({service,opening})=>{
  const reached=barrier(),resume=barrier(),execute=service.adapter.executeResident.bind(service.adapter);
  service.adapter.executeResident=async(...args)=>{reached.release();await resume.promise;return execute(...args);};await reached.promise;
  const operations=service.store.operations.bind(service.store);let once=true;
  service.store.operations=async()=>{const rows=await operations();if(once){once=false;const old=rows.find(o=>o.status==='running'&&o.tool==='project_open');
   if(mutation==='missing-request')delete old.fingerprint;
   if(mutation==='wrong-request')old.args.projectPath+='other';
   if(mutation==='wrong-owner')old.ownerIdentity.startId='different';
   if(mutation==='unknown-field')old.unrecognized={keep:'must not disappear'};
   if(mutation==='array-change')old.dispatchFiles=[];
   if(mutation==='null-string')old.bridge.launchId=null;
   if(mutation==='bridge-path')old.bridge.directory+='other';
   if(mutation==='terminal-on-running')old.finishedAt='2000-01-01T00:00:00Z';
   resume.release();const result=await opening;file=service.store.file('operations/'+result.operationId+'.json');committed=await fs.readFile(file);
  }return rows;};status=await statusWire(service);
 }});
 assert.equal(status.status,'conflict',JSON.stringify(status));assert.equal(status.data,undefined);
 assert.deepEqual(await fs.readFile(file),committed);assert.equal(f.n.requests.length,1);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});

for(const stage of ['accepted','project-bound','native-start-bound'])test('status consistency: normal early open window '+stage,async t=>{
 let status;
 const f=await fixture(t,{omitApplication:true,onOpening:async({service,opening})=>{
  const reached=barrier(),resume=barrier();
  if(stage==='accepted'){const execute=service.execute.bind(service);service.execute=async(...a)=>{reached.release();await resume.promise;return execute(...a);};}
  if(stage==='project-bound'){const bridge=service.residentBridge.bind(service);service.residentBridge=async(...a)=>{reached.release();await resume.promise;return bridge(...a);};}
  if(stage==='native-start-bound'){const execute=service.adapter.executeResident.bind(service.adapter);service.adapter.executeResident=(req,dir,start,owner)=>execute(req,dir,async(pid,id)=>{await start(pid,id);if(pid!==undefined){reached.release();await resume.promise;}},owner);}
  await reached.promise;
  const operations=service.store.operations.bind(service.store);let once=true;
  service.store.operations=async()=>{const rows=await operations();if(once){once=false;resume.release();await opening;}return rows;};
  status=await statusWire(service);
 }});
 assert.equal(status.status,'succeeded',JSON.stringify(status));assert.equal(status.data.session.projectId,f.opened.data.session.projectId);
 assert.equal(status.data.pending.length,0);assert.equal(f.n.requests.length,1);assert.equal(f.n.launches,1);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});

async function structFixture(t){
 const f=await fixture(t);Object.assign(f.n.state.nodes[OBJ],{path:['Application','ST_Config'],nativeTypeId:STRUCT_NATIVE,embeddedObjectTypes:[],implementation:null,declaration:'TYPE ST_Config :\r\nSTRUCT\r\n    Count : DINT := 7; // 中文\r\nEND_STRUCT\r\nEND_TYPE'});
 f.add=(r,id,type='BOOL')=>f.call('variable_edit',{...f.target,requestId:id,objectId:OBJ,action:'add-struct-field',name:'Ready',type,expectedHash:r.data.contentHash,expectedResidentVersion:r.data.residentVersion,expectedSnapshot:r.data.snapshot,expectedDiskHash:r.data.diskHash});
 return f;
}

// Pause only the fixture's publications. statusWire still invokes the production
// observation and SDK output validation against the actual before/after files.
function recordStatusDifference(service,t){
 const observe=service.observedStatus.bind(service);
 service.observedStatus=async(state,...args)=>{
  try{return await observe(state,...args);}catch(error){
   if(error.current){
    const after=error.current,changed=(a,b)=>Object.keys({...a,...b}).filter(k=>JSON.stringify(a?.[k])!==JSON.stringify(b?.[k]));
    const ops=after.operations.flatMap(row=>{
     const previous=state.operations.find(o=>o.operationId===row.operationId),fields=changed(previous,row);
     return fields.length?[{tool:row.tool,fields,from:previous?.status,to:row.status}]:[];
    });
    t.diagnostic(JSON.stringify({operations:ops,registry:changed(state.registry,after.registry),
     sessions:after.registry.projects.map(s=>changed(state.registry.projects.find(o=>o.projectId===s.projectId),s)),
     isolation:changed(state.isolation,after.isolation)}));
   }
   throw error;
  }
 };
}
for(const foreign of [false,true])test('CLI overlap: open publishes process identity during status, unrelated change='+foreign,async t=>{
 let status,running;
 const f=await fixture(t,{onOpening:async({service})=>{
  const before=barrier(),start=barrier(),published=barrier(),finish=barrier(),execute=service.adapter.executeResident.bind(service.adapter);
  service.adapter.executeResident=async(q,dir,onStart,owner)=>{
   before.release();await start.promise;
   return execute(q,dir,async(pid,id)=>{await onStart(pid,id);if(pid!==undefined){published.release();await finish.promise;}},owner);
  };
  await before.promise;recordStatusDifference(service,t);
  const list=service.store.operations.bind(service.store);let capture=true;
  service.store.operations=async()=>{
   const rows=await list();
   if(capture){capture=false;running=rows.find(o=>o.tool==='project_open');start.release();await published.promise;
    if(foreign){const registry=await service.store.registry();registry.foreign='outside';await service.store.put('registry.json',registry);}
   }
   return rows;
  };
  try{status=await statusWire(service);}finally{finish.release();}
 }});
 assert.equal(status.status,foreign?'conflict':'running');
 assert.equal(status.data,undefined);
 t.diagnostic('status wire '+JSON.stringify(status));
 if(!foreign){assert.equal(status.operationId,running.operationId);assert.equal(status.requestId,running.requestId);
  assert.equal((await f.service.call('operation_status',{operationId:status.operationId})).status,'succeeded');}
 assert.equal(f.n.launches,1);assert.equal(f.n.requests.length,1);
});
for(const tool of ['object_list','object_read','variable_edit'])for(const foreign of [false,true])
 test('CLI overlap: status crosses resident '+tool+' completion, unrelated change='+foreign,async t=>{
 const f=await structFixture(t),initial=await f.read(),service=f.service;
 const reached=barrier(),finish=barrier(),original=service.finish.bind(service);
 service.finish=async(...args)=>{reached.release();await finish.promise;return original(...args);};
 const operation=tool==='variable_edit'?f.add(initial,'cli-status-edit'):tool==='object_read'?f.read():f.call(tool,{...f.target,offset:0,limit:20});
 await reached.promise;recordStatusDifference(service,t);
 const list=service.store.operations.bind(service.store);let capture=true;
 service.store.operations=async()=>{
  const rows=await list();
  if(capture){capture=false;finish.release();const result=await operation;assert.equal(result.status,'succeeded');
   if(foreign){const registry=await service.store.registry();registry.foreign='outside';await service.store.put('registry.json',registry);}
  }
  return rows;
 };
 const status=await statusWire(service);
 assert.equal(status.status,foreign?'conflict':'succeeded',JSON.stringify(status.error));
 if(!foreign){assert.equal(status.data.pending.length,0);assert.equal(status.data.session.lastStateOperationId,(await operation).operationId);}
 assert.equal(f.n.writes,Number(tool==='variable_edit'));assert.equal(f.n.saves,f.n.writes);
});
test('CLI overlap: a tampered completed read is never a completion witness',async t=>{
 const f=await fixture(t),service=f.service,reached=barrier(),resume=barrier(),finish=service.finish.bind(service);
 service.finish=async(...args)=>{reached.release();await resume.promise;return finish(...args);};
 const reading=f.read();await reached.promise;
 const list=service.store.operations.bind(service.store);let capture=true;
 service.store.operations=async()=>{
  const rows=await list();
  if(capture){capture=false;resume.release();const result=await reading;
   const row=await service.store.operation(result.operationId);row.response.summary+=' changed outside the service';await service.store.saveOp(row);}
  return rows;
 };
 const status=await statusWire(service);
 assert.equal(status.status,'conflict');assert.equal(status.error.code,'STATUS_EVIDENCE_CHANGED');
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
for(const type of ['BOOL','DINT','TIME'])test('resident struct public service keeps handle and auto-saves exact insertion '+type,async t=>{
 const f=await structFixture(t),r=await f.read(),before=structuredClone(f.n.state);
 const result=await f.add(r,'field',type);assert.equal(result.status,'succeeded',JSON.stringify(result));
 assert.equal(result.data.saved,true);assert.equal(result.data.saveCalls,1);assert.equal(result.data.reopened,false);assert.equal(result.data.compileCalls,0);
 before.nodes[OBJ].declaration=r.data.declaration.replace('END_STRUCT','    Ready : '+type+';\r\nEND_STRUCT');assert.deepEqual(f.n.state,before);
 const current=await f.read();assert.equal(current.data.declaration,before.nodes[OBJ].declaration);assert.equal((await f.add(r,'field',type)).operationId,result.operationId);
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,1);assert.equal(f.n.launches,1);assert.equal(f.n.error,undefined);
 const op=await f.service.store.operation(result.operationId);assert.equal(op.bridge!==undefined,true);
 assert.equal((await readJson(path.join(op.bridge.directory,'saved-registration-committed.json'))).diskHash,result.data.diskHash);
});
test('resident struct service stale snapshot zero dispatch',async t=>{
 const f=await structFixture(t),r=await f.read(),bytes=await fs.readFile(f.file);r.data.snapshot='f'.repeat(64);
 const count=f.n.requests.length,result=await f.add(r,'stale-struct');assert.equal(result.status,'conflict');assert.equal(f.n.requests.length,count);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);assert.deepEqual(await fs.readFile(f.file),bytes);
});
test('resident generic code change does not acquire STRUCT declaration permission',async t=>{
 const f=await structFixture(t),r=await f.read(),result=await f.change(r,'not-struct-action','');assert.equal(result.status,'unknown');assert.equal(f.n.writes,1);assert.equal(f.n.saves,0);
});
for(const fault of ['struct-extra','after-embedded','save-throw','save-dirty','save-read-mismatch','save-return-missing','save-receipt-missing'])test('resident struct independent verification freezes and never restores '+fault,async t=>{
 const f=await structFixture(t),r=await f.read();f.n.fault=fault;
 const result=await f.add(r,'fault-'+fault);assert.equal(result.status,'unknown',JSON.stringify(result));
 const count=f.n.requests.length,writes=f.n.writes,saves=f.n.saves;await f.add(r,'later');assert.equal(f.n.requests.length,count);assert.equal(f.n.writes,writes);assert.equal(f.n.saves,saves);
 assert.equal(writes,1);assert.equal(saves,['struct-extra','after-embedded'].includes(fault)?0:1);
});

// Deterministic boundary: native exit arrives while the Node verifier is
// publishing its last evidence, before execute returns to EngineeringService.
for(const action of ['read','build','struct'])for(const event of ['nonzero','signal','close','error'])
test('resident final publication stops observed '+event+' before '+action+' returns',async t=>{
 const f=await(action==='struct'?structFixture(t):fixture(t)),before=await f.read();
 const open=fs.open.bind(fs);let observed=0;const first=Error('process error during verification publication');
 t.mock.method(fs,'open',async(file,...args)=>{
  const handle=await open(file,...args);
  if(String(file).startsWith(f.config.dataDir)&&path.basename(String(file))==='service-verification.json'&&!observed){
   const sync=handle.sync.bind(handle);t.mock.method(handle,'sync',async()=>{
    await sync();observed++;
    if(event==='error')f.n.child.emit('error',first);
    else {f.n.running=false;if(event==='close')f.n.child.emit('close',null,null);else f.n.child.emit('exit',event==='nonzero'?1:null,event==='signal'?'SIGTERM':null);}
   });
  }
  return handle;
 });
 const requestId='final-publication-'+action;
 const invoke=()=>action==='struct'?f.add(before,requestId):action==='build'?f.call('project_build',{...f.target,requestId,expectedResidentVersion:before.data.residentVersion}):f.read();
 const result=await invoke();assert.equal(observed,1);assert.equal(result.status,'unknown',JSON.stringify(result));
 const ledger=await f.service.store.operation(result.operationId);assert.equal(ledger.status,'unknown');
 assert.equal((await f.call('operation_status',{operationId:result.operationId,reconcile:true})).status,'unknown');
 const count=f.n.requests.length;await f.read();assert.equal(f.n.requests.length,count);
 if(action!=='read')assert.equal((await invoke()).operationId,result.operationId);
 assert.equal(f.n.writes,action==='struct'?1:0);assert.equal(f.n.saves,action==='struct'?1:0);
 const stop=await readJson(path.join(f.n.intent.directory,'stop.json'));assert(stop.error);
 if(event==='error')assert.equal(stop.error.message,first.message);
 assert.equal((await readJson(path.join(f.config.dataDir,'ipc',result.operationId,'result.json'))).status,'succeeded','raw native completion is preserved separately');
});

for(const event of ['exit','error'])test('resident live probe rechecks event observed during probe await: '+event,async t=>{
 const f=await fixture(t),probe=f.channel.hooks.probe;
 t.mock.method(f.channel.hooks,'probe',async(...args)=>{const value=await probe(...args);if(event==='exit'){f.n.running=false;f.n.child.emit('exit',1,null);}else f.n.child.emit('error',Error('error after probe observation'));return value;});
 await assert.rejects(f.channel.live());
});

test('resident exit after completed response does not rewrite previous success',async t=>{
 const f=await fixture(t),r=await f.read(),file=f.service.store.file('operations/'+r.operationId+'.json'),raw=await fs.readFile(file);
 f.n.running=false;f.n.child.emit('exit',1,null);await f.channel.observe();
 assert.equal((await f.read()).status,'unknown');assert.deepEqual(await fs.readFile(file),raw);
 assert.equal(f.n.requests.length,2);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});

const scalarCases=[['Active','BOOL','FALSE','TRUE'],['Count','DINT','7','-2147483648'],['Delay','TIME','T#3s','T#60000ms']];
const interfaceRows=[
 ['VAR_INPUT','In','\r\n'],['VAR_OUTPUT','Out','\n']
];
const interfaceBlock=(section,prefix,eol)=>[
 section,'  (* 中文 😀 END_VAR; *)','  '+prefix+'Ready : BOOL := FALSE;',
 '  '+prefix+'Count : DINT; // Count','END_VAR'
].join(eol);
const fbDeclaration='FUNCTION_BLOCK Logic\r\n'+interfaceRows.map(row=>interfaceBlock(...row)).join('\r\n')+'\r\nVAR\r\n Local : TIME;\r\nEND_VAR';
for(const [section,prefix,eol] of interfaceRows)for(const action of ['add','set-initializer','add-initializer']){
 test('resident FB interface '+section+' '+action+' saves only the authorized edit',async t=>{
  const f=await initializerFixture(t);
  f.n.state.nodes[OBJ].declaration=fbDeclaration;
  const before=await f.read(),id=randomUUID(),args={action,section};
  let name,value,from,to;
  if(action==='add'){
   name=prefix+'Delay';value='T#60000ms';args.type='TIME';
   from='  '+prefix+'Count : DINT; // Count'+eol;to=from+'  '+name+' : TIME := '+value+';'+eol;
  }else if(action==='set-initializer'){
   name=prefix+'Ready';value='TRUE';args.expectedOldInitializer='FALSE';
   from=name+' : BOOL := FALSE';to=name+' : BOOL := TRUE';
  }else{
   name=prefix+'Count';value='-2147483648';from=name+' : DINT;';to=name+' : DINT := '+value+';';
  }
  assert.equal(before.data.objectType,'function_block');
  const result=await f.set(before,id,name,value,args);
  assert.equal(result.status,'succeeded',result.message);assert.equal(result.data.saveCalls,1);
  assert.equal(result.data.closed,false);assert.equal(result.data.compileCalls,0);
  assert.equal((await f.set(before,id,name,value,args)).operationId,result.operationId);
  const read=await f.read();assert.equal(read.data.declaration,fbDeclaration.replace(from,to));
  assert.equal(read.data.implementation,before.data.implementation);
  assert.equal(read.data.diskHash,digest(await fs.readFile(f.file)));
  const again=await f.set(read,randomUUID(),name,value,action==='set-initializer'?{...args,expectedOldInitializer:value}:args);
  assert.equal(again.status,action==='set-initializer'?'succeeded':'conflict');
  assert.equal(f.n.writes,1);assert.equal(f.n.saves,1);assert.equal(f.n.launches,1);
 });
}
test('resident FB interface rejects ambiguous blocks, names, old values and stale versions before writing',async t=>{
 const f=await initializerFixture(t),obj=f.n.state.nodes[OBJ];
 const unterminated=fbDeclaration.replace('\r\nEND_VAR\r\nVAR_OUTPUT','\r\nVAR_OUTPUT');
 assert.ok(unterminated.includes('(* 中文 😀 END_VAR; *)'));
 assert.equal(unterminated.includes('\r\nEND_VAR\r\nVAR_OUTPUT'),false);
 const add={action:'add',section:'VAR_INPUT',type:'BOOL'},set={action:'set-initializer',section:'VAR_INPUT',expectedOldInitializer:'FALSE'};
 for(const [raw,edit,name] of [
  [fbDeclaration+'\nVAR_INPUT RETAIN\nEND_VAR',add,'Fresh'],
  [fbDeclaration.replace('VAR_OUTPUT','VAR_INPUT'),add,'Fresh'],
  [fbDeclaration.replace('VAR_INPUT','VAR_INPUT CONSTANT'),set,'InReady'],
  [unterminated,add,'Fresh'],
  [fbDeclaration,add,'outCount'],
  [fbDeclaration.replace('OutReady','inready'),set,'InReady'],
  [fbDeclaration,{...set,expectedOldInitializer:'TRUE'},'InReady'],
  [fbDeclaration.replace('FUNCTION_BLOCK','PROGRAM'),add,'Fresh'],
  ...['expectedSnapshot','expectedHash','expectedResidentVersion','expectedDiskHash'].map(k=>[fbDeclaration,{...add,[k]:'f'.repeat(64)},'Fresh'])
 ]){
  obj.declaration=raw;
  const read=await f.read(),count=f.n.requests.length;
  assert.equal((await f.set(read,randomUUID(),name,'TRUE',edit)).status,'conflict');
  assert.equal(f.n.requests.length,count);
 }
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
test('resident FB interface keeps an uncertain automatic save frozen',async t=>{
 const f=await initializerFixture(t);f.n.state.nodes[OBJ].declaration=fbDeclaration;
 const read=await f.read(),id=randomUUID(),args={action:'add-initializer',section:'VAR_OUTPUT'};
 f.n.fault='save-read-mismatch';
 const result=await f.set(read,id,'OutCount','7',args);
 assert.equal(result.status,'unknown');
 assert.equal((await f.set(read,id,'OutCount','7',args)).operationId,result.operationId);
 assert.notEqual((await f.set(read,randomUUID(),'OutCount','7',args)).status,'succeeded');
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,1);
});
for(const gvl of [false,true])test('resident scalar add keeps original text and saves each new variable '+(gvl?'GVL':'POU'),async t=>{
 const f=await initializerFixture(t,gvl);
 let read=await f.read(),expected=read.data.declaration;
 const impl=read.data.implementation;
 for(const [base,type,,value] of scalarCases){
  const name='Added'+base,id=randomUUID(),args={action:'add',type};
  const result=await f.set(read,id,name,value,args);
  assert.equal(result.status,'succeeded',JSON.stringify(result));
  expected=expected.replace('END_VAR','  '+name+' : '+type+' := '+value+';\r\nEND_VAR');
  assert.equal(result.data.declaration,expected);
  assert.equal(result.data.saveCalls,1);assert.equal(result.data.closed,false);
  assert.equal((await f.set(read,id,name,value,args)).operationId,result.operationId);
  read=await f.read();assert.equal(read.data.declaration,expected);assert.equal(read.data.implementation,impl);
  const count=f.n.requests.length;
  assert.equal((await f.set(read,randomUUID(),name.toLowerCase(),value,args)).status,'conflict');
  assert.equal(f.n.requests.length,count);
 }
 assert.equal(f.n.builds,0);
 const build=await f.call('project_build',{...f.target,requestId:'explicit-build',expectedResidentVersion:read.data.residentVersion});
 assert.equal(build.data.buildPassed,true);assert.equal(build.data.saveCalls,0);
 assert.equal(f.n.saves,3);assert.equal(f.n.writes,3);assert.equal(f.n.launches,1);
});
test('resident scalar add rejects ambiguous blocks, stale versions and illegal names before dispatch',async t=>{
 const f=await initializerFixture(t),node=f.n.state.nodes[OBJ],original=node.declaration,extra={action:'add',type:'DINT'};
 for(const [declaration,name,value] of [
  [original+'\r\nVAR RETAIN\r\nEND_VAR','Fresh','3'],[original+'\r\nVAR\r\nEND_VAR','Fresh','3'],
  [original.replace('VAR\r\n','VAR CONSTANT\r\n'),'Fresh','3'],[original.replace('END_VAR',''),'Fresh','3'],
  [original,'IF','3'],[original,'Fresh','2147483648'],
  ['FUNCTION Logic : DINT\nVAR\nEND_VAR','logic','3'],
  ['PROGRAM Logic\nVAR_INPUT\nFresh:BOOL;\nEND_VAR\nVAR\nEND_VAR','fresh','3']
 ]){
  node.declaration=declaration;const r=await f.read(),count=f.n.requests.length;
  assert.equal((await f.set(r,randomUUID(),name,value,extra)).status,'conflict');
  assert.equal(f.n.requests.length,count);
 }
 node.declaration=original;const r=await f.read(),count=f.n.requests.length;
 for(const key of ['expectedResidentVersion','expectedHash','expectedSnapshot','expectedDiskHash'])
  assert.equal((await f.set(r,randomUUID(),'Fresh','3',{...extra,[key]:'c'.repeat(64)})).status,'conflict');
 assert.equal(f.n.requests.length,count);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
for(const fault of ['struct-extra','save-read-mismatch','save-receipt-missing'])test('resident scalar add freezes unconfirmed '+fault,async t=>{
 const f=await initializerFixture(t),r=await f.read(),id=randomUUID(),args={action:'add',type:'DINT'};
 f.n.fault=fault;
 const result=await f.set(r,id,'Fresh','7',args);assert.equal(result.status,'unknown',JSON.stringify(result));
 assert.equal((await f.set(r,id,'Fresh','7',args)).operationId,result.operationId);
 assert.notEqual((await f.set(r,randomUUID(),'Other','7',args)).status,'succeeded');
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,fault==='struct-extra'?0:1);
});
for(const gvl of [false,true])test('resident add-initializer inserts once at the original semicolon '+(gvl?'GVL':'POU'),async t=>{
 const f=await initializerFixture(t,gvl),node=f.n.state.nodes[OBJ];
 for(const [name,type,old] of scalarCases)node.declaration=node.declaration.replace(name+' : '+type+' := '+old,name+' : '+type+' (* 中文 😀 ; *)\r\n ');
 const extra={action:'add-initializer'};
 for(const [name,type,,value] of scalarCases){
  const before=await f.read(),id=randomUUID(),r=await f.set(before,id,name,value,extra);
  assert.equal(r.status,'succeeded',JSON.stringify(r));assert.equal(r.data.saveCalls,1);assert.equal(r.data.compileCalls,0);
  const text=type+' (* 中文 😀 ; *)\r\n ';
  assert.equal(r.data.declaration,before.data.declaration.replace(text+';',text+' := '+value+';'));
  assert.equal(r.data.implementation,before.data.implementation);assert.equal(r.data.diskHash,digest(await fs.readFile(f.file)));
  assert.equal((await f.set(before,id,name,value,extra)).operationId,r.operationId);
  const current=await f.read(),count=f.n.requests.length;
  assert.equal((await f.set(current,randomUUID(),name,value,extra)).status,'conflict');
  assert.equal(f.n.requests.length,count);
 }
 assert.equal(f.n.writes,3);assert.equal(f.n.saves,3);assert.equal(f.n.builds,0);assert.equal(f.n.launches,1);
});
test('resident add-initializer rejects incomplete declarations and stale versions before dispatch',async t=>{
 const f=await initializerFixture(t),node=f.n.state.nodes[OBJ],add={action:'add-initializer'};
 for(const body of ['VAR x : DINT; X : BOOL; END_VAR','VAR x, y : DINT; END_VAR','VAR RETAIN x : DINT; END_VAR','VAR x : DINT; END_VAR VAR END_VAR','VAR x : DINT END_VAR','VAR x : MyDint; END_VAR','VAR x : ARRAY[0..1] OF DINT; END_VAR','VAR_INPUT x : DINT; END_VAR']){
  node.declaration='PROGRAM Logic\n'+body;const r=await f.read(),count=f.n.requests.length;
  assert.equal((await f.set(r,randomUUID(),'x','8',add)).status,'conflict');assert.equal(f.n.requests.length,count);
 }
 node.declaration='PROGRAM Logic\nVAR x : DINT; END_VAR';const r=await f.read(),count=f.n.requests.length;
 for(const key of ['expectedResidentVersion','expectedSnapshot','expectedHash','expectedDiskHash'])assert.equal((await f.set(r,randomUUID(),'x','8',{...add,[key]:'c'.repeat(64)})).status,'conflict');
 assert.equal(f.n.requests.length,count);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
for(const fault of ['struct-extra','save-read-mismatch','save-receipt-missing'])test('resident add-initializer preserves uncertain write or save '+fault,async t=>{
 const f=await initializerFixture(t,true),node=f.n.state.nodes[OBJ];node.declaration=node.declaration.replace('Delay : TIME := T#3s','Delay : TIME');
 const r=await f.read(),id=randomUUID(),extra={action:'add-initializer'};f.n.fault=fault;
 const result=await f.set(r,id,'Delay','T#8s',extra);assert.equal(result.status,'unknown',JSON.stringify(result));
 assert.equal((await f.set(r,id,'Delay','T#8s',extra)).operationId,result.operationId);assert.notEqual((await f.set(r,'next','Delay','T#8s',extra)).status,'succeeded');
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,fault==='struct-extra'?0:1);
});
async function initializerFixture(t,gvl=false){
 const f=await fixture(t),node=f.n.state.nodes[OBJ];
 const decl=scalarCases.map(([name,type,old])=>'  '+name+' : '+type+' := '+old+';').join('\r\n');
 node.declaration=(gvl?'VAR_GLOBAL':'PROGRAM Logic\r\nVAR')+'\r\n  (* 中文 😀 Count := 7; *)\r\n'+decl+'\r\nEND_VAR';
 if(gvl)Object.assign(node,{nativeTypeId:'ffbfa93a-b94d-45fc-a329-229860183b1d',implementation:null,embeddedObjectTypes:[]});
 f.set=(read,id,name,initializer,extra={})=>f.call('variable_edit',{...f.target,requestId:id,objectId:OBJ,action:'set-initializer',name,initializer,
  expectedHash:read.data.contentHash,expectedResidentVersion:read.data.residentVersion,expectedSnapshot:read.data.snapshot,expectedDiskHash:read.data.diskHash,...extra});
 return f;
}
for(const gvl of [false,true])test('resident set-type saves a single two-token edit '+(gvl?'GVL':'POU'),async t=>{
 const f=await initializerFixture(t,gvl),node=f.n.state.nodes[OBJ];
 const middle=' (* 类型 😀 *)\r\n :=\r ';
 node.declaration=node.declaration.replace('Count : DINT := 7','Count : dint'+middle+'7');
 let r=await f.read();
 for(const [oldType,oldValue,type,value] of [['DINT','7','TIME','T#4s'],['TIME','T#4s','BOOL','FALSE'],['BOOL','FALSE','DINT','-1']]){
  const args={action:'set-type',expectedOldType:oldType,expectedOldInitializer:oldValue,type};
  const id=randomUUID(),before=r,from=(oldValue==='7'?'dint':oldType)+middle+oldValue;
  const expected=before.data.declaration.replace(from,type+middle+value);
  assert.notEqual(expected,before.data.declaration);
  const edit=await f.set(before,id,'Count',value,args);
  assert.equal(edit.status,'succeeded',JSON.stringify(edit));assert.equal(edit.data.saveCalls,1);
  assert.equal((await f.set(before,id,'Count',value,args)).operationId,edit.operationId);
  r=await f.read();assert.equal(r.data.declaration,expected);assert.equal(r.data.implementation,before.data.implementation);
  assert.equal(r.data.diskHash,digest(await fs.readFile(f.file)));
 }
 const noOp=await f.set(r,randomUUID(),'Count','-1',{action:'set-type',expectedOldType:'DINT',expectedOldInitializer:'-1',type:'DINT'});
 assert.equal(noOp.data.noOp,true);assert.equal(f.n.writes,3);assert.equal(f.n.saves,3);assert.equal(f.n.builds,0);
});

test('resident set-type rejects stale old values and file versions before native dispatch',async t=>{
 const f=await initializerFixture(t),r=await f.read(),count=f.n.requests.length;
 const args={action:'set-type',expectedOldType:'DINT',expectedOldInitializer:'7',type:'TIME'};
 for(const changes of [{expectedOldType:'BOOL'},{expectedOldInitializer:'8'},
   {expectedResidentVersion:'a'.repeat(64)},{expectedHash:'a'.repeat(64)},{expectedSnapshot:'a'.repeat(64)},{expectedDiskHash:'a'.repeat(64)}]){
  assert.equal((await f.set(r,randomUUID(),'Count','T#1s',{...args,...changes})).status,'conflict');
 }
 assert.equal((await f.set(r,randomUUID(),'Count','T#60001ms',args)).status,'conflict');
 await fs.appendFile(f.file,'external');
 assert.equal((await f.set(r,randomUUID(),'Count','T#8s',args)).status,'conflict');
 assert.equal(f.n.requests.length,count);assert.equal(f.n.saves,0);
});

for(const fault of ['after-embedded','save-read-mismatch'])test('resident set-type preserves an uncertain edit '+fault,async t=>{
 const f=await initializerFixture(t,true),r=await f.read(),id=randomUUID();
 const args={action:'set-type',type:'TIME',expectedOldType:'DINT',expectedOldInitializer:'7'};
 f.n.fault=fault;
 const result=await f.set(r,id,'Count','T#1s',args);assert.equal(result.status,'unknown',JSON.stringify(result));
 assert.equal((await f.set(r,id,'Count','T#1s',args)).operationId,result.operationId);
 assert.notEqual((await f.set(r,randomUUID(),'Count','T#1s',args)).status,'succeeded');
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,fault==='after-embedded'?0:1);
});

for(const gvl of [false,true])test('resident initializer exact raw scalar edits, no-op, duplicate, explicit build '+(gvl?'GVL':'POU'),async t=>{
 const f=await initializerFixture(t,gvl);let read=await f.read();const originalImpl=read.data.implementation;
 assert.equal(read.data.objectType,gvl?'gvl':'st_pou');
 for(const [name,type,old,value] of scalarCases){
  const expected=read.data.declaration.replace(name+' : '+type+' := '+old,name+' : '+type+' := '+value);
  const r=await f.set(read,name,name,value);assert.equal(r.status,'succeeded',JSON.stringify(r));assert.equal(r.data.declaration,expected);
  assert.equal(r.data.implementation,originalImpl);assert.equal(r.data.saveCalls,1);assert.equal(r.data.compileCalls,0);
  assert.equal(r.data.diskHash,digest(await fs.readFile(f.file)));assert.equal((await f.set(read,name,name,value)).operationId,r.operationId);
  read=r; // Latest committed evidence may be another save rather than an object_read.
 }
 const noOp=await f.set(read,'same','Count','-2147483648');assert.equal(noOp.status,'succeeded',JSON.stringify(noOp));assert.equal(noOp.data.saveCalls,0);
 const built=await f.call('project_build',{...f.target,requestId:'explicit',expectedResidentVersion:noOp.data.residentVersion});
 assert.equal(built.status,'succeeded',JSON.stringify(built));assert.equal(built.data.compileCalls,1);
 assert.equal((await f.set({...built,data:{...read.data,...built.data}},'after-build','Delay','T#60000ms')).data.noOp,true);
 assert.equal(f.n.writes,3);assert.equal(f.n.saves,3);assert.equal(f.n.builds,1);assert.equal(f.n.launches,1);assert.equal(f.n.running,true);
});
test('resident initializer refuses ambiguous, unsupported, stale or absent source before modification',async t=>{
 const f=await initializerFixture(t),node=f.n.state.nodes[OBJ];
 for(const body of ['VAR x : DINT := 1; END_VAR VAR Other : BOOL; END_VAR','VAR x : DINT := 1; END_VAR VAR_INPUT X : BOOL; END_VAR','VAR RETAIN x : DINT := 1; END_VAR','VAR x,y : DINT := 1; END_VAR','VAR x AT %MD0 : DINT := 1; END_VAR','VAR x : DINT; END_VAR','VAR x : DINT := 1 END_VAR','VAR x : DINT := OTHER; END_VAR','VAR x : ARRAY[0..1] OF DINT := [1,2]; END_VAR']){
  node.declaration='PROGRAM Logic\n'+body;const r=await f.set(await f.read(),randomUUID(),'x','2');assert.equal(r.status,'conflict',JSON.stringify(r));
 }
 node.declaration='PROGRAM Logic\nVAR x : DINT := 1; END_VAR';const read=await f.read();
 for(const key of ['expectedResidentVersion','expectedSnapshot','expectedHash','expectedDiskHash'])assert.equal((await f.set(read,randomUUID(),'x','2',{[key]:'c'.repeat(64)})).status,'conflict');
 node.implementation='(* manual edit *)';assert.equal((await f.set(read,'changed-memory','x','2')).status,'conflict');
 const fresh=await f.read();await fs.appendFile(f.file,'external');assert.equal((await f.set(fresh,'changed-disk','x','2')).status,'conflict');
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
test('resident initializer rejects modified prior snapshot before issuing native request',async t=>{
 const f=await initializerFixture(t),r=await f.read(),op=await f.service.store.operation(r.operationId);
 const file=path.join(op.bridge.directory,'before.json'),image=await readJson(file);
 image.state.nodes[OBJ].declaration+=' (* unrelated change *)';await fs.writeFile(file,JSON.stringify(image));
 const count=f.n.requests.length,result=await f.set(r,'stale-source','Active','TRUE');
 assert.equal(result.error.code,'INITIALIZER_SOURCE_CHANGED');assert.equal(f.n.requests.length,count);
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
for(const fault of ['struct-extra','save-throw','save-read-mismatch','save-receipt-missing'])test('resident initializer stops after unconfirmed change '+fault,async t=>{
 const f=await initializerFixture(t,true),read=await f.read();f.n.fault=fault;
 const r=await f.set(read,'fault','Delay','T#8s');assert.equal(r.status,'unknown',JSON.stringify(r));
 assert.equal((await f.set(read,'fault','Delay','T#8s')).operationId,r.operationId);
 assert.notEqual((await f.set(read,'again','Delay','T#8s')).status,'succeeded');assert.equal(f.n.writes,1);assert.equal(f.n.saves,fault==='struct-extra'?0:1);
});

async function memberFixture(t){
 const f=await initializerFixture(t,true),node=f.n.state.nodes[OBJ],typeId=randomUUID();
 const raw='VAR_GLOBAL\r\n (* 中文 😀 相同值 *)\r Other : ST_Config := (Count := 7);\n Config2 : ST_Config := (Count := (* 7 *) 7, Ready := TRUE, Delay := T#5s);\r\nEND_VAR';
 const dut='TYPE ST_Config : STRUCT\r\n Count : DINT; Ready : BOOL; Delay : TIME;\r\nEND_STRUCT END_TYPE';
 node.declaration=raw;
 f.n.state.nodes[typeId]={...node,objectId:typeId,path:['Application','ST_Config'],nativeTypeId:STRUCT_NATIVE,declaration:dut};
 const readType=()=>f.call('object_read',{...f.target,objectId:typeId});
 const edit=(read,typeRead,id,memberName,old,value,extra={})=>f.set(read,id,'Config2',value,{action:'set-member-initializer',memberName,
  expectedOldInitializer:old,typeObjectId:typeId,expectedTypeHash:typeRead.data.contentHash,...extra});
 const add=(read,typeRead,id,name,memberName,value)=>f.set(read,id,name,value,{action:'add-member-initializer',memberName,
  typeObjectId:typeId,expectedTypeHash:typeRead.data.contentHash});
 return {...f,typeId,readType,edit,add};
}
test('resident member addition inserts once at the selected aggregate close using the current DUT spelling',async t=>{
 const f=await memberFixture(t),node=f.n.state.nodes[OBJ];
 node.declaration=node.declaration.replace('Count := (* 7 *) 7, ','').replace('Count := 7);','Count := 7 // 中文 😀 Ready := TRUE )\r\n );');
 for(const [parent,member,value,boundary] of [['Other','Ready','FALSE','\r\n );'],['Other','Delay','T#9s','Ready := FALSE);'],['Config2','Count','-7','Delay := T#5s);']]){
  const read=await f.read(),type=await f.readType(),id=randomUUID();
  const expected=read.data.declaration.replace(boundary,boundary.replace(');',', '+member+' := '+value+');'));
  assert.notEqual(expected,read.data.declaration);
  const result=await f.add(read,type,id,parent,member.toLowerCase(),value);
  assert.equal(result.status,'succeeded',JSON.stringify(result.error));assert.equal(result.data.saveCalls,1);
  assert.equal((await f.read()).data.declaration,expected);
  assert.equal((await f.readType()).data.declaration,type.data.declaration);
  assert.equal((await f.add(read,type,id,parent,member.toLowerCase(),value)).operationId,result.operationId);
  const fresh=await f.read(),current=await f.readType(),count=f.n.requests.length;
  assert.equal((await f.add(fresh,current,randomUUID(),parent,member,value)).status,'conflict');
  assert.equal(f.n.requests.length,count);
 }
 assert.equal(f.n.writes,3);assert.equal(f.n.saves,3);
});
test('resident member addition requires the current DUT before dispatch and conserves it before save',async t=>{
 const f=await memberFixture(t),oldType=await f.readType();
 f.n.state.nodes[f.typeId].declaration+=' // changed';
 const read=await f.read(),count=f.n.requests.length;
 assert.equal((await f.add(read,oldType,randomUUID(),'Other','Ready','TRUE')).status,'conflict');
 assert.equal(f.n.requests.length,count);
 const type=await f.readType(),id=randomUUID();f.n.fault='after-dut';
 const result=await f.add(read,type,id,'Other','Ready','TRUE');
 assert.equal(result.status,'unknown');assert.equal((await f.add(read,type,id,'Other','Ready','TRUE')).operationId,result.operationId);
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,0);
});
test('resident member edit reads the GVL and native DUT, saves only the chosen literal',async t=>{
 const f=await memberFixture(t);
 for(const [member,old,value] of [['Count','7','-15'],['Ready','TRUE','FALSE'],['Delay','T#5s','T#9s']]){
  const r=await f.read(),type=await f.readType(),id=randomUUID();
  assert.equal(type.data.objectType,'structure');
  const needle=member==='Count'?'Count := (* 7 *) ':member+' := ';
  const expected=r.data.declaration.replace(needle+old,needle+value);
  const result=await f.edit(r,type,id,member,old,value);
  assert.equal(result.status,'succeeded',JSON.stringify(result.error));assert.equal(result.data.saveCalls,1);
  assert.equal((await f.read()).data.declaration,expected);
  assert.equal((await f.readType()).data.declaration,type.data.declaration);
  assert.equal((await f.edit(r,type,id,member,old,value)).operationId,result.operationId);
 }
 const r=await f.read(),dt=await f.readType();
 const noop=await f.edit(r,dt,randomUUID(),'Count','-15','-15');
 assert.equal(noop.data.noOp,true);assert.equal(noop.data.saveCalls,0);assert.equal(f.n.saves,3);assert.equal(f.n.writes,3);
});
test('resident member edit rejects stale, missing and ambiguous native type evidence before dispatch',async t=>{
 const f=await memberFixture(t),r=await f.read(),d=await f.readType();
 for(const overrides of [{typeObjectId:OBJ},{expectedTypeHash:'0'.repeat(64)},{expectedOldInitializer:'8'},{memberName:'Missing'},{expectedResidentVersion:'0'.repeat(64)}]){
  const n=f.n.requests.length;assert.equal((await f.edit(r,d,randomUUID(),'Count','7','8',overrides)).status,'conflict');assert.equal(f.n.requests.length,n);
 }
 const dut=f.n.state.nodes[f.typeId];dut.declaration+=' // type only';
 let fresh=await f.read();
 assert.equal((await f.edit(fresh,d,randomUUID(),'Count','7','8')).status,'conflict');
 const updatedType=await f.readType(),other=randomUUID();
 f.n.state.nodes[other]={...dut,objectId:other,path:['Application','Nested','st_config']};
 fresh=await f.read();assert.equal((await f.edit(fresh,updatedType,randomUUID(),'Count','7','8')).status,'conflict');
 delete f.n.state.nodes[other];dut.applicationId=null;
 fresh=await f.read();assert.equal((await f.edit(fresh,updatedType,randomUUID(),'Count','7','8')).status,'conflict');
 assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
test('resident member edit preserves unknown if the DUT changes after the setter and before saving',async t=>{
 const f=await memberFixture(t),r=await f.read(),d=await f.readType(),id=randomUUID();f.n.fault='after-dut';
 const res=await f.edit(r,d,id,'Count','7','8');assert.equal(res.status,'unknown');
 assert.equal((await f.edit(r,d,id,'Count','7','8')).operationId,res.operationId);
 assert.equal(f.n.writes,1);assert.equal(f.n.saves,0);
});

test('resident POU creation saves each root kind and binds the native GUID on readback',async t=>{
 const f=await fixture(t);
 for(const [pouType,keyword,returnType] of [['program','PROGRAM'],['function_block','FUNCTION_BLOCK'],['function','FUNCTION','TIME']]){
  const name='New_'+pouType,r=await f.call('object_list',f.target);
  const args={...f.target,parentId:APP,requestId:'create-'+pouType,expectedSnapshot:r.data.snapshot,name,pouType,...(returnType?{returnType}:{}),
   declaration:'(* 中文 😀 *)\r\n'+keyword+' '+name+(returnType?' : '+returnType:'')+'\r\nVAR\r\nEND_VAR',implementation:'// 实现 😀'};
  const made=await f.call('pou_create',args);
  assert.equal(made.status,'succeeded',JSON.stringify(made));assert.equal(made.data.saved,true);assert.equal(made.data.saveCalls,1);assert.equal(made.data.created,true);
  assert.equal(made.data.parentId,APP);assert.equal(made.data.name,name);assert.equal(made.data.pouType,pouType);assert.equal(made.data.returnType,returnType);
  assert.equal((await f.call('pou_create',args)).operationId,made.operationId);
  const read=await f.call('object_read',{...f.target,objectId:made.data.objectId});
  assert.equal(read.data.declaration,args.declaration);assert.equal(read.data.implementation,args.implementation);assert.equal(read.data.residentVersion,made.data.residentVersion);
  const list=await f.call('object_list',f.target);assert.ok(list.data.objects.some(o=>o.objectId===made.data.objectId));
 }
 assert.equal(f.n.saves,3);assert.equal(f.n.builds,0);assert.equal(f.n.launches,1);
});

test('resident POU creation refuses stale versions and invalid declarations before IPC',async t=>{
 const f=await fixture(t),r=await f.read();
 const a={...f.target,parentId:APP,name:'One',pouType:'function',returnType:'TIME',declaration:'FUNCTION One : TIME',implementation:'',expectedSnapshot:r.data.snapshot};
 const count=f.n.requests.length;
 for(const [i,over] of [{expectedSnapshot:'f'.repeat(64)},{parentId:OBJ},{returnType:'DINT'}].entries()){
  const bad=await f.call('pou_create',{...a,...over,requestId:'bad-create-'+i});
  assert.ok(['failed','conflict'].includes(bad.status),JSON.stringify(bad));
 }
 assert.equal(f.n.requests.length,count);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});
test('resident POU creation refuses save authorization when an original node changes',async t=>{
 const f=await fixture(t),r=await f.read();f.n.fault='create-extra';
 const args={...f.target,requestId:'bad-factory',parentId:APP,expectedSnapshot:r.data.snapshot,name:'One',pouType:'program',declaration:'PROGRAM One',implementation:''};
 const bad=await f.call('pou_create',args);
 assert.equal(bad.status,'unknown',JSON.stringify(bad));assert.equal(f.n.writes,1);assert.equal(f.n.saves,0);
 assert.equal((await f.call('pou_create',args)).operationId,bad.operationId);
 assert.equal(f.n.requests.filter(x=>x.command==='create_pou').length,1);
});

test('resident POU creation keeps a missing save receipt unknown without a second factory or save',async t=>{
 const f=await fixture(t),r=await f.read();f.n.fault='save-receipt-missing';
 const a={...f.target,requestId:'missing-receipt',parentId:APP,expectedSnapshot:r.data.snapshot,name:'One',pouType:'program',declaration:'PROGRAM One',implementation:''};
 assert.equal((await f.call('pou_create',a)).status,'unknown');
 assert.equal((await f.call('pou_create',a)).status,'unknown');assert.equal(f.n.saves,1);assert.equal(f.n.writes,1);
});

const declarationCreates=[
 ['gvl','GVL_New','VAR_GLOBAL\n    Count : DINT;\nEND_VAR'],
 ['structure','ST_New','TYPE ST_New : STRUCT\n    Sample : REAL;\nEND_STRUCT END_TYPE'],
 ['enum','E_New','TYPE E_New : (Idle := -1, Ready := 2); END_TYPE'],
 ['array','T_New','TYPE T_New : ARRAY [2..5] OF DINT; END_TYPE']
];
for(const [objectType,name,declaration] of declarationCreates)test('resident declaration creation saves and reads '+objectType,async t=>{
 const f=await fixture(t),current=await f.read();
 const args={...f.target,requestId:'new-'+objectType,parentId:APP,name,objectType,declaration,expectedSnapshot:current.data.snapshot};
 const made=await f.call('declaration_create',args);
 assert.equal(made.status,'succeeded',JSON.stringify(made));assert.equal(made.data.objectType,objectType);
 assert.equal(made.data.declaration,declaration);assert.equal(made.data.hasImplementation,false);
 assert.equal(made.data.implementation,'');assert.equal(made.data.saveCalls,1);assert.equal(made.data.reopened,false);
 assert.equal((await f.call('declaration_create',args)).operationId,made.operationId);assert.equal(f.n.saves,1);
 const read=await f.call('object_read',{...f.target,requestId:'read-new',objectId:made.data.objectId});
 assert.equal(read.data.declaration,declaration);assert.equal(read.data.contentHash,made.data.contentHash);
});

test('resident declaration creation rejects invalid input and stale version before factory',async t=>{
 const f=await fixture(t),current=await f.read(),count=f.n.requests.length;
 const a={...f.target,name:'T_New',parentId:APP,expectedSnapshot:current.data.snapshot,objectType:'array',declaration:declarationCreates[3][2]};
 for(const [i,changes] of [{parentId:OBJ},{expectedSnapshot:'f'.repeat(64)},{declaration:a.declaration.replace('DINT','REAL')},
  {objectType:'enum',declaration:"{attribute 'strict'} TYPE T_New : (A := 0); END_TYPE"}].entries()){
  const r=await f.call('declaration_create',{...a,...changes,requestId:'invalid-declaration-'+i});
  assert.ok(['failed','conflict'].includes(r.status),JSON.stringify(r));
 }
 assert.equal(f.n.requests.length,count);assert.equal(f.n.saves,0);
});
for(const [fault,saves] of [['factory-bounds',0],['create-extra',0],['save-receipt-missing',1]])test('resident declaration creation preserves uncertainty '+fault,async t=>{
 const f=await fixture(t),current=await f.read();f.n.fault=fault;
 const a={...f.target,name:'T_New',requestId:'uncertain-array',objectType:'array',parentId:APP,expectedSnapshot:current.data.snapshot,declaration:declarationCreates[3][2]};
 const r=await f.call('declaration_create',a);assert.equal(r.status,'unknown',JSON.stringify(r));
 assert.equal((await f.call('declaration_create',a)).operationId,r.operationId);assert.equal(f.n.writes,1);assert.equal(f.n.saves,saves);
});

test('resident declaration read of REAL structure leaves field and aggregate writes restricted',async t=>{
 const f=await memberFixture(t),node=f.n.state.nodes[f.typeId];
 node.declaration=node.declaration.replace('Count : DINT;','Sample : REAL; Count : DINT;');
 const r=await f.read(),d=await f.readType();assert.equal(d.status,'succeeded');assert.equal(d.data.objectType,'structure');
 assert.throws(()=>planStructField(d.data.declaration,'ST_Config',{action:'add-struct-field',name:'NewField',type:'BOOL'}));
 const count=f.n.requests.length;
 assert.equal((await f.edit(r,d,randomUUID(),'Count','7','8')).status,'conflict');
 assert.equal(f.n.requests.length,count);assert.equal(f.n.writes,0);assert.equal(f.n.saves,0);
});

async function methodFixture(t,returnType='DINT'){
 const f=await fixture(t);
 f.n.state.nodes[OBJ].declaration='FUNCTION_BLOCK Logic\r\nVAR\r\nEND_VAR';
 const r=await f.read();
 const args={...f.target,requestId:'new-method',name:'Run',returnType,access:'PUBLIC',parentId:OBJ,
  expectedParentHash:r.data.contentHash,expectedSnapshot:r.data.snapshot,expectedDiskHash:r.data.diskHash,
  declaration:'(* 中文 😀 *)\r\nMETHOD PUBLIC Run'+(returnType==='void'?'':' : DINT'),implementation:returnType==='void'?'// Ready':'Run := 1;'};
 return {f,args};
}
for(const ret of ['void','DINT'])test('resident Method create and edit on one saved parent '+ret,async t=>{
 const {f,args}=await methodFixture(t,ret),made=await f.call('method_create',args);
 assert.equal(made.status,'succeeded',JSON.stringify(made));assert.equal(made.data.saveCalls,1);
 assert.equal((await f.call('method_create',args)).operationId,made.operationId);
 const id=made.data.objectId,r=await f.call('object_read',{...f.target,objectId:id});
 assert.equal(r.data.parentId,OBJ);assert.equal(r.data.methodReturnType,ret);
 const input={...f.target,requestId:'edit-method',objectId:id,objectType:'method',parentId:OBJ,expectedHash:r.data.contentHash,
  expectedResidentVersion:r.data.residentVersion,declaration:r.data.declaration+'\r\nVAR\r\n    Temp : BOOL;\r\nEND_VAR',implementation:r.data.implementation};
 const edited=await f.call('code_apply_change',input);
 assert.equal(edited.status,'succeeded',JSON.stringify(edited));assert.equal(edited.data.declaration,input.declaration);
 assert.equal((await f.call('code_apply_change',input)).operationId,edited.operationId);
 const noop=await f.call('code_apply_change',{...input,requestId:'noop-method',expectedHash:edited.data.contentHash,expectedResidentVersion:edited.data.residentVersion});
 assert.equal(noop.data.noOp,true);assert.equal(noop.data.saveCalls,0);assert.equal(f.n.saves,2);
 const list=await f.call('object_list',f.target);
 assert.deepEqual(list.data.objects.find(o=>o.objectId===id).parentPath,['Application','Logic']);
 assert.equal((await f.read()).data.contentHash,args.expectedParentHash);
});
for(const fault of ['factory-language','factory-return-type','factory-parent','create-extra','save-receipt-missing','method-parent-changed'])test('resident Method save evidence rejects '+fault,async t=>{
 const {f,args}=await methodFixture(t);
 let name='method_create',input=args;
 if(fault==='method-parent-changed'){
  const r=await f.call(name,input);
  assert.equal(r.status,'succeeded',JSON.stringify(r));name='code_apply_change';
  input={...f.target,requestId:'bad-parent',objectType:'method',objectId:r.data.objectId,parentId:OBJ,
   expectedHash:r.data.contentHash,expectedResidentVersion:r.data.residentVersion,declaration:args.declaration,implementation:'Run := 9;'};
 }
 f.n.fault=fault;const r=await f.call(name,input);
 assert.equal(r.status,'unknown',JSON.stringify(r));assert.equal((await f.call(name,input)).operationId,r.operationId);
 assert.equal(f.n.saves,['method-parent-changed','save-receipt-missing'].includes(fault)?1:0);
});

test('resident Method create rejects stale registration and invalid PUBLIC header before native request',async t=>{
 const {f,args}=await methodFixture(t),count=f.n.requests.length;
 for(const [i,patch] of [{expectedSnapshot:'a'.repeat(64)},{expectedDiskHash:'b'.repeat(64)},{declaration:'METHOD Run : DINT'}].entries()){
  const r=await f.call('method_create',{...args,...patch,requestId:'invalid-method-'+i});
  assert.ok(['conflict','failed'].includes(r.status),JSON.stringify(r));
 }
 assert.equal(f.n.requests.length,count);assert.equal(f.n.saves,0);
});


async function propertyFixture(t){
 const {f,args}=await methodFixture(t);
 const {returnType,implementation,...parent}=args;
 return {f,args:{...parent,requestId:'create-property',name:'Count',propertyType:'DINT',declaration:'PROPERTY PUBLIC Count : DINT',
  getDeclaration:'VAR\r\nEND_VAR',getImplementation:'Count := 5; // 中文😀'}};
}

test('resident read-only Property and Get save and register exactly once per change',async t=>{
 const {f,args}=await propertyFixture(t),made=await f.call('property_create',args);
 assert.equal(made.status,'succeeded',JSON.stringify(made));assert.equal(made.data.saveCalls,1);
 assert.equal((await f.call('property_create',args)).operationId,made.operationId);
 const target={...f.target,objectId:made.data.getter.objectId},r=await f.call('object_read',target);
 assert.equal(r.status,'succeeded',JSON.stringify(r));const g=r.data;
 const input={...target,requestId:'edit-get',objectType:'property_get',parentId:g.propertyId,fbId:g.fbId,expectedHash:g.contentHash,
  expectedResidentVersion:g.residentVersion,expectedSnapshot:g.snapshot,expectedDiskHash:g.diskHash,expectedAccessorVersion:g.accessorVersion,
  expectedPropertyHash:g.propertyContentHash,declaration:'VAR\r\n    local : DINT;\r\nEND_VAR',implementation:'Count := 7; // 中文😀'};
 const edit=await f.call('code_apply_change',input);assert.equal(edit.status,'succeeded',JSON.stringify(edit));assert.equal(edit.data.saveCalls,1);
 const now=edit.data;
 const same=await f.call('code_apply_change',{...input,requestId:'same-get',expectedHash:now.contentHash,
  expectedSnapshot:now.snapshot,expectedDiskHash:now.diskHash,expectedResidentVersion:now.residentVersion});
 assert.equal(same.data.noOp,true,JSON.stringify(same));assert.equal(same.data.saveCalls,0);
 const list=await f.call('object_list',f.target);
 for(const id of [g.propertyId,g.objectId])assert.equal(list.data.objects.find(x=>x.objectId===id).fbId,g.fbId);
 assert.equal((await f.read()).data.contentHash,args.expectedParentHash);assert.equal(f.n.saves,2);
});
for(const fault of ['nonempty-set','wrong-property-fb','wrong-intent','property-extra'])test('resident read-only Property rejects factory evidence '+fault,async t=>{
 const {f,args}=await propertyFixture(t);f.n.fault=fault;
 const r=await f.call('property_create',args);assert.equal(r.status,'unknown',JSON.stringify(r));assert.equal(f.n.saves,0);
 assert.equal((await f.call('property_create',args)).operationId,r.operationId);
});
function writableRequest(args){
 return {...args,propertyMode:'read-write',setDeclaration:'VAR\r\nEND_VAR',setImplementation:'x := Count;'};
}
function accessorRequest(f,d,requestId,implementation){
 return {...f.target,requestId,objectId:d.objectId,objectType:d.objectType,parentId:d.propertyId,fbId:d.fbId,expectedHash:d.contentHash,
  expectedResidentVersion:d.residentVersion,expectedPropertyHash:d.propertyContentHash,expectedAccessorVersion:d.accessorVersion,
  expectedSnapshot:d.snapshot,expectedDiskHash:d.diskHash,declaration:d.declaration,implementation};
}
test('resident writable Property binds Get and Set by role even when Set sorts first',async t=>{
 const {f,args}=await propertyFixture(t),input=writableRequest(args),made=await f.call('property_create',input);
 assert.equal(made.status,'succeeded',JSON.stringify(made));assert.equal(made.data.saveCalls,1);
 const {getter,setter,objectId}=made.data;
 assert.ok(setter.objectId<getter.objectId);assert.equal(setter.objectType,'property_set');assert.equal(getter.objectType,'property_get');
 assert.equal((await f.call('property_create',input)).operationId,made.operationId);
 const list=(await f.call('object_list',f.target)).data;
 for(const obj of [getter,setter])assert.equal(list.objects.find(x=>x.objectId===obj.objectId).parentId,objectId);
 for(const [target,text] of [[setter,'x := Count + 1;'],[getter,'Count := x;']]){
  const read=async id=>(await f.call('object_read',{...f.target,objectId:id})).data;
  const d=await read(target.objectId),expected=structuredClone(f.n.state.nodes);
  const q=accessorRequest(f,d,'edit-'+d.objectType,text),r=await f.call('code_apply_change',q);
  assert.equal(r.status,'succeeded',JSON.stringify(r));assert.equal(r.data.saveCalls,1);
  assert.equal((await f.call('code_apply_change',q)).operationId,r.operationId);
  expected[d.objectId].implementation=text;assert.deepEqual(f.n.state.nodes,expected);
  const latest=await read(d.objectId);assert.equal(latest.implementation,text);
  const noop=await f.call('code_apply_change',accessorRequest(f,latest,'noop-'+d.objectType,text));
  assert.equal(noop.data.noOp,true);assert.equal(noop.data.saveCalls,0);
 }
 assert.equal(f.n.saves,3);
});
for(const fault of ['unexpected-removal','other-accessor-changed','method-parent-changed','save-receipt-missing']){
 test('resident writable Property preserves failure: '+fault,async t=>{
  const {f,args}=await propertyFixture(t);
  if(fault==='unexpected-removal')f.n.fault=fault;
  const made=await f.call('property_create',writableRequest(args));
  if(fault==='unexpected-removal'){assert.equal(made.status,'unknown');assert.equal(f.n.saves,0);return;}
  assert.equal(made.status,'succeeded',JSON.stringify(made));
  const d=(await f.call('object_read',{...f.target,objectId:made.data.setter.objectId})).data;
  f.n.fault=fault;
  const changed=await f.call('code_apply_change',accessorRequest(f,d,'set-fault','x := Count + 1;'));
  assert.equal(changed.status,'unknown',JSON.stringify(changed));assert.equal(f.n.saves,fault==='save-receipt-missing'?2:1);
 });
}

test('writable Property Get save needs normal exit even when the pair predates this session',async t=>{
 const prop=randomUUID(),getter=randomUUID(),setter=randomUUID();
 const f=await fixture(t,{readReceipts:true,initialDeclaration:'FUNCTION_BLOCK Logic\nVAR\nEND_VAR',onOpening:({n})=>{
  const fb=n.state.nodes[OBJ];
  const p={...fb,objectId:prop,parentId:OBJ,path:[...fb.path,'Count'],nativeTypeId:'5a3b8626-d3e9-4f37-98b5-66420063d91e',embeddedObjectTypes:[],declaration:'PROPERTY PUBLIC Count : DINT',implementation:null};
  n.state.nodes[prop]=p;
  for(const [id,role] of [[getter,'Get'],[setter,'Set']])n.state.nodes[id]={...fb,objectId:id,parentId:prop,path:[...p.path,role],nativeTypeId:'792f2eb6-721e-4e64-ba20-bc98351056db',declaration:'',implementation:''};
 }});
 const d=(await f.call('object_read',{...f.target,objectId:getter})).data;
 const r=await f.call('code_apply_change',accessorRequest(f,d,'existing-pair','Count := 7;'));
 assert.equal(r.status,'succeeded',JSON.stringify(r));
 f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();await f.service.store.release();
 const store=f.service.store,s=await store.session(),verify=()=>verifyClosedResident(store,s,'next',async()=>({state:'exited'}));
 assert.ok((await verify()).exit);
 await fs.unlink(path.join(f.n.intent.directory,'process-exit.json'));
 await assert.rejects(verify,/read-only Property/);
});

test('saved Property/Get session without exit: disk fresh open and historical evidence, refusal on incomplete proof',async t=>{
 const f=await fixture(t,{readReceipts:true,initialDeclaration:'FUNCTION_BLOCK Logic\nVAR\nEND_VAR'});
 const parent=(await f.read()).data;
 const mk=await f.call('property_create',{...f.target,requestId:'saved-prop',name:'Count',access:'PUBLIC',propertyType:'DINT',parentId:OBJ,
  expectedParentHash:parent.contentHash,expectedSnapshot:parent.snapshot,expectedDiskHash:parent.diskHash,declaration:'PROPERTY PUBLIC Count : DINT',getDeclaration:'VAR\nEND_VAR',getImplementation:'Count := 5;'});
 assert.equal(mk.status,'succeeded',JSON.stringify(mk));
 const target={...f.target,objectId:mk.data.getter.objectId},g=(await f.call('object_read',target)).data;
 const edited=await f.call('code_apply_change',{...target,requestId:'saved-get',objectType:'property_get',parentId:g.propertyId,fbId:g.fbId,expectedHash:g.contentHash,
  expectedResidentVersion:g.residentVersion,expectedSnapshot:g.snapshot,expectedDiskHash:g.diskHash,expectedAccessorVersion:g.accessorVersion,
  expectedPropertyHash:g.propertyContentHash,declaration:g.declaration,implementation:'Count := 7;'});
 assert.equal(edited.status,'succeeded',JSON.stringify(edited));
 const build=await f.call('project_build',{...f.target,requestId:'explicit-build',expectedResidentVersion:edited.data.residentVersion});
 assert.equal(build.status,'succeeded',JSON.stringify(build));
 const list=await f.call('object_list',f.target);assert.equal(list.status,'succeeded');
 const last=await f.call('object_read',target);assert.equal(last.status,'succeeded');
 f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();await f.service.store.release();
 const store=f.service.store,s=await store.session(),dir=f.n.intent.directory,exitFile=path.join(dir,'process-exit.json');
 const probe=async()=>({state:'exited'}),verify=()=>verifyClosedResident(store,s,'next',probe);
 const nativeExit=await fs.readFile(exitFile);await fs.unlink(exitFile);
 const p=await verify();
 assert.equal(p.basis,'exited-saved-file-session');assert.equal(p.exit,null);assert.equal(p.diskHash,digest(await fs.readFile(f.file)));
 assert.deepEqual(p.saveVersionChain.map(step=>step.operationId),[mk.operationId,edited.operationId]);
 assert.equal(p.operationIds.length,f.n.requests.length);
 const image={diskHash:p.diskHash,fileIdentity:p.fileIdentity,priorLaunchId:p.priorLaunchId};
 const historical=basis=>verifyHistoricalClosedResident(store,s,'next',image,probe,readJson,basis);
 assert.ok(sameClosedResidentProof(p,await historical(p.basis)));await assert.rejects(historical(true));await assert.rejects(historical(false));
 assert.equal(sameClosedResidentProof({...p,basis:'exited-read-only-session'},await historical(p.basis)),false);
 assert.equal(sameClosedResidentProof({...p,saveVersionChain:p.saveVersionChain.slice(1)},await historical(p.basis)),false);
 await fs.writeFile(exitFile,nativeExit);try{await assert.rejects(historical(p.basis));assert.ok((await verify()).exit);}finally{await fs.unlink(exitFile);}
 const ipc=id=>store.file('ipc/'+id);
 async function damaged(file,replace,check=verify){
  const original=await fs.readFile(file);
  try{if(replace===undefined)await fs.unlink(file);else await fs.writeFile(file,JSON.stringify(replace(JSON.parse(original))));
   await assert.rejects(check);
  }finally{await fs.writeFile(file,original);}
 }
 for(const [id,name] of [[mk.operationId,'save-authorization'],[edited.operationId,'saved-registration-committed'],[edited.operationId,'save-read-second'],
  [build.operationId,'build-call'],[last.operationId,'ownership-0001']])await damaged(path.join(ipc(id),name+'.json'));
 await damaged(path.join(ipc(build.operationId),'build-input.json'),row=>({...row,diskHash:'0'.repeat(64)}));
 await damaged(path.join(ipc(mk.operationId),'saved-registration-before.json'),row=>({...row,sessionId:randomUUID()}));
 await damaged(path.join(ipc(last.operationId),'before.json'),row=>({...row,state:{...row.state,thread:row.state.thread+1}}));
 await damaged(path.join(dir,'request-2.json'),row=>({...row,command:'change'}));
 await damaged(path.join(ipc(last.operationId),'ownership-0001.json'),row=>({...row,ordinal:2}));
 for(const name of ['first-error.json','save-ready.json']){const file=path.join(ipc(last.operationId),name);await fs.writeFile(file,'{}');try{await assert.rejects(verify);}finally{await fs.unlink(file);}}
 const leaseOp=await store.operation(edited.operationId);
 for(const status of ['unknown','running','conflict']){
  try{await store.saveOp({...leaseOp,status});await assert.rejects(verify);}finally{await store.saveOp(leaseOp);}
 }
 await assert.rejects(verifyClosedResident(store,s,'next',async()=>({state:'unconfirmed',reason:'test'})));
 const active=async pid=>pid===leaseOp.ownerPid?{state:'running',identity:leaseOp.ownerIdentity}:probe();
 await assert.rejects(verifyClosedResident(store,s,'next',active));
 const relocated=f.file+'.fixture-original';
 await fs.rename(f.file,relocated);try{await fs.copyFile(relocated,f.file);await assert.rejects(verify,/version chain/);}
 finally{await fs.unlink(f.file);await fs.rename(relocated,f.file);}
 const {bridge,...originalFields}=leaseOp;
 const outsider={...originalFields,operationId:randomUUID(),requestId:'unaccounted',resident:false};
 await store.saveOp(outsider);try{await assert.rejects(verify,/Uncovered operation/);}finally{await fs.unlink(store.file('operations/'+outsider.operationId+'.json'));}

 for(const suffix of ['.autosave','-AllUsers.opt','.~u']){
  const marker=f.file+suffix;await fs.writeFile(marker,'preserve me');
  try{await assert.rejects(verify,e=>e.code===(suffix==='.~u'?'PROJECT_BUSY':'RESIDENT_RECONNECT_UNSUPPORTED'));assert.ok(sameClosedResidentProof(p,await historical(p.basis)));assert.equal(await fs.readFile(marker,'utf8'),'preserve me');}finally{await fs.unlink(marker);}
 }
 const disk=await fs.readFile(f.file);try{await fs.appendFile(f.file,'external edit');await assert.rejects(verify);}finally{await fs.writeFile(f.file,disk);}
 assert.equal(await readJson(exitFile),undefined);
 // A fresh synthetic native channel exercises the recorded precheck through the
 // same later-history verifier used when an earlier first-open failure exists.
 const beforeCount=f.n.requests.length;
 const newChannel=new ResidentChannel(f.config,path.resolve('.'),{spawn:f.spawnHook,probe:async()=>({state:'running',identity:f.identity}),occupancy:async()=>{}});
 const next=new EngineeringService(f.config,{residentOwned:()=>newChannel.owned(),executeResident:(...args)=>newChannel.execute(...args)},{probe});
 try{
  const status=await next.call('session_status',{});assert.equal(status.data.session.residentObservation.state,p.basis);
  assert.doesNotMatch(status.summary,/已正常结束/);assert.equal(f.n.requests.length,beforeCount);
  f.n.running=true;
  const r=await waitForOperation(next.call.bind(next),await next.call('project_open',{sessionMode:'resident',projectPath:f.file,requestId:'fresh-after-committed-property'}));
  assert.equal(r.status,'succeeded',JSON.stringify(r));
  const preFile=path.join(ipc(r.operationId),'resident-reopen-precheck.json'),pre=await readJson(preFile);
  assert.equal(pre.basis,p.basis);assert.notEqual(pre.newSessionId,s.sessionId);
  assert.deepEqual(f.n.requests.slice(beforeCount).map(x=>x.command),['inspect']);
  assert.deepEqual(f.n.requests.at(-1).fileGuard,{mode:'direct',expectedDiskHash:p.diskHash,expectedFileIdentity:p.fileIdentity});
  assert.equal(f.n.writes,2);assert.equal(f.n.saves,2);
  const first=await store.operation(f.opened.operationId),req=f.n.requests[0];
  const upstream={operationId:randomUUID(),requestId:'earlier-open',sessionId:randomUUID(),projectId:s.projectId,launchId:randomUUID(),
   projectPath:req.projectPath,fileId:req.fileIdentity,diskHash:req.diskHash,nativeExitAt:first.startedAt};
  first.residentFreshOpen={priorOperationId:upstream.operationId,proofHash:hash(upstream)};await store.saveOp(first);
  await exclusiveJson(path.join(ipc(first.operationId),'resident-new-open-precheck.json'),{operationId:first.operationId,requestId:first.requestId,proof:upstream});
  const current=await next.store.session(),follow=()=>continuedEarlyOpen(store,upstream,[current],readJson,undefined,probe);
  assert.equal((await follow()).sessionId,current.sessionId);
  await damaged(preFile,row=>({...row,basis:'exited-read-only-session'}),follow);
  await damaged(preFile,row=>({...row,saveVersionChain:row.saveVersionChain.slice(1)}),follow);
 }finally{
  if(newChannel.owned()){f.n.running=false;f.n.child.emit('exit',0,null);await newChannel.observe();}
  await next.store.release();
 }
});

for(const issue of ['changed hash','changed file identity','new autosave'])test('committed disk guard before native queue publication: '+issue,async t=>{
 const f=await fixture(t),original=f.n.requests[0];
 f.n.running=false;f.n.child.emit('exit',0,null);await f.channel.observe();
 const channel=new ResidentChannel(f.config,path.resolve('.'),{spawn:f.spawnHook,probe:async()=>({state:'running',identity:f.identity}),occupancy:async()=>{}});
 const file=f.file+'.autosave',guard={mode:'direct',expectedDiskHash:original.diskHash,expectedFileIdentity:original.fileIdentity};
 if(issue==='new autosave')await fs.writeFile(file,'temporary fixture recovery');
 else if(issue==='changed hash')guard.expectedDiskHash='0'.repeat(64);else guard.expectedFileIdentity='different';
 try{
  const req={operationId:randomUUID(),requestId:'guarded-open',requestFingerprint:digest('guarded-open'),command:'inspect',projectPath:original.projectPath,args:original.args,fileGuard:guard};
  await assert.rejects(channel.execute(req, f.service.store.file('ipc/'+req.operationId),async()=>{},await ownProcessIdentity()),e=>e.code===(issue==='new autosave'?'RESIDENT_RECONNECT_UNSUPPORTED':'PROJECT_FILE_CHANGED'));
  assert.equal(await readJson(path.join(f.n.intent.directory,'request-1.json')),undefined);assert.equal(f.n.requests.length,1);
 }finally{if(channel.owned()){f.n.child.emit('exit',0,null);await channel.observe();}}
});
