import test from 'node:test';
import assert from 'node:assert/strict';
import {planStructField,applyStructInsertion,structFields,STRUCT_NATIVE} from '../dist/struct-field.js';
import {residentObject} from '../dist/resident.js';
import {schemas} from '../dist/contracts.js';
import {readFile} from 'node:fs/promises';
const edit={action:'add-struct-field',name:'Ready',type:'BOOL'};
const original='TYPE ST_Config :\nSTRUCT\n    Count : DINT := 7; // 中文 😀\n    Wait : TIME := T#5s;\nEND_STRUCT\nEND_TYPE';
test('shared raw fixtures retain exact insertion in both runtimes',async()=>{
 const rows=JSON.parse(await readFile(new URL('./fixtures/resident-struct-cases.json',import.meta.url),'utf8'));
 for(const r of rows){const p=planStructField(r.source,'ST_Config',{...edit,type:r.type});assert.deepEqual({...p.range,text:p.after},r.insertion);assert.equal(applyStructInsertion(r.source,p.declaration,r.insertion),r.expected);}
});
for(const newline of ['\n','\r\n','\r'])for(const type of ['BOOL','DINT','TIME'])test('exact one insertion, preserve raw text '+type+JSON.stringify(newline),()=>{
 const raw=original.replaceAll('\n',newline),p=planStructField(raw,'ST_Config',{...edit,type});
 const after=applyStructInsertion(raw,p.declaration,{...p.range,text:p.after});
 assert.equal(after,raw.replace('END_STRUCT','    Ready : '+type+';'+newline+'END_STRUCT'));
 assert.equal(p.before,'');assert.equal(p.range.startOffset,p.range.endOffset);
});
for(const raw of ['TYPE ST_Config : STRUCT Count : DINT; END_STRUCT END_TYPE','(* 中文 Ready *)\nTYPE ST_Config :\nSTRUCT\n\tCount : DINT; (* (* nested *) *)\nEND_STRUCT END_TYPE'])test('inline or nested comments retained '+raw,()=>{
 const p=planStructField(raw,'ST_Config',edit),after=applyStructInsertion(raw,p.declaration,{...p.range,text:p.after});
 assert.equal(after.slice(0,p.range.startOffset),raw.slice(0,p.range.startOffset));
 assert.equal(after.slice(p.range.startOffset+p.after.length),raw.slice(p.range.startOffset));
});
for(const body of ['', 'A,B : DINT;','A : ARRAY[0..1] OF BOOL;','A : INT;','A AT %IX0.0 : BOOL;','A : BOOL; a : TIME;','A : BOOL := 1;','A : TIME := T#61s;','A : BOOL','A : BOOL; (* unclosed','A : STRUCT B : BOOL; END_STRUCT;',"A : BOOL := 'END_STRUCT';",'A : BOOL; {attribute x}'])test('unsupported structure refused '+body,()=>assert.throws(()=>planStructField('TYPE ST_Config : STRUCT '+body+' END_STRUCT END_TYPE','ST_Config',edit)));
for(const change of [{name:'count'},{name:'ST_CONFIG'},{name:'TO_BOOL'},{name:'IF'},{type:'INT'},{initializer:'FALSE'},{section:'VAR_INPUT'},{memberName:'Other'},{expectedOldType:'BOOL'},{typeObjectId:'x'},{action:'add'}])test('unsupported field request '+JSON.stringify(change),()=>assert.throws(()=>planStructField(original,'ST_Config',{...edit,...change})));
test('same-spelling comments do not create a field',()=>assert.equal(structFields(original.replace('中文','Ready'),'ST_Config').seen.has('ready'),false));
test('native root DUT identity required, all source preserved',()=>{
 const aid='10000000-0000-4000-8000-000000000001',oid='20000000-0000-4000-8000-000000000001';
 const node={objectId:oid,applicationId:aid,parentId:aid,path:['Application','ST_Config'],nativeTypeId:STRUCT_NATIVE,embeddedObjectTypes:[],declaration:original,implementation:null};
 const state={nodes:{[oid]:node},applications:[aid]};assert.equal(residentObject(state,oid,aid).objectType,'structure');
 for(const change of [{applicationId:oid},{parentId:oid},{nativeTypeId:aid},{embeddedObjectTypes:[aid]},{implementation:''},{path:['Application','Different']},{declaration:original+' junk'}])assert.throws(()=>residentObject({...state,nodes:{[oid]:{...node,...change}}},oid,aid));
 assert.throws(()=>residentObject({...state,nodes:{[oid]:node,[aid]:{parentId:oid}}},oid,aid));
});
test('new action isolated from old variable_edit input semantics',()=>{
 const base={requestId:'struct-field',projectId:'10000000-0000-4000-8000-000000000001',applicationId:'20000000-0000-4000-8000-000000000001',objectId:'30000000-0000-4000-8000-000000000001',expectedHash:'a'.repeat(64),expectedSnapshot:'b'.repeat(64),expectedDiskHash:'c'.repeat(64),name:'Ready',type:'BOOL'};
 assert.equal(schemas.variable_edit.safeParse({...base,...edit,expectedResidentVersion:'d'.repeat(64)}).success,true);
 assert.equal(schemas.variable_edit.safeParse({...base,...edit}).success,false);
 for(const action of ['add','set-initializer','set-type','set-member-initializer','add-member-initializer','add-initializer'])assert.equal(schemas.variable_edit.safeParse({...base,action,expectedResidentVersion:'d'.repeat(64)}).success,false);
 assert.equal(schemas.variable_edit.safeParse({...base,action:'add',initializer:'TRUE'}).success,true);
 assert.equal(schemas.variable_edit.safeParse({...base,action:'add'}).success,false);
});
