import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {Store,canonical,digest} from '../dist/storage.js';

async function sample() {
  const store=new Store(await fs.mkdtemp(path.join(os.tmpdir(),'operations-batch-')));
  for(let i=0;i<18;i++) {
    const id='12345678-1234-4567-89ab-'+String(i).padStart(12,'0');
    await store.saveOp({operationId:id,requestId:'read-'+i,args:{},tool:'task_inspect',fingerprint:'fixture',status:'succeeded',ownerPid:1});
  }
  const files=await fs.readdir(store.file('operations'));
  return {store,ids:files.map(file=>file.slice(0,-5))};
}

test('only identical raw bytes skip checksum work; every read returns independent JSON',async t=>{
  const {store,ids:[id]}=await sample(),file=store.file('operations/'+id+'.json');
  const op=await store.operation(id);op.args={label:'\ufffd'};
  const envelope=Buffer.from(JSON.stringify({schemaVersion:1,checksum:digest(canonical(op)),value:op}));
  const at=envelope.indexOf(Buffer.from('\ufffd'));
  assert.ok(at>0);
  const encoded=byte=>Buffer.concat([envelope.subarray(0,at),Buffer.from([byte]),envelope.subarray(at+3)]);
  const a=encoded(0xff),b=encoded(0xfe);
  assert.equal(a.toString('utf8'),b.toString('utf8'));
  const original=crypto.createHash.bind(crypto);let checks=0;
  const spy=t.mock.method(crypto,'createHash',(...args)=>{checks++;return original(...args);});
  syncBuiltinESMExports();t.after(()=>{spy.mock.restore();syncBuiltinESMExports();});
  const originals=new Map(),compare={phase:'compare',originals};
  await fs.writeFile(file,a);
  const first=await store.operation(id,{phase:'capture',originals});
  first.args.label='changed in memory';
  const same=await store.operation(id,compare);
  assert.deepEqual(same,op);assert.equal(checks,1);
  same.args.label='changed again';
  assert.deepEqual(await store.operation(id,compare),op);assert.equal(checks,1);
  await fs.writeFile(file,b);
  assert.deepEqual(await store.operation(id,compare),op);assert.equal(checks,2);
  await fs.writeFile(file,a);
  assert.deepEqual(await store.operation(id),op);assert.equal(checks,3);
  const launchScan={...compare,outsideLaunch:new Set([id])};
  assert.equal((await store.operations(launchScan)).some(row=>row.operationId===id),false);
  await fs.writeFile(file,b); // Same decoded text, different original bytes.
  assert.deepEqual((await store.operations(launchScan)).find(row=>row.operationId===id),op);
});

test('missing, unreadable, malformed and invalid records cannot seed or reuse a failed check',async()=>{
  const {store,ids:[id]}=await sample(),file=store.file('operations/'+id+'.json');
  const valid=await fs.readFile(file),originals=new Map(),capture={phase:'capture',originals},compare={phase:'compare',originals};
  const op=JSON.parse(valid).value;op.operationId='different';
  const mismatch=JSON.stringify({schemaVersion:1,checksum:digest(canonical(op)),value:op});
  for(const bad of ['{','{"schemaVersion":1,"checksum":"broken","value":{}}',mismatch]){
    await fs.writeFile(file,bad);
    await assert.rejects(store.operation(id,capture),{code:'CORRUPT_RECORD'});
    assert.equal(originals.size,0);
    await fs.writeFile(file,valid);await store.operation(id,capture);
    await fs.writeFile(file,bad);
    await assert.rejects(store.operation(id,compare),{code:'CORRUPT_RECORD'});
    originals.clear();
  }
  await fs.writeFile(file,valid);await store.operation(id,capture);
  await fs.unlink(file);assert.equal(await store.operation(id,compare),undefined);
  await fs.mkdir(file);
  await assert.rejects(store.operations(compare),{code:'CORRUPT_RECORD'});
});

