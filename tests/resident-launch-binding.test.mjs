import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {promises as fs, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ResidentChannel} from '../dist/resident.js';
import {EngineeringService} from '../dist/service.js';
import {digest, readJson} from '../dist/storage.js';
import {waitForOperation} from './operation-wait.mjs';

for (const fault of ['entry error','ledger write fails','different PID observed']) test('resident first startup binds request before spawn: '+fault,async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'resident-start-binding-'));
  const file=path.join(root,'empty.project');
  await fs.writeFile(file,'offline fixture');
  const config={dataDir:path.join(root,'data'),executable:process.execPath,profile:'fixture',noUI:false,timeoutMs:5000,responseWaitMs:5000,testMode:true};
  const identity={version:1,platform:process.platform,host:os.hostname().toLowerCase(),pid:23456,startId:'123456'};
  let child, intent, atSpawn;
  const channel=new ResidentChannel(config,path.resolve('.'),{
    occupancy:async()=>{},probe:async()=>({state:'running',identity:fault==='different PID observed'?{...identity,pid:23457}:identity}),
    spawn:(_exe,_args,opts)=>{
      child=new EventEmitter();child.pid=identity.pid;
      intent=JSON.parse(readFileSync(opts.env.INOPRO_RESIDENT_REQUEST,'utf8'));
      const ops=path.join(config.dataDir,'operations');
      assert.equal(readdirSync(ops).length,1);
      atSpawn=JSON.parse(readFileSync(path.join(ops,readdirSync(ops)[0]),'utf8')).value;
      writeFileSync(path.join(intent.directory,'first-error.json'),JSON.stringify({stage:'entry',error:{type:'ValueError',message:'fixture load failed'},ideExitRequested:false}));
      return child;
    }
  });
  const service=new EngineeringService(config,{executeResident:(...args)=>channel.execute(...args),residentOwned:()=>channel.owned()});
  t.after(async()=>{if(child)child.emit('exit',0,null);await channel.observe();await service.store.release();});
  if(fault==='ledger write fails'){
    const save=service.store.saveOp.bind(service.store);
    service.store.saveOp=async op=>{
      if(op.status==='running'&&op.bridge?.launchId&&!op.bridge.pid)throw Error('initial launch binding publication failed');
      await save(op);
    };
  }
  const args={requestId:'first-open',projectPath:file,sessionMode:'resident'};
  const response=await service.call('project_open',args);
  if(fault==='ledger write fails'){
    assert.equal(child,undefined);
    assert.notEqual(response.status,'succeeded');
    return;
  }
  const result=await waitForOperation(service.call.bind(service),response);
  assert.equal(result.error.code,fault==='different PID observed'?'RESIDENT_START_MISSING':'RESIDENT_NATIVE_ERROR');assert.equal(result.status,'unknown');
  const op=await service.store.operation(result.operationId);
  assert.equal(atSpawn.bridge.launchId,intent.launchId);assert.equal(atSpawn.bridge.pid,undefined);
  assert.equal(op.bridge.launchId,intent.launchId);assert.equal(op.bridge.pid,fault==='different PID observed'?undefined:identity.pid);
  assert.deepEqual(intent.firstRequest,{
    operationId:op.operationId,requestId:op.requestId,requestFingerprint:op.fingerprint,
    ownerIdentity:op.ownerIdentity,leases:await Promise.all([service.store.file('service.lock'),service.store.sourceLock(file)].map(async p=>({path:p,sha256:digest(await fs.readFile(p))})))
  });
  assert.equal(await readJson(path.join(intent.directory,'request-1.json')),undefined);
  assert.equal(await readJson(path.join(op.bridge.directory,'request.json')),undefined);
});
