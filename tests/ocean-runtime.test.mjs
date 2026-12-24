import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {formatBytes} from '../web/transfer.js';
import {duration} from '../web/model.js';
import {normalizeItem,collectionFor} from '../web/live-model.js';
import {glyph} from '../web/crystal-icons.js';
const oldId='a'.repeat(32),noteId='b'.repeat(32),fileId='c'.repeat(32),newId='d'.repeat(32);
let rows=[{id:oldId,name:'Existing PDF.pdf',size:123456,created:1700000000,keep:true},{id:noteId,name:'',title:'Existing heading',text:'Existing note',created:1700000001,keep:true},{id:fileId,name:'Archived.pdf',size:9,created:1700000002,archived:true}];
let current,clipboard='',calls=[],attempts=0;
class El {
 constructor(hidden=false){this.dataset={};this.style={setProperty(){}};this.hidden=hidden;this.disabled=false;this.isConnected=true;this.events={};this.innerHTML='';this.classList={add(){},remove(){}}}
 querySelector(){return null}querySelectorAll(){return []}addEventListener(a,b){this.events[a]=b}setAttribute(){}removeAttribute(){}replaceWith(n){current=n}focus(){}contains(){return true}
}
const root=new El(),header=new El(),win=new El(),stage=new El(),overlay=new El(true),toast=new El(true),picker=new El();
stage.replaceChildren=()=>{current=null};stage.querySelector=()=>current;stage.append=n=>{current=n};root.querySelector=s=>({'.ccp-header':header,'.ccp-window':win,'.ccp-stage':stage,'.ccp-overlay':overlay,'.ccp-toast':toast,'.ccp-file-picker':picker}[s]||null);
const response=data=>({ok:true,status:200,json:async()=>structuredClone(data)});
async function fetchFake(path,opts){calls.push([path,opts.method]);if(path==='/api/login'||path==='/api/session/activity')return response({signedIn:true,csrf:'csrf',maxBytes:10000000,idleSeconds:300,expiresAt:Date.now()/1000+300});if(path==='/api/session'||path==='/api/logout')return response({signedIn:false});if(path.startsWith('/api/inbox')&&opts.method==='GET')return response({items:rows,version:'2'});const payload=opts.body?JSON.parse(opts.body):{};if(path==='/api/note'){const f={id:payload.id,name:'',title:payload.title,text:payload.text,created:1700000010};rows.unshift(f);return response(f)}if(path.startsWith('/api/inbox/')&&opts.method==='PATCH'){let f=rows.find(x=>x.id===path.split('/').pop());if(payload.name){f.display_name=payload.name;delete payload.name}Object.assign(f,payload);return response(f)}throw Error('Unexpected request '+path)}
const context={document:{querySelector:()=>root,createElement:()=>new El()},matchMedia:()=>({matches:true}),ResizeObserver:class{observe(){}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},navigator:{clipboard:{writeText:async v=>{clipboard=v}}},crypto:{randomUUID:()=>newId},fetch:fetchFake,URL,performance,AbortController,console,formatBytes,duration,normalizeItem,collectionFor,glyph,uploadFile:async(f,{onProgress})=>{attempts++;onProgress({phase:'uploading',done:f.size,rate:5});const raw={id:'e'.repeat(32),name:f.name,size:f.size,created:1700000020};rows.unshift(raw);return raw},abortPending:async()=>{}};
const src=fs.readFileSync(new URL('../web/app.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace('refresh();opening();setInterval','globalThis.test={go,enterWorkspace,unlock,lockWorkspace,checkIdle,views,saveText,updateHeading,updateEditor,openTextEditor,copyText,archiveText,restoreText,modify,addFiles,startUpload,files:()=>files,notes:()=>notes,draft:currentDraft,heading:currentHeading,edit:()=>textEditId,page:()=>page,transfer:()=>transfer};refresh();opening();setInterval');
vm.createContext(context);vm.runInContext(src,context);const t=context.test;
assert.match(current.innerHTML,/Your files/);
await t.enterWorkspace(new El());assert.match(overlay.innerHTML,/Unlock workspace/);assert.equal(calls.length,0);const field={value:'test-pass'},error={textContent:''},submit=new El(),form={querySelector:s=>s==='[type="submit"]'?submit:s==='[name="password"]'?field:error};await t.unlock(form);assert.equal(t.page(),'library');assert.match(current.innerHTML,/2 active items/);
await t.go('category',null,'Documents');assert.match(current.innerHTML,/Existing PDF.pdf/);
for(const cat of ['Photos','Videos','Applications','Other files']){await t.go('category',null,cat);assert.match(current.innerHTML,/No matching items/)}
await t.go('text');assert.match(current.innerHTML,/Text heading/);assert.match(current.innerHTML,/Existing heading/);
t.openTextEditor('new');t.updateHeading('New heading');t.updateEditor('Unsaved draft');
const before=current,oldCalls=calls.length;await t.copyText(noteId,new El());assert.equal(clipboard,'Existing note');assert.equal(t.edit(),'new');assert.equal(t.draft(),'Unsaved draft');assert.equal(t.heading(),'New heading');assert.equal(current,before);assert.equal(calls.length,oldCalls);
await t.saveText(new El());assert(t.notes().some(x=>x.heading==='New heading'&&x.text==='Unsaved draft'));assert.equal(t.edit(),newId);
t.openTextEditor(noteId);t.updateHeading('Updated heading');t.updateEditor('Updated content');await t.saveText(new El());assert.equal(t.notes().find(n=>n.id===noteId).heading,'Updated heading');assert.equal(t.notes().find(n=>n.id===noteId).created,1700000001);
await t.archiveText(noteId,new El());assert(t.notes().find(n=>n.id===noteId).archived);await t.go('archive');assert.match(current.innerHTML,/Archived.pdf/);assert.match(current.innerHTML,/Updated heading/);await t.restoreText(noteId,new El());assert(!t.notes().find(n=>n.id===noteId).archived);
await t.modify(oldId,{name:'New filename.pdf'},'Renamed');assert.equal(t.files().find(f=>f.id===oldId).originalName,'Existing PDF.pdf');
await t.go('search');assert.match(current.innerHTML,/Search by file name/);
await t.go('transfer');t.addFiles([{name:'Upload test.pdf',size:100}]);assert.match(current.innerHTML,/Upload test.pdf/);t.startUpload();await new Promise(r=>setTimeout(r,10));assert.equal(t.transfer().state,'complete');assert.equal(attempts,1);assert.match(current.innerHTML,/All done/);assert(t.files().some(f=>f.name==='Upload test.pdf'));
t.lockWorkspace();assert.equal(t.page(),'welcome');assert.equal(t.files().length,0);assert.equal(t.notes().length,0);assert.match(overlay.innerHTML,/Unlock workspace/);assert.equal(stage.inert,true);
console.log('Ocean Noir: real API adapters, 12 views, heading save/edit, direct clipboard without editor changes, archive/restore, rename, upload integration passed');
