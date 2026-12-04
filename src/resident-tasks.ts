import path from 'node:path';
import {canonical,readJson} from './storage.js';
import {residentObject} from './resident.js';
import {configuredIntervalMs,taskCallInventoryView,taskConfigurationVersion,validateTaskPatch,validReplacement} from './task-config.js';

const taskFields=['kind_of_task','priority','interval','interval_unit','event_pou_guid','event','external_event','core_binding','parent_synchron_task'];
const watchdogFields=['enabled','time','time_unit','sensitivity'];
const taskType='98a2708a-9b18-4f31-82ed-a1465b24fa2d',pouType='6f9dac99-8de1-4efc-8465-68ac443b7d08';
const taskCallType='413e2a7d-adb1-4d2c-be29-6ae6e4fab820';

// Match worker.text (IronPython unicode). The typed original remains in every
// checkpoint. In particular a Boolean false renders as "False", not "false".
function taskText(s:any):string {
  if(s.kind==='null'&&s.value===null)return 'None';
  if(s.kind==='bool'&&typeof s.value==='boolean')return s.value?'True':'False';
  if(['text','enum','guid','integer'].includes(s.kind)&&typeof s.value==='string')return s.value;
  throw Error('Unconfirmed native task field representation');
}
function taskRow(n:any){
  if(!Array.isArray(n.calls)||!n.calls.every((row:any)=>Array.isArray(row)&&row.length===2&&typeof row[0]==='string'&&row[0]&&typeof row[1]==='string'))
    throw Error('Incomplete native task calls');
  return {taskId:n.objectId,path:n.path,rawFields:Object.fromEntries(taskFields.map(k=>[k,taskText(n.taskFields[k])])),
    watchdog:Object.fromEntries(watchdogFields.map(k=>[k,taskText(n.watchdog[k])])),unavailableFields:[],rawCalls:n.calls,callsComplete:true};
}
export function residentTaskInventory(state:any,a:any,order:string[]){
  const tasks=[],programs=[],resolutionReadFailures=[];
  if(order.length!==Object.keys(state.nodes).length||new Set(order).size!==order.length||order.some(id=>!Object.hasOwn(state.nodes,id)))
    throw Error('Incomplete native task traversal');
  for(const id of order){
    const n=state.nodes[id];
    if(n.applicationId!==a.applicationId)continue;
    if(n.nativeTypeId===taskType||n.taskFields)tasks.push(taskRow(n));
    if(n.nativeTypeId!==pouType)continue;
    if(n.declaration===null){
      resolutionReadFailures.push({objectId:id,path:n.path,stage:'program-resolution-read',reason:'Native POU has no readable PROGRAM declaration; identity resolution incomplete'});
      continue;
    }
    const code=n.declaration.replace(/\(\*[\s\S]*?\*\)/g,' ').replace(/\/\/[^\r\n]*/g,' ').replace(/\{[^{}]*\}/g,' ');
    if(/^\s*PROGRAM\s+([A-Za-z_][A-Za-z0-9_]*)\b/i.exec(code)?.[1].toLowerCase()===n.path.at(-1).toLowerCase())programs.push({objectId:id,path:n.path});
  }
  return {projectId:a.projectId,applicationId:a.applicationId,targetKind:'application',projectPath:state.projectPath,
    applicationPath:state.nodes[a.applicationId].path,tasks,programs,resolutionReadFailures,enumerationFailures:[],coverageComplete:resolutionReadFailures.length===0};
}

