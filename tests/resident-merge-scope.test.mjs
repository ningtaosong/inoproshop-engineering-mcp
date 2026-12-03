import {readFileSync as readPackageBytes} from 'node:fs';
const currentPackageVersion=JSON.parse(readPackageBytes(new URL('../package.json',import.meta.url),'utf8')).version;
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {schemas,outputSchemas,VERSION} from '../dist/contracts.js';
import {withoutResidentExtension} from './contract-compatibility.mjs';
import {planResidentInitializer} from '../dist/variable-edit.js';

for(const [header,objectType] of [['FUNCTION Sum : DINT','st_pou'],['FUNCTION_BLOCK Sum','function_block']])
 test('resident initializer changes only the ordinary local of '+header,()=>{
  const declaration=header+'\r\nVAR_INPUT\r\n Enabled : BOOL := TRUE;\r\nEND_VAR\r\nVAR\r\n x : DINT := 7; // 保留\r\nEND_VAR';
  const obj={objectType,path:['Application','Sum'],declaration};
  const edit={action:'set-initializer',name:'x',initializer:'8',expectedResidentVersion:'a'.repeat(64)};
  assert.equal(planResidentInitializer(obj,edit).declaration,declaration.replace(':= 7',':= 8'));
  assert.throws(()=>planResidentInitializer({...obj,declaration:declaration.replace('Enabled','X')},edit),/ambiguous/);
  assert.throws(()=>planResidentInitializer(obj,{...edit,name:'Enabled',initializer:'FALSE'}),/not unique/);
  const missing={...obj,declaration:declaration.replace('x : DINT := 7','x : DINT')};
  const add={...edit,action:'add-initializer'};
  assert.equal(planResidentInitializer(missing,add).declaration,declaration.replace(':= 7',':= 8'));
  assert.throws(()=>planResidentInitializer(obj,add),/already exists/);
  assert.throws(()=>planResidentInitializer(missing,{...add,section:'VAR_INPUT'}));
  const create={...edit,action:'add',name:'Fresh',type:'TIME',initializer:'T#8s'};
  assert.equal(planResidentInitializer(obj,create).declaration,declaration.replace(' // 保留\r\nEND_VAR',' // 保留\r\n Fresh : TIME := T#8s;\r\nEND_VAR'));
  assert.throws(()=>planResidentInitializer(obj,{...create,name:'enabled'}),/conflict/);
 });

test('STRUCT extension preserves historical variable_edit projection and all output',async()=>{
 const main=JSON.parse(await readFile('tests/fixtures/resident-main-0380-contracts.json','utf8')).variableEdit;
 assert.deepEqual(withoutResidentExtension(z.toJSONSchema(schemas.variable_edit,{io:'input'})),main.inputSchema);
 assert.deepEqual(z.toJSONSchema(outputSchemas.variable_edit),main.outputSchema);
 const s=z.toJSONSchema(schemas.variable_edit,{io:'input'});
 assert.equal(VERSION,currentPackageVersion);assert.equal(Object.keys(schemas).length,38);
 assert.ok(!s.required.includes('initializer'));assert.ok(s.properties.action.enum.includes('add-struct-field'));assert.ok(s.properties.expectedResidentVersion);
});
test('resident scalar add follows the local delimiter of an empty ordinary block',()=>{
 for(const eol of ['\r','\n','\r\n']){
  const declaration='VAR_GLOBAL\r\n (* END_VAR Fresh : DINT; 😀 *)'+eol+'\tEND_VAR';
  const obj={objectType:'gvl',path:['Application','Config'],declaration};
  const plan=planResidentInitializer(obj,{action:'add',name:'Fresh',type:'DINT',initializer:'-3',expectedResidentVersion:'b'.repeat(64)});
  const start=declaration.lastIndexOf('\tEND_VAR'),line='    Fresh : DINT := -3;'+eol;
  assert.equal(plan.patch.start,start);assert.equal(plan.patch.after,line);
  assert.equal(plan.declaration,declaration.slice(0,start)+line+declaration.slice(start));
 }
});
test('field-add rejects legacy initializer arguments and missing resident version',()=>{
 const request={requestId:'excluded-action',projectId:'10000000-0000-4000-8000-000000000001',applicationId:'10000000-0000-4000-8000-000000000002',objectId:'10000000-0000-4000-8000-000000000003',expectedHash:'a'.repeat(64),expectedSnapshot:'b'.repeat(64),expectedDiskHash:'c'.repeat(64),action:'add-struct-field',name:'Enable',type:'BOOL',initializer:'TRUE'};
 const result=schemas.variable_edit.safeParse(request);assert.equal(result.success,false);
 assert.ok(result.error.issues.length>0);
});
test('resident scalar initializer accepts the two FB sections and preserves per-action argument constraints',()=>{
 const id='10000000-0000-4000-8000-000000000001',hash='a'.repeat(64);
 const args={requestId:'set',projectId:id,applicationId:id,objectId:id,expectedHash:hash,expectedSnapshot:hash,expectedDiskHash:hash,action:'set-initializer',name:'Active',initializer:'TRUE',expectedResidentVersion:hash};
 assert.ok(schemas.variable_edit.safeParse(args).success);
 const add={...args,action:'add-initializer'};
 assert.ok(schemas.variable_edit.safeParse(add).success);
 const create={...args,action:'add',type:'BOOL'};
 assert.ok(schemas.variable_edit.safeParse(create).success);
 for(const section of ['VAR_INPUT','VAR_OUTPUT']){
  assert.ok(schemas.variable_edit.safeParse({...create,section}).success);
  assert.ok(schemas.variable_edit.safeParse({...add,section}).success);
  assert.ok(schemas.variable_edit.safeParse({...args,section,expectedOldInitializer:'FALSE'}).success);
  assert.equal(schemas.variable_edit.safeParse({...args,section}).success,false);
 }
 for(const change of [{section:'VAR'},{section:'VAR_IN_OUT'},{type:undefined},{type:'REAL'},{initializer:undefined},{expectedOldInitializer:'FALSE'},{memberName:'x'}])
  assert.equal(schemas.variable_edit.safeParse({...create,...change}).success,false);
 for(const change of [{section:'VAR_GLOBAL'},{type:'BOOL'},{expectedOldInitializer:'FALSE'},{literalPatch:{start:1}}])
  assert.equal(schemas.variable_edit.safeParse({...add,...change}).success,false);
 for(const change of [{action:'set-type',section:'VAR_INPUT',type:'DINT',expectedOldType:'BOOL',expectedOldInitializer:'FALSE'},{type:'BOOL'},{literalPatch:{start:1}}])
  assert.equal(schemas.variable_edit.safeParse({...args,...change}).success,false);
 const {expectedResidentVersion,...batch}=args;
 assert.ok(schemas.variable_edit.safeParse({...batch,section:'VAR_INPUT',expectedOldInitializer:'FALSE'}).success);
});
test('resident descriptions explicitly expose the limited field-add and initializer actions',async()=>{
 const server=await readFile('src/server.ts','utf8'),instructions=await readFile('instructions/inoproshop-workflow.md','utf8');
 assert.match(server,/add-struct-field/);assert.match(instructions,/add-struct-field/);
 for(const name of ['variable_usages','code_apply_change','project_build']){
  const line=server.split('\n').find(x=>x.startsWith('  '+name+':'));
  assert.match(line,/resident/);
 }
});
