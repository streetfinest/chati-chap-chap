import assert from 'node:assert/strict';
import {uploadFile,abortPending} from '../web/uploader.js';
import {fingerprint} from '../web/transfer.js';
const storage=new Map();
globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const parts=new Map(),calls=[],received=[];
class MockXHR{
  constructor(){this.upload={};this.status=0}
  open(method,url){this.url=url}
  send(blob){setTimeout(async()=>{if(this.aborted)return;const n=Number(this.url.split('/').at(-1));const bytes=new Uint8Array(await blob.arrayBuffer());received.push(n);parts.set(n,bytes);this.upload.onprogress?.({loaded:bytes.length});this.status=200;this.onload?.()},3)}
  abort(){this.aborted=true;this.onabort?.()}
}
globalThis.XMLHttpRequest=MockXHR;
let record=null;
const api=async(path,{method='GET',body}={})=>{
  calls.push([method,path]);
  if(path==='/api/uploads'&&method==='POST'){record={id:'a'.repeat(32),name:body.name,size:body.size,chunk:8,parts:[]};return record}
  if(path.endsWith('/sign'))return {urls:Object.fromEntries(body.parts.map(n=>[n,'https://storage.test/'+n]))};
  if(path.endsWith('/complete')){
    assert.equal([...parts.values()].reduce((a,b)=>a+b.length,0),record.size);
    return {id:record.id,name:record.name,size:record.size};
  }
  if(method==='DELETE'){record=null;parts.clear();return {ok:true}}
  if(method==='GET'&&record)return {...record,parts:[...parts.keys()]};
  throw Error(path);
};
const file=new File([Uint8Array.from({length:19},(_,i)=>i)],'study.pdf',{lastModified:123});
let snapshots=[],pending=[];
const outcome=await uploadFile(file,{api,signal:new AbortController().signal,onProgress:p=>snapshots.push(p),onPending:p=>pending.push(p)});
assert.equal(outcome.name,'study.pdf');
assert.equal(snapshots[0].phase,'preparing');
assert.equal(snapshots.at(-1).phase,'complete');
assert.equal(snapshots.at(-1).done,file.size);
assert.ok(snapshots.some(s=>s.phase==='saving'));
assert.equal(pending.at(-1),null);
assert.equal(storage.size,0);
assert.deepEqual([...parts.entries()].sort((a,b)=>a[0]-b[0]).flatMap(([,p])=>[...p]),[...new Uint8Array(await file.arrayBuffer())]);
const hash=await fingerprint(file,true,false),key='ccc-v3-pending-'+hash;
const first=await file.slice(0,8).arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',first)),v=>v.toString(16).padStart(2,'0')).join('');
parts.clear();parts.set(1,new Uint8Array(first));received.length=0;
storage.set(key,JSON.stringify({id:record.id,hashes:{1:digest}}));
await uploadFile(file,{api,signal:new AbortController().signal,onProgress:p=>{},onPending:p=>{}});
assert.ok(!received.includes(1));
assert.equal(storage.size,0);
const c=new AbortController();c.abort();await assert.rejects(uploadFile(file,{api,signal:c.signal,onProgress:()=>{},onPending:()=>{}}),{name:'AbortError'});
storage.set(key,JSON.stringify({id:record.id}));await abortPending(api,{key,id:record.id});assert.equal(storage.size,0);
console.log('12 upload orchestration checks passed');