export function verifyTaskUpdate(before:any,after:any,a:any,order:string[]){
  validateTaskPatch(a);
  const prior=residentTaskInventory(before,a,order),row=prior.tasks.find(t=>t.taskId===a.taskId);
  if(taskConfigurationVersion(prior)!==a.expectedTaskVersion||!row||row.rawFields.kind_of_task!=='Cyclic')
    throw Error('Task version, identity or cyclic type differs');
  const interval=configuredIntervalMs(row.rawFields),priority=Number(row.rawFields.priority);
  if(interval===undefined||interval<1||interval>60000||!/^\d+$/.test(row.rawFields.priority)||priority>31)
    throw Error('Current task units or range unsupported');
  const actions:{field:string;nativeValue:string;status:string;readback:string}[]=[];
  const expected=structuredClone(before);
  function change(field:string,value:string){
    const scalar=expected.nodes[a.taskId].taskFields[field];
    if(scalar.kind!=='text')throw Error('Task setter requires a native text field');
    scalar.value=value;
    actions.push({field,nativeValue:value,status:'succeeded',readback:value});
  }
  if(a.intervalMs!==undefined&&a.intervalMs!==interval)change('interval','t#'+a.intervalMs+'ms');
  if(a.priority!==undefined&&a.priority!==priority)change('priority',String(a.priority));
  if(canonical(expected)!==canonical(after))throw Error('Task field or preserved project state differs');
  const current=residentTaskInventory(after,a,order),version=taskConfigurationVersion(current);
  return {projectId:a.projectId,taskId:a.taskId,before:prior,after:current,actions,changed:actions.length>0,noOp:actions.length===0,
    configurationVersion:version,taskConfigurationVersion:version,configurationVersionScheme:'task-configuration-v1',configurationOnly:true,runtimeObserved:false};
}

export async function verifyTaskSetters(directory:string,actions:ReturnType<typeof verifyTaskUpdate>['actions']){
  for(const field of ['interval','priority']){
    const action=actions.find(a=>a.field===field),prefix=path.join(directory,'task-set-'+field);
    const [start,end]=await Promise.all([readJson(prefix+'-start.json'),readJson(prefix+'-end.json')]);
    if(action){
      if(!start||!end||canonical(start)!==canonical({field,nativeValue:action.nativeValue,status:'started'})||canonical(end)!==canonical(action))
        throw Error('Task setter call or readback differs');
    }else if(start!==undefined||end!==undefined)throw Error('Unexpected task setter evidence');
  }
}

function callNode(task:any,name:string,id:string){
  return {objectId:id,parentId:task.objectId,applicationId:task.applicationId,path:[...task.path,name],
    nativeTypeId:taskCallType,declaration:null,implementation:null,embeddedObjectTypes:[]};
}

function callLeaves(state:any,taskId:string){
  const task=state.nodes[taskId],nodes=Object.values<any>(state.nodes);
  const parents=new Set(nodes.map(n=>n.parentId));
  const leaves=nodes.filter(n=>n.parentId===taskId&&n.nativeTypeId===taskCallType);
  const byName=new Map(leaves.map(n=>[n.path.at(-1),n]));
  if(byName.size!==leaves.length||canonical([...byName.keys()].sort())!==canonical(task.calls.map(([name]:string[])=>name).sort())||
     leaves.some(n=>parents.has(n.objectId)||canonical(n)!==canonical(callNode(task,n.path.at(-1),n.objectId))))
    throw Error('Expected one plain native leaf for each distinct call path');
  return byName;
}

function rootProgram(state:any,inventory:any,id:string,hash:string){
  const p=residentObject(state,id,inventory.applicationId),label=p.path.at(-1).toLowerCase();
  if(state.nodes[id].parentId!==inventory.applicationId||p.contentHash!==hash||
     !inventory.programs.some((r:any)=>r.objectId===id)||Object.values<any>(state.nodes).filter(n=>n.nativeTypeId===pouType&&
       n.applicationId===inventory.applicationId&&n.path.at(-1).toLowerCase()===label).length!==1)
    throw Error('Expected a unique root ST PROGRAM with its current source hash');
  return {objectId:id,applicationId:inventory.applicationId,path:p.path,contentHash:hash};
}

