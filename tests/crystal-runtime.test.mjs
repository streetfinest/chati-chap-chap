import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {formatBytes} from '../web/transfer.js';
import {duration} from '../web/model.js';
import {normalizeItem,collectionFor} from '../web/live-model.js';
import {glyph} from '../web/crystal-icons.js';
const oldId='a'.repeat(32),noteId='b'.repeat(32),newId='c'.repeat(32);
let rows=[{id:oldId,name:'Old file.pdf',size:123456,created:1700000000,text:'',keep:true},{id:noteId,name:'',title:'Old text',text:'Existing note',created:1700000001,keep:true}];
let uploadAttempts=0,aborted=0,draws=0,now=100,raf=null;
const gl=new Proxy({getShaderParameter:()=>true,getProgramParameter:()=>true,getUniformLocation:()=>1,getAttribLocation:()=>0,checkFramebufferStatus:()=>123,isContextLost:()=>false,FRAMEBUFFER_COMPLETE:123,drawArrays(){draws++}}, {get(o,k){if(k in o)return o[k];if(/^[A-Z_0-9]+$/.test(k))return 1;return ()=>({})}});
class Element{
 constructor(name=''){this.name=name;this.dataset={};this.events={};this.map={};this.clientWidth=950;this.clientHeight=720;this.classList={s:new Set,add:x=>this.classList.s.add(x),remove:x=>this.classList.s.delete(x),contains:x=>this.classList.s.has(x),toggle:(x,v)=>v?this.classList.s.add(x):this.classList.s.delete(x)};this.style={setProperty(){}};this.isConnected=true;this.hidden=name==='.ac-modal-back';this.disabled=false;this._html='';this.value='';this.firstElementChild=null}
 set innerHTML(v){this._html=v;this.map={};this.firstElementChild=v?new Element('pane'):null}get innerHTML(){return this._html}
 querySelector(x){return this.map[x]??=new Element(x)}querySelectorAll(){return []}addEventListener(k,f){this.events[k]=f}
 setAttribute(){}removeAttribute(){}getBoundingClientRect(){return {left:0,top:0,right:950,bottom:720,width:950,height:720}}
 cloneNode(){return new Element('clone')}contains(){return true}getContext(t){return this.name==='.ac-fluid'&&t==='webgl'?gl:null}remove(){}append(){}focus(){}click(){}
}
const root=new Element('root');
const response=data=>({ok:true,status:200,json:async()=>structuredClone(data)});
async function fakeFetch(path,opts){
 if(path==='/api/session')return response({signedIn:true,csrf:'test',maxBytes:10000000});
 if(path.startsWith('/api/inbox')&&opts.method==='GET')return response({items:rows,version:String(Date.now())});
 if(path.startsWith('/api/inbox/')&&opts.method==='PATCH'){
  const id=path.split('/').pop(),obj=rows.find(x=>x.id===id),body=JSON.parse(opts.body);for(const [k,v] of Object.entries(body))obj[k==='name'?'display_name':k]=v;return response(obj)
 }
 if(path==='/api/note'){const b=JSON.parse(opts.body);const obj={id:b.id,name:'',title:b.title,text:b.text,created:Date.now()/1000,keep:true};rows.push(obj);return response(obj)}
 throw Error('Unexpected '+opts.method+' '+path)
}
function fakeUpload(file,{signal,onPending,onProgress}){
 uploadAttempts++;
 onPending({id:'pending123',key:'local-example'});
 onProgress({phase:'uploading',done:file.size/4,rate:1024,elapsed:1});
 return new Promise((resolve,reject)=>{
  const delay=setTimeout(()=>{const item={id:newId,name:file.name,size:file.size,text:'',created:Date.now()/1000,keep:true};rows.push(item);onPending(null);onProgress({phase:'complete',done:file.size,rate:1024,elapsed:2});resolve(item)},60);
  signal.addEventListener('abort',()=>{clearTimeout(delay);reject(new DOMException('Paused','AbortError'))},{once:true});
 })
}
const context={document:{getElementById:()=>root,createElement:()=>new Element(),hidden:false,addEventListener(){}},window:{addEventListener(){},location:{}},performance:{now:()=>now},matchMedia:()=>({matches:false}),requestAnimationFrame:f=>(raf=f,1),cancelAnimationFrame(){},ResizeObserver:class{observe(){}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},navigator:{clipboard:{writeText:async()=>{}}},URL:{createObjectURL:()=>'',revokeObjectURL(){}},console,devicePixelRatio:1,fetch:fakeFetch,crypto,AbortController,DOMException,formatBytes,duration,normalizeItem,collectionFor,glyph,uploadFile:fakeUpload,abortPending:async()=>{aborted++}};
let src=fs.readFileSync(new URL('../web/app.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace("go('welcome');aurora();","globalThis.test={go,enterWorkspace,refresh,modify,addFiles,startUpload,pauseResume,cancelTransfer,files:()=>files,notes:()=>notes,transfer:()=>transfer,queued:()=>queued,mode:()=>mode,app,body,rolling:()=>rolling,endRoll};go('welcome');aurora();");
vm.createContext(context);vm.runInContext(src,context);const t=context.test;
await t.enterWorkspace();assert.equal(t.mode(),'library');assert.equal(t.files()[0].name,'Old file.pdf');assert.equal(t.notes()[0].text,'Existing note');assert(t.body.innerHTML.includes('Documents'));
now=200;raf(now);assert(draws===2);assert(t.app.classList.contains('ac-optics-on'));
assert(t.rolling());t.endRoll();assert(!t.rolling());
await t.modify(oldId,{archived:true},'Archived');assert(t.files()[0].archived);await t.modify(oldId,{archived:false},'Restored');assert(!t.files()[0].archived);
await t.modify(oldId,{name:'Renamed.pdf'},'Renamed');assert.equal(t.files()[0].name,'Renamed.pdf');assert.equal(t.files()[0].originalName,'Old file.pdf');
t.go('transfer');t.endRoll();t.addFiles([{name:'New.txt',size:1024,type:'text/plain'}]);assert.equal(t.queued().length,1);
t.startUpload();assert.equal(t.mode(),'progress');assert.equal(t.transfer().state,'running');t.pauseResume();await new Promise(r=>setTimeout(r,0));assert.equal(t.transfer().state,'paused');t.pauseResume();await new Promise(r=>setTimeout(r,90));assert.equal(t.transfer().state,'complete');assert.equal(t.files().find(x=>x.id===newId).size,1024);assert.equal(uploadAttempts,2);
t.go('transfer');t.endRoll();t.addFiles([{name:'Cancelled.txt',size:123,type:'text/plain'}]);t.startUpload();await t.cancelTransfer();await new Promise(r=>setTimeout(r,0));assert.equal(t.transfer(),null);assert.equal(aborted,1);assert(!t.files().some(x=>x.name==='Cancelled.txt'));
t.app.clientWidth=392;t.app.clientHeight=720;
for(const m of ['library','browse','transfer','text','notes','archive','welcome']){t.go(m,m==='browse'?{cat:'Documents'}:{});t.endRoll()}
console.log('Crystal runtime: live list normalization, metadata mutations, two-pass frame calls, rolling navigation, upload state, pause/resume, cancel, and both responsive branches passed with mocked browser/network.');
