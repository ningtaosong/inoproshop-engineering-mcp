import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AjvJsonSchemaValidator} from '@modelcontextprotocol/sdk/validation/ajv';
import {toJsonSchemaCompat} from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import {outputSchemas, reply} from '../dist/contracts.js';
import {toolOutput} from '../dist/native-output.js';

const validator = new AjvJsonSchemaValidator();
const validate = name => validator.getValidator(toJsonSchemaCompat(outputSchemas[name], {pipeStrategy:'output', strictUnions:true}));
const list = validate('object_list');
const status = validate('operation_status');
const rows = [
  {objectType:'structure', embeddedObjectTypes:[]},
  {objectType:'st_pou', embeddedObjectTypes:['a9ed5b7e-75c5-4651-af16-d2c27e98cb94','3b83b776-fb25-43b8-99f2-3c507c9143fc']}
];
const terminal = objects => toolOutput(reply('succeeded', 'list', {objects, total:objects.length, complete:true, nextOffset:null})).structuredContent;

test('object_list accepts resident type evidence on direct completion and when the same result is polled', () => {
  const result = terminal(rows);
  assert.deepEqual(result.data.objects, rows);
  assert.equal(list(result).valid, true);
  assert.equal(list(reply('running', 'pending')).valid, true);
  assert.equal(status(result).valid, true);
});

test('object_list still accepts a batch row without embedded type evidence', () => {
  assert.equal(list(terminal([{objectType:'st_pou', hasImplementation:true}])).valid, true);
});

for (const [label, invalid] of [
  ['null', {embeddedObjectTypes:null}],
  ['scalar', {embeddedObjectTypes:'ST'}],
  ['non-UUID entry', {embeddedObjectTypes:['ST']}],
  ['unrelated field', {...rows[1], unadvertised:true}]
]) {
  test('object_list rejects ' + label, () => {
    assert.equal(list(terminal([invalid])).valid, false);
  });
}