type TaskBinding='task_create'|'task_call_append'|'task_call_replace';
export function verifyTaskBindingState(before:any,after:any,a:any,order:string[],context:any,command:TaskBinding,factory?:any,period?:any){
  const creating=command==='task_create',replacing=command==='task_call_replace';
  const same=(x:unknown,y:unknown)=>canonical(x)===canonical(y);
  const prior=residentTaskInventory(before,a,order),aid=a.applicationId,cfg=a.taskConfigurationId;
  const nodes=Object.values<any>(before.nodes),appPath=prior.applicationPath,config=before.nodes[cfg];
  const configs=nodes.filter(n=>n.parentId===aid&&n.nativeTypeId==='ae1de277-a207-4a28-9efb-456c06bd52f3');
  const devices=nodes.filter(n=>n.nativeTypeId==='225bfe47-7336-4dbc-9419-4105a7c831fa'&&same([...n.path,'Plc Logic'],appPath.slice(0,-1)));
  if(configs.length!==1||configs[0]!==config||config.applicationId!==aid||!same(config.path.slice(0,-1),appPath)||
     devices.length!==1||before.nodes[before.nodes[aid].parentId].parentId!==devices[0].objectId||
     !same(before.nodes[before.nodes[aid].parentId].path,appPath.slice(0,-1))||
     !same(context,{configurationId:cfg,deviceId:devices[0].objectId,controller:{type:4102,id:'10f4 0002',version:'3.5.11.11'},...(replacing?{ideVersion:'1.9.1.6'}:{})}))
    throw Error('Native AM610 or root task configuration identity differs');
  if(!prior.coverageComplete||taskConfigurationVersion(prior)!==a.expectedTaskVersion||
     prior.tasks.some(t=>before.nodes[t.taskId].nativeTypeId!==taskType||before.nodes[t.taskId].parentId!==cfg||!same(t.path.slice(0,-1),config.path))||
     creating&&nodes.some(n=>n.parentId===cfg&&n.path.at(-1).toLowerCase()===a.name.toLowerCase()))throw Error('Task inventory, name or version differs');
  const cyclic=prior.tasks.find(t=>(creating||t.taskId===a.taskId)&&t.rawFields.kind_of_task==='Cyclic'&&before.nodes[t.taskId].taskFields.kind_of_task.kind==='enum');
  if(!cyclic)throw Error('Expected a native Cyclic task');
  const p=rootProgram(before,prior,a.programId,a.expectedProgramHash),label=p.path.at(-1);
  const expected=structuredClone(before);
  let id:string;
  if(replacing){
    id=a.taskId;
    const old=rootProgram(before,prior,a.oldProgramId,a.expectedOldProgramHash);
    if(!validReplacement(prior,a,old,p))throw Error('Original call or replacement PROGRAM differs');
    const priorLeaf=callLeaves(before,id).get(a.expectedCall[0]),currentLeaf=callLeaves(after,id).get(label);
    if(!priorLeaf||!currentLeaf||(currentLeaf.objectId!==priorLeaf.objectId&&Object.hasOwn(before.nodes,currentLeaf.objectId)))
      throw Error('Selected call leaf identity differs');
    const row=[label,a.expectedCall[1]],orderIndex=a.expectedCallOrder;
    const task=expected.nodes[id];
    task.calls[orderIndex]=row;
    delete expected.nodes[priorLeaf.objectId];
    expected.nodes[currentLeaf.objectId]=callNode(task,label,currentLeaf.objectId);
    if(!same(expected,after))throw Error('Replacement changed other calls or project state');
    return {prior,aid,cfg,config,id,p,label,orderIndex,oldProgram:old};
  }else if(creating){
    id=factory.objectId;
    const n=factory.state.nodes[id];
    if(!same(Object.keys(n).sort(),['applicationId','calls','declaration','embeddedObjectTypes','implementation','nativeTypeId','objectId','parentId','path','taskFields','watchdog'])||
       Object.hasOwn(expected.nodes,id)||n.objectId!==id||n.nativeTypeId!==taskType||n.parentId!==cfg||n.applicationId!==aid||
       !same(n.path,[...config.path,a.name])||n.declaration!==null||n.implementation!==null||!same(n.embeddedObjectTypes,[])||!same(n.calls,[]))
      throw Error('Factory did not return the new empty task');
    taskRow(n); // Read all factory default fields and watchdog before accepting them.
    const added=structuredClone(n);
    expected.nodes[id]=added;
    if(!same(expected,factory.state))throw Error('Task factory changed other project state');
    added.taskFields.kind_of_task=before.nodes[cyclic.taskId].taskFields.kind_of_task;
    added.taskFields.interval.value='t#'+a.intervalMs+'ms';
    if(added.taskFields.interval.kind!=='text'||added.taskFields.interval_unit.value!=='ms'||!same(expected,period))
      throw Error('Task period or factory defaults differ');
  }else{
    id=a.taskId;
    if(!taskCallInventoryView(prior)||cyclic.rawCalls.some(([name]:string[])=>
      !/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(name)||name.split('.').at(-1)!.toLowerCase()===label.toLowerCase()))
      throw Error('Incomplete call inventory, unresolved name or existing target');
    const priorLeaves=callLeaves(before,id),currentLeaves=callLeaves(after,id);
    for(const [name,old] of priorLeaves){
      if(Object.hasOwn(after.nodes,old.objectId))continue;
      const current=currentLeaves.get(name);
      if(!current||Object.hasOwn(before.nodes,current.objectId))
        throw Error('Refreshed task call leaf has no unique original');
      delete expected.nodes[old.objectId];
      const newId=current.objectId;
      expected.nodes[newId]={...old,objectId:newId};
    }
  }
  const extra=Object.keys(after.nodes).filter(k=>!Object.hasOwn(expected.nodes,k));
  if(extra.length!==1)throw Error('Expected a single new call node');
  const callId=extra[0],task=expected.nodes[id],orderIndex=task.calls.length;
  task.calls.push([label,'']);
  expected.nodes[callId]=callNode(task,label,callId);
  if(!same(expected,after))throw Error('Appended call or preserved project state differs');
  return {prior,aid,cfg,config,id,p,label,orderIndex};
}

