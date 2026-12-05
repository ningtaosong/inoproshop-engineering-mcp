import {placeholderReferenceConflict} from './library-guidance.js';
import {shutdownImage} from './shutdown-evidence.js';
import {clearTarget,validateClearResult} from './library-placeholder-clear.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { type Config, type Adapter, type BridgeRequest, ROOT } from './adapter.js';
import { Store, atomicJson, digest, canonical, alive, codeHash, pathKey, readJson, type Operation, type Session, type Registry } from './storage.js';
import { CONTRACT, VERSION, DomainError, reply, replySchema, schemas, pouDeclarationMatches, declarationMatches,methodDeclarationMatches,propertyHeader,getterDeclarationMatches, searchDataSchema,taskDataSchema,structureDataSchema,deviceDataSchema,libraryDataSchema,variableDataSchema,variableUsagesDataSchema, type Reply } from './contracts.js';
import {propertyEvidence,propertyCreationEvidence,propertyPreservationEvidence,PROPERTY_NATIVE,ACCESSOR_NATIVE,PROPERTY_COVERAGE_VERSION} from './properties.js';
import {searchResult,taskResult,nativeInventoryResult,SEARCH_RESULT_VERSION} from './queries.js';
import {singleIdentifier,IDENTIFIER_LEXER_VERSION,LEGACY_IDENTIFIER_LEXER_VERSION} from './st-lex.js';
import {variableResult,VARIABLE_PARSER_VERSION,parseDeclaration} from './variables.js';
import {variableUsagesResult} from './variable-usages.js';
import {boundNativeReply} from './native-output.js';
import {deliveredPlaceholderMatches,residentCatalogPage,residentLibraryPage} from './resident-libraries.js';
import {captureReply,captureSnapshot,compareReply,type Snapshot} from './comparison.js';
import {isolationState,assertNotIsolated,maintenanceGuard} from './isolation.js';
import {bindDirect,guardDirect} from './direct-project.js';
import {verifyClosedResident} from './resident-reopen.js';
import {explicitEarlyOpen} from './resident-early-open.js';
import {residentHash,residentObject,residentDependencies,residentInitializerPlan,residentSaveCommands} from './resident.js';
import {savedRegistryBinding,residentDisk} from './resident-saved.js';
import {diagnosticStderr,errorDetails} from './exit-journal.js';
import {verifyRegistrationPreserved} from './resident-save.js';
import {reserveProject,guardNewPath,createdSession} from './project-create.js';
import {taskCallInventoryDifference,taskCreateInventoryView,taskConfigurationVersion,validateTaskPatch,buildApplies,configuredIntervalMs,isTaskAppendCall,validReplacement,TASK_CONFIGURATION_SCHEME,TASK_CREATE_ST_IMPLEMENTATION_TYPE} from './task-config.js';
import {residentBuildApplies} from './resident-build.js';
import {organizationResult} from './organization.js';
import {ioMappingPage} from './io-mapping.js';
import {deviceCatalogResult} from './device-catalog.js';
import {catalogResult,catalogVersion,libraryConfigurationVersion,placeholderConfigurationVersion,completeLibraryInventory,completePlaceholderInventory,LIB_CONFIG_SCHEME,LIB_PLACEHOLDER_SCHEME} from './libraries.js';
import {initializerTargetEvidence,planVariableEdit,planMemberInitializerEdit,isMemberInitializerAction} from './variable-edit.js';
import {assessPending,related,targetFiles} from './pending-impact.js';
import {ownProcessIdentity,type ProcessProbe} from './lease-process.js';

// Only allowlisted direct-project operations opt in. A native command always
// opens once; the write commands below additionally save and reopen.
const S5B_PROMPT_STAGES:Record<string,readonly ('initial-open'|'reopen')[]> = {
  project_open:['initial-open'], project_structure:['initial-open'], object_list:['initial-open'],
  library_inspect:['initial-open'], project_search:['initial-open'], object_read:['initial-open'], variable_usages:['initial-open'],
  library_placeholder_resolve:['initial-open','reopen'], code_apply_change:['initial-open','reopen'],
  library_placeholder_clear:['initial-open','reopen'],
  task_create:['initial-open','reopen'],
  task_call_append:['initial-open','reopen'], task_call_replace:['initial-open','reopen'],
  project_build:['initial-open'], project_save:['initial-open','reopen']
};

const residentVariableCommands=new Map([['add-struct-field','add_struct_field'],['add','set_initializer'],['set-initializer','set_initializer'],['add-initializer','set_initializer'],['set-type','set_initializer'],['set-member-initializer','set_initializer'],['add-member-initializer','set_initializer']]);

type StatusImage={registry:Registry;operations:Operation[];isolation:Awaited<ReturnType<typeof isolationState>>};
class StatusObservationChanged extends DomainError {
  constructor(readonly current:StatusImage){super('conflict','STATUS_EVIDENCE_CHANGED','登记、操作或隔离证据发生未确认变化。停止本轮后续写入并报告冲突');}
}
class ResidentRejectedBeforeDispatch extends DomainError {
  constructor(){super('unsupported','RESIDENT_TOOL_NOT_ADAPTED','此工具或动作尚未迁移到常驻模式；不切换或回落旧路径');}
}

