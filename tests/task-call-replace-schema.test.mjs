import assert from 'node:assert/strict';
import {test} from 'node:test';
import {z} from 'zod';
import {schemas} from '../dist/contracts.js';

const expectedCall = schemas.task_call_replace.shape.expectedCall;
for (const target of ['draft-7', 'draft-2020-12']) {
  test(`expectedCall publishes string items and its original positions for ${target}`, () => {
    const schema = z.toJSONSchema(schemas.task_call_replace, {target, io:'input'}).properties.expectedCall;
    assert.deepEqual(JSON.parse(JSON.stringify(schema)), {
      type:'array', items:{type:'string'}, minItems:2, maxItems:2,
      prefixItems:[{type:'string', minLength:1}, {type:'string'}],
      description:'task_inspect 目标调用的完整 raw 数组。原程序名非空，原备注可为空。'
    });
  });
}
test('the original task_inspect pair is validated before service dispatch', () => {
  for (const pair of [['PRG',''],['PRG','中文备注'],['PRG','None']]) {
    assert.deepEqual(expectedCall.parse(pair), pair);
  }
  for (const input of [['',''],[null,''],['PRG',null],['PRG',1],['PRG'],['PRG','','extra'],'AB']) {
    assert.equal(expectedCall.safeParse(input).success, false);
  }
});
