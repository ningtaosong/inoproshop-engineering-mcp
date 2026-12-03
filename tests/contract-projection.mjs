import {withoutResidentExtension} from './contract-compatibility.mjs';
// Historical view only; current STRUCT action and its conditions have separate tests.
export function beforeStructFieldInput(_name,input){return withoutResidentExtension(structuredClone(input));}

// 0.43.3 added one optional field on object_list rows for resident native types.
export function beforeEmbeddedObjectTypes(name, output) {
  if (name === 'object_list') delete output.properties.data.properties.objects.items.properties.embeddedObjectTypes;
  return output;
}
