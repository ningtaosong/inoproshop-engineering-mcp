import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {ServiceLifecycle} from '../dist/service-lifecycle.js';
import {EngineeringService} from '../dist/service.js';
import {Store} from '../dist/storage.js';
import {ExitJournal} from '../dist/exit-journal.js';
import {closedServiceShutdown} from '../dist/resident-early-open.js';
import {FixtureAdapter} from '../dist/fixture-adapter.js';
import {setup,app} from './helpers.mjs';
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const turn=()=>new Promise(r=>setImmediate(r));
function lifecycle(service,overrides={}) {
 const events=[],errors=[],counts={status:0,release:0,close:0};
 const life=new ServiceLifecycle({stopAdmission:()=>service.stopAdmission(),drain:()=>service.drain(),
  observe:async()=>{await service.adapter.waitForObservations?.();},withoutLease:()=>service.shutdownWithoutLease(),
  status:async()=>{counts.status++;return {status:'unknown',data:{writeFrozen:true,pending:[]}};},
  release:async()=>{counts.release++;},close:async()=>{counts.close++;},record:async(event,data)=>events.push({event,data}),
  failed:e=>errors.push(e),...overrides});return {life,events,errors,counts};
}
async function idle(adapter={}) {
 const env=await setup();const service=new EngineeringService({dataDir:env.dataDir,testMode:true},
  {execute(){throw Error('unexpected IDE');},reconcile(){throw Error('unexpected reconcile');},residentOwned:()=>false,...adapter});
 return {env,service};
}
test('production no-lease connection never evaluates or rewrites historical state on EOF',async()=>{
 const {service,env}=await idle();await fs.mkdir(env.dataDir,{recursive:true});
 const historical=path.join(env.dataDir,'service.lock');await fs.writeFile(historical,'historical opaque lease, not ours');
 service.store.operations=async()=>{throw Error('must not scan history');};
 const x=lifecycle(service);const a=x.life.request('stdin-end');assert.equal(x.life.request('stdin-close'),a);await a;
 assert.deepEqual(x.counts,{status:0,release:0,close:1});assert.equal(x.errors.length,0);
 assert.deepEqual(x.events.map(e=>e.event),['shutdown-requested','observations-settled','lease-unacquired','shutdown-completed']);
 assert.equal(await fs.readFile(historical,'utf8'),'historical opaque lease, not ours');
 assert.equal(service.store.hasLeaseAttempt(),false);
});
test('no-lease decision is unavailable before admission stops',async()=>{
 const {service}=await idle();assert.equal(service.shutdownWithoutLease(),false);service.stopAdmission();assert.equal(service.shutdownWithoutLease(),true);
});
for(const kind of ['direct','acquire'])test('lease attempt latched before awaited acquisition failure '+kind,async()=>{
 const {service,env}=await idle(),first=Error('uncertain publication'),entered=gate(),finish=gate();
 service.store.leases.acquire=async()=>{entered.resolve();await finish.promise;throw first;};
 const request=(kind==='direct'?service.store.lease(path.join(env.dataDir,'lock')):service.store.acquire()).catch(e=>e);
 if(kind==='direct')await entered.promise; // acquire may also stop at the maintenance gate.
 assert.equal(service.store.hasLeaseAttempt(),true);finish.resolve();await request;
 const x=lifecycle(service);await x.life.request('stdin-end');assert.equal(x.counts.status,1);assert.equal(x.counts.release,0);
 assert(!x.events.some(e=>e.event==='lease-unacquired'));
});
test('successfully released lease does not reset acquisition history',async()=>{
 const {service,env}=await idle();await service.store.lease(path.join(env.dataDir,'lock'));await service.store.release();
 assert.equal(service.store.hasLeaseAttempt(),true);const x=lifecycle(service);await x.life.request('stdin-end');assert.equal(x.counts.status,1);
});
for(const resident of [true,undefined,'false'])test('resident ownership must be explicitly false '+String(resident),async()=>{
 const {service}=await idle({residentOwned:()=>resident});const x=lifecycle(service);await x.life.request('stdin-end');assert.equal(x.counts.status,1);
 assert(!x.events.some(e=>e.event==='lease-unacquired'));
});
test('resident observation throw retains original exception and cannot authorize release',async()=>{
 const first=Error('ownership unknown'),{service}=await idle({residentOwned(){throw first;}}),x=lifecycle(service);
 await x.life.request('stdin-end');assert.equal(x.errors[0],first);assert.equal(x.counts.release,0);assert.equal(x.counts.status,1);
});
for(const stage of ['drain','observe','record'])test('failure cannot use successful no-lease shortcut '+stage,async()=>{
 const first=Error('FIRST '+stage),{service}=await idle(),x=lifecycle(service,{[stage]:async()=>{throw first;}});
 await x.life.request('stdin-end');assert.equal(x.errors[0],first);assert.equal(x.counts.release,0);assert.equal(x.counts.status,1);
 assert(!x.events.some(e=>e.event==='lease-unacquired'));
});
test('no-lease evidence publication failure remains failure rather than a successful exit',async()=>{
 const first=Error('journal denied'),{service}=await idle(),x=lifecycle(service,{record:async event=>{if(event==='lease-unacquired')throw first;}});
 await x.life.request('stdin-end');assert.equal(x.errors[0],first);assert.equal(x.counts.release,0);assert.equal(x.life.errors[0].stage,'record:lease-unacquired');
});
test('pending native evidence publication is drained even with no lease',async()=>{
 const entered=gate(),complete=gate(),{service}=await idle({waitForObservations:async()=>{entered.resolve();await complete.promise;}});
 const x=lifecycle(service),done=x.life.request('stdin-end');await entered.promise;assert.equal(x.counts.close,0);assert.equal(x.events.length,1);
 complete.resolve();await done;assert.equal(x.counts.close,1);assert.equal(x.counts.status,0);
});
test('no-lease journal cannot authorize resident predecessor completion',async()=>{
 const {service,env}=await idle(),runId='no-lease-run',identity={pid:12345,startId:'offline-identity'};
 const journal=new ExitJournal(path.join(env.dataDir,'service-lifecycle',runId),{runId,pid:identity.pid,processIdentity:identity});
 const x=lifecycle(service,{record:(event,data)=>journal.record(event,data)});await x.life.request('stdin-end');
 await assert.rejects(()=>closedServiceShutdown(service.store,identity,'2026-01-01T00:00:00.000Z',async p=>JSON.parse(await fs.readFile(p,'utf8'))),/normal service shutdown incomplete/);
});
test('accepted operation cannot race EOF into no-lease shortcut',async t=>{
 const env=await setup(),adapter=new FixtureAdapter(),entered=gate(),complete=gate();adapter.residentOwned=()=>false;
 const service=new EngineeringService({dataDir:env.dataDir,testMode:true,responseWaitMs:1},adapter),acquire=service.store.acquire.bind(service.store);
 t.after(()=>service.store.release());service.store.acquire=async()=>{entered.resolve();await complete.promise;await acquire();};
 const request=service.call('project_open',{requestId:'accepted-before-eof',projectPath:env.source,applicationId:app});await entered.promise;
 const x=lifecycle(service),done=x.life.request('stdin-end');await turn();assert.equal(x.counts.close,0);
 complete.resolve();await request;await done;assert.equal(x.counts.status,1);assert(!x.events.some(e=>e.event==='lease-unacquired'));
 assert.equal((await service.store.operations()).length,1);
});
test('older lifecycle repeats history status even when supplied no-lease proof (archived control)',{skip:!process.env.INOPRO_OLD_LIFECYCLE},async()=>{
 const {ServiceLifecycle:Old}=await import(process.env.INOPRO_OLD_LIFECYCLE);let status=0;
 await new Old({stopAdmission(){},drain:async()=>{},observe:async()=>{},withoutLease:()=>true,status:async()=>{status++;return {status:'unknown'};},
  release:async()=>{throw Error('release');},close:async()=>{},record:async()=>{},failed:e=>{throw e;}}).request('stdin-end');
 assert.equal(status,1,'old production path confirms unwanted historical scan');
});
