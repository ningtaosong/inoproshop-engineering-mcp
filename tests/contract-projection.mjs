import {withoutResidentExtension} from './contract-compatibility.mjs';
// Historical view only; current STRUCT action and its conditions have separate tests.
export function beforeStructFieldInput(_name,input){return withoutResidentExtension(structuredClone(input));}