export class EngineeringService {
  readonly store: Store;
  private queue: Promise<unknown> = Promise.resolve();
  private admission: Promise<unknown> = Promise.resolve();
  private persistencePoison?: string;
  private admissionClosed=false;
  private calls=new Set<Promise<Reply>>();
  private ownedOperations=new Set<string>();
  private runningOperations=new Set<string>();
  // Short-lived evidence for session_status only. Only this service's own
  // published operation rows can explain a change across the two observations.
  private statusProgress?:{id:string;rows:string[];completion?:{operation:string;beforeRegistry:string;afterRegistry:string}};
  private shutdownCompleted=new Map<string,{operation:string;image:string}|{operation:string;rejectedBeforeDispatch:true}>();
  private shutdownFailure?:Error;
  private shutdownLast?:{registry:string;file:string;disk:string};
  constructor(readonly config: Config, readonly adapter: Adapter,private readonly pendingOptions:{probe?:ProcessProbe}={}) { this.store=new Store(config.dataDir); }
  private pending(exclude?:string){return assessPending(this.store,{...this.pendingOptions,owned:this.ownedOperations,running:this.runningOperations,exclude});}
  // Shared observation of the EXISTING pending gate. This does not admit a
  // request: queue, native dispatch, file and resident proofs still run there.
  private async pendingBlockers(state:Awaited<ReturnType<typeof assessPending>>,tool:string,args:any,project?:Session) {
    if(state.impacts.length===0)return [];
    const pathMatches=tool==='project_open'&&args.sessionMode==='resident'&&typeof args.projectPath==='string'?state.registry.projects.filter(s=>s.sessionMode==='resident'&&pathKey(s.workingPath)===pathKey(args.projectPath)):[];
    const s=(pathMatches.length===1?pathMatches[0]:undefined)??project??state.registry.projects.find(s=>s.projectId===args.projectId);
    const paths=[args.projectPath,args.sourcePath,...(s?[s.sourcePath,s.workingPath]:[])].filter((p):p is string=>typeof p==='string');
    return related(state.impacts,args.projectId??s?.projectId,await targetFiles(paths)).filter(i=>{
      if(!i.earlyProof)return true;
      if(explicitEarlyOpen(tool,args,i.earlyProof)){
        const current=i.files.find(f=>f.key===pathKey(i.earlyProof!.projectPath));
        if(current?.sha256===i.earlyProof.diskHash&&current?.fileId===i.earlyProof.fileId)return false;
      }
      return !(s&&s.sessionMode==='resident'&&i.continuedBy?.projectId===s.projectId&&i.continuedBy.sessionId===s.sessionId&&(args.projectId===s.projectId||tool==='project_open'&&args.sessionMode==='resident'&&pathKey(args.projectPath??'')===pathKey(s.workingPath)));
    });
  }
  private async guardPending(tool:string,args:any,exclude?:string,project?:Session) {
    try {
    const state=await this.pending(exclude);
    const blocked=await this.pendingBlockers(state,tool,args,project);
    if(blocked.length)throw new DomainError('conflict','PENDING_UNKNOWN',
      '未派发：'+blocked.map(b=>`${b.operationId} (${b.scope}): ${b.reason}`).join('; '));
    return state;
    }catch(e:any){if(e instanceof DomainError&&(e.code==='PENDING_UNKNOWN'||!exclude))throw e;
      const error=new DomainError('conflict','PENDING_UNKNOWN','未派发：未决证据或目标身份无法确认：'+e.message);Object.assign(error,{cause:e});throw error;}
  }
  stopAdmission(){this.admissionClosed=true;}
  // Only a drained connection with no lease attempt or native ownership can
  // omit the release assessment. This grants no engineering/release authority
  // and deliberately does not consult or reinterpret historical operations.
  shutdownWithoutLease():boolean {
    return this.admissionClosed && this.calls.size===0 && this.ownedOperations.size===0 &&
      this.runningOperations.size===0 && !this.persistencePoison && !this.store.hasLeaseAttempt() &&
      this.adapter.residentOwned?.()===false;
  }
  async shutdownRetained() {
    if(this.adapter.residentOwned?.()!==true)return undefined;
    if(this.shutdownFailure)throw this.shutdownFailure;
    const refuse=()=>new DomainError('unknown','SHUTDOWN_OPERATION_UNCONFIRMED','本服务操作或正常退出证据不完整；仅保留原记录和租约，不恢复、不释放');
    if(!this.admissionClosed||this.calls.size||this.runningOperations.size||this.persistencePoison||!this.ownedOperations.size||
       this.shutdownCompleted.size!==this.ownedOperations.size||!this.shutdownLast||!this.adapter.assertResidentRelease)throw refuse();
    await this.adapter.assertResidentRelease();
    if(canonical(await this.store.registry())!==this.shutdownLast.registry||
       canonical(await residentDisk(this.shutdownLast.file))!==this.shutdownLast.disk)throw refuse();
    const operations=[];
    for(const id of this.ownedOperations){
      const expected=this.shutdownCompleted.get(id),op=await this.store.operation(id);
      if(!expected||!op||canonical(op)!==expected.operation)throw refuse();
      if('rejectedBeforeDispatch' in expected){
        const ipc=await fs.lstat(this.store.file('ipc/'+id)).catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return undefined;throw e;});
        if(ipc||op.bridge!==undefined||op.resident!==undefined||op.status!=='unsupported'||op.response?.error?.code!=='RESIDENT_TOOL_NOT_ADAPTED')throw refuse();
        operations.push({operationId:id,operationHash:digest(expected.operation),rejectedBeforeDispatch:true});
        continue;
      }
      if(!op.resident||op.status!=='succeeded'||!op.bridge||await shutdownImage(op.bridge.directory)!==expected.image)throw refuse();
      operations.push({operationId:id,operationHash:digest(expected.operation),evidenceHash:digest(expected.image)});
    }
    const leases=await this.store.retainedLeaseEvidence();
    return {reason:'Closed owned resident; current completion evidence verified; leases deliberately retained',
      policy:'resident-retained-shutdown-v1',operations,leases,historicalStatusRead:false,releaseInvoked:false};
  }
  async drain() {
    // call() may return running while admission/queue and native observation continue.
    for(;;){const admission=this.admission,queue=this.queue;
      await Promise.allSettled([...this.calls,admission,queue]);
      if(this.calls.size===0&&admission===this.admission&&queue===this.queue)return;
    }
  }
  async environment():Promise<Reply> {
    const exists=await fs.access(this.config.executable).then(()=>true,()=>false);
    const evidence=await fs.readFile(path.join(ROOT,'docs','evidence','capabilities.json'),'utf8').then(JSON.parse,()=>null);
    const profilePath=path.resolve(path.dirname(this.config.executable),'..','Profiles',this.config.profile+'.profile');
    const profileExists=await fs.access(profilePath).then(()=>true,()=>false);
    const localReport=await fs.readFile(path.join(ROOT,'docs','evidence','environment.json'),'utf8').then(JSON.parse,()=>null);
    const clients=await Promise.all((localReport?.applications || []).filter((a:any)=>a.DisplayName?.startsWith('DeepSeek Harness')).map(async(a:any)=>({name:a.DisplayName,version:a.DisplayVersion,installPath:a.InstallLocation,evidenceAt:localReport.executedAt,executablePresent:await fs.access(path.join(a.InstallLocation,'DeepSeek Harness.exe')).then(()=>true,()=>false)})));
    const executableHash=exists?digest(await fs.readFile(this.config.executable)):undefined;
    const evidenceMatches=profileExists && evidence?.software?.sha256===executableHash && evidence?.software?.profile===this.config.profile;
    return reply('succeeded','本地环境及证据状态',{serverVersion:VERSION,contractVersion:CONTRACT,
      node:process.version,executable:this.config.executable,profile:this.config.profile,
      profilePath,profileExists,clients,
      mode:this.config.testMode?'fixture-test-only':this.config.noUI?'batch-noUI':'batch-managed-UI',
      dataDir:this.config.dataDir,ideInstalled:exists,supportedVersion:'1.9.1.6',
      software:evidenceMatches?evidence.software:{name:'InoProShop',fileVersion:'unverified',profile:this.config.profile,sha256:executableHash},
      capabilities:this.config.testMode?{testMode:true,realIde:false}:evidenceMatches?evidence:{scriptLaunch:'unverified',projectRead:'unverified',projectWrite:'unverified',build:'unverified',saveReopen:'unverified',reason:'当前可执行文件/Profile 与已有证据未匹配'},
      missingDependencies:[...(!exists?['InoProShop']:[]),...(!profileExists?['InoProShop Profile']:[])],productionFallbackToFixture:false});
  }
  async status():Promise<Reply> {
    try {
      for(let attempt=0;;attempt++) {
        // Only this observation gets a stable ownership view. Dispatch guards
        // retain their existing live checks and never retry native work.
        const running=new Set(this.runningOperations);
        const state=await assessPending(this.store,{...this.pendingOptions,owned:new Set(this.ownedOperations),running});
        try{return await this.observedStatus(state);}
        catch(e){
          if(attempt===0&&e instanceof StatusObservationChanged){
            const progress=this.observedOwnProgress(state,e.current,running);
            if(progress==='completed')continue;
            if(progress)return {...reply('running','原操作仍在执行。仅用 operation_status 查询此 operationId；此回复没有可派发的工程快照'),operationId:progress.operationId,requestId:progress.requestId};
          }
          throw e;
        }
      }
    } catch(e:any) {
      if(e.code==='STATUS_EVIDENCE_CHANGED')return {...reply('conflict','本次状态快照作废。停止后续工程步骤并报告冲突'),error:{code:e.code,message:e.message}};
      return {...reply('unknown','持久化记录或维护状态无法确认，工程派发已全局冻结',{session:null,pending:[],writeFrozen:true,globalFrozen:true,availability:'global-frozen'}),error:{code:e.code || 'CORRUPT_RECORD',message:e.message}};
    }
  }
  private async publishProgress(op:Operation) {
    await this.store.saveOp(op);
    const tracked=op.tool==='project_open'?op.args.sessionMode==='resident':op.project?.sessionMode==='resident'&&
      (op.tool==='object_list'||op.tool==='object_read'||op.tool==='pou_create'||op.tool==='declaration_create'||op.tool==='method_create'||op.tool==='property_create'||op.tool==='variable_edit'&&residentVariableCommands.has(op.args.action));
    if(!tracked)return;
    if(this.statusProgress?.id!==op.operationId)this.statusProgress={id:op.operationId,rows:[]};
    const hash=digest(canonical(op));
    if(this.statusProgress.rows.at(-1)!==hash)this.statusProgress.rows.push(hash);
  }
  private observedOwnProgress(before:Awaited<ReturnType<typeof assessPending>>,after:StatusImage,running:ReadonlySet<string>):'completed'|Operation|undefined {
    const w=this.statusProgress;
    if(!w||this.persistencePoison||before.globalFrozen||!running.has(w.id)||!this.ownedOperations.has(w.id)||
       canonical(before.isolation)!==canonical(after.isolation)||after.isolation.own.some(e=>e.plan.operationIds.includes(w.id)))return;
    const old=before.operations.filter(o=>o.operationId===w.id),next=after.operations.filter(o=>o.operationId===w.id);
    if(old.length!==1||next.length!==1||canonical(before.operations.map(o=>o.operationId===w.id?next[0]:o))!==canonical(after.operations))return;
    const row=next[0],oldHash=digest(canonical(old[0])),newHash=digest(canonical(row)),first=w.rows.indexOf(oldHash);
    const base=canonical(before.registry),current=canonical(after.registry),done=w.completion;
    if(done&&newHash===done.operation&&(first>=0||oldHash===newHash)&&
       (base===done.beforeRegistry||base===done.afterRegistry)&&current===done.afterRegistry)return 'completed';
    // An open can publish its PID / launch identity before committing a session.
    // Return only the original operation reference; never use it to grant access.
    if(!done&&first>=0&&first<w.rows.length-1&&w.rows.at(-1)===newHash&&base===current&&
       row.tool==='project_open'&&row.status==='running'&&row.bridge?.pid&&row.bridge.launchId&&this.runningOperations.has(w.id))return row;
  }
  private async observedProject(state:Awaited<ReturnType<typeof assessPending>>,s:Session) {
    if(this.persistencePoison||state.globalFrozen)return {availability:'global-frozen',writeFrozen:true};
    if(state.isolation.own.some(e=>e.plan.projectId===s.projectId))return {availability:'isolated',writeFrozen:true};
    const owned=s.projectId===state.registry.activeProjectId&&!!this.adapter.residentOwned?.();
    const unownedResident=s.sessionMode==='resident'&&!owned;
    const args=unownedResident?{projectPath:s.workingPath,sessionMode:'resident'}:{projectId:s.projectId};
    const blocked=await this.pendingBlockers(state,unownedResident?'project_open':'object_read',args,s);
    if(blocked.length)return {availability:'unresolved',writeFrozen:true};
    if(!unownedResident)return {availability:'available',writeFrozen:false,...(s.sessionMode==='resident'?{residentObservation:{state:'owned-channel',channelOwnedByThisService:true,memoryHealthVerified:false,semantics:'channel ownership only; every native request rechecks memory and file'}}:{})};
    try {
      const samePath=state.registry.projects.filter(p=>p.sessionMode==='resident'&&pathKey(p.workingPath)===pathKey(s.workingPath));
      if(samePath.length!==1)throw new DomainError('conflict','RESIDENT_RECONNECT_UNSUPPORTED','Registered resident path is not unique');
      // No request, lease or receipt is created. A later explicit project_open
      // must independently repeat this real proof against the then-current bytes.
      const proof=await verifyClosedResident(this.store,s,'status-observation',this.pendingOptions.probe);
      const missingExit='basis' in proof;
      return {availability:'explicit-open-required',writeFrozen:false,residentObservation:{state:missingExit?proof.basis:'closed-saved-session',channelOwnedByThisService:false,memoryAvailable:false,
        explicitOpenRequired:true,nextAction:'project_open',sessionMode:'resident',projectPath:s.workingPath,
        priorSessionId:proof.priorSessionId,priorLaunchId:proof.priorLaunchId,anchorOperationId:proof.anchorOperationId,
        diskHash:proof.diskHash,fileIdentity:proof.fileIdentity,proofHash:residentHash(proof),
        semantics:missingExit?proof.semantics:'read-only fresh-open assessment; no live memory connection or permission to write; open must recheck'}};
    } catch(e:any) {
      return {availability:'unresolved',writeFrozen:true,residentObservation:{state:'unconfirmed',channelOwnedByThisService:false,memoryHealthVerified:false,
        error:{code:e.code??'RESIDENT_RECONNECT_UNSUPPORTED',message:e.message??String(e)}}};
    }
  }
  private async observationUnchanged(state:Awaited<ReturnType<typeof assessPending>>) {
    await maintenanceGuard();
    const current:StatusImage={registry:await this.store.registry(),operations:await this.store.operations(),isolation:await isolationState(this.store)};
    if(canonical(current.registry)!==canonical(state.registry)||canonical(current.operations)!==canonical(state.operations)||canonical(current.isolation)!==canonical(state.isolation))
      throw new StatusObservationChanged(current);
  }
  private async observedStatus(state:Awaited<ReturnType<typeof assessPending>>,observations?:Map<string,Awaited<ReturnType<EngineeringService['observedProject']>>>):Promise<Reply> {
      const {registry,isolation}=state;
      const pending=state.operations.filter(o=>o.status==='running'||o.status==='unknown');
      const isolatedProjects=new Set(isolation.own.map(e=>e.plan.projectId));
      const globalFrozen=!!this.persistencePoison||state.globalFrozen;
      const current=registry.projects.find(s=>s.projectId===registry.activeProjectId);
      const observation=current?(observations?.get(current.projectId)??await this.observedProject(state,current)):undefined;
      const activeBlocked=observation?.writeFrozen??false;
      await this.observationUnchanged(state);
      // Keep the published availability enum. Resident details extend the
      // already-open session object, not the closed top-level output shape.
      // A scoped unresolved state is expressed by writeFrozen and summary;
      // it is neither globally frozen nor available for engineering work.
      const availability=globalFrozen?'global-frozen':isolatedProjects.has(registry.activeProjectId)?'active-project-isolated':!activeBlocked?'available':undefined;
      return reply('succeeded',globalFrozen?'未决记录的影响范围或进程退出无法确认，暂停工程派发':activeBlocked?'当前工程的未决操作或打开证据不足；暂停该工程派发，原操作保持unknown':observation?.availability==='explicit-open-required'?'当前没有可用内存连接；需明确 project_open 已核实的保存文件并重新核对；原退出结果及旧 unknown 保持':'会话状态',{session:current?{...current,...(observation?.residentObservation?{residentObservation:observation.residentObservation}:{})}:null,
        pending:pending.map(o=>({operationId:o.operationId,requestId:o.requestId,tool:o.tool,status:o.status==='running'&&(!alive(o.ownerPid)||!!this.persistencePoison)?'unknown':o.status})),
        writeFrozen:globalFrozen||activeBlocked||isolatedProjects.has(registry.activeProjectId),globalFrozen,
        ...(availability?{availability}:{}),
        isolatedProjects:isolation.own.map(e=>({projectId:e.plan.projectId,operationIds:e.plan.operationIds,planId:e.plan.planId,committedAt:e.committedAt,sourcePath:e.plan.bindings[0].sourcePath,workingPath:e.plan.bindings[0].workingPath}))});
  }
  async projects():Promise<Reply> {
    const state=await this.pending(),r=state.registry;
    const observations=new Map(await Promise.all(r.projects.map(async s=>[s.projectId,await this.observedProject(state,s)] as const)));
    const status=await this.observedStatus(state,observations);
    if(status.status!=='succeeded')return status;
    const isolated=(status.data!.isolatedProjects as any[]);
    return reply('succeeded','已登记工程（登记或 active 标记不代表 IDE 正在运行；只读，不打开 IDE）',{projects:r.projects.map(s=>({...s,projectPath:s.workingPath,name:path.basename(s.workingPath),active:s.projectId===r.activeProjectId,...observations.get(s.projectId)})),
      activeProjectId:r.activeProjectId,writeFrozen:status.data!.writeFrozen,globalFrozen:status.data!.globalFrozen,isolatedProjects:isolated});
  }
  private async originalProject(op:Operation):Promise<Session> {
    if(op.project) {
      if(op.args.projectId && op.project.projectId!==op.args.projectId)throw new DomainError('unknown','OPERATION_PROJECT_MISMATCH','原操作工程绑定不一致');
      return op.project;
    }
    // 兼容旧请求；按原 projectId / 原源路径查登记，不能拿当前活动项猜归属。
    const r=await this.store.registry();
    const s=op.args.projectId?r.projects.find(p=>p.projectId===op.args.projectId):
      op.tool==='project_open'&&op.args.projectPath?r.projects.find(p=>pathKey(p.workingPath)===pathKey(op.args.projectPath)):
      op.tool==='project_open_copy'&&op.args.sourcePath?r.projects.find(p=>pathKey(p.sourcePath)===pathKey(op.args.sourcePath)):undefined;
    if(!s)throw new DomainError('unknown','OPERATION_PROJECT_MISSING','缺少可确认的原操作工程身份，保持冻结');
    return s;
  }
  async operation(args:any):Promise<Reply> {
    const matches=args.operationId?[]:(await this.store.operations()).filter(o=>o.requestId===args.requestId);
    if(matches.length>1)throw new DomainError('unknown','OPERATION_REQUEST_AMBIGUOUS','原 requestId 对应多个操作；不选择或修改记录');
    const op=args.operationId?await this.store.operation(args.operationId):matches[0];
    if(!op) throw new DomainError('failed','OPERATION_NOT_FOUND','未找到原操作');
    const isolated=await this.isolatedObservation(op);
    if(isolated)return isolated;
    if(op.resident && args.reconcile)return op.response??this.operationReply(op,op.status,'常驻请求仅观察原操作；不以退出或旧文件重判，不重放');
    if(args.reconcile && (op.status==='running'||op.status==='unknown')) {
      if(op.status==='running' && alive(op.ownerPid) && !this.persistencePoison) return this.operationReply(op,'running','原服务仍在执行。仅继续用 operation_status 查询此 operationId');
      await this.store.acquire();
      // Formal maintenance commits require this lease too; recheck the race.
      const isolatedAfterLease=await this.isolatedObservation(op);
      if(isolatedAfterLease)return isolatedAfterLease;
      if(op.tool==='library_catalog'||op.tool==='device_catalog') {
        if(op.bridge?.pid&&alive(op.bridge.pid))return this.operationReply(op,'unknown','原目录探测进程仍存在；不重放');
        if(op.bridge){
          const observed=await this.reconcileNative(op);
          if(observed){const parsed=this.prepareResult(op,replySchema.parse(observed));this.validateEvidence(op,parsed);await this.finish(op,boundNativeReply(parsed));await this.clearReconciledPoison();return op.response!;}
        }
        return this.operationReply(op,'unknown','本机目录原操作缺少可确认终态；不重放');
      }
      if(op.tool==='project_create') {
        if(!op.creation) return this.operationReply(op,'unknown','缺少原新建路径预留证据，保留现场，不能重放');
        await this.store.acquire(op.creation.projectPath);
        if(op.bridge?.pid&&alive(op.bridge.pid))return this.operationReply(op,'unknown','原新建进程仍存在，保持冻结，不重新创建');
        if(op.bridge) {
          const observed=await this.reconcileNative(op);
          if(observed){await this.finish(op,replySchema.parse(observed));await this.clearReconciledPoison();return op.response!;}
        }
        return this.operationReply(op,'unknown','原新建操作缺少可核对终态，保留文件，不覆盖重试');
      }
      const project=await this.originalProject(op);
      op.project=project;
      await this.store.acquire(project.sourcePath);
      if(op.bridge?.pid && alive(op.bridge.pid)) return this.operationReply(op,'unknown','原 IDE 进程仍存在，不能确认其已退出；继续冻结后续工程操作');
      if(op.bridge) {
        const observed=await this.reconcileNative(op);
        if(observed) {
          this.validateDirect(observed,op.tool==='project_compare'&&op.args.origin==='registered-source'?{...project,workingPath:project.sourcePath,diskHash:project.sourceHash}:project);
          const parsed=this.prepareResult(op,replySchema.parse(observed));
          await this.validateCallEvidence(op,parsed,project);
          if(parsed.status==='succeeded' && op.tool!=='project_compare' && parsed.data?.diskHash && parsed.data.diskHash!==digest(await fs.readFile(project.workingPath)))
            throw new DomainError('unknown','RESULT_DISK_CHANGED','原操作结果与其工作副本当前磁盘内容不一致，保持冻结');
          await this.finish(op,boundNativeReply(parsed));
          await this.clearReconciledPoison();
          return op.response!;
        }
      }
      return this.operationReply(op,'unknown','原操作缺少可核对结果；保留现场，不能重放或解除冻结');
    }
    if(op.response && op.status!=='running') return op.response;
    return this.operationReply(op,alive(op.ownerPid)&&!this.persistencePoison?op.status:'unknown','原请求状态；查询不会重新执行');
  }
  private operationReply(op:Operation,status:Reply['status'],summary:string):Reply {
    return {...reply(status,summary,{tool:op.tool,startedAt:op.startedAt,evidence:op.bridge?.directory}),requestId:op.requestId,operationId:op.operationId};
  }
  async call(tool:string,args:any):Promise<Reply> {
    if(this.admissionClosed)throw new DomainError('conflict','SERVICE_CLOSING','客户端连接正在正常收尾，未受理新请求');
    const pending=this.callAccepted(tool,args);this.calls.add(pending);
    pending.then(()=>this.calls.delete(pending),()=>this.calls.delete(pending));return pending;
  }
  private async callAccepted(tool:string,args:any):Promise<Reply> {
    if(tool==='environment_inspect') return this.environment();
    if(tool==='session_status') return this.status();
    if(tool==='project_list') return this.projects();
    if(tool==='operation_status') {
      if(!args.reconcile)return this.operation(args);
      // 普通状态查询仍立即响应；真正核对并提交原结果时，与受理及队列提交串行。
      const reconciled=this.admission.then(async()=>{
        const observed=await this.operation({...args,reconcile:false});
        if(observed.status!=='unknown')return observed;
        await this.queue;
        return this.operation(args);
      });
      this.admission=reconciled.catch(()=>{});return reconciled;
    }
    const accepted=this.admission.then(()=>this.accept(tool,args));
    this.admission=accepted.catch(()=>{});
    return accepted;
  }
  private async accept(tool:string,args:any):Promise<Reply> {
    if(this.persistencePoison) throw new DomainError('unknown','PERSISTENCE_ERROR','上次结果持久化失败，工程派发已冻结；请核对原操作');
    await this.store.acquire();
    const ops=await this.store.operations();
    const isolation=await isolationState(this.store);
    const isolatedIds=new Set(isolation.own.flatMap(e=>e.plan.operationIds));
    const requestId=args.requestId || 'read-'+randomUUID();
    const fingerprint=digest(canonical({tool,args}));
    const old=ops.find(o=>o.requestId===requestId);
    if(old) {
      if(old.fingerprint!==fingerprint) throw new DomainError('conflict','REQUEST_ID_REUSED','业务 requestId 已用于不同工具或参数');
      return this.operation({operationId:old.operationId});
    }
    await this.guardPending(tool,args);
    const globalQuery=tool==='library_catalog'||tool==='device_catalog';
    const switching=['project_create','project_open','project_open_copy','project_activate'].includes(tool);
    if(switching && ops.some(o=>o.status==='running'&&this.runningOperations.has(o.operationId)&&!isolatedIds.has(o.operationId)))throw new DomainError('conflict','PENDING_OPERATION','存在本服务运行中或排队操作，不能切换；请先查询本轮原操作');
    let registry;
    try {registry=await this.store.ensureRegistry();}
    catch(e:any) {this.persistencePoison=e.message;throw new DomainError('unknown','REGISTRY_UNAVAILABLE','登记无法确认，保持冻结：'+e.message);}
    const current=registry.projects.find(s=>s.projectId===registry.activeProjectId);
    if(!globalQuery)await assertNotIsolated(this.store,args.projectId,[args.sourcePath,args.projectPath].filter(Boolean));
    if(!switching&&!globalQuery && (!current || current.projectId!==args.projectId))
      throw new DomainError('conflict','PROJECT_NOT_ACTIVE','请求工程不是活动工程；请先明确激活目标，再使用其真实身份');
    const op:Operation={schemaVersion:1,registryVersion:1,operationId:randomUUID(),requestId,tool,args,fingerprint,status:'running',ownerPid:process.pid,startedAt:new Date().toISOString(),
      ownerIdentity:await ownProcessIdentity(),
      ...(switching?{activation:{previousActiveProjectId:registry.activeProjectId,revision:registry.revision}}:
        globalQuery&&!(tool==='library_catalog'&&current?.sessionMode==='resident')?{}:{project:current})};
    try {await this.publishProgress(op);} // 持久化先于队列派发和工程修改。
    catch(e:any) {
      this.persistencePoison=e.message || String(e);
      return {...this.operationReply(op,'unknown','原请求登记无法可靠发布，未派发，后续工程操作已冻结'),error:{code:'PERSISTENCE_ERROR',message:this.persistencePoison!}};
    }
    this.ownedOperations.add(op.operationId);this.runningOperations.add(op.operationId);
    const execution=this.queue.then(async()=> {
      let result:Reply;
      let rejectedBeforeDispatch=false;
      try {
        if(this.persistencePoison) throw new DomainError('failed','NOT_DISPATCHED','前一结果持久化失败，本排队操作未派发');
        await this.guardPending(tool,args,op.operationId,op.project);
        result=await this.execute(op);
      } catch(e:any) {
        rejectedBeforeDispatch=e instanceof ResidentRejectedBeforeDispatch;
        result={...reply(e instanceof DomainError?e.status:(op.bridge?'unknown':'failed'),e.message || String(e)),error:{code:e.code || 'EXECUTION_ERROR',message:e.message || String(e)}};
      }
      // 提交失败不可改写为一次“执行失败”；保留原桥接结果，重启后只核对原操作。
      await this.finish(op,result,rejectedBeforeDispatch);
      return op.response!;
    }).catch((e:any)=> {
      this.persistencePoison=e.message || String(e);
      console.error('操作记录发布失败，保持冻结：',this.persistencePoison);
      return {...this.operationReply(op,'unknown','操作结果无法可靠持久化，已冻结后续派发'),error:{code:'PERSISTENCE_ERROR',message:this.persistencePoison!}};
    });
    execution.finally(()=>this.runningOperations.delete(op.operationId)).catch(()=>{});
    this.queue=execution;
    return Promise.race([execution,new Promise<Reply>(resolve=> {
      const timer=setTimeout(()=>resolve(this.operationReply(op,'running','请求已持久化，正在执行；仅用 operation_status 查询此 operationId。不要同时查询 session_status 或 project_list')),this.config.responseWaitMs);
      execution.finally(()=>clearTimeout(timer)).catch(()=>{});
    })]);
  }
  private async clearReconciledPoison() {
    if(!this.persistencePoison)return;
    const scope=await isolationState(this.store),isolated=new Set(scope.own.flatMap(e=>e.plan.operationIds));
    if(!(await this.store.operations()).some(o=>!isolated.has(o.operationId)&&(o.status==='running'||o.status==='unknown'))) {
      await this.store.registry();this.persistencePoison=undefined;
    }
  }
  private async isolatedObservation(op:Operation):Promise<Reply|undefined> {
    await maintenanceGuard();
    const state=await isolationState(this.store);
    if(state.own.some(e=>e.plan.operationIds.includes(op.operationId)))
      return op.response ?? this.operationReply(op,op.status,'原操作已正式隔离；仅观察原记录，不核对提交或派发');
  }
  private async reconcileNative(op:Operation) {
    const isolated=await this.isolatedObservation(op);
    if(isolated)return isolated;
    // A known runtime observer fault is durable in the operation even if its
    // supplemental diagnostic failed to publish. A later clean receipt cannot
    // erase that first fault after service restart; no replay or repair here.
    if(op.response?.error?.code==='EXIT_OBSERVER_FAILED')return op.response;
    return this.adapter.reconcile(op.bridge!.directory,{operationId:op.operationId,requestId:op.requestId,
      requestFingerprint:op.fingerprint,launchId:op.bridge!.launchId});
  }
  private async executeNative(op:Operation,request:BridgeRequest,directory:string,onStart:(pid:number)=>Promise<void>) {
    try {
    if(request.projectPath){
      const files=await targetFiles([...new Set([request.projectPath,...(op.project?[op.project.sourcePath,op.project.workingPath]:[])])]);
      const actual=files.filter(f=>f.fileId&&f.realPath);
      if(actual.length){op.dispatchFiles=actual;try{await this.store.saveOp(op);}catch(e:any){this.persistencePoison=e.message??String(e);throw new DomainError('unknown','PERSISTENCE_ERROR',this.persistencePoison!);}}
    }
    // Last check is in the actual launch path, after planning and file guards.
    await this.guardPending(op.tool,op.args,op.operationId,op.project);
    }catch(e:any){if(e instanceof DomainError&&(e.status!=='unknown'||e.code==='PERSISTENCE_ERROR'))throw e;const error=new DomainError('conflict','NOT_DISPATCHED','未调用原生入口：'+(e.message??String(e)));Object.assign(error,{cause:e});throw error;}
    return this.adapter.execute({...request,requestId:op.requestId,requestFingerprint:op.fingerprint},directory,
      async(pid,evidence)=>{
        if(evidence)op.bridge!.launchId=evidence.binding.launchId;
        await onStart(pid);
      });
  }
  private async finish(op:Operation,result:Reply,rejectedBeforeDispatch=false) {
    const isolated=await this.isolatedObservation(op);
    if(isolated){op.response=isolated;return;}
    const response={...result,operationId:op.operationId,requestId:op.requestId};
    // Reobserving identical terminal evidence is not a new completion.
    if(op.status===result.status&&op.finishedAt&&canonical(op.response)===canonical(response))return;

    let statusBefore:Registry|undefined,statusAfter:Registry|undefined;
    if(op.tool==='project_open'&&op.resident&&op.status==='running'&&result.status==='succeeded'&&this.ownedOperations.has(op.operationId)) {
      try{statusBefore=await this.store.registry();}
      catch(cause){diagnosticStderr({kind:'status-open-witness-unavailable',operationId:op.operationId,error:errorDetails(cause)});}
    }
    const switching=['project_create','project_open','project_open_copy','project_activate'].includes(op.tool);
    if(op.tool==='project_create'&&result.status==='succeeded') {
      op.project=await createdSession(this.store,op,result);
      await this.store.saveOp(op);
    }
    if(switching && result.status==='succeeded') {
      const session={...await this.originalProject(op)};
      session.applications=result.data?.applications as any[];
      const chosen=op.args.applicationId || session.applicationId || (session.applications?.length===1?session.applications[0].applicationId:undefined);
      if(!chosen && session.applications?.length===0 && result.data?.poolBuildAvailable===true) {
        session.applicationId=null; session.targetKind='pool';
      } else if(chosen && !session.applications?.some(x=>x.applicationId===chosen)) {
        result={...reply('conflict','指定 Application 不存在；原活动工程保留',{applications:session.applications,workingPath:session.workingPath}),error:{code:'APPLICATION_NOT_FOUND',message:'指定 Application 不存在'}};
      } else if(!chosen) {
        result={...reply('conflict','存在多个或没有 Application；请根据真实候选选择，原活动工程保留',{applications:session.applications,workingPath:session.workingPath}),error:{code:'APPLICATION_SELECTION_REQUIRED',message:'需要选择精确 Application'}};
      } else {
        session.applicationId=chosen;
        session.targetKind='application';
      }
      if(result.status==='succeeded') {
        // 旧格式 open 的恢复仅允许指向原已登记项，不推断新工程。
        if(!op.activation) {const r=await this.store.registry();op.activation={previousActiveProjectId:r.activeProjectId,revision:r.revision};}
        session.snapshot=result.data?.snapshot as string;session.diskHash=result.data?.diskHash as string;
        if(op.resident)session.residentVersion=result.data?.residentVersion as string;
        const applicable=op.resident?residentBuildApplies(session,result.data):buildApplies(session,session);
        if(session.lastBuild && !applicable)delete session.lastBuild;
        session.buildApplicable=applicable;session.lastStateOperationId=op.operationId;
        const committed=await this.store.activate(session,op);
        // Reconstruct only the already-verified activate transition; arbitrary
        // concurrent registry changes cannot become a trusted completion image.
        if(statusBefore)try {
          const r=structuredClone(statusBefore);
          if(r.revision===op.activation.revision&&r.activeProjectId===op.activation.previousActiveProjectId&&r.lastTransitionOperationId!==op.operationId){
            const i=r.projects.findIndex(p=>p.projectId===committed.projectId);
            if(i<0)r.projects.push(committed);else r.projects[i]=committed;
            if(committed.editMode==='direct')r.version=2;
            r.activeProjectId=committed.projectId;r.revision++;r.lastTransitionOperationId=op.operationId;statusAfter=r;
          }
        }catch(cause){statusBefore=undefined;diagnosticStderr({kind:'status-open-witness-unavailable',operationId:op.operationId,error:errorDetails(cause)});}
        result={...result,data:{...result.data,projectPath:committed.workingPath,editMode:committed.editMode||'copy',session:committed,
          reused:op.tool==='project_activate'||(await this.store.operations()).some(o=>o.operationId!==op.operationId&&o.status==='succeeded'&&o.project?.projectId===committed.projectId)}};
      }
    }
    if(!switching && op.tool!=='project_compare' && result.status==='succeeded' && op.project) {
      await this.store.ensureRegistry();
      const r=await this.store.registry();const s=r.projects.find(p=>p.projectId===op.project!.projectId);
      if(!s)throw new DomainError('unknown','PROJECT_RECORD_MISSING','无法提交原工程结果');
      if(s.lastStateOperationId!==op.operationId) {
        const track=op.resident&&this.statusProgress?.id===op.operationId;
        if(track)statusBefore=structuredClone(r);
        const residentWrite=op.resident&&(['pou_create','declaration_create','method_create','property_create','code_apply_change','folder_create','object_move','task_config_update','task_create','task_call_append','task_call_replace','library_reference_add','library_placeholder_resolve','library_placeholder_clear'].includes(op.tool)||op.tool==='variable_edit'&&residentVariableCommands.has(op.args.action));
        if(residentWrite){
          await this.store.acquire(s.sourcePath);
          await assertNotIsolated(this.store,s.projectId,[s.sourcePath,s.workingPath]);
          await this.guardPending(op.tool,op.args,op.operationId,s);
          const original=await readJson(path.join(op.bridge!.directory,'saved-registration-before.json'));
          const channel=await readJson(path.join(op.bridge!.directory,'saved-channel-accepted.json'));
          verifyRegistrationPreserved(original,await savedRegistryBinding(this.store,s),result.data?.saved===true?channel?.afterDisk:original?.image);
        }
        if(op.tool==='project_build')s.lastBuild={operationId:op.operationId,...result.data};
        if(result.data?.snapshot)s.snapshot=result.data.snapshot as string;
        if(result.data?.diskHash)s.diskHash=result.data.diskHash as string;
        if(op.resident)s.residentVersion=result.data?.residentVersion as string;
        if(result.data?.taskConfigurationVersion)s.taskConfigurationVersion=result.data.taskConfigurationVersion as string;
        s.buildApplicable=op.resident?residentBuildApplies(s,result.data):buildApplies(s,s);
        s.lastStateOperationId=op.operationId;await this.store.saveSession(s);
        // saveSession writes this session and increments the registry revision.
        if(track)statusAfter={...r,revision:r.revision+1};
        if(residentWrite&&result.data?.saved===true)await fs.writeFile(path.join(op.bridge!.directory,'saved-registration-committed.json'),JSON.stringify({operationId:op.operationId,requestId:op.requestId,projectId:s.projectId,sessionId:s.sessionId,sourceHash:s.sourceHash,diskHash:s.diskHash,residentVersion:s.residentVersion,receiptHash:residentHash(result.data?.saveReceipt),buildApplicable:s.buildApplicable}),{flag:'wx'});
      }
    }
    op.status=result.status; op.finishedAt=new Date().toISOString();
    op.response={...result,operationId:op.operationId,requestId:op.requestId};
    await this.store.saveOp(op);
    if(statusBefore&&statusAfter&&op.status==='succeeded'&&this.statusProgress?.id===op.operationId)try {
      this.statusProgress.completion={operation:digest(canonical(op)),
        beforeRegistry:canonical(statusBefore),afterRegistry:canonical(statusAfter)};
    }catch(cause){diagnosticStderr({kind:'status-open-witness-unavailable',operationId:op.operationId,error:errorDetails(cause)});}
    // 失败的新目标只释放自己的临时源锁；不释放服务锁或已登记工程的锁。unknown 原锁保留。
    if(!op.resident && switching && !['succeeded','unknown'].includes(result.status) && op.project &&
      !(await this.store.registry()).projects.some(s=>pathKey(s.sourcePath)===pathKey(op.project!.sourcePath)))
      await this.store.releaseSource(op.project.sourcePath);
    if(op.tool==='project_create'&&op.creation&&!['succeeded','unknown'].includes(result.status)&&
      !(await this.store.registry()).projects.some(s=>pathKey(s.workingPath)===pathKey(op.creation!.projectPath)))
      await this.store.releaseSource(op.creation.projectPath);
    if(rejectedBeforeDispatch){
      this.shutdownCompleted.set(op.operationId,{operation:canonical(op),rejectedBeforeDispatch:true});
    }else if(op.resident&&op.status==='succeeded'&&this.ownedOperations.has(op.operationId)&&op.bridge){
      // This cache is only an EOF optimization. Business verification and the
      // original result have already committed; cache failure must not alter
      // that result, poison admission, or repeat a native action/save.
      try {
        const image=await shutdownImage(op.bridge.directory),registry=await this.store.registry();
        const current=registry.projects.find(s=>s.projectId===registry.activeProjectId);
        if(!current||current.sessionMode!=='resident')throw Error('No active resident registry for shutdown evidence');
        const disk=canonical(await residentDisk(current.workingPath));
        this.shutdownCompleted.set(op.operationId,{operation:canonical(op),image});
        this.shutdownLast={registry:canonical(registry),file:current.workingPath,disk};
      }catch(cause){
        if(!this.shutdownFailure){
          this.shutdownFailure=Object.assign(new Error('Shutdown evidence cache failed after completed operation',{cause}),
            {code:'SHUTDOWN_CACHE_UNCONFIRMED',operationId:op.operationId});
          diagnosticStderr({kind:'shutdown-cache-failed',operationId:op.operationId,error:errorDetails(this.shutdownFailure),original:errorDetails(cause)});
        }
      }
    }
  }
  private async bridge(op:Operation,command:string,session:Session,args:any,savedReopen?:BridgeRequest['fileGuard']):Promise<Reply> {
    await maintenanceGuard();await assertNotIsolated(this.store,session.projectId,[session.sourcePath,session.workingPath]);
    if(session.sessionMode==='resident')return this.residentBridge(op,command,session,args,savedReopen);
    const direct=session.editMode==='direct';
    if(direct)await guardDirect(this.store,session);
    op.bridge={directory:this.store.file('ipc/'+op.operationId)};
    await this.store.saveOp(op);
    const result=await this.executeNative(op,{operationId:op.operationId,command,projectPath:session.workingPath,args,
      ...(direct&&S5B_PROMPT_STAGES[op.tool]?{promptPolicy:'library-info-open-stages-v2' as const,
        promptStages:[...S5B_PROMPT_STAGES[op.tool]]}:{}),
      ...(direct?{fileGuard:{expectedDiskHash:session.diskHash!,mode:'direct' as const}}:{})},op.bridge.directory,async pid=> {
      op.bridge!.pid=pid; await this.store.saveOp(op);
    });
    this.validateDirect(result,session);
    const parsed=this.prepareResult(op,replySchema.parse(result));
    await this.validateCallEvidence(op,parsed,session);
    return boundNativeReply(parsed);
  }
  private async residentBridge(op:Operation,command:string,s:Session,args:any,savedReopen?:BridgeRequest['fileGuard']):Promise<Reply> {
    if(!this.adapter.executeResident)throw new DomainError('unsupported','RESIDENT_ADAPTER_UNAVAILABLE','此适配器没有常驻实现，不回落批处理');
    const owned=this.adapter.residentOwned?.()===true;
    if(command!=='inspect'&&!owned)throw new DomainError('conflict','RESIDENT_RECONNECT_UNSUPPORTED','原常驻会话不属于本服务；不重开或接管');
    if(command==='inspect'&&!owned)await guardDirect(this.store,s);
    await this.store.acquire(s.sourcePath);
    if(pathKey(await fs.realpath(s.workingPath))!==pathKey(s.directPath!))throw new DomainError('conflict','PROJECT_PATH_CHANGED','工程路径身份变化');
    await this.guardPending(op.tool,op.args,op.operationId,s);
    op.resident=true;op.bridge={directory:this.store.file('ipc/'+op.operationId)};
    op.dispatchFiles=await targetFiles([s.workingPath]);await this.publishProgress(op);
    const binding=residentSaveCommands.has(command)?await savedRegistryBinding(this.store,s):undefined;
    if(binding){await fs.mkdir(op.bridge.directory,{recursive:true});await fs.writeFile(path.join(op.bridge.directory,'saved-registration-before.json'),JSON.stringify(binding,null,2),{flag:'wx'});}
    const residentLeases=await Promise.all([this.store.file('service.lock'),this.store.sourceLock(s.sourcePath)].map(async p=>({path:p,sha256:digest(await fs.readFile(p))})));
    const raw=await this.adapter.executeResident({operationId:op.operationId,requestId:op.requestId,requestFingerprint:op.fingerprint,command,projectPath:s.workingPath,...(savedReopen?{fileGuard:savedReopen}:{}),args:{...args,residentLeases}},op.bridge.directory,async(pid,launchId)=>{
      op.bridge!.launchId=launchId;
      if(pid!==undefined)op.bridge!.pid=pid;
      await this.publishProgress(op);
    },op.ownerIdentity);
    if(binding&&raw.status==='succeeded'){
      await this.store.acquire(s.sourcePath);await assertNotIsolated(this.store,s.projectId,[s.sourcePath,s.workingPath]);
      await this.guardPending(op.tool,op.args,op.operationId,s);
      const after=await savedRegistryBinding(this.store,s),channel=await readJson(path.join(op.bridge.directory,'saved-channel-accepted.json'));
      await fs.writeFile(path.join(op.bridge.directory,'saved-registration-after.json'),JSON.stringify(after,null,2),{flag:'wx'});
      verifyRegistrationPreserved(binding,after,raw.data?.saved===true?channel?.afterDisk:binding.image);
    }
    // Keep the verified native result in the lifecycle record. toolOutput
    // bounds the structure page on both the initial call and status reads.
    const result=replySchema.parse(raw);
    // The optional reopened:true field describes the batch save/reopen lifecycle.
    if((command==='task_create'||command==='task_call_append'||command==='task_call_replace'||command==='clear_placeholder')&&result.data)delete result.data.reopened;
    if(command==='libraries'&&result.status==='succeeded')return residentLibraryPage(result,args);
    if(command==='catalog'&&result.status==='succeeded')return residentCatalogPage(result,args);
    return command==='tasks'?taskResult(result,args):result;
  }
  private publishTaskCallEvidence(file:string,value:unknown) {return atomicJson(file,value);}
  private async validateCallEvidence(op:Operation,parsed:Reply,session?:Session) {
    if(op.tool==='library_placeholder_clear'&&parsed.status==='succeeded'){
      const directory=path.join(op.bridge!.directory,'placeholder-clear-service',randomUUID()),publicationErrors:any[]=[];
      const publish=async(name:string,value:unknown)=>{
        try{await atomicJson(path.join(directory,name),value);}catch(e:any){publicationErrors.push({file:name,error:{name:e.name,message:e.message,stack:e.stack}});}
      };
      await publish('observed.json',{operationId:op.operationId,requestId:op.requestId,result:parsed});
      let primary:any,checks:any;
      try{
        this.validateEvidence(op,parsed,session);
        checks=validateClearResult(parsed.data,op.args,session,path.join(op.bridge!.directory,'checkpoint.project'));
      }
      catch(e){primary=e;}
      await publish('verification.json',{status:primary||publicationErrors.length?'failed':'succeeded',checks,
        primaryException:primary?{name:primary.name,message:primary.message,stack:primary.stack}:undefined,publicationErrors});
      if(primary){if(publicationErrors.length)primary.message+='; diagnostic publication failed: '+JSON.stringify(publicationErrors);throw primary;}
      if(publicationErrors.length)throw new DomainError('unknown','PLACEHOLDER_CLEAR_PUBLICATION_FAILED',JSON.stringify(publicationErrors));
      return;
    }
    if(!['task_call_append','task_call_replace'].includes(op.tool)||parsed.status!=='succeeded')
      return this.validateEvidence(op,parsed,session);
    const directory=path.join(op.bridge!.directory,'task-call-service',randomUUID()),publicationErrors:any[]=[];
    const errorInfo=(e:any)=>({name:e?.name,message:e?.message,code:e?.code,stack:e?.stack});
    const publish=async (name:string,value:unknown)=>{
      try{await this.publishTaskCallEvidence(path.join(directory,name),value);}
      catch(e){publicationErrors.push({file:name,error:errorInfo(e)});}
    };
    // Preserve the exact received snapshots before any validation/derived result fields.
    await publish('task-call-service-observed.json',{operationId:op.operationId,requestId:op.requestId,result:parsed});
    let primary:any,checks:any;
    try{
      const d=parsed.data as any,expected=structuredClone(d.before);
      const target=expected?.tasks?.filter((t:any)=>t.taskId===op.args.taskId);
      if(target?.length===1&&Array.isArray(target[0].rawCalls)){
        if(op.tool==='task_call_append')target[0].rawCalls.push([d.program?.path?.at(-1),'']);
        else target[0].rawCalls[op.args.expectedCallOrder]=[d.program?.path?.at(-1),op.args.expectedCall?.[1]];
        const stage=op.tool==='task_call_append'?'afterAppend':'afterReplace';
        checks={expected,[stage]:taskCallInventoryDifference(expected,d[stage])??null,
          after:taskCallInventoryDifference(expected,d.after)??null};
      }
      this.validateEvidence(op,parsed,session);
    }catch(e){primary=e;}
    await publish('task-call-service-verification.json',{operationId:op.operationId,requestId:op.requestId,
      status:primary||publicationErrors.length?'failed':'succeeded',checks,
      primaryException:primary?errorInfo(primary):undefined,publicationErrors});
    if(primary){
      // Publication failure must not replace the first validation exception.
      if(publicationErrors.length)primary.message+='; diagnostic publication failed: '+JSON.stringify(publicationErrors);
      throw primary;
    }
    if(publicationErrors.length)throw new DomainError('unknown','TASK_CALL_EVIDENCE_PUBLICATION_FAILED',
      '任务调用核对证据发布失败，保持冻结；'+JSON.stringify(publicationErrors));
  }
  private validateDirect(result:Reply,session:Session) {
    if(session.editMode!=='direct'||result.status!=='succeeded')return;
    const e=result.data?.directFileEvidence as any;
    if(!e||e.expectedDiskHash!==session.diskHash||e.beforeDiskHash!==session.diskHash||e.exclusiveProbe!==true||pathKey(e.projectPath||'')!==pathKey(session.workingPath))
      throw new DomainError('unknown','DIRECT_EVIDENCE_INVALID','直接工程的版本/原生占用检查证据无法确认，保持冻结');
  }
  private prepareResult(op:Operation,result:Reply):Reply {
    if(op.tool==='library_catalog')return catalogResult(result,op.args);
    if(op.tool==='io_mapping_inspect')return ioMappingPage(result,op.args);
    if(op.tool==='device_catalog')return deviceCatalogResult(result,op.args);
    if(op.tool==='variable_edit'&&result.status==='succeeded'&&(op as any).variableOriginal){
      const before=(op as any).variableOriginal;
      const type=(op as any).variableTypeOriginal;
      const plan=isMemberInitializerAction(op.args.action)?
        planMemberInitializerEdit(before.declaration,type.declaration,before.path.at(-1),type.path.at(-1),op.args):
        planVariableEdit(before.declaration,before.objectType,before.path.at(-1),op.args,(op as any).variableDirectChildNames);
      return {...result,data:{...result.data,editEvidence:{action:op.args.action,name:op.args.name,
        ...(op.args.section?{section:op.args.section}:{}),
        ...(type?{memberName:op.args.memberName,typeObjectId:type.objectId,typeContentHash:type.contentHash,fieldType:(plan as ReturnType<typeof planMemberInitializerEdit>).fieldType}:{}),
        range:plan.range,before:plan.before,after:plan.after,
        ...('typeRange' in plan?{typeRange:plan.typeRange,beforeType:plan.beforeType,afterType:plan.afterType}:{})}}};
    }
    if(['folder_create','object_move'].includes(op.tool))return organizationResult(result,op.args,op.tool);
    if(op.tool==='variable_inspect')return variableResult(result,op.args);
    if(op.tool==='variable_usages')return variableUsagesResult(result,op.args);
    if(op.tool==='project_compare')return captureReply(result,op.args,op.project!);
    return op.tool==='project_search'?searchResult(result,op.args):op.tool==='task_inspect'?taskResult(result,op.args):
      ['project_structure','device_inspect','library_inspect'].includes(op.tool)?nativeInventoryResult(result,op.args,op.tool):result;
  }
  private validateEvidence(op:Operation,parsed:Reply,session?:Session) {
    const args=op.tool==='variable_edit'?(op as any).effectiveArgs??op.args:op.args;
    const command=({project_search:'search',variable_inspect:'variables',task_inspect:'tasks',task_config_update:'task_update',task_create:'task_create',task_call_append:'task_call_append',task_call_replace:'task_call_replace',library_inspect:'libraries',library_catalog:'catalog',device_catalog:'device_catalog',library_reference_add:'add_library',library_placeholder_resolve:'resolve_placeholder',library_placeholder_clear:'clear_placeholder',project_structure:'structure',io_mapping_inspect:'io_mapping',device_inspect:'device',object_read:'read',pou_create:'create',method_create:'create_method',property_create:'create_property',declaration_create:'create_declaration',code_apply_change:'change',variable_edit:'change',project_build:'build',project_save:'save',object_list:'list',project_open:'inspect',project_open_copy:'inspect',project_activate:'inspect'} as Record<string,string>)[op.tool];
    if(parsed.operationId!==op.operationId) throw new DomainError('unknown','RESULT_ID_MISMATCH','结果编号不一致');
    if(parsed.status==='succeeded') {
      const d=parsed.data;
      const isHash=(v:unknown)=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
      const invalid=()=> { throw new DomainError('unknown','RESULT_CONTRACT_MISMATCH','桥接结果缺少完整证据或与指定对象不匹配'); };
      const persisted=()=>session?.editMode==='direct'?d!.persistedToProject===true:d!.persistedToWorkingCopy===true;
      const declared=(v:any)=> {
        const native:Record<string,string>={gvl:'ffbfa93a-b94d-45fc-a329-229860183b1d',structure:'2db5746d-d284-4425-9f7f-2663a34b0ebc',enum:'2db5746d-d284-4425-9f7f-2663a34b0ebc',array:'2db5746d-d284-4425-9f7f-2663a34b0ebc'};
        const appPath=session?.applications?.find(x=>x.applicationId===args.applicationId)?.path;
        return !!v && v.hasImplementation===false && native[v.objectType]===v.nativeTypeId && v.implementation==='' &&
          args.targetKind!=='pool' && !!appPath && canonical(v.path?.slice(0,-1))===canonical(appPath) &&
          declarationMatches(v.objectType,v.path?.at(-1) || '',v.declaration);
      };
      if(!d) invalid();
      if(command==='clear_placeholder'){
        validateClearResult(d,args,session,path.join(op.bridge!.directory,'checkpoint.project'));
        return;
      }
      if(command==='io_mapping'){
        const io=d as any,e=io.readOnlyEvidence;
        if(!session||io.projectId!==args.projectId||pathKey(io.projectPath)!==pathKey(session.workingPath)||
          io.diskHash!==session.diskHash||e?.unchanged!==true||e.beforeDiskHash!==io.diskHash||
          e.afterCloseDiskHash!==io.diskHash||e.postExitDiskHash!==io.diskHash||!isHash(io.version))invalid();
      }
      if(command==='device_catalog'){
        if(!isHash(d!.version)||d!.projectOpened!==false||d!.firmwareStatus!=='not-read'||!Array.isArray(d!.entries)||!d!.scope||
          (args.detail?d!.detailVerified!==true||d!.entries.length!==1:!d!.page))invalid();
      }
      if(command==='catalog'){
        if(!isHash(d!.catalogVersion)||d!.identityScheme!=='installed-libraries-v1'||!Array.isArray(d!.entries)||!d!.page||!d!.scope)invalid();
        return;
      }
      if(command==='add_library'){
        const before=d!.before as any,after=d!.after as any;
        if(d!.projectId!==args.projectId||d!.applicationId!==args.applicationId||d!.managerId!==args.managerId||
          d!.installedIdentity!==args.installedIdentity||d!.catalogVersion!==args.expectedCatalogVersion||
          d!.beforeReferenceVersion!==args.expectedReferenceVersion||!before||!after||
          before.projectId!==args.projectId||after.projectId!==args.projectId||
          before.applicationId!==args.applicationId||after.applicationId!==args.applicationId||
          !completeLibraryInventory(before)||!completeLibraryInventory(after)||
          before.referenceVersionScheme!==LIB_CONFIG_SCHEME||after.referenceVersionScheme!==LIB_CONFIG_SCHEME||
          libraryConfigurationVersion(before)!==args.expectedReferenceVersion||
          libraryConfigurationVersion(after)!==d!.referenceVersion||!isHash(d!.diskHash)||!isHash(d!.snapshot))invalid();
        if(d!.changed===true){
          const added=(d!.addedReference as any),old=(before.references as any[]),now=(after.references as any[]);
          const installed=d!.installed as any,nativeIdentity=installed&&Object.fromEntries(
            ['displayName','company','title','version','defaultNamespace','repositoryFile'].map(k=>[k,installed[k]]));
          if(!added||!d!.reopened||!persisted()||d!.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project')||
            installed?.identity!==args.installedIdentity||canonical(d!.nativeBeforeSave)!==canonical(nativeIdentity)||
            canonical(d!.nativeAfterReopen)!==canonical(nativeIdentity)||
            canonical(before.managers.map((m:any)=>({managerId:m.managerId,path:m.path,nativeTypeId:m.nativeTypeId})))!==
              canonical(after.managers.map((m:any)=>({managerId:m.managerId,path:m.path,nativeTypeId:m.nativeTypeId})))||
            now.length!==old.length+1||now.filter((r:any)=>r.managerId===args.managerId&&r.rawFields.name===(d!.installed as any)?.displayName).length!==1||
            added.rawFields.namespace!==args.expectedNamespace||added.rawFields.is_managed!==true||added.rawFields.is_placeholder!==false||
            canonical(now.filter((r:any)=>r.index!==added.index))!==canonical(old)||
            canonical(now.find((r:any)=>r.index===added.index))!==canonical(added)||
            d!.diskHash===args.expectedDiskHash)invalid();
          d!.buildApplicable=false;
        } else if(d!.changed===false){
          if(d!.noOp!==true||d!.reopened!==false||d!.diskHash!==args.expectedDiskHash||
            d!.referenceVersion!==args.expectedReferenceVersion||canonical(before)!==canonical(after))invalid();
          d!.buildApplicable=buildApplies(session,d)===true;
        } else invalid();
      }
      if(command==='resolve_placeholder'){
        const before=d!.before as any,after=d!.after as any;
        const complete=(v:any)=>completePlaceholderInventory(v)&&v.referenceVersionScheme===LIB_CONFIG_SCHEME&&
          v.configurationVersion===libraryConfigurationVersion(v)&&v.placeholderVersionScheme===LIB_PLACEHOLDER_SCHEME&&
          v.placeholderConfigurationVersion===placeholderConfigurationVersion(v);
        if(d!.projectId!==args.projectId||d!.applicationId!==args.applicationId||d!.managerId!==args.managerId||
          d!.placeholderReferenceId!==args.placeholderReferenceId||d!.installedIdentity!==args.installedIdentity||
          d!.catalogVersion!==args.expectedCatalogVersion||!complete(before)||!complete(after)||
          before.configurationVersion!==args.expectedReferenceVersion||
          before.placeholderConfigurationVersion!==args.expectedPlaceholderVersion||
          d!.beforePlaceholderVersion!==args.expectedPlaceholderVersion||
          d!.placeholderVersion!==after.placeholderConfigurationVersion||
          !isHash(d!.snapshot)||!isHash(d!.diskHash))invalid();
        const old=(before.references as any[]),now=(after.references as any[]);
        const target=old.filter(r=>r.managerId===args.managerId&&r.rawFields.id===args.placeholderReferenceId);
        const next=now.filter(r=>r.managerId===args.managerId&&r.rawFields.id===args.placeholderReferenceId);
        if(target.length!==1||next.length!==1||old.length!==now.length||
          canonical(before.managers)!==canonical(after.managers)||
          old.some((r,i)=>r.rawFields.id!==now[i].rawFields.id||r.managerId!==now[i].managerId||r.order!==now[i].order||
            (r!==target[0]&&canonical(r)!==canonical(now[i]))))invalid();
        const allowed=new Set(['explicit_redirection','is_redirected','effective_resolution','resolution_info']);
        if(target[0].rawFields.is_placeholder!==true||target[0].rawFields.is_managed!==false||
          target[0].rawFields.system_library!==false||
          target[0].rawFields.explicit_redirection!==args.expectedExplicitRedirection||
          Object.keys(target[0].rawFields).some(k=>!allowed.has(k)&&target[0].rawFields[k]!==next[0].rawFields[k]))invalid();
        if(d!.changed===true){
          if(!d!.reopened||!persisted()||d!.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project')||
            d!.diskHash===args.expectedDiskHash||d!.placeholderVersion===args.expectedPlaceholderVersion||
            next[0].rawFields.explicit_redirection!==(d!.installed as any)?.displayName||
            next[0].rawFields.is_redirected!==true||next[0].rawFields.effective_resolution!==(d!.installed as any)?.displayName||
            canonical(d!.targetBefore)!==canonical(target[0])||canonical(d!.targetAfter)!==canonical(next[0]))invalid();
          d!.buildApplicable=false;
        } else if(d!.changed===false){
          if(d!.noOp!==true||d!.reopened!==false||d!.diskHash!==args.expectedDiskHash||
            canonical(before)!==canonical(after)||
            target[0].rawFields.explicit_redirection!==(d!.installed as any)?.displayName||
            target[0].rawFields.effective_resolution!==(d!.installed as any)?.displayName)invalid();
          d!.buildApplicable=buildApplies(session,d)===true;
        } else invalid();
      }
      if(['folder_create','object_move'].includes(op.tool)){
        if(d!.structuralEvidence===undefined||!isHash(d!.structureVersion)||!isHash(d!.snapshot)||!isHash(d!.diskHash)||
          d!.changed===true&&(!persisted()||d!.reopened!==true||d!.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project'))||
          d!.changed===false&&(d!.noOp!==true||d!.diskHash!==args.expectedDiskHash))invalid();
        d!.buildApplicable=d!.changed===true?false:buildApplies(session,d);
      }
      if(op.tool==='project_compare') {
        if(args.mode!=='capture'||!session||d!.mode!=='capture'||(d!.snapshot as any)?.evidence?.operationId!==op.operationId)invalid();
        return;
      }
      if(op.tool==='variable_usages') {
        const result=variableUsagesDataSchema.safeParse(d);
        if(!result.success||!session)invalid();
        if(!result.success||!session)return;
        const usage=result.data,e=usage.readOnlyEvidence;
        if(usage.projectId!==session.projectId||usage.applicationId!==args.applicationId||
          canonical(usage.applicationPath)!==canonical(session.applications?.find(x=>x.applicationId===args.applicationId)?.path)||
          pathKey(usage.projectPath)!==pathKey(session.workingPath)||usage.diskHash!==session.diskHash||!e.unchanged||
          e.beforeDiskHash!==usage.diskHash||e.afterCloseDiskHash!==usage.diskHash||e.postExitDiskHash!==usage.diskHash)invalid();
      }
      if(['search','variables','tasks','structure','device','libraries'].includes(command)) {
        const wide=command==='structure'||command==='device';
        const schema=command==='variables'?variableDataSchema:command==='search'?searchDataSchema:command==='tasks'?taskDataSchema:command==='structure'?structureDataSchema:command==='libraries'?libraryDataSchema:deviceDataSchema;
        if(!schema.safeParse(d).success || d!.projectId!==args.projectId || (!wide&&(d!.applicationId!==args.applicationId || d!.targetKind!==(args.targetKind || 'application'))) ||
          !session || pathKey(d!.projectPath as string)!==pathKey(session.workingPath))invalid();
        const e=d!.readOnlyEvidence as any;
        if(e?.unchanged!==true || e.beforeDiskHash!==session!.diskHash || e.afterCloseDiskHash!==e.beforeDiskHash || e.postExitDiskHash!==e.beforeDiskHash || d!.diskHash!==e.beforeDiskHash)invalid();
        if(command==='search'&&(d!.query!==args.query || d!.caseSensitive!==args.caseSensitive ||
          d!.matchMode!==undefined&&d!.matchMode!==(args.matchMode??'literal') || (args.expectedVersion&&d!.version!==args.expectedVersion) ||
          (d!.readOrigin as any)?.kind==='recorded-inventory'&&((d!.pageFileEvidence as any)?.beforeDiskHash!==e.beforeDiskHash||(d!.pageFileEvidence as any)?.afterDiskHash!==e.beforeDiskHash)))invalid();
        if((wide||command==='libraries'||command==='variables') && (args.expectedVersion&&d!.version!==args.expectedVersion || command==='device'&&(d!.device as any)?.objectId!==args.deviceId ||
          (d!.readOrigin as any)?.kind==='recorded-inventory'&&((d!.pageFileEvidence as any)?.beforeDiskHash!==e.beforeDiskHash||(d!.pageFileEvidence as any)?.afterDiskHash!==e.beforeDiskHash)))invalid();
      }
      if(command==='inspect' && (!Array.isArray(d!.applications) || !isHash(d!.snapshot) || !isHash(d!.diskHash) ||
        typeof d!.projectPath!=='string' || !session || pathKey(d!.projectPath as string)!==pathKey(session.workingPath))) invalid();
      if(command==='list' && (!Array.isArray(d!.objects) || typeof d!.complete!=='boolean' || typeof d!.total!=='number')) invalid();
      if(command==='read'||command==='change') {
        if(d!.objectId!==args.objectId || d!.applicationId!==args.applicationId || typeof d!.declaration!=='string' || typeof d!.implementation!=='string' || codeHash(d!.declaration as string,d!.implementation as string)!==d!.contentHash) invalid();
        if((d!.hasImplementation===false || ['gvl','structure','enum','array'].includes(d!.objectType as string)) && !declared(d)&&!(d!.objectType==='property'&&propertyEvidence(d)))invalid();
        if(command==='change' && ((args.objectType && d!.objectType!==args.objectType) || (args.implementation===undefined && !declared(d)) ||
          d!.contentHash!==codeHash(args.declaration,args.implementation ?? '') || !isHash(d!.snapshot) || !isHash(d!.diskHash) || !persisted() || d!.reopened!==true)) invalid();
        if(d!.objectType==='method'&&(d!.nativeTypeId!=='f8a58466-d7f6-439f-bbb8-d4600e41d099'||d!.hasImplementation!==true||typeof d!.parentId!=='string'||canonical(d!.parentPath)!==canonical((d!.path as string[])?.slice(0,-1))||d!.methodMetadataSource!=='native-method-type-parent-and-declaration-header'||!methodDeclarationMatches((d!.path as string[])?.at(-1)??'',d!.declaration as string,d!.methodReturnType as string,d!.access as string)||command==='change'&&(args.objectType!=='method'||args.parentId!==d!.parentId)))invalid();
        if(['property','property_get','property_set'].includes(d!.objectType as string)&&(!propertyEvidence(d)||command==='change'&&(!['property_get','property_set'].includes(d!.objectType as string)||args.objectType!==d!.objectType||args.parentId!==d!.propertyId||args.fbId!==d!.fbId||args.expectedPropertyHash!==d!.propertyContentHash||args.expectedAccessorVersion!==d!.accessorVersion||d!.readOnly===false&&!propertyPreservationEvidence(d))))invalid();
        if(op.tool==='variable_edit'){
          const original=(op as any).variableOriginal;
          if(!original||typeof original.declaration!=='string'||typeof original.implementation!=='string'||original.contentHash!==op.args.expectedHash||
            original.objectType!==d!.objectType||original.objectId!==d!.objectId||original.applicationId!==d!.applicationId||
            original.implementation!==d!.implementation)invalid();
          let plan;
          const type=(op as any).variableTypeOriginal;
          try {plan=isMemberInitializerAction(op.args.action)?
            planMemberInitializerEdit(original.declaration,type.declaration,original.path.at(-1),type.path.at(-1),op.args):
            planVariableEdit(original.declaration,original.objectType,original.path.at(-1),op.args,(op as any).variableDirectChildNames);}catch{return invalid();}
          if(plan.declaration!==args.declaration||d!.declaration!==plan.declaration||d!.implementation!==original.implementation)invalid();
          if(type){const e=d!.variableTypeEvidence as any;
            if(!e||e.objectId!==type.objectId||e.applicationId!==type.applicationId||e.contentHash!==type.contentHash||
              e.beforeContentHash!==type.contentHash||e.afterContentHash!==type.contentHash||canonical(e.path)!==canonical(type.path))invalid();}
          if(['add-member-initializer','add-initializer'].includes(op.args.action)){
            const e=d![op.args.action==='add-initializer'?'initializerInsertionEvidence':'memberInsertionEvidence'] as any;
            if(!e||e.startOffset!==plan.range.startOffset||e.endOffset!==plan.range.endOffset||e.text!==plan.after||
              !isHash(e.beforeRawHash)||!isHash(e.afterRawHash)||e.immediateRawHash!==e.afterRawHash||
              e.reopenedRawHash!==e.afterRawHash||e.preservedRawSurroundings!==true)invalid();
          }
          if(op.args.action==='add-initializer'){
            const expected=original.initializerTargetEvidence,e=d!.initializerTargetReadback as any;
            const raw=d!.initializerInsertionEvidence as any;
            if(!raw||!isHash(raw.beforeImplementationRawHash)||raw.immediateImplementationRawHash!==raw.beforeImplementationRawHash||
              raw.reopenedImplementationRawHash!==raw.beforeImplementationRawHash)invalid();
            if(!e||canonical(e.before)!==canonical(expected)||canonical(e.immediate)!==canonical(expected)||canonical(e.reopened)!==canonical(expected))invalid();
            try {initializerTargetEvidence({...d,initializerTargetEvidence:e.reopened},session!.applications!.find(x=>x.applicationId===args.applicationId)!.path,op.args.section);}catch{invalid();}
          }
          const childGuard=(op as any).variableChildGuard;
          if(childGuard){const e=d!.variableChildEvidence as any;
            if(!e||canonical(e.before)!==canonical(childGuard)||canonical(e.after)!==canonical(childGuard))invalid();}
          const parsed=parseDeclaration(d!.declaration as string,d!.objectType as string,(d!.path as string[]).at(-1)!);
          const target=parsed.rows.filter((r:any)=>r.category==='variable'&&r.section===(op.args.section??(d!.objectType==='gvl'?'VAR_GLOBAL':'VAR'))&&r.name.toLowerCase()===op.args.name.toLowerCase());
          if(!parsed.complete||target.length!==1||!isMemberInitializerAction(op.args.action)&&target[0].initializerRaw!==op.args.initializer||
            op.args.action==='set-type'&&target[0].typeRaw.toUpperCase()!==op.args.type)invalid();
        }
      }
      if(command==='create_method'){
        const path_=d!.path as string[],factory=d!.factoryEvidence as any;
        if(d!.objectType!=='method'||d!.nativeTypeId!=='f8a58466-d7f6-439f-bbb8-d4600e41d099'||d!.hasImplementation!==true||d!.applicationId!==args.applicationId||d!.parentId!==args.parentId||d!.beforeParentHash!==args.expectedParentHash||d!.name!==args.name||d!.created!==true||typeof d!.objectId!=='string'||d!.objectId===args.parentId||path_?.at(-1)!==args.name||canonical(path_?.slice(0,-1))!==canonical(d!.parentPath)||!isHash(d!.snapshot)||d!.beforeSnapshot!==args.expectedSnapshot||d!.snapshot===args.expectedSnapshot||!isHash(d!.diskHash)||!persisted()||d!.reopened!==true||d!.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project')||d!.methodMetadataSource!=='native-method-type-parent-and-declaration-header'||!methodDeclarationMatches(args.name,d!.declaration as string,args.returnType,args.access)||d!.methodReturnType!==args.returnType||d!.access!==args.access||d!.contentHash!==codeHash(args.declaration,args.implementation)||codeHash(d!.declaration as string,d!.implementation as string)!==d!.contentHash||d!.creationMethod!=='create_method(name, return_type, ImplementationLanguages.st)'||factory?.parentId!==args.parentId||factory?.objectId!==d!.objectId||factory?.nativeTypeId!==d!.nativeTypeId||!Array.isArray(factory?.embeddedObjectTypes)||!factory.embeddedObjectTypes.includes('3b83b776-fb25-43b8-99f2-3c507c9143fc')||canonical(factory?.arguments)!==canonical([args.name,args.returnType==='void'?'':args.returnType,'cc393387-a21c-4f68-a3e3-84c36951965d']))invalid();
      }
      if(command==='create_property'){
        if(!propertyCreationEvidence(d,args)||d!.applicationId!==args.applicationId||(d!.getter as any)?.applicationId!==args.applicationId||d!.created!==true||d!.beforeParentHash!==args.expectedParentHash||d!.beforeSnapshot!==args.expectedSnapshot||!isHash(d!.snapshot)||d!.snapshot===args.expectedSnapshot||!isHash(d!.diskHash)||!persisted()||d!.reopened!==true||d!.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project')||d!.creationMethod!==(args.propertyMode==='read-write'?'create_property(name, DINT, ImplementationLanguages.st); retain native Get and Set':'create_property(name, DINT, ImplementationLanguages.st); remove only new empty default Set'))invalid();
      }
      if(command==='create_declaration') {
        const expectedPath=[...(session?.applications?.find(x=>x.applicationId===args.applicationId)?.path || []),args.name];
        if(args.objectType==='array' && d!.creationMethod!=="create_dut / DutType.Alias / ARRAY baseType ref: factory.json")invalid();
        if(args.objectType==='enum' && d!.creationMethod!=="create_dut / DutType.Enumeration / baseType='' ref: factory.json")invalid();
        if(!declared(d) || d!.objectType!==args.objectType || d!.applicationId!==args.applicationId || d!.parentId!==args.applicationId || d!.parentId!==args.parentId || d!.name!==args.name ||
          d!.created!==true || typeof d!.objectId!=='string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(d!.objectId) || d!.objectId===args.parentId ||
          canonical(d!.path)!==canonical(expectedPath) || d!.contentHash!==codeHash(args.declaration,'') || codeHash(d!.declaration as string,'')!==d!.contentHash ||
          d!.beforeSnapshot!==args.expectedSnapshot || !isHash(d!.snapshot) || d!.snapshot===d!.beforeSnapshot || !isHash(d!.diskHash) ||
          d!.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project') || !persisted() || d!.reopened!==true) invalid();
      }
      if(command==='create') {
        const expectedPath=[...(session?.applications?.find(x=>x.applicationId===args.applicationId)?.path || []),args.name];
        if(d!.applicationId!==args.applicationId || d!.parentId!==args.parentId || d!.parentId!==args.applicationId || d!.name!==args.name ||
          d!.objectType!==(args.pouType==='function_block'?'function_block':'st_pou') || d!.language!=='ST' ||
          (d!.hasImplementation!==true&&(args.pouType!=='function_block'||d!.hasImplementation!==undefined)) || d!.created!==true || typeof d!.objectId!=='string' ||
          !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(d!.objectId) || d!.objectId===args.parentId ||
          canonical(d!.path)!==canonical(expectedPath) || typeof d!.declaration!=='string' || typeof d!.implementation!=='string' ||
          !pouDeclarationMatches(args.pouType,args.name,d!.declaration as string,args.returnType) ||
          (d!.pouType!==undefined?d!.pouType!==args.pouType:args.pouType!=='function_block') ||
          (args.pouType==='function'?d!.returnType?.toString().toUpperCase()!==args.returnType:d!.returnType!==undefined) ||
          codeHash(d!.declaration as string,d!.implementation as string)!==d!.contentHash || d!.contentHash!==codeHash(args.declaration,args.implementation) ||
          d!.beforeSnapshot!==args.expectedSnapshot || !isHash(d!.snapshot) || d!.snapshot===d!.beforeSnapshot || !isHash(d!.diskHash) ||
          d!.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project') || !persisted() || d!.reopened!==true) invalid();
      }
      if(command==='build') {
        if(d!.applicationId!==args.applicationId || d!.targetKind!==(args.targetKind || 'application') || d!.completed!==true || d!.diagnosticsComplete!==true || typeof d!.buildPassed!=='boolean' || !Array.isArray(d!.diagnostics) || !isHash(d!.snapshot) || !isHash(d!.diskHash)) invalid();
        const diagnostics=d!.diagnostics as any[];
        if(diagnostics.some(m=>typeof m.text!=='string'||!['fatalerror','error','warning','information','info','text'].includes(m.severity)) || d!.buildPassed!==!diagnostics.some(m=>['fatalerror','error'].includes(m.severity))) invalid();
      }
      if(command==='task_update') {
        const before=d!.before as any,after=d!.after as any;
        if(!before||!after||d!.projectId!==args.projectId||d!.applicationId!==args.applicationId||d!.taskId!==args.taskId||
          d!.configurationVersionScheme!==TASK_CONFIGURATION_SCHEME||!isHash(d!.snapshot)||!isHash(d!.diskHash)||
          before.projectId!==args.projectId||after.projectId!==args.projectId||before.applicationId!==args.applicationId||after.applicationId!==args.applicationId||
          before.projectPath!==after.projectPath||pathKey(before.projectPath)!==pathKey(session!.workingPath)||
          !Array.isArray(before.tasks)||!Array.isArray(after.tasks)||before.enumerationFailures?.length!==0||after.enumerationFailures?.length!==0||
          before.tasks.some((t:any)=>t.unavailableFields?.length!==0||t.callsComplete!==true)||
          taskConfigurationVersion(before)!==args.expectedTaskVersion||taskConfigurationVersion(after)!==d!.configurationVersion||d!.taskConfigurationVersion!==d!.configurationVersion)invalid();
        const expected=structuredClone(before),rows=expected.tasks.filter((t:any)=>t.taskId===args.taskId);
        if(rows.length!==1||rows[0].rawFields.kind_of_task!=='Cyclic'||rows[0].rawFields.interval_unit!=='ms')invalid();
        const actions:any[]=[];
        if(args.intervalMs!==undefined&&configuredIntervalMs(rows[0].rawFields)!==args.intervalMs){rows[0].rawFields.interval='t#'+args.intervalMs+'ms';actions.push({field:'interval',nativeValue:'t#'+args.intervalMs+'ms'});}
        if(args.priority!==undefined&&Number(rows[0].rawFields.priority)!==args.priority){rows[0].rawFields.priority=String(args.priority);actions.push({field:'priority',nativeValue:String(args.priority)});}
        if(taskConfigurationVersion(expected)!==taskConfigurationVersion(after)||d!.changed!==(actions.length>0)||
          canonical((d!.actions as any[])?.map(({field,nativeValue,status,readback}:any)=>({field,nativeValue,status,readback})))!==canonical(actions.map(a=>({...a,status:'succeeded',readback:a.nativeValue}))))invalid();
        if(d!.changed===true&&(d!.reopened!==true||!persisted()||d!.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project')))invalid();
        if(d!.changed===false&&(d!.noOp!==true||d!.reopened!==false||d!.diskHash!==args.expectedDiskHash))invalid();
        d!.buildApplicable=d!.changed===true?false:buildApplies(session,d);
      }
      if(command==='task_create'||command==='task_call_append'||command==='task_call_replace') {
        const d=parsed.data as any, before=d.before, after=d.after, program=d.program;
        const appPath=session?.applications?.find(x=>x.applicationId===args.applicationId)?.path;
        const complete=(v:any)=>v?.projectId===args.projectId&&v.applicationId===args.applicationId&&
          v.targetKind==='application'&&pathKey(v.projectPath||'')===pathKey(session!.workingPath)&&
          canonical(v.applicationPath)===canonical(appPath)&&v.coverageComplete===true&&
          v.enumerationFailures?.length===0&&v.resolutionReadFailures?.length===0&&
          Array.isArray(v.tasks)&&v.tasks.every((t:any)=>typeof t.taskId==='string'&&Array.isArray(t.path)&&
            Array.isArray(t.rawCalls)&&t.callsComplete===true&&t.unavailableFields?.length===0)&&Array.isArray(v.programs);
        if(!session||!appPath||!complete(before)||!complete(after)||
          d.projectId!==args.projectId||d.applicationId!==args.applicationId||d.taskConfigurationId!==args.taskConfigurationId||
          canonical(d.controller)!==canonical({type:4102,id:'10f4 0002',version:'3.5.11.11'})||
          !Array.isArray(d.taskConfigurationPath)||d.taskConfigurationPath.length!==appPath.length+1||
          canonical(d.taskConfigurationPath.slice(0,-1))!==canonical(appPath)||
          program?.objectId!==args.programId||program?.applicationId!==args.applicationId||program?.contentHash!==args.expectedProgramHash||
          !Array.isArray(program?.path)||canonical(program.path.slice(0,-1))!==canonical(appPath)||
          !Array.isArray(d.programEmbeddedObjectTypes)||d.programEmbeddedObjectTypes.some((entry:unknown)=>typeof entry!=='string')||
          !d.programEmbeddedObjectTypes.includes(TASK_CREATE_ST_IMPLEMENTATION_TYPE)||
          !isHash(d.snapshot)||d.snapshot!==session.snapshot||!isHash(d.diskHash)||d.diskHash===args.expectedDiskHash||
          d.savedDiskHash!==d.diskHash||d.postExitDiskHashObserved!==true||d.workerDiskHash!==d.diskHash||
          d.reopened!==true||!persisted()||d.configurationOnly!==true||d.runtimeObserved!==false||
          d.checkpoint!==path.join(op.bridge!.directory,'checkpoint.project')||
          d.configurationVersionScheme!==TASK_CONFIGURATION_SCHEME||taskConfigurationVersion(before)!==args.expectedTaskVersion||
          taskConfigurationVersion(after)!==d.configurationVersion||d.taskConfigurationVersion!==d.configurationVersion)invalid();
        const targetName=program.path.at(-1),raw=[[targetName,'']];
        if(command!=='task_create'&&before.tasks.some((t:any)=>
          canonical(t.path.slice(0,-1))!==canonical(d.taskConfigurationPath)))invalid();
        if(command==='task_call_replace'){
          const old=d.oldProgram;
          const facts={taskConfigurationPath:d.taskConfigurationPath,controller:d.controller,program,
            programEmbeddedObjectTypes:d.programEmbeddedObjectTypes,oldProgram:old,oldProgramEmbeddedObjectTypes:d.oldProgramEmbeddedObjectTypes};
          if(canonical(d.programReads?.afterReplace)!==canonical(facts)||canonical(d.programReads?.reopened)!==canonical(facts))invalid();
          if(!old||old.objectId!==args.oldProgramId||old.contentHash!==args.expectedOldProgramHash||
            old.applicationId!==args.applicationId||!Array.isArray(old.path)||canonical(old.path.slice(0,-1))!==canonical(appPath)||
            !Array.isArray(d.oldProgramEmbeddedObjectTypes)||!d.oldProgramEmbeddedObjectTypes.includes(TASK_CREATE_ST_IMPLEMENTATION_TYPE)||
            d.taskId!==args.taskId||taskConfigurationVersion(after)===args.expectedTaskVersion)invalid();
          const expected=structuredClone(before),row=expected.tasks.find((t:any)=>t.taskId===args.taskId);
          if(!row||canonical(row.path.slice(0,-1))!==canonical(d.taskConfigurationPath)||
             !validReplacement(expected,args,old,program))invalid();
          const newRow=[targetName,args.expectedCall[1]];
          row.rawCalls[args.expectedCallOrder]=newRow;
          const change={order:args.expectedCallOrder,oldProgramId:old.objectId,programId:program.objectId,
            previousRaw:args.expectedCall,raw:newRow};
          if(canonical(d.replacedCall)!==canonical(change)||taskCallInventoryDifference(expected,d.afterReplace)||
            taskCallInventoryDifference(expected,after))invalid();
          d.buildApplicable=false;
          return;
        }
        if(command==='task_call_append'){
          const expected=structuredClone(before),rows=expected.tasks.filter((t:any)=>t.taskId===args.taskId);
          const row=rows[0];
          if(d.taskId!==args.taskId||rows.length!==1||row.rawFields?.kind_of_task!=='Cyclic'||
            canonical(row.path.slice(0,-1))!==canonical(d.taskConfigurationPath)||
            new Set(before.tasks.map((t:any)=>t.taskId)).size!==before.tasks.length||
            before.tasks.some((t:any)=>!t.rawCalls.every(isTaskAppendCall))||
            row.rawCalls.some(([name]:string[])=>!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(name)||
              name.split('.').at(-1)?.toLowerCase()===targetName.toLowerCase())||
            canonical(before.programs.filter((p:any)=>p.path?.at(-1)?.toLowerCase()===targetName.toLowerCase()))!==
              canonical([{objectId:args.programId,path:program.path}]))invalid();
          const order=row.rawCalls.length;
          row.rawCalls.push(raw[0]);
          if(taskCallInventoryDifference(expected,after)||taskCallInventoryDifference(expected,d.afterAppend)||
            canonical(d.appendedCall)!==canonical({order,programId:args.programId,raw:raw[0]}))invalid();
          d.buildApplicable=false;
          return;
        }
        const row=d.task;
        const beforeView=taskCreateInventoryView(before),afterView=taskCreateInventoryView(after);
        if(!beforeView||!afterView)invalid();
        const preservedView=taskCreateInventoryView({...after,tasks:after.tasks.filter((t:any)=>t.taskId!==d.taskId)});
        if(!preservedView||canonical(preservedView)!==canonical(beforeView)||
           before.tasks.some((t:any)=>canonical(t.path.slice(0,-1))!==canonical(d.taskConfigurationPath)))invalid();
        if(d.created!==true||d.intervalMs!==args.intervalMs||!row||d.taskId!==row.taskId||before.tasks.some((t:any)=>t.taskId===d.taskId)||
          canonical(row.path)!==canonical([...d.taskConfigurationPath,args.name])||
          row.rawFields?.kind_of_task!=='Cyclic'||configuredIntervalMs(row.rawFields)!==args.intervalMs||
          canonical(row.rawCalls)!==canonical(raw)||
          canonical(after.tasks.filter((t:any)=>t.taskId===d.taskId))!==canonical([row])||
          canonical(after.programs.filter((p:any)=>p.path?.at(-1)?.toLowerCase()===targetName?.toLowerCase()))!==
            canonical([{objectId:args.programId,path:program.path}])||
          canonical(d.calls)!==canonical([{order:0,applicationId:args.applicationId,programId:args.programId,raw:raw[0]}])||
          canonical(d.actions)!==canonical(['create','period','bind'].map(stage=>({stage,status:'succeeded'}))))invalid();
        d.buildApplicable=false;
      }
      if(command==='save') {
        if(d!.saved!==true || d!.reopened!==true || d!.snapshot!==args.expectedSnapshot || !isHash(d!.diskHash)) invalid();
        d!.buildApplicable=buildApplies(session,d);
      }
    }
  }
  private async execute(op:Operation):Promise<Reply> {
    const a=op.args;
    const residentActive=this.adapter.residentOwned?.()||(await this.store.session())?.sessionMode==='resident';
    const residentCommand=op.tool==='variable_edit'?residentVariableCommands.get(a.action):({
      project_open:'inspect',project_structure:'structure',library_inspect:'libraries',library_catalog:'catalog',library_reference_add:'add_library',library_placeholder_resolve:'resolve_placeholder',library_placeholder_clear:'clear_placeholder',folder_create:'create_folder',object_move:'move_object',task_inspect:'tasks',task_config_update:'task_update',task_create:'task_create',task_call_append:'task_call_append',task_call_replace:'task_call_replace',
      object_list:'list',object_read:'read',pou_create:'create_pou',method_create:'create_method',property_create:'create_property',
      declaration_create:'create_declaration',code_apply_change:'change',project_build:'build'
    } as Record<string,string>)[op.tool];
    if(residentActive&&!residentCommand)throw new ResidentRejectedBeforeDispatch();
    if(op.tool==='library_catalog'&&(residentActive||op.project)){
      const s=await this.store.session();
      if(!op.project||s?.sessionMode!=='resident'||s.sessionId!==op.project.sessionId||s.projectId!==op.project.projectId||
         s.applicationId!==op.project.applicationId||!this.adapter.residentOwned?.())
        throw new DomainError('conflict','RESIDENT_RECONNECT_UNSUPPORTED','本机库目录查询受理时的常驻会话已变化或不属于本服务，未派发');
      if((await residentDisk(s.workingPath)).diskHash!==s.diskHash)throw new DomainError('conflict','READ_DISK_CHANGED','工程磁盘版本已改变，未派发目录查询');
      op.project={...s};
      return this.bridge(op,'catalog',s,{...a,applicationId:s.applicationId});
    }
    if(op.tool==='library_catalog'||op.tool==='device_catalog'){
      await maintenanceGuard();
      op.bridge={directory:this.store.file('ipc/'+op.operationId)};await this.store.saveOp(op);
      const raw=await this.executeNative(op,{operationId:op.operationId,command:op.tool==='device_catalog'?'device_catalog':'catalog',projectPath:'',args:a},op.bridge.directory,
        async pid=>{op.bridge!.pid=pid;await this.store.saveOp(op);});
      const parsed=this.prepareResult(op,replySchema.parse(raw));this.validateEvidence(op,parsed);
      return boundNativeReply(parsed);
    }
    if(op.activation) {
      const registry=await this.store.registry();
      if(registry.activeProjectId!==op.activation.previousActiveProjectId || registry.revision!==op.activation.revision)
        throw new DomainError('conflict','ACTIVE_CHANGED','受理后活动工程或登记状态改变，未切换');
      if(op.tool==='project_create') {
        const target=await reserveProject(this.store,op,registry);
        await guardNewPath(target);await maintenanceGuard();
        op.bridge={directory:this.store.file('ipc/'+op.operationId)};await this.store.saveOp(op);
        const result=replySchema.parse(await this.executeNative(op,{operationId:op.operationId,command:'new_project',projectPath:target,args:{preset:op.creation!.preset}},
          op.bridge.directory,async pid=>{op.bridge!.pid=pid;await this.store.saveOp(op);}));
        await createdSession(this.store,op,result);
        // Validation/registration occurs in finish only after final file evidence.
        return result;
      }
      let session:Session|undefined,savedReopen:BridgeRequest['fileGuard'];
      if(op.tool==='project_activate') {
        session=registry.projects.find(s=>s.projectId===a.projectId);
        if(!session)throw new DomainError('failed','PROJECT_NOT_FOUND','未找到已登记工程');
      } else if(op.tool==='project_open') {
        session=await bindDirect(this.store,op,registry,this.config.testMode);
      } else {
        if(!path.isAbsolute(a.sourcePath)) throw new DomainError('failed','ABSOLUTE_PATH_REQUIRED','源工程必须使用绝对路径');
        // 已登记路径即使源文件不在，也可使用仍完整的原工作副本；新路径必须实际解析。
        session=registry.projects.find(s=>s.storageMode!=='direct'&&[s.sourcePath,s.workingPath].some(p=>pathKey(p)===pathKey(a.sourcePath)));
        if(!session) {
          const source=await fs.realpath(a.sourcePath);
          session=registry.projects.find(s=>s.storageMode!=='direct'&&[s.sourcePath,s.workingPath].some(p=>pathKey(p)===pathKey(source)));
          if(!session) {
            // 首次多应用选择失败的副本保留在原操作中；再次精确选择时复用它，避免重复复制。
            const candidate=(await this.store.operations()).find(o=>o.operationId!==op.operationId && o.tool==='project_open_copy' &&
              ['APPLICATION_SELECTION_REQUIRED','APPLICATION_NOT_FOUND'].includes(o.response?.error?.code || '') && o.project && pathKey(o.project.sourcePath)===pathKey(source));
            session=candidate?.project;
            if(!session)session=await this.copySource(op,source);
          }
        }
      }
      if(session.sessionMode==='resident'&&!this.adapter.residentOwned?.()){
        if(op.tool!=='project_open'||a.sessionMode!=='resident')throw new DomainError('conflict','RESIDENT_RECONNECT_UNSUPPORTED','仅允许明确请求从已核实的保存文件新开常驻会话');
        const proof=await verifyClosedResident(this.store,session,op.operationId,this.pendingOptions.probe);
        if('basis' in proof&&proof.basis==='exited-saved-file-session')savedReopen={mode:'direct',expectedDiskHash:proof.diskHash,expectedFileIdentity:proof.fileIdentity};
        const directory=this.store.file('ipc/'+op.operationId);await fs.mkdir(directory,{recursive:true});
        const nextSessionId=randomUUID();await fs.writeFile(path.join(directory,'resident-reopen-precheck.json'),JSON.stringify({operationId:op.operationId,requestId:op.requestId,newSessionId:nextSessionId,...proof},null,2),{flag:'wx'});
        session={...session,sessionId:nextSessionId,buildApplicable:false};
      }
      if(op.tool==='project_open'&&a.sessionMode==='resident'){
        if(session.storageMode!=='direct')throw new DomainError('unsupported','RESIDENT_DIRECT_ONLY','resident首版只直接打开指定文件');
        session={...session,sessionMode:'resident'};
      }else if(session.sessionMode==='resident'||this.adapter.residentOwned?.())throw new DomainError('conflict','RESIDENT_SWITCH_UNSUPPORTED','常驻工程不能通过旧打开/激活/副本路径切换');
      await assertNotIsolated(this.store,session.projectId,[session.sourcePath,session.workingPath]);
      op.project={...session};await this.publishProgress(op);
      if(op.tool==='project_open'&&a.sessionMode==='resident'&&!this.adapter.residentOwned?.()){
        const pending=await this.guardPending(op.tool,a,op.operationId,session);
        const candidates=pending.impacts.filter(i=>i.earlyProof&&!i.continuedBy&&explicitEarlyOpen(op.tool,a,i.earlyProof));
        const prior=candidates.filter(i=>!candidates.some(other=>other.earlyProof?.predecessorOperationIds?.includes(i.earlyProof!.operationId)));
        if(prior.length>1)throw new DomainError('conflict','PENDING_UNKNOWN','首读失败的新打开依据不唯一');
        if(prior.length===1){
          const proof=prior[0].earlyProof!,directory=this.store.file('ipc/'+op.operationId);
          await fs.mkdir(directory,{recursive:true});
          await fs.writeFile(path.join(directory,'resident-new-open-precheck.json'),JSON.stringify({operationId:op.operationId,requestId:op.requestId,proof},null,2),{flag:'wx'});
          op.residentFreshOpen={priorOperationId:proof.operationId,proofHash:residentHash(proof)};await this.publishProgress(op);
        }
      }
      await this.store.acquire(session.sourcePath);
      const diskHash=digest(await fs.readFile(session.workingPath));
      if(session.sessionMode!=='resident' && session.diskHash && session.diskHash!==diskHash)
        throw new DomainError('conflict','WORKING_COPY_CHANGED','已登记副本在外部发生变化，原活动工程保留；需先核对原副本与证据');
      return this.bridge(op,'inspect',session,a,savedReopen);
    }
    const s=await this.store.session();
    if(!s || !op.project || s.projectId!==op.project.projectId || s.projectId!==a.projectId)
      throw new DomainError('conflict','PROJECT_NOT_ACTIVE','排队请求的原工程已非活动工程，未派发');
    const nativeQuery=['project_structure','device_inspect','io_mapping_inspect'].includes(op.tool);
    if(!nativeQuery&&(s.applicationId!==a.applicationId || (s.targetKind || 'application')!==(a.targetKind || 'application') ||
      (a.targetKind==='pool'?a.applicationId!==null:typeof a.applicationId!=='string')))
      throw new DomainError('conflict','TARGET_MISMATCH','projectId / applicationId 与受管理会话不匹配');
    await this.store.acquire(s.sourcePath);
    // 身份已在受理和执行前双重核对；记录执行当时的编译证据，供晚到结果独立核对。
    if(['pou_create','declaration_create','method_create','property_create','folder_create','object_move','task_config_update','task_create','task_call_append','task_call_replace','library_reference_add','library_placeholder_resolve','library_placeholder_clear'].includes(op.tool)&&s.sessionMode==='resident'&&op.project.residentVersion!==s.residentVersion)
      throw new DomainError('conflict',op.tool.toUpperCase()+'_VERSION_CHANGED','排队期间常驻版本变化，请重新列出当前工程对象');
    op.project={...s};await this.publishProgress(op);
    if(op.tool==='property_create'){
      const h=propertyHeader(a.declaration,true);
      if(!h||h.name.toLowerCase()!==a.name.toLowerCase()||(!getterDeclarationMatches(a.getDeclaration)||a.propertyMode==='read-write'&&!getterDeclarationMatches(a.setDeclaration)))throw new DomainError('failed','INVALID_PROPERTY_DECLARATION','只接受完整同名PUBLIC DINT属性和限定访问器局部声明；未派发IDE');
      if(a.expectedDiskHash!==s.diskHash||digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)throw new DomainError('conflict','PROPERTY_DISK_CHANGED','属性创建前磁盘版本不匹配；未派发IDE');
    }
    if(op.tool==='code_apply_change'&&['property_get','property_set'].includes(a.objectType)){
      if(!getterDeclarationMatches(a.declaration))throw new DomainError('failed','INVALID_GET_DECLARATION','Get/Set只允许限定VAR局部声明；未派发IDE');
      if(a.expectedDiskHash!==s.diskHash||a.expectedSnapshot!==s.snapshot||digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)throw new DomainError('conflict','PROPERTY_VERSION_CHANGED','访问器修改前工程或磁盘版本不匹配；未派发IDE');
    }
    if(op.tool==='method_create'){
      if(!methodDeclarationMatches(a.name,a.declaration,a.returnType,a.access))throw new DomainError('failed','INVALID_METHOD_DECLARATION','Method同名完整首部须匹配显式PUBLIC及void/DINT返回类型；未派发IDE');
      if(a.expectedDiskHash!==s.diskHash||digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)throw new DomainError('conflict','METHOD_DISK_CHANGED','Method创建前磁盘版本不匹配；未派发IDE');
    }
    if(op.tool==='pou_create') {
      if(s.targetKind==='pool' || a.parentId!==s.applicationId)
        throw new DomainError('conflict','PARENT_MISMATCH','仅允许在选定 Application GUID 根节点创建 ST POU');
      if(!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(a.name) || !pouDeclarationMatches(a.pouType,a.name,a.declaration,a.returnType))
        throw new DomainError('failed','INVALID_POU_DECLARATION','ST POU 声明类型/名称必须匹配；FUNCTION 必须显式声明与参数一致的 DINT/BOOL/INT/REAL/TIME 返回类型');
    }
    if(op.tool==='declaration_create') {
      if(s.targetKind==='pool' || a.parentId!==s.applicationId)throw new DomainError('conflict','PARENT_MISMATCH','仅允许选定 Application 根节点');
      if(!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(a.name) || !declarationMatches(a.objectType,a.name,a.declaration,true))
        throw new DomainError('failed','INVALID_DECLARATION','仅支持完整 GVL、同名 STRUCT 或普通枚举；枚举成员显式十进制整数-32768..32767、名称和值不重复，无属性/显式基类型/表达式；数组仅同名一维ARRAY[十进制下界..上界] OF DINT，0<=下界<=上界<=255，无初始化或其他别名');
    }
    if(op.tool==='library_placeholder_clear'){
      if(a.expectedDiskHash!==s.diskHash||digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)
        throw new DomainError('conflict','LIBRARY_DISK_CHANGED','清除前磁盘版本变化，未派发IDE');
      const prior=await this.store.operation(a.referenceOperationId),ref=prior?.response?.data as any;
      const resident=s.sessionMode==='resident';
      const current=resident
        ? prior?.resident&&prior.project?.sessionId===s.sessionId&&ref?.residentVersion===s.residentVersion&&!ref.libraryPageError
        : ref?.readOnlyEvidence?.unchanged===true&&ref.readOnlyEvidence.beforeDiskHash===a.expectedDiskHash&&ref.readOnlyEvidence.postExitDiskHash===a.expectedDiskHash;
      try{
        if(prior?.tool!=='library_inspect'||prior.status!=='succeeded'||prior.args.projectId!==a.projectId||prior.args.applicationId!==a.applicationId||
          ref?.configurationVersion!==a.expectedReferenceVersion||ref?.placeholderConfigurationVersion!==a.expectedPlaceholderVersion||
          ref?.diskHash!==a.expectedDiskHash||!current||resident&&!deliveredPlaceholderMatches(prior.response!,a))
          throw Error('Current target-page evidence required');
        clearTarget(ref,a,true,true);
      }catch(e:any){throw new DomainError('conflict','PLACEHOLDER_CLEAR_REFERENCE_EVIDENCE',placeholderReferenceConflict+' '+e.message);}
      return this.bridge(op,'clear_placeholder',s,{...a,maxReferences:prior!.args.maxReferences,...(resident?{expectedResidentVersion:s.residentVersion,referenceCaptureHash:ref.libraryCaptureHash}:{expectedSourceSnapshot:s.snapshot})});
    }
    if(op.tool==='library_reference_add'||op.tool==='library_placeholder_resolve'){
      if(a.expectedDiskHash!==s.diskHash||digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)
        throw new DomainError('conflict','LIBRARY_DISK_CHANGED','直接库引用写入前磁盘版本已变化，未派发IDE');
      const refOp=await this.store.operation(a.referenceOperationId),catOp=await this.store.operation(a.catalogOperationId);
      const ref=refOp?.response?.data as any,cat=catOp?.response?.data as any;
      const resident=s.sessionMode==='resident';
      const originalReference=resident
        ? refOp?.resident&&refOp.project?.sessionId===s.sessionId&&ref?.residentVersion===s.residentVersion&&!ref.libraryPageError
        : ref?.readOnlyEvidence?.unchanged===true&&ref.readOnlyEvidence.beforeDiskHash===a.expectedDiskHash;
      if(refOp?.tool!=='library_inspect'||refOp.status!=='succeeded'||refOp.args.projectId!==a.projectId||
        refOp.args.applicationId!==a.applicationId||ref?.configurationVersion!==a.expectedReferenceVersion||
        ref?.diskHash!==a.expectedDiskHash||!originalReference||
        !completeLibraryInventory(ref,true)||
        !ref.managers?.some((m:any)=>m.managerId===a.managerId))
        throw new DomainError('conflict','LIBRARY_REFERENCE_EVIDENCE',op.tool==='library_placeholder_resolve'?placeholderReferenceConflict:'缺少同一工程完整且当前的直接引用查询证据，未派发IDE');
      if(op.tool==='library_placeholder_resolve' &&
        (!completePlaceholderInventory(ref,true)||ref?.placeholderVersionScheme!==LIB_PLACEHOLDER_SCHEME||
         ref?.placeholderConfigurationVersion!==a.expectedPlaceholderVersion||
         resident&&!deliveredPlaceholderMatches(refOp.response!,a)||
         !Array.isArray(ref?.references)||
         ref.references.filter((r:any)=>r.managerId===a.managerId&&r.rawFields.id===a.placeholderReferenceId&&
           r.rawFields.is_placeholder===true&&r.rawFields.is_managed===false&&r.rawFields.system_library===false&&
           r.rawFields.explicit_redirection===a.expectedExplicitRedirection&&r.unavailableFields.length===0&&
           (a.expectedExplicitRedirection===null||r.rawFields.effective_resolution===a.expectedExplicitRedirection)&&
           (a.expectedExplicitRedirection!==null||
             [r.rawFields.effective_resolution,r.rawFields.resolution_info].every((v:unknown)=>
               v===null||v===undefined||v===''||v==='None'))).length!==1))
        throw new DomainError('conflict','PLACEHOLDER_REFERENCE_EVIDENCE','缺少当前且完整的应用级占位符查询证据，未派发IDE');
      if(catOp?.tool!=='library_catalog'||catOp.status!=='succeeded'||cat?.catalogVersion!==a.expectedCatalogVersion||
        resident&&(!catOp.resident||catOp.project?.sessionId!==s.sessionId||catOp.bridge?.launchId!==refOp.bridge?.launchId||
          cat?.residentVersion!==s.residentVersion||cat?.diskHash!==s.diskHash||cat?.libraryPageError)||
        cat?.scope?.enumerationComplete!==true||!cat.entries?.some((x:any)=>x.identity===a.installedIdentity&&
          (op.tool==='library_placeholder_resolve'||x.defaultNamespace===a.expectedNamespace)))
        throw new DomainError('conflict','INSTALLED_LIBRARY_EVIDENCE','缺少完整且精确的本机已安装库查询证据，未派发IDE');
      // The bridge must re-enumerate the same bounded direct-reference scope.
      return this.bridge(op,op.tool==='library_placeholder_resolve'?'resolve_placeholder':'add_library',s,
        {...a,maxReferences:refOp.args.maxReferences,...(resident?{expectedResidentVersion:s.residentVersion,referenceCaptureHash:ref.libraryCaptureHash}:{})});
    }
    if(s.sessionMode==='resident'){
      const command=residentCommand;
      if(!command)throw new DomainError('unsupported','RESIDENT_TOOL_NOT_ADAPTED','此工具尚未迁移到常驻模式');
      if(command==='structure')return this.bridge(op,command,s,{...a,applicationId:s.applicationId});
      if(command==='libraries'){
        if((await residentDisk(s.workingPath)).diskHash!==s.diskHash)throw new DomainError('conflict','READ_DISK_CHANGED','工程磁盘版本已改变，未派发库查询');
        if(a.fieldRead&&a.offset!==0)throw new DomainError('conflict','VALUE_PAGE_OFFSET','原文详情读取时外层offset必须为0');
        if((a.offset||a.fieldRead)&&!a.expectedVersion)throw new DomainError('conflict','NATIVE_PAGE_VERSION_REQUIRED','续页必须使用原清单版本，未派发库查询');
        if(!a.expectedVersion)return this.bridge(op,command,s,a);
        const source=(await this.store.operations()).find(prior=>{
          const page=prior.response?.data;
          return prior.resident&&prior.status==='succeeded'&&prior.tool==='library_inspect'&&prior.project?.sessionId===s.sessionId&&
            prior.args.applicationId===a.applicationId&&prior.args.maxReferences===a.maxReferences&&!prior.args.expectedVersion&&
            page!==undefined&&page.version===a.expectedVersion&&page.diskHash===s.diskHash&&page.residentVersion===s.residentVersion;
        });
        if(!source)throw new DomainError('conflict','NATIVE_VERSION_CHANGED','当前常驻会话中没有匹配的库清单版本和范围');
        return this.bridge(op,command,s,{...a,libraryCaptureHash:source.response!.data!.libraryCaptureHash,librarySourceOperationId:source.operationId});
      }
      if(command==='tasks')return this.bridge(op,command,s,a);
      if(command==='task_update'||command==='task_create'||command==='task_call_append'||command==='task_call_replace'){
        if(command==='task_update')validateTaskPatch(a);
        if(a.expectedDiskHash!==s.diskHash||(await residentDisk(s.workingPath)).diskHash!==s.diskHash)
          throw new DomainError('conflict','TASK_DISK_CHANGED','任务配置与当前磁盘版本不匹配');
        const current=(await this.store.operations()).some(previous=>{
          const d=previous.response?.data;
          return previous.status==='succeeded'&&previous.resident&&previous.project?.sessionId===s.sessionId&&
            ['task_inspect','task_config_update'].includes(previous.tool)&&d?.applicationId===a.applicationId&&
            d?.diskHash===s.diskHash&&d?.residentVersion===s.residentVersion&&d?.configurationVersion===a.expectedTaskVersion;
        });
        if(!current)throw new DomainError('conflict','TASK_VERSION_CHANGED','请用 task_inspect 读取当前会话的任务版本');
        return this.bridge(op,command,s,{...a,expectedResidentVersion:s.residentVersion});
      }
      if(command==='create_folder'||command==='move_object'){
        if(a.expectedDiskHash!==s.diskHash||(await residentDisk(s.workingPath)).diskHash!==s.diskHash)
          throw new DomainError('conflict','ORGANIZATION_DISK_CHANGED','结构或磁盘版本已变化');
        const proven=(await this.store.operations()).some(previous=>{
          if(!previous.resident||previous.project?.sessionId!==s.sessionId||previous.status!=='succeeded')return false;
          const d=previous.response?.data as any;
          if(d?.diskHash!==s.diskHash||d.applicationId!==a.applicationId)return false;
          return previous.tool==='project_structure'&&d.scope?.coverageComplete===true&&d.scope.truncated===false&&d.organizationVersions?.[a.applicationId]===a.expectedStructureVersion||
            ['folder_create','object_move'].includes(previous.tool)&&d.structuralEvidence?.verified===true&&d.structureVersion===a.expectedStructureVersion;
        });
        if(!proven)throw new DomainError('conflict','ORGANIZATION_VERSION_REQUIRED','需要同会话完整结构清单或已核对结构操作的当前组织版本');
        return this.bridge(op,command,s,{...a,expectedResidentVersion:s.residentVersion});
      }
      if(command==='create_pou'||command==='create_declaration'||command==='create_method'||command==='create_property'){
        if(a.expectedSnapshot!==s.snapshot||!s.residentVersion||(await residentDisk(s.workingPath)).diskHash!==s.diskHash)
          throw new DomainError('conflict',op.tool.toUpperCase()+'_VERSION_CHANGED','请重新列出当前工程对象后决定是否创建');
        return this.bridge(op,command,s,{...a,expectedResidentVersion:s.residentVersion});
      }
      if(command==='add_struct_field'&&(a.expectedResidentVersion!==s.residentVersion||a.expectedSnapshot!==s.snapshot||a.expectedDiskHash!==s.diskHash))throw new DomainError('conflict','STRUCT_VERSION_CHANGED','结构体修改需当前读取的工程、磁盘和内存版本');
      if(command==='set_initializer'){
        if(!a.expectedResidentVersion||a.expectedResidentVersion!==s.residentVersion||a.expectedSnapshot!==s.snapshot||a.expectedDiskHash!==s.diskHash||(await residentDisk(s.workingPath)).diskHash!==a.expectedDiskHash)
          throw new DomainError('conflict','INITIALIZER_VERSION_CHANGED','请重新读取当前工程、对象与磁盘版本');
        // The last committed state contains the whole Application even when the last request read another object.
        const prior=await this.store.operation(s.lastStateOperationId!);
        if(!prior?.resident||prior.status!=='succeeded'||prior.project?.sessionId!==s.sessionId||prior.project.projectId!==s.projectId)
          throw new DomainError('conflict','INITIALIZER_SOURCE_UNAVAILABLE','缺少当前常驻会话的已核实快照');
        const snapshotFile=prior.response?.data?.saved===true?'save-read-second':prior.tool==='project_build'?'build-after-state':'before';
        const image=await readJson(this.store.file('ipc/'+prior.operationId+'/'+snapshotFile+'.json'));
        if(!image||image.diskHash!==s.diskHash||residentHash(residentDependencies(image.state))!==s.snapshot||pathKey(image.state.projectPath)!==pathKey(s.workingPath))
          throw new DomainError('conflict','INITIALIZER_SOURCE_CHANGED','原文快照与当前工程登记版本不符');
        let literalPatch;
        try{
          const obj=residentObject(image.state,a.objectId,a.applicationId);
          if(obj.contentHash!==a.expectedHash)throw Error('Object version differs');
          literalPatch=residentInitializerPlan(image.state,obj,a).patch;
        }catch(e:any){throw new DomainError('conflict','INITIALIZER_NOT_EDITABLE',e.message);}
        return this.bridge(op,command,s,{...a,literalPatch});
      }
      if(command==='build'&&(!a.expectedResidentVersion||a.expectedResidentVersion!==s.residentVersion))throw new DomainError('conflict','RESIDENT_BUILD_VERSION_REQUIRED','编译需当前读取的residentVersion，版本变化先重新读取');
      return this.bridge(op,command,s,a);
    }
    if(a.expectedResidentVersion!==undefined)throw new DomainError('conflict','RESIDENT_MODE_REQUIRED','resident版本不能用于旧批处理');
    if(op.tool==='variable_edit')return this.variableEdit(op,s);
    if(['folder_create','object_move'].includes(op.tool)){
      if(a.expectedDiskHash!==s.diskHash||digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)
        throw new DomainError('conflict','ORGANIZATION_DISK_CHANGED','结构写入前磁盘版本与登记/请求不一致，未派发IDE');
      if(op.tool==='folder_create'&&a.parentId!==a.applicationId)throw new DomainError('unsupported','FOLDER_ROOT_ONLY','仅在Application直接根节点创建文件夹');
      return this.bridge(op,op.tool==='folder_create'?'create_folder':'move_object',s,a);
    }
    if(['task_config_update','task_create','task_call_append','task_call_replace'].includes(op.tool)) {
      if(op.tool==='task_config_update')validateTaskPatch(a);
      if(a.expectedDiskHash!==s.diskHash||digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)
        throw new DomainError('conflict','TASK_DISK_CHANGED','任务写入前磁盘版本与登记/请求不一致；未派发IDE');
      return this.bridge(op,op.tool==='task_config_update'?'task_update':op.tool,s,
        op.tool==='task_call_replace'?{...a,expectedSourceSnapshot:s.snapshot}:a);
    }
    if(op.tool==='project_compare') {
      if(a.mode==='compare')return this.compareRecorded(op,s);
      if(s.storageMode==='direct'&&a.origin==='registered-source')throw new DomainError('unsupported','NO_REGISTERED_SOURCE','直接工程没有不变的来源文件；请使用 current-project 和写入前真实采集的历史快照');
      const original=a.origin==='registered-source',projectPath=original?s.sourcePath:s.workingPath,expected=original?s.sourceHash:s.diskHash;
      const currentHash=digest(await fs.readFile(projectPath));
      if(currentHash!==expected)throw new DomainError('conflict','COMPARE_DISK_CHANGED','采集前文件与登记版本不一致；未启动 IDE 或保存');
      return this.bridge(op,'compare_capture',{...s,workingPath:projectPath,diskHash:expected,...(s.editMode==='direct'?{directPath:await fs.realpath(projectPath)}:{})},{...a,readDiskHash:currentHash});
    }
    if(['project_search','variable_inspect','task_inspect','project_structure','device_inspect','library_inspect','variable_usages','io_mapping_inspect'].includes(op.tool)) {
      if(op.tool==='project_search' && (a.offset>0&&!a.expectedVersion || new Set(a.areas).size!==a.areas.length))
        throw new DomainError('failed','SEARCH_PAGE_VERSION_REQUIRED','续页必须携带首个结果版本，搜索区域不能重复');
      if(op.tool==='project_search'&&a.matchMode==='identifier'&&(!singleIdentifier(a.query)||a.areas.includes('name')))
        throw new DomainError('failed','SEARCH_IDENTIFIER_QUERY','identifier只接受单个标识符且明确指定源码区域；未派发IDE');
      const currentHash=digest(await fs.readFile(s.workingPath));
      if(currentHash!==s.diskHash)throw new DomainError('conflict','READ_DISK_CHANGED','正式读取前工作副本与登记版本不一致；未启动 IDE 或保存');
      if(op.tool==='variable_usages')return this.bridge(op,'search',s,{...a,targetKind:'application',readDiskHash:currentHash});
      if(op.tool==='project_search'&&a.expectedVersion)return this.searchPage(op,s,currentHash);
      if((a.valueRead||a.fieldRead||a.sourceRead)&&a.offset!==0)throw new DomainError('conflict','VALUE_PAGE_OFFSET','原文详情读取时外层offset必须为0');
      if((nativeQuery||op.tool==='library_inspect'||op.tool==='variable_inspect')&&(a.offset>0||a.expectedVersion||a.valueRead||a.fieldRead||a.sourceRead))return this.nativePage(op,s,currentHash);
      return this.bridge(op,({project_search:'search',variable_inspect:'search',task_inspect:'tasks',library_inspect:'libraries',project_structure:'structure',io_mapping_inspect:'io_mapping',device_inspect:'device'} as Record<string,string>)[op.tool],s,{...a,readDiskHash:currentHash});
    }
    const commands:Record<string,string>={object_list:'list',object_read:'read',pou_create:'create',method_create:'create_method',property_create:'create_property',declaration_create:'create_declaration',code_apply_change:'change',project_build:'build',project_save:'save'};
    const command=commands[op.tool];
    if(!command) throw new DomainError('unsupported','TOOL_UNSUPPORTED','不支持此工程操作');
    if(command==='save' && s.lastBuild?.snapshot===a.expectedSnapshot && s.lastBuild?.diskHash && digest(await fs.readFile(s.workingPath))!==s.lastBuild.diskHash)
      throw new DomainError('conflict','BUILD_SNAPSHOT_STALE','编译后磁盘工程内容发生变化，需要重新读取并编译');
    return this.bridge(op,command,s,a);
  }
  private async variableEdit(op:Operation,s:Session):Promise<Reply> {
    const a=op.args;
    if(a.expectedSnapshot!==s.snapshot||a.expectedDiskHash!==s.diskHash||digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)
      throw new DomainError('conflict','VARIABLE_VERSION_CHANGED','工程或磁盘版本变化，未修改');
    await maintenanceGuard();await assertNotIsolated(this.store,s.projectId,[s.sourcePath,s.workingPath]);
    if(s.editMode==='direct')await guardDirect(this.store,s);
    const dir=this.store.file('ipc/'+op.operationId),pre=path.join(dir,'preflight');
    op.bridge={directory:pre};await this.store.saveOp(op);
    const raw=replySchema.parse(await this.executeNative(op,{operationId:op.operationId,command:'read',projectPath:s.workingPath,
      args:{projectId:a.projectId,targetKind:'application',applicationId:a.applicationId,objectId:a.objectId,...(a.action==='add-initializer'?{initializerTarget:true,...(a.section?{initializerSection:a.section}:{})}:{})},
      ...(s.editMode==='direct'?{fileGuard:{expectedDiskHash:s.diskHash!,mode:'direct' as const}}:{})},pre,
      async pid=>{op.bridge!.pid=pid;await this.store.saveOp(op);}));
    if(raw.status!=='succeeded')return raw;
    this.validateDirect(raw,s);
    const before=raw.data as any;
    if(before.objectId!==a.objectId||before.applicationId!==a.applicationId||before.contentHash!==a.expectedHash||
      !['gvl','st_pou','function_block'].includes(before.objectType)||typeof before.declaration!=='string'||typeof before.implementation!=='string'||
      codeHash(before.declaration,before.implementation)!==before.contentHash||
      (before.objectType==='gvl'?!Array.isArray(before.path)||before.path.length!==(s.applications?.find(x=>x.applicationId===a.applicationId)?.path.length??-2)+1:before.hasImplementation!==true))
      throw new DomainError('conflict','VARIABLE_TARGET_CHANGED','目标身份或原内容不匹配，未修改');
    if(a.action==='set-type'&&before.objectType!=='gvl'&&
      (before.nativeTypeId!=='6f9dac99-8de1-4efc-8465-68ac443b7d08'||
        before.pouTypeSource!=='native-pou-type-id-and-declaration-header'||
        !['program','function','function_block'].includes(before.pouType)))
      throw new DomainError('unsupported','VARIABLE_TYPE_SCOPE','类型修改仅支持原生普通 ST POU 的 VAR 或Application根GVL，未修改');
    let initializerGuard:any;
    if(a.action==='add-initializer'){
      try {initializerGuard=initializerTargetEvidence(before,s.applications!.find(x=>x.applicationId===a.applicationId)!.path,a.section);}
      catch(e:any){throw new DomainError('unsupported','VARIABLE_INITIALIZER_SCOPE',e.message);}
    }
    let childGuard:any;
    if(a.section){
      if(before.objectType!=='function_block'||before.nativeTypeId!=='6f9dac99-8de1-4efc-8465-68ac443b7d08'||
        before.pouType!=='function_block'||before.pouTypeSource!=='native-pou-type-id-and-declaration-header')
        throw new DomainError('unsupported','VARIABLE_INTERFACE_SCOPE','输入/输出区仅支持原生普通 ST FUNCTION_BLOCK，未修改');
      if(a.action==='add'){
        const children:any[]=[];let offset=0,total:number|undefined;
        do {
          const pageDir=path.join(dir,'interface-list-'+offset);op.bridge={directory:pageDir};await this.store.saveOp(op);
          const listed=replySchema.parse(await this.executeNative(op,{operationId:op.operationId,command:'list',projectPath:s.workingPath,
            args:{projectId:a.projectId,targetKind:'application',applicationId:a.applicationId,offset,limit:200},
            ...(s.editMode==='direct'?{fileGuard:{expectedDiskHash:s.diskHash!,mode:'direct' as const}}:{})},pageDir,
            async pid=>{op.bridge!.pid=pid;await this.store.saveOp(op);}));
          if(listed.status!=='succeeded')return listed;
          this.validateDirect(listed,s);const d=listed.data as any;
          if(!Array.isArray(d?.objects)||!Number.isSafeInteger(d.total)||d.total<0||d.total>5000||
            total!==undefined&&total!==d.total||d.objects.length>200||!d.complete&&!d.objects.length||
            d.complete&&offset+d.objects.length!==d.total||!d.complete&&d.nextOffset!==offset+d.objects.length)
            throw new DomainError('unknown','VARIABLE_CHILD_LIST_INVALID','功能块子对象清单不完整，保持冻结');
          if(d.scope?.unsupportedChildren?.some((x:any)=>!Array.isArray(x.path)||canonical(x.path.slice(0,before.path.length))===canonical(before.path)))
            throw new DomainError('unsupported','VARIABLE_CHILD_UNSUPPORTED','功能块存在无法核对的直接子对象，未修改');
          total=d.total;children.push(...d.objects);offset+=d.objects.length;
          if(d.complete)break;
        }while(offset<5000);
        if(children.length!==total||new Set(children.map(x=>x.objectId)).size!==children.length||
          !children.some(x=>x.objectId===a.objectId&&canonical(x.path)===canonical(before.path)))
          throw new DomainError('unknown','VARIABLE_CHILD_LIST_INVALID','功能块及子对象清单身份无法核对，保持冻结');
        const direct=children.filter(x=>x.parentId===a.objectId||
          Array.isArray(x.path)&&x.path.length===before.path.length+1&&canonical(x.path.slice(0,-1))===canonical(before.path));
        if(direct.some(x=>x.parentId!==a.objectId||!['method','property'].includes(x.objectType)||
          canonical(x.path.slice(0,-1))!==canonical(before.path)||typeof x.path.at(-1)!=='string'))
          throw new DomainError('unsupported','VARIABLE_CHILD_UNSUPPORTED','直接子对象类型或父关系无法确认，未修改');
        childGuard={fbId:a.objectId,children:direct.map(x=>({objectId:x.objectId,name:x.path.at(-1),nativeTypeId:x.nativeTypeId})).sort((x,y)=>x.objectId.localeCompare(y.objectId))};
        (op as any).variableDirectChildNames=childGuard.children.map((x:any)=>x.name);
        (op as any).variableChildGuard=childGuard;
      }
    }
    let typeOriginal:any;
    if(isMemberInitializerAction(a.action)){
      if(before.objectType!=='gvl')throw new DomainError('unsupported','MEMBER_SCOPE_UNSUPPORTED','成员初值修改仅支持Application根GVL，未修改');
      const parents=parseDeclaration(before.declaration,'gvl',before.path.at(-1));
      const rows=parents.rows.filter((r:any)=>r.category==='variable'&&r.section==='VAR_GLOBAL'&&r.name.toLowerCase()===a.name.toLowerCase());
      if(!parents.complete||rows.length!==1||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(rows[0].typeRaw))
        throw new DomainError('unsupported','MEMBER_TYPE_UNCERTAIN','父变量或无修饰的本地结构体类型无法唯一确认，未修改');
      const typeName=rows[0].typeRaw.toLowerCase();
      const appPath=s.applications?.find(x=>x.applicationId===a.applicationId)?.path;
      if(!appPath)throw new DomainError('conflict','MEMBER_APPLICATION_CHANGED','Application身份无法确认，未修改');
      if(a.action==='add-member-initializer'&&(before.nativeTypeId!=='ffbfa93a-b94d-45fc-a329-229860183b1d'||
        before.hasImplementation!==false||before.implementation!==''||canonical(before.path.slice(0,-1))!==canonical(appPath)))
        throw new DomainError('conflict','MEMBER_GVL_IDENTITY_CHANGED','GVL原生身份或Application归属无法确认，未修改');
      const inventory:any[]=[];let offset=0,total:number|undefined;
      do {
        const pageDir=path.join(dir,'type-list-'+offset);op.bridge={directory:pageDir};await this.store.saveOp(op);
        const listed=replySchema.parse(await this.executeNative(op,{operationId:op.operationId,command:'list',projectPath:s.workingPath,
          args:{projectId:a.projectId,targetKind:'application',applicationId:a.applicationId,offset,limit:200},
          ...(s.editMode==='direct'?{fileGuard:{expectedDiskHash:s.diskHash!,mode:'direct' as const}}:{})},pageDir,
          async pid=>{op.bridge!.pid=pid;await this.store.saveOp(op);}));
        if(listed.status!=='succeeded')return listed;
        this.validateDirect(listed,s);
        const d=listed.data as any;
        if(Number.isSafeInteger(d?.total)&&d.total>5000)
          throw new DomainError('unsupported','MEMBER_TYPE_LIST_LIMIT','Application对象超过本轮完整核对上限，未修改');
        if(!Array.isArray(d?.objects)||!Number.isSafeInteger(d.total)||d.total<0||
          typeof d.complete!=='boolean'||total!==undefined&&d.total!==total||
          d.objects.length===0&&!d.complete||d.objects.length>200||
          d.complete&&offset+d.objects.length!==d.total||!d.complete&&d.nextOffset!==offset+d.objects.length)
          throw new DomainError('unknown','MEMBER_TYPE_LIST_INVALID','结构体对象清单不完整或身份无法核对，保持冻结');
        total=d.total;inventory.push(...d.objects);offset+=d.objects.length;
        if(d.complete)break;
      }while(offset<5000);
      if(inventory.length!==total||new Set(inventory.map(o=>o.objectId)).size!==inventory.length)
        throw new DomainError('unknown','MEMBER_TYPE_LIST_INVALID','结构体清单重复或未完整取得，保持冻结');
      const matches=inventory.filter(o=>o.path?.at(-1)?.toLowerCase()===typeName);
      if(matches.length!==1||matches[0].objectId!==a.typeObjectId||matches[0].objectType!=='structure'||
        matches[0].nativeTypeId!=='2db5746d-d284-4425-9f7f-2663a34b0ebc'||
        canonical(matches[0].path?.slice(0,-1))!==canonical(appPath))
        throw new DomainError('unsupported','MEMBER_TYPE_NOT_UNIQUE','类型名未唯一绑定同一Application根节点的原生结构体，未修改');
      const typeDir=path.join(dir,'type-read');op.bridge={directory:typeDir};await this.store.saveOp(op);
      const typed=replySchema.parse(await this.executeNative(op,{operationId:op.operationId,command:'read',projectPath:s.workingPath,
        args:{projectId:a.projectId,targetKind:'application',applicationId:a.applicationId,objectId:a.typeObjectId},
        ...(s.editMode==='direct'?{fileGuard:{expectedDiskHash:s.diskHash!,mode:'direct' as const}}:{})},typeDir,
        async pid=>{op.bridge!.pid=pid;await this.store.saveOp(op);}));
      if(typed.status!=='succeeded')return typed;
      this.validateDirect(typed,s);typeOriginal=typed.data;
      if(typeOriginal?.objectId!==a.typeObjectId||typeOriginal.applicationId!==a.applicationId||typeOriginal.objectType!=='structure'||
        typeOriginal.nativeTypeId!=='2db5746d-d284-4425-9f7f-2663a34b0ebc'||typeOriginal.hasImplementation!==false||
        typeOriginal.implementation!==''||typeof typeOriginal.declaration!=='string'||
        typeOriginal.contentHash!==a.expectedTypeHash||codeHash(typeOriginal.declaration,'')!==typeOriginal.contentHash||
        canonical(typeOriginal.path)!==canonical(matches[0].path))
        throw new DomainError('conflict','MEMBER_TYPE_CHANGED','结构体身份、原文或版本变化，未修改');
      (op as any).variableTypeOriginal=typeOriginal;
    }
    let plan;
    try {plan=typeOriginal?planMemberInitializerEdit(before.declaration,typeOriginal.declaration,before.path.at(-1),typeOriginal.path.at(-1),a):
      planVariableEdit(before.declaration,before.objectType,before.path.at(-1),a,(op as any).variableDirectChildNames);}
    catch(e:any){throw new DomainError('unsupported','VARIABLE_DECLARATION_UNSUPPORTED',e.message);}
    if(plan.declaration===before.declaration)return reply('succeeded','目标原值已相同，未修改或保存',{...before,snapshot:s.snapshot,diskHash:s.diskHash,noOp:true,
      editEvidence:{action:a.action,name:a.name,...(a.section?{section:a.section}:{}),
        ...(typeOriginal?{memberName:a.memberName,typeObjectId:typeOriginal.objectId,typeContentHash:typeOriginal.contentHash,
          fieldType:(plan as ReturnType<typeof planMemberInitializerEdit>).fieldType}:{}),range:plan.range,before:plan.before,after:plan.after,
        ...('typeRange' in plan?{typeRange:plan.typeRange,beforeType:plan.beforeType,afterType:plan.afterType}:{})}});
    if(digest(await fs.readFile(s.workingPath))!==a.expectedDiskHash)throw new DomainError('conflict','VARIABLE_DISK_CHANGED','定位后磁盘版本改变，未修改');
    const effective={...a,declaration:plan.declaration,implementation:before.implementation,objectType:before.objectType,variableEdit:true,
      ...(a.action==='add-member-initializer'?{memberInsertion:{...plan.range,text:plan.after}}:{}),
      ...(initializerGuard?{initializerInsertion:{...plan.range,text:plan.after},initializerTargetGuard:initializerGuard}:{}),
      ...(childGuard?{variableChildGuard:childGuard}:{}),
      ...(typeOriginal?{variableTypeGuard:{objectId:typeOriginal.objectId,applicationId:typeOriginal.applicationId,
        contentHash:typeOriginal.contentHash,path:typeOriginal.path}}:{})};
    (op as any).effectiveArgs=effective;(op as any).variableOriginal=before;op.bridge={directory:dir};await this.store.saveOp(op);
    return this.bridge(op,'change',s,effective);
  }
  private async searchPage(op:Operation,s:Session,currentHash:string):Promise<Reply> {
    const a=op.args;
    const source=(await this.store.operations()).find(o=>o.status==='succeeded'&&o.tool==='project_search'&&o.args.projectId===a.projectId&&
      o.args.applicationId===a.applicationId&&(o.args.targetKind??'application')===(a.targetKind??'application')&&o.args.offset===0&&!o.args.expectedVersion&&o.response?.data?.version===a.expectedVersion);
    const conflict=()=>{throw new DomainError('conflict','SEARCH_VERSION_CHANGED','搜索工程、查询、模式、范围或文件版本不匹配，请从首个查询重新开始；未派发IDE');};
    if(!source)conflict();
    const original=source!,sa=original.args;
    const invalid=()=>{throw new DomainError('unknown','SEARCH_EVIDENCE_INVALID','原搜索归属、结果或原始证据无法确认，保持冻结；未重新采集');};
    if(!schemas.project_search.safeParse(sa).success||!Array.isArray(sa.areas)||original.response!.status!=='succeeded'||original.response!.operationId!==original.operationId||original.response!.requestId!==original.requestId)invalid();
    if(typeof original.project?.workingPath!=='string'||typeof original.project?.sourcePath!=='string'||!path.isAbsolute(original.project.workingPath)||!path.isAbsolute(original.project.sourcePath))invalid();
    if(!original.project||original.project.projectId!==s.projectId||pathKey(original.project.workingPath)!==pathKey(s.workingPath)||
      pathKey(original.project.sourcePath)!==pathKey(s.sourcePath)||original.project.applicationId!==sa.applicationId||
      !original.bridge||original.bridge.directory!==this.store.file('ipc/'+original.operationId))invalid();
    let raw:Reply;
    try {raw=replySchema.parse(await readJson(path.join(original.bridge!.directory,'observed-after-exit.json')));}catch {return invalid();}
    if(raw.operationId!==original.operationId||raw.status!=='succeeded')invalid();
    const old=original.response!.data!.searchVersion===undefined&&original.response!.data!.matchMode===undefined&&sa.matchMode===undefined;
    const oldIdentifier=original.response!.data!.searchVersion===SEARCH_RESULT_VERSION&&sa.matchMode==='identifier'&&original.response!.data!.lexerVersion===LEGACY_IDENTIFIER_LEXER_VERSION;
    let verified:Reply;
    try {
      verified=searchResult(raw,sa,{legacy:old,identifierVersion:oldIdentifier?LEGACY_IDENTIFIER_LEXER_VERSION:undefined});
      this.validateEvidence(original,verified,original.project);
      if(canonical(verified.data)!==canonical(original.response!.data))invalid();
    } catch {return invalid();}
    if((raw.data?.scope as any)?.propertyCoverageVersion!==PROPERTY_COVERAGE_VERSION&&(raw.data?.scope as any)?.skippedObjects?.some((o:any)=>[PROPERTY_NATIVE,ACCESSOR_NATIVE].includes(o.nativeTypeId)))
      throw new DomainError('conflict','PROPERTY_COVERAGE_UPGRADE','合法旧检索清单跳过了Property/Get/Set；请重新首查，未派发IDE或冻结');
    if((raw.data?.scope as any)?.methodCoverageVersion===undefined&&(raw.data?.scope as any)?.skippedObjects?.some((o:any)=>o.nativeTypeId==='f8a58466-d7f6-439f-bbb8-d4600e41d099'))
      throw new DomainError('conflict','METHOD_COVERAGE_UPGRADE','合法旧检索清单跳过了Method，覆盖范围已扩展；请重新首查，未派发IDE或冻结');
    if(original.response!.data!.diskHash!==currentHash||sa.query!==a.query||sa.caseSensitive!==a.caseSensitive||
      canonical([...sa.areas].sort())!==canonical([...a.areas].sort())||sa.maxResults!==a.maxResults||(sa.matchMode??'literal')!==(a.matchMode??'literal')||
      a.offset>(original.response!.data!.page as any).retainedMatches)conflict();
    if(old)throw new DomainError('conflict','SEARCH_SCANNER_VERSION_CHANGED','合法旧字面清单已核实，但检索版本已升级；请显式从第一页重新搜索，未冻结或派发IDE');
    if(oldIdentifier)throw new DomainError('conflict','SEARCH_LEXER_VERSION_CHANGED','合法旧标识符清单已按原词法核实，直接地址边界已修正；请显式重新首查，未冻结或派发IDE');
    if(original.response!.data!.searchVersion!==SEARCH_RESULT_VERSION||original.response!.data!.lexerVersion!==((sa.matchMode??'literal')==='identifier'?IDENTIFIER_LEXER_VERSION:null))invalid();
    const result=searchResult({...raw,operationId:op.operationId},a,{origin:{kind:'recorded-inventory',inventoryOperationId:original.operationId}});
    if(result.status!=='succeeded')invalid();
    const after=digest(await fs.readFile(s.workingPath));if(after!==currentHash)throw new DomainError('unknown','READ_ONLY_FILE_CHANGED','搜索续页期间文件变化，保持冻结；未启动IDE');
    if(result.data)result.data.pageFileEvidence={beforeDiskHash:currentHash,afterDiskHash:after};
    this.validateEvidence(op,result,s);return result;
  }
  private async nativePage(op:Operation,s:Session,currentHash:string):Promise<Reply> {
    const a=op.args;
    if(!a.expectedVersion)throw new DomainError('conflict','NATIVE_PAGE_VERSION_REQUIRED','续页必须使用原清单版本，未启动 IDE');
    const source=(await this.store.operations()).find(o=>!o.resident&&o.status==='succeeded'&&o.tool===op.tool&&o.args.projectId===a.projectId&&o.args.deviceId===a.deviceId&&o.args.applicationId===a.applicationId&&o.args.targetKind===a.targetKind&&
      o.args.offset===0&&!o.args.valueRead&&!o.args.fieldRead&&!o.args.sourceRead&&(o.response?.data?.readOrigin as any)?.kind==='ide'&&o.response?.data?.version===a.expectedVersion);
    if(!source || source.response!.data!.diskHash!==currentHash || source.args.maxNodes!==a.maxNodes || source.args.maxParameters!==a.maxParameters || source.args.maxReferences!==a.maxReferences ||
      op.tool==='variable_inspect'&&(source.args.objectId!==a.objectId||source.args.name!==a.name||source.args.caseSensitive!==a.caseSensitive||source.args.maxObjects!==a.maxObjects||source.args.maxEntries!==a.maxEntries||
        (source.args.includeInitializerMembers===true)!==(a.includeInitializerMembers===true)||a.includeInitializerMembers===true&&(source.args.maxInitializerMembers??200)!==(a.maxInitializerMembers??200)))
      throw new DomainError('conflict','NATIVE_VERSION_CHANGED','未找到同一工程/设备/范围/磁盘版本的原清单，请从第一页重新查询');
    if(!source.project||pathKey(source.project.workingPath)!==pathKey(s.workingPath)||!source.bridge)
      throw new DomainError('unknown','NATIVE_INVENTORY_UNCONFIRMED','原清单归属或证据目录无法确认，保持冻结');
    let raw:Reply;
    try {raw=replySchema.parse(await readJson(path.join(source.bridge.directory,'observed-after-exit.json')));}
    catch {throw new DomainError('unknown','NATIVE_INVENTORY_UNCONFIRMED','原清单记录缺失或损坏，保持冻结，不重新派发');}
    if(raw.operationId!==source.operationId || raw.status!=='succeeded')throw new DomainError('unknown','NATIVE_INVENTORY_UNCONFIRMED','原清单证据无法确认，未重新读取或派发');
    if(op.tool==='variable_inspect'&&a.includeInitializerMembers===true){
      // Only the explicit new mode is recomputed here. Legacy v2 table results
      // and identities retain their existing path; do not silently reparse pages.
      const invalid=()=>{throw new DomainError('unknown','VARIABLE_MEMBER_EVIDENCE_INVALID','原成员清单身份、原文或已发布结果无法核实，保持冻结；未派发IDE');};
      if(!schemas.variable_inspect.safeParse(source.args).success||source.response!.operationId!==source.operationId||source.response!.requestId!==source.requestId||
        source.project.projectId!==s.projectId||source.project.applicationId!==a.applicationId||pathKey(source.project.sourcePath)!==pathKey(s.sourcePath)||source.bridge.directory!==this.store.file('ipc/'+source.operationId))invalid();
      try{
        const verified=variableResult(raw,source.args);
        this.validateEvidence(source,verified,source.project);
        if(canonical(verified.data)!==canonical(source.response!.data))invalid();
      }catch{return invalid();}
    }
    if(op.tool==='variable_inspect'&&(raw.data?.scope as any)?.propertyCoverageVersion!==PROPERTY_COVERAGE_VERSION&&(raw.data?.scope as any)?.skippedObjects?.some((o:any)=>[PROPERTY_NATIVE,ACCESSOR_NATIVE].includes(o.nativeTypeId))){
      try{const verified=variableResult(raw,source.args);this.validateEvidence(source,verified,source.project);if(canonical(verified.data)!==canonical(source.response!.data))throw Error('Old published table differs');}
      catch{throw new DomainError('unknown','NATIVE_INVENTORY_UNCONFIRMED','旧属性覆盖清单证据无法核实，保持冻结');}
      throw new DomainError('conflict','PROPERTY_COVERAGE_UPGRADE','合法旧变量清单跳过了Property/Get/Set；请重新首查，未派发IDE或冻结');
    }
    if(op.tool==='variable_inspect'&&(raw.data?.scope as any)?.methodCoverageVersion===undefined&&(raw.data?.scope as any)?.skippedObjects?.some((o:any)=>o.nativeTypeId==='f8a58466-d7f6-439f-bbb8-d4600e41d099')){
      try{const verified=variableResult(raw,source.args);this.validateEvidence(source,verified,source.project);if(canonical(verified.data)!==canonical(source.response!.data))throw Error('Old published table differs');}
      catch{throw new DomainError('unknown','NATIVE_INVENTORY_UNCONFIRMED','旧变量清单证据无法核实，保持冻结');}
      throw new DomainError('conflict','METHOD_COVERAGE_UPGRADE','合法旧变量清单跳过了Method；请重新首查，未重新采集或冻结');
    }
    if(op.tool==='variable_inspect'&&source.response!.data!.parserVersion!==VARIABLE_PARSER_VERSION){
      // Verify the old native inventory before distinguishing a normal parser
      // upgrade from corrupt evidence. No old table is silently reinterpreted.
      const verified=variableResult({...raw,operationId:op.operationId},{...a,offset:0,expectedVersion:undefined,sourceRead:undefined});
      this.validateEvidence({...op,args:{...a,expectedVersion:undefined}},verified,s);
      const previous=source.response!.data!.parserVersion;
      if(previous===undefined||previous==='declaration-variables-v1')
        throw new DomainError('conflict','VARIABLE_PARSER_VERSION_CHANGED','声明解析器已升级，原版本不能续页或读详情；请显式从首个查询重新开始，未冻结、未派发IDE');
      throw new DomainError('unknown','NATIVE_INVENTORY_UNCONFIRMED','原变量表解析器版本记录无法确认，保持冻结');
    }
    const result=op.tool==='io_mapping_inspect'?ioMappingPage({...raw,operationId:op.operationId},a,{kind:'recorded-inventory',inventoryOperationId:source.operationId}):op.tool==='variable_inspect'?variableResult({...raw,operationId:op.operationId},a,{kind:'recorded-inventory',inventoryOperationId:source.operationId}):nativeInventoryResult({...raw,operationId:op.operationId},a,op.tool,{kind:'recorded-inventory',inventoryOperationId:source.operationId});
    if(result.status==='conflict'&&result.error?.code==='NATIVE_VERSION_CHANGED')throw new DomainError('unknown','NATIVE_INVENTORY_UNCONFIRMED','原清单证据与已记录版本不一致，保持冻结');
    const after=digest(await fs.readFile(s.workingPath));
    if(after!==currentHash)throw new DomainError('unknown','READ_ONLY_FILE_CHANGED','分页读取期间文件变化，未启动 IDE，保持冻结');
    if(result.data)result.data.pageFileEvidence={beforeDiskHash:currentHash,afterDiskHash:after};
    this.validateEvidence(op,result,s);return boundNativeReply(result);
  }
  private async recordedComparisonSnapshot(id:string):Promise<Snapshot> {
    const source=await this.store.operation(id);
    if(!source)throw new DomainError('failed','COMPARE_BASELINE_MISSING','缺少指定快照记录，无法比较；未推断对象不存在');
    if(source.tool!=='project_compare'||source.args.mode!=='capture'||source.status!=='succeeded')
      throw new DomainError('conflict','COMPARE_CAPTURE_REQUIRED','只能比较本工具已成功采集的原始工程记录');
    const original=source.project,registered=(await this.store.registry()).projects.find(s=>s.projectId===original?.projectId);
    if(!original||!registered||!source.bridge||source.bridge.directory!==this.store.file('ipc/'+source.operationId)||
      pathKey(registered.sourcePath)!==pathKey(original.sourcePath)||pathKey(registered.workingPath)!==pathKey(original.workingPath))
      throw new DomainError('unknown','COMPARE_EVIDENCE_INVALID','快照工程归属或原证据目录无法确认，保持冻结');
    await assertNotIsolated(this.store,original.projectId,[original.sourcePath,original.workingPath]);
    await this.store.acquire(original.sourcePath);
    let snapshot:Snapshot;
    try {
      const raw=replySchema.parse(await readJson(path.join(source.bridge.directory,'observed-after-exit.json')));
      snapshot=captureSnapshot(raw,source.args,original,source.operationId);
    } catch(e:any) {throw new DomainError('unknown','COMPARE_EVIDENCE_INVALID','原生快照证据缺失/损坏，未重新采集：'+e.message);}
    if((source.response?.data?.snapshot as any)?.version!==snapshot.version)
      throw new DomainError('unknown','COMPARE_EVIDENCE_INVALID','原始快照与已发布版本不一致，保持冻结');
    return snapshot;
  }
  private async compareRecorded(op:Operation,s:Session):Promise<Reply> {
    await maintenanceGuard();await assertNotIsolated(this.store,s.projectId,[s.sourcePath,s.workingPath]);
    const a=op.args,currentHash=digest(await fs.readFile(s.workingPath));
    if(currentHash!==s.diskHash)throw new DomainError('conflict','COMPARE_DISK_CHANGED','目标副本已在外部变化；未混合当前文件和旧快照');
    const baseline=await this.recordedComparisonSnapshot(a.baselineOperationId),target=await this.recordedComparisonSnapshot(a.targetOperationId);
    if(target.identity.projectId!==s.projectId||target.identity.applicationId!==a.applicationId)
      throw new DomainError('conflict','COMPARE_TARGET_MISMATCH','目标快照不属于当前指定工程/应用');
    const expectedPath=target.identity.origin==='registered-source'?s.sourcePath:s.workingPath;
    if(digest(await fs.readFile(expectedPath))!==target.identity.diskHash)
      throw new DomainError('conflict','COMPARE_VERSION_CHANGED','目标文件版本已不再对应快照；未混合版本');
    const result=compareReply(baseline,target,a);
    if(digest(await fs.readFile(s.workingPath))!==currentHash||digest(await fs.readFile(expectedPath))!==target.identity.diskHash)
      throw new DomainError('unknown','READ_ONLY_FILE_CHANGED','对比期间文件变化，结果未确认，保持冻结');
    return result;
  }
  private async copySource(op:Operation,source:string):Promise<Session> {
      await assertNotIsolated(this.store,undefined,[source]);
      if(!this.config.testMode && path.extname(source).toLowerCase()!=='.project')
        throw new DomainError('unsupported','PROJECT_FORMAT','仅接受 .project 工程');
      const projectId=randomUUID();const directory=this.store.file('projects/'+projectId);
      const workingPath=path.join(directory,path.basename(source));
      const sourceHash=digest(await fs.readFile(source));
      const session:Session={projectId,sessionId:randomUUID(),sourcePath:source,workingPath,sourceHash};
      // 首先固定候选身份。复制/发布中断时保留这份原记录，不能另造工程或重放。
      op.project=session;await this.store.saveOp(op);
      await this.store.acquire(source);
        await fs.mkdir(directory,{recursive:true});
        if(this.config.testMode) await fs.copyFile(source,workingPath,1);
        else {
          // 辅助程序只复制被排他打开的磁盘工程。锁文件和打开失败都明确拒绝。
          const locks=[source+'.lock',source+'.lck',source+'.~lock'];
          if((await Promise.all(locks.map(f=>fs.access(f).then(()=>true,()=>false)))).some(Boolean))
            throw new DomainError('conflict','SOURCE_BUSY','源工程存在 IDE 锁；请先保存并关闭该测试样本');
          try { await promisify(execFile)('powershell.exe',['-NoProfile','-File',path.join(ROOT,'scripts','copy-closed-project.ps1'),'-SourcePath',source,'-DestinationPath',workingPath],{windowsHide:true,timeout:15000}); }
          catch { throw new DomainError('conflict','SOURCE_BUSY','无法排他读取源工程；请保存并关闭样本，检查访问权限'); }
        }
        if(sourceHash!==digest(await fs.readFile(source)) || sourceHash!==digest(await fs.readFile(workingPath)))
          throw new DomainError('conflict','SOURCE_CHANGED','复制期间源工程发生变化，未打开副本');
      return session;
  }
}