test('launch recheck omits parsing only unchanged verified nonmembers; changed and new rows retain directory order',async t=>{
  const {store,ids}=await sample(), originals=new Map();
  await store.operations({phase:'capture',originals});
  const outsideLaunch=new Set(ids.slice(1));
  const changed=await store.operation(ids[3]);
  changed.bridge={launchId:'this-launch'};
  await store.saveOp(changed);
  const added={...changed,operationId:crypto.randomUUID()};
  await store.saveOp(added);
  const expected=(await store.operations()).filter(row=>[ids[0],changed.operationId,added.operationId].includes(row.operationId));
  const parse=JSON.parse,seen=[];
  t.mock.method(JSON,'parse',text=>{
    const envelope=parse(text);
    seen.push(envelope.value.operationId);
    return envelope;
  });
  const result=await store.operations({phase:'compare',originals,outsideLaunch});
  assert.deepEqual(result,expected);
  assert.deepEqual(seen.sort(),expected.map(row=>row.operationId).sort());
  result[0].args.mutated=true;
  assert.deepEqual(await store.operations({phase:'compare',originals,outsideLaunch}),expected);
});

test('omitted launch records still fail on changed malformed bytes, checksum or identity, disappearance and read errors',async t=>{
  const {store,ids:[id]}=await sample(), originals=new Map(),outsideLaunch=new Set([id]);
  await store.operations({phase:'capture',originals});
  const file=store.file('operations/'+id+'.json'), bytes=await fs.readFile(file);
  const wrongId={...JSON.parse(bytes).value,operationId:crypto.randomUUID()};
  const scan=()=>store.operations({phase:'compare',originals,outsideLaunch});
  for(const invalid of ['{',JSON.stringify({...JSON.parse(bytes),checksum:'bad'}),JSON.stringify({schemaVersion:1,value:wrongId,checksum:digest(canonical(wrongId))})]){
    await fs.writeFile(file,invalid);
    await assert.rejects(scan(),{code:'CORRUPT_RECORD'});
  }
  await fs.writeFile(file,bytes);
  const read=fs.readFile.bind(fs);
  for(const code of ['ENOENT','EACCES']){
    const failure=t.mock.method(fs,'readFile',(name,...args)=>{
      if(name===file)throw Object.assign(new Error(code),{code});
      return read(name,...args);
    });
    try{await assert.rejects(scan(),{code:'CORRUPT_RECORD'});}finally{failure.mock.restore();}
  }
});

test('launch recheck drains the failing batch and reports its first error in directory order',async t=>{
  const {store,ids}=await sample(), originals=new Map(),outsideLaunch=new Set(ids);
  await store.operations({phase:'capture',originals});
  const read=fs.readFile.bind(fs),started=[],finished=[],release=Promise.withResolvers();
  const batchStarted=Promise.withResolvers();
  t.mock.method(fs,'readFile',async file=>{
    const id=path.basename(file,'.json');
    started.push(id);
    if(started.length===8)batchStarted.resolve();
    try{
      if(id===ids[0]){await release.promise;throw Object.assign(new Error('gone'),{code:'ENOENT'});}
      if(id===ids[1])throw Object.assign(new Error('access'),{code:'EACCES'});
      return await read(file);
    }finally{finished.push(id);}
  });
  const result=store.operations({phase:'compare',originals,outsideLaunch});
  await batchStarted.promise;
  release.resolve();
  await assert.rejects(result,/操作记录在读取期间消失/);
  assert.deepEqual(started,ids.slice(0,8));
  assert.equal(finished.length,8);
});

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
  for(const kind of ['missing','corrupt'])for(const compare of [false,true]) {
    const {store,ids}=await sample(),real=store.operation.bind(store),reads=[];
    const originals=new Map();
    if(compare)await store.operations({phase:'capture',originals});
    store.operation=async (id,scan)=>{
      reads.push(id);
      if(id===ids[2]) {
        const file=store.file('operations/'+id+'.json');
        if(kind==='missing') await fs.unlink(file);
        else await fs.writeFile(file,'{"schemaVersion":1,"checksum":"broken","value":{}}');
      }
      return real(id,scan);
    };
    await assert.rejects(store.operations(compare?{phase:'compare',originals}:undefined),{code:'CORRUPT_RECORD'});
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
