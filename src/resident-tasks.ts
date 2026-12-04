import path from 'node:path';
import {canonical,readJson} from './storage.js';
import {configuredIntervalMs,taskConfigurationVersion,validateTaskPatch} from './task-config.js';

const taskFields=['kind_of_task','priority','interval','interval_unit','event_pou_guid','event','external_event','core_binding','parent_synchron_task'];
const watchdogFields=['enabled','time','time_unit','sensitivity'];
const taskType='98a2708a-9b18-4f31-82ed-a1465b24fa2d',pouType='6f9dac99-8de1-4efc-8465-68ac443b7d08';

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
