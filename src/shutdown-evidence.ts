import {promises as fs} from 'node:fs';
import path from 'node:path';
import {digest,canonical,pathKey} from './storage.js';
import {DomainError} from './contracts.js';

// Process-local EOF evidence only. No admission, operation recovery, or lease
// release authority. Raw files remain in their original paths and order.
export async function shutdownImage(directory:string) {
 const fail=()=>new DomainError('unknown','SHUTDOWN_EVIDENCE_UNCONFIRMED','当前操作退出核对证据缺失、改变或存在别名；保留租约和原记录');
 const stat=await fs.lstat(directory,{bigint:true});
 if(!stat.isDirectory()||stat.isSymbolicLink()||pathKey(await fs.realpath(directory))!==pathKey(directory)||!stat.ino)throw fail();
 const files=[];
 for(const name of (await fs.readdir(directory)).sort()){
  const file=path.join(directory,name),s=await fs.lstat(file,{bigint:true});
  if(!s.isFile()||s.isSymbolicLink()||!s.ino)throw fail();
  files.push({name,fileId:`${s.dev}:${s.ino}`,sha256:digest(await fs.readFile(file))});
 }
 for(const name of ['request.json','result.json','completed.json','service-verification.json'])if(!files.some(x=>x.name===name))throw fail();
 return canonical({directory:pathKey(directory),fileId:`${stat.dev}:${stat.ino}`,files});
}
