import {normalize} from './storage.js';
import {lexSt} from './st-lex.js';
import {parseDeclaration} from './variables.js';
import {checkVariableName,checkedInitializer,type VariableType} from './variable-edit.js';

export const STRUCT_NATIVE='2db5746d-d284-4425-9f7f-2663a34b0ebc';
export function structFields(declaration:string,name:string){
  const source=normalize(declaration),scan=lexSt(source),parsed=parseDeclaration(source,'structure',name);
  const t=scan.tokens,fields=parsed.rows.filter((r:any)=>r.category==='type-field');
  if(scan.error||!parsed.complete||parsed.rows.some((r:any)=>r.category==='parse-gap')||!fields.length||
    t[0]?.text.toUpperCase()!=='TYPE'||t[1]?.text.toLowerCase()!==name.toLowerCase()||t[2]?.text!==':'||
    t[3]?.text.toUpperCase()!=='STRUCT'||t.at(-2)?.text.toUpperCase()!=='END_STRUCT'||t.at(-1)?.text.toUpperCase()!=='END_TYPE')
    throw new Error('Complete ordinary nonempty TYPE STRUCT declaration required');
  const seen=new Set<string>();
  for(const f of fields){
    checkVariableName(f.name);
    if(seen.has(f.name.toLowerCase())||f.modifiers?.length||f.addressRaw||!['BOOL','DINT','TIME'].includes(f.typeRaw.toUpperCase())||
      fields.filter((r:any)=>r.position.startOffset===f.position.startOffset).length!==1)
      throw new Error('Duplicate, shared, special or unsupported existing field');
    seen.add(f.name.toLowerCase());
    const parts=t.filter(x=>x.start>=f.position.startOffset&&x.end<=f.position.endOffset);
    if(parts[0]?.text!==f.name||parts[1]?.text!==':'||parts[2]?.text!==f.typeRaw||parts.at(-1)?.text!==';')
      throw new Error('Uncertain field boundary');
    if(f.hasExplicitInitializer){
      checkedInitializer(f.typeRaw.toUpperCase() as VariableType,f.initializerRaw);
      if(parts[3]?.text!==':='||!f.initializerPosition)throw new Error('Uncertain existing initializer');
    }else if(parts.length!==4||f.initializerRaw!==null)throw new Error('Incomplete scalar field');
  }
  return {source,t,fields,seen};
}

export function planStructField(declaration:string,name:string,edit:any){
  if(edit.action!=='add-struct-field'||!['BOOL','DINT','TIME'].includes(edit.type)||edit.initializer!==undefined||
    ['section','expectedOldInitializer','expectedOldType','memberName','typeObjectId','expectedTypeHash'].some(k=>edit[k]!==undefined))
    throw new Error('Struct field add requires only name and scalar type; no initializer or other edit');
  checkVariableName(edit.name);
  const {source,t,fields,seen}=structFields(declaration,name);
  if(seen.has(edit.name.toLowerCase())||edit.name.toLowerCase()===name.toLowerCase())throw new Error('Field name already exists or conflicts with DUT name');
  const close=t.at(-2)!,line=source.lastIndexOf('\n',close.start-1)+1;
  const ownLine=/^[ \t]*$/.test(source.slice(line,close.start));
  const at=ownLine?line:close.start;
  const first=fields[0].position.startOffset,start=source.lastIndexOf('\n',first-1)+1;
  const indent=/^[ \t]*$/.test(source.slice(start,first))?source.slice(start,first):'    ';
  const insertion=ownLine?`${indent}${edit.name} : ${edit.type};\n`:` ${edit.name} : ${edit.type}; `;
  return {declaration:source.slice(0,at)+insertion+source.slice(at),range:{startOffset:at,endOffset:at},before:'',after:insertion};
}

export function applyStructInsertion(raw:string,planned:string,guard:any){
  const source=normalize(raw),at=guard?.startOffset;
  if(!Number.isSafeInteger(at)||at<0||at!==guard.endOffset||at>source.length||typeof guard.text!=='string'||!guard.text||
    source.slice(0,at)+guard.text+source.slice(at)!==planned)throw new Error('Invalid struct insertion evidence');
  let offset=0,index=0;
  while(offset<at){if(raw.slice(index,index+2)==='\r\n')index+=2;else index++;offset++;}
  if(normalize(raw.slice(0,index))!==source.slice(0,at))throw new Error('Raw field insertion boundary changed');
  const endings=raw.slice(0,index).match(/\r\n|\r|\n/g),newline=endings?.at(-1)??'\n';
  const result=raw.slice(0,index)+guard.text.replace(/\n/g,newline)+raw.slice(index);
  if(normalize(result)!==planned)throw new Error('Raw field insertion did not preserve original text');
  return result;
}

