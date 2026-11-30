import {errorDetails} from './exit-journal.js';
import {DomainError} from './contracts.js';

// Kept separate so offline lifecycle tests exercise the actual server gate.
export async function releaseObservedLease(adapter:{residentOwned?():boolean;assertResidentRelease?():Promise<void>},release:()=>Promise<void>) {
  if(adapter.residentOwned?.()){
    if(!adapter.assertResidentRelease)throw new DomainError('conflict','RESIDENT_LEASE_RETAINED','缺少常驻退出核验；客户端断开不是关闭或保存授权');
    await adapter.assertResidentRelease();
  }
  await release();
}

export interface LifecycleActions {
  stopAdmission():void;
  drain():Promise<void>;
  observe():Promise<void>;
  withoutLease?():boolean;
  retain?():Promise<any|undefined>;
  status():Promise<any>;
  release():Promise<void>;
  close():Promise<void>;
  record(event:string,data?:unknown):Promise<void>;
  failed(error:unknown):void;
}
// EOF ends admission, not native execution. A timed-out child still owns an
// observer; the process must outlive it and its evidence writes.
export class ServiceLifecycle {
  private shutdown?:Promise<void>;
  closing=false;
  readonly errors:{stage:string;error:unknown}[]=[];
  constructor(private actions:LifecycleActions) {}
  request(reason:string,error?:unknown):Promise<void> {
    if(this.shutdown)return this.shutdown;
    this.closing=true;
    this.actions.stopAdmission();
    const hold=setInterval(()=>{},1000); // promises/lease files alone do not keep Node alive
    this.shutdown=this.finish(reason,error).finally(()=>clearInterval(hold));
    return this.shutdown;
  }
  private failure(stage:string,error:unknown) {this.errors.push({stage,error});this.actions.failed(error);}
  private async log(event:string,data:unknown={}) {try {await this.actions.record(event,data);}catch(error){this.failure('record:'+event,error);}}
  private async phase(stage:string,run:()=>Promise<unknown>) {
    try {await run();return true;}catch(error){this.failure(stage,error);await this.log('shutdown-error',{stage,error:errorDetails(error)});return false;}
  }
  private async finish(reason:string,error?:unknown) {
    if(error!==undefined)this.failure(reason,error);
    await this.log('shutdown-requested',{reason,...(error===undefined?{}:{error:errorDetails(error)})});
    await this.phase('drain',()=>this.actions.drain());
    // Even if draining failed, never skip the original child/late publication.
    await this.phase('observe',()=>this.actions.observe());
    await this.log('observations-settled');
    let withoutLease=false;
    if(!this.errors.length)await this.phase('lease-history',async()=>{withoutLease=this.actions.withoutLease?.()===true;});
    if(withoutLease&&!this.errors.length) {
      // There is no lease to release. Do not scan global historical session
      // state on initialize/tools-list-only EOF. Keep this distinct from the
      // existing lease-retained journal used as resident reopen evidence.
      await this.log('lease-unacquired',{leaseAttempted:false,releaseInvoked:false,historicalStatusRead:false});
    }else {
      let retained:any,assessed=true;
      if(!this.errors.length&&this.actions.retain)assessed=await this.phase('retained-evidence',async()=>{retained=await this.actions.retain!();});
      if(retained!==undefined||!assessed)await this.log('lease-retained',retained??{reason:'Current completion evidence unconfirmed; no release'});
      else {
      let status:any;
      await this.phase('status',async()=>{status=await this.actions.status();});
      const pending=status?.data?.pending;
      if(!this.errors.length&&status?.status==='succeeded'&&status.data?.writeFrozen===false&&Array.isArray(pending)&&pending.length===0)
        await this.phase('release',()=>this.actions.release());
      else await this.log('lease-retained',{reason:'Original release prerequisites not met',status:status?.status??null,
        writeFrozen:status?.data?.writeFrozen??null,pendingCount:Array.isArray(pending)?pending.length:null});
      }
    }
    await this.phase('transport-close',()=>this.actions.close());
    await this.log('shutdown-completed',{errorCount:this.errors.length,operationSuccessNotImplied:true});
  }
}
