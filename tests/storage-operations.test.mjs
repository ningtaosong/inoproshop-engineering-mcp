import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../dist/storage.js';

async function sample() {
  const store=new Store(await fs.mkdtemp(path.join(os.tmpdir(),'operations-batch-')));
  for(let i=0;i<18;i++) {
    const id='12345678-1234-4567-89ab-'+String(i).padStart(12,'0');
    await store.saveOp({operationId:id,requestId:'read-'+i,args:{},tool:'task_inspect',fingerprint:'fixture',status:'succeeded',ownerPid:1});
  }
  const files=await fs.readdir(store.file('operations'));
  return {store,ids:files.map(file=>file.slice(0,-5))};
}

test('operation batches preserve directory order with reversed completions, and reread on the next call',async()=>{
  const {store,ids}=await sample();
  const real=store.operation.bind(store),waiting=[],started=[];
  store.operation=async id=>{
    started.push(id);
    await new Promise(resolve=>{
      waiting.push(resolve);
      if(waiting.length===8 || started.length===ids.length)
        while(waiting.length) waiting.pop()();
    });
    return real(id);
  };
  assert.deepEqual((await store.operations()).map(row=>row.operationId),ids);
  assert.deepEqual(started,ids);
  store.operation=real;
  await fs.writeFile(store.file('operations/'+ids[0]+'.json'),'{}');
  await assert.rejects(store.operations(),{code:'CORRUPT_RECORD'});
});

test('a file removed or corrupted after enumeration stops the scan before the next batch',async()=>{
  for(const kind of ['missing','corrupt']) {
    const {store,ids}=await sample(),real=store.operation.bind(store),reads=[];
    store.operation=async id=>{
      reads.push(id);
      if(id===ids[2]) {
        const file=store.file('operations/'+id+'.json');
        if(kind==='missing') await fs.unlink(file);
        else await fs.writeFile(file,'{"schemaVersion":1,"checksum":"broken","value":{}}');
      }
      return real(id);
    };
    await assert.rejects(store.operations(),{code:'CORRUPT_RECORD'});
    assert.deepEqual(reads,ids.slice(0,8));
  }
});

for(const first of ['missing','rejected']) {
  test('a failed operation batch drains all eight and reports the first directory entry: '+first,async()=>{
    const {store,ids}=await sample();
    const started=[],finished=[],pending=new Map();
    const full=Promise.withResolvers();
    store.operation=async id=>{
      started.push(id);
      const gate=Promise.withResolvers();
      pending.set(id,gate);
      if(started.length===8) full.resolve();
      try{return await gate.promise;}finally{finished.push(id);}
    };
    const error=new Error('first by enumeration');
    let settled=false;
    const result=store.operations().catch(e=>{settled=true;return e;});
    await full.promise;
    pending.get(ids[4]).reject(new Error('earlier completion'));
    if(first==='missing') pending.get(ids[1]).resolve(undefined);
    else pending.get(ids[1]).reject(error);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(settled,false);
    for(const [id,gate] of pending) gate.resolve({operationId:id});
    const failure=await result;
    if(first==='missing') assert.equal(failure.code,'CORRUPT_RECORD');
    else assert.equal(failure,error);
    assert.deepEqual(started,ids.slice(0,8));
    assert.equal(finished.length,8);
  });
}