export async function verifyTaskBinding(before:any,after:any,a:any,directory:string,command:TaskBinding){
  const creating=command==='task_create';
  const [order,boundOrder,context,boundContext,factory,period]=await Promise.all(
    ['task-order','task-bound-order','task-context','task-bound-context',...(creating?['factory','task-period']:[])].map(n=>readJson(path.join(directory,n+'.json'))));
  if(canonical(context)!==canonical(boundContext))throw Error('Native AM610 or root task configuration identity differs');
  const {prior,aid,cfg,config,id,p,label,orderIndex,oldProgram}=verifyTaskBindingState(before,after,a,order,context,command,factory,period);
  const current=residentTaskInventory(after,a,boundOrder),version=taskConfigurationVersion(current);
  const result={projectId:a.projectId,applicationId:aid,taskId:id,taskConfigurationId:cfg,before:prior,after:current,
    program:p,controller:context.controller,taskConfigurationPath:config.path,
    configurationVersion:version,taskConfigurationVersion:version,configurationVersionScheme:'task-configuration-v1',configurationOnly:true,runtimeObserved:false};
  if(oldProgram)return {...result,afterReplace:current,oldProgram,oldProgramEmbeddedObjectTypes:before.nodes[oldProgram.objectId].embeddedObjectTypes,
    programEmbeddedObjectTypes:before.nodes[p.objectId].embeddedObjectTypes,
    replacedCall:{order:orderIndex,oldProgramId:oldProgram.objectId,programId:p.objectId,previousRaw:a.expectedCall,raw:[label,a.expectedCall[1]]}};
  const call={order:orderIndex,programId:p.objectId,raw:[label,'']};
  return creating?{...result,created:true,intervalMs:a.intervalMs,task:current.tasks.find(t=>t.taskId===id),calls:[{...call,applicationId:aid}]}:
    {...result,afterAppend:current,appendedCall:call,programEmbeddedObjectTypes:before.nodes[p.objectId].embeddedObjectTypes};
}
