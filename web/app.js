import {formatBytes,fingerprint,partBounds,estimate,after,xhrPart} from './transfer.js';

const $=id=>document.getElementById(id);
const NS='http://www.w3.org/2000/svg';
const shapes={
 file:['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z','M14 2v6h6'],
 video:['M3 5h18v14H3z','m10 9 5 3-5 3z'],
 text:['M5 5h14M5 10h14M5 15h10M5 20h8'],
 download:['M12 3v12m-5-5 5 5 5-5','M4 16v4h16v-4'],
 copy:['M9 9h12v12H9z','M15 9V3H3v12h6'],
 trash:['M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7'],
 close:['m6 6 12 12M18 6 6 18']
};
let csrf='',maxBytes=0,authenticated=false,selected=[],items=[],version='',running=false,controller=null,activePending=null,cancelRequested=false,paused=false,refreshing=null,noteId=null;
const make=(tag,cl,txt)=>{const n=document.createElement(tag);if(cl)n.className=cl;if(txt!==undefined)n.textContent=txt;return n;};
function icon(name){const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');for(const d of shapes[name]){const p=document.createElementNS(NS,'path');p.setAttribute('d',d);s.append(p);}return s;}
function action(name,label,fn){const b=make('button','icon-button '+(name==='trash'?'delete':''));b.type='button';b.title=label;b.setAttribute('aria-label',label);b.append(icon(name));b.addEventListener('click',fn);return b;}
function status(text='',bad=false){$('status').hidden=!text;$('status').className='status'+(bad?' error':'');$('status').textContent=text;}
function localGet(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null;}}
function localSet(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch{}}
function localRemove(k){try{localStorage.removeItem(k);}catch{}}
function bytes(n){if(n>=1024**2)return (n>=1024**3?(n/1024**3).toFixed(2).replace(/\.?0+$/,'')+' GB':(n/1024**2).toFixed(1).replace(/\.0$/,'')+' MB');return formatBytes(n);}
async function api(path,{method='GET',body}={}){
 const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{'X-Chati':'1','X-CSRF':csrf,...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 let data;try{data=await r.json()}catch{}
 if(!r.ok){const e=Error(typeof data?.detail==='string'?data.detail:'Request failed ('+r.status+').');e.code=r.status;throw e;}
 return data;
}
function showSigned(signed){authenticated=signed;$('login').hidden=signed;$('workspace').hidden=!signed;$('loading').hidden=true;if(!signed)$('storage').textContent='Your private space';}
async function init(){
 try{const s=await api('/api/session');csrf=s.csrf||'';maxBytes=s.maxBytes;showSigned(s.signedIn);if(s.signedIn)await refresh(true);}
 catch(e){showSigned(false);$('login-status').textContent=e.message;}
}
$('login-form').addEventListener('submit',async e=>{e.preventDefault();$('login-button').disabled=true;$('login-status').textContent='Opening…';try{await api('/api/login',{method:'POST',body:{password:$('password').value}});$('password').value='';$('login-status').textContent='';await init();}catch(e){$('login-status').textContent=e.message;}finally{$('login-button').disabled=false;}});
$('logout').addEventListener('click',async()=>{if(running)return;try{await api('/api/logout',{method:'POST'});items=[];version='';selected=[];drawSelection();$('message').value='';showSigned(false);}catch(e){status(e.message,true);}});
async function copy(text){
 try{await navigator.clipboard.writeText(text);}
 catch{const t=make('textarea','visually-hidden');t.value=text;document.body.append(t);t.select();let ok;try{ok=document.execCommand('copy');}finally{t.remove();}if(!ok){window.prompt('Copy this text:',text);return;}}
 status('Copied to clipboard.');
}
async function remove(item){
 const dialog=$('delete-dialog');if(dialog.open)return;$('delete-name').textContent=item.name||'This text will be removed from all your devices.';
 dialog.returnValue='cancel';dialog.showModal();
 await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
 if(dialog.returnValue!=='delete')return;
 try{await api('/api/inbox/'+item.id,{method:'DELETE'});await refresh(true);status('Deleted.');}catch(e){status(e.message,true);}
}
function draw(item){
 const isFile=!!item.name;
 const kind=!isFile?'text':/\.(mp4|mkv|mov|avi|webm|mpeg|m4v|3gp|wmv)$/i.test(item.name)?'video':'file';
 const r=make('article','item '+kind),glyph=make('span','item-icon '+kind);glyph.append(icon(kind));r.append(glyph);
 const title=make('div','item-title',isFile?item.name:item.text||'Text');if(isFile&&item.text)title.append(make('small','',item.text));r.append(title);
 r.append(make('span','item-bytes',isFile?bytes(item.size):''));
 const acts=make('div','item-actions');
 if(isFile){const a=make('a','icon-button');a.href='/api/download/'+item.id;a.title='Download '+item.name;a.setAttribute('aria-label',a.title);a.append(icon('download'));acts.append(a);}
 if(item.text)acts.append(action('copy','Copy text',()=>copy(item.text).catch(e=>status(e.message,true))));
 acts.append(action('trash','Delete '+(item.name||'text'),()=>remove(item)));r.append(acts);return r;
}
function render(stored){$('inbox').replaceChildren(...items.map(draw));$('empty').hidden=items.length!==0;$('storage').textContent=bytes(stored)+' stored';}
async function refresh(force=false){
 if(!authenticated)return;
 if(refreshing){await refreshing;if(!force)return;}
 if(refreshing)return;
 $('refresh').classList.add('spinning');
 refreshing=(async()=>{
  try{
   const result=await api('/api/inbox'+(!force&&version?'?version='+encodeURIComponent(version):''));
   if(!result.unchanged){version=result.version;items=result.items;render(result.storedBytes);}
   $('sync-error').hidden=true;
  }catch(e){if(e.code===401){showSigned(false);return;}$('empty').hidden=true;$('sync-error').hidden=false;$('sync-error').textContent='Unable to sync saved items. '+e.message;}
  finally{$('refresh').classList.remove('spinning');}
 })();
 try{await refreshing;}finally{refreshing=null;}
}
$('refresh').addEventListener('click',()=>refresh(true));
setInterval(()=>{if(!document.hidden)refresh();},12000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});window.addEventListener('online',()=>refresh(true));
function updateSend(){$('send').disabled=running||(!selected.length&&!$('message').value.trim());}
function drawSelection(){
 const box=$('selection');box.replaceChildren();box.hidden=!selected.length;
 selected.forEach((f,i)=>{const row=make('div','selected-file');row.append(make('strong','',f.name),make('span','',bytes(f.size)));const b=action('close','Remove '+f.name,()=>{if(!running){if(i===0&&activePending){activePending=null;$('progress-panel').hidden=true;}selected.splice(i,1);drawSelection();}});b.disabled=running;row.append(b);box.append(row);});updateSend();
}
function selectFiles(files){
 if(running)return;
 const rejected=[];for(const f of files){if(f.size<1||f.size>maxBytes){rejected.push(f.name);continue;}if(!selected.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified))selected.push(f);}
 drawSelection();if(rejected.length)status('File size outside limit ('+bytes(maxBytes)+'): '+rejected.join(', '),true);else status();
}
$('files').addEventListener('change',e=>{selectFiles(e.target.files);e.target.value='';});
$('drop').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&!running){e.preventDefault();$('files').click();}});
$('drop').addEventListener('dragover',e=>{e.preventDefault();if(!running)$('drop').classList.add('drag');});
$('drop').addEventListener('dragleave',()=>$('drop').classList.remove('drag'));
$('drop').addEventListener('drop',e=>{e.preventDefault();$('drop').classList.remove('drag');selectFiles(e.dataTransfer.files);});
$('message').addEventListener('input',()=>{noteId=null;updateSend();});
function lock(v){running=v;$('send').textContent=v?'Sending…':'Send';$('files').disabled=v;$('message').disabled=v;$('logout').disabled=v;$('drop').classList.toggle('disabled',v);drawSelection();}
function progress(done,total,elapsed,label){
 $('progress-panel').hidden=false;const x=estimate(done,total,elapsed);
 $('progress-label').textContent=label;$('progress').value=x.percent;$('progress-percent').textContent=x.percent+'%';
 $('progress-info').textContent=bytes(done)+' / '+bytes(total)+(x.rate>0?' · '+bytes(x.rate)+'/s':'');
}
const abortIf=signal=>{if(signal.aborted)throw new DOMException('Paused','AbortError');};
async function upload(file,signal){
 activePending=null;
 $('pause').disabled=false;$('cancel').disabled=false;progress(0,file.size,0,file.name);
 const hash=await fingerprint(file,true,false),key='ccc-v3-pending-'+hash;
 let resume=localGet(key),record=null;
 if(resume?.id){try{record=await api('/api/uploads/'+resume.id);if(record.size!==file.size||record.name!==file.name)throw Error('Select the original file to resume.');}
 catch(e){if(e.code===404||e.code===410){localRemove(key);resume=null;record=null;}else throw e;}}
 if(!record){abortIf(signal);record=await api('/api/uploads',{method:'POST',body:{name:file.name,size:file.size,keep:true}});resume={id:record.id,hashes:{}};localSet(key,resume);}
 activePending={key,id:record.id};abortIf(signal);
 if(!record.completed){
  const count=Math.ceil(file.size/record.chunk),finished=new Set(),todo=[];
  const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
  resume.hashes=resume.hashes||{};
  for(const n of record.parts){abortIf(signal);if(!resume.hashes[n])continue;const [a,b]=partBounds(n,record.chunk,file.size);if(await digest(file.slice(a,b))!==resume.hashes[n])throw Error('File changed. Cancel the upload and try again.');finished.add(n);}
  for(let i=1;i<=count;i++)if(!finished.has(i))todo.push(i);
  let committed=0;
  for(const n of finished){const [a,b]=partBounds(n,record.chunk,file.size);committed+=b-a;}
  const initial=committed,start=performance.now(),live=new Map();
  const tick=()=>{const total=committed+Array.from(live.values()).reduce((a,b)=>a+b,0);const elapsed=(performance.now()-start)/1000;progress(total,file.size,elapsed*total/Math.max(1,total-initial),file.name);};
  tick();
  for(let i=0;i<todo.length;i+=4){
   abortIf(signal);const group=todo.slice(i,i+4),batch=new AbortController(),onAbort=()=>batch.abort();signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)batch.abort();
   try{
    const urls=(await api('/api/uploads/'+record.id+'/sign',{method:'POST',body:{parts:group}})).urls;
    const work=group.map(async n=>{
     const [a,b]=partBounds(n,record.chunk,file.size);const part=file.slice(a,b),checksum=await digest(part);let url=urls[String(n)];
     for(let attempt=0;attempt<3;attempt++){
      abortIf(batch.signal);
      try{await xhrPart(url,part,batch.signal,loaded=>{live.set(n,Math.min(b-a,loaded));tick();});resume.hashes[n]=checksum;localSet(key,resume);live.delete(n);committed+=b-a;tick();return;}
      catch(e){live.delete(n);tick();if(batch.signal.aborted||attempt===2){batch.abort();throw e;}await after(550*(attempt+1));abortIf(batch.signal);url=(await api('/api/uploads/'+record.id+'/sign',{method:'POST',body:{parts:[n]}})).urls[String(n)];}
     }
    });
    const results=await Promise.allSettled(work);const failed=results.find(x=>x.status==='rejected'&&x.reason.name!=='AbortError')||results.find(x=>x.status==='rejected');if(failed)throw failed.reason;
   }finally{signal.removeEventListener('abort',onAbort);}
  }
 }
 abortIf(signal);$('progress-label').textContent='Saving '+file.name+'…';$('pause').disabled=true;$('cancel').disabled=true;
 await api('/api/uploads/'+record.id+'/complete',{method:'POST'});localRemove(key);activePending=null;
}
$('pause').addEventListener('click',()=>{paused=true;controller?.abort();});
$('cancel').addEventListener('click',async()=>{
 if(running){cancelRequested=true;controller?.abort();return;}
 if(activePending){try{await api('/api/uploads/'+activePending.id,{method:'DELETE'});localRemove(activePending.key);activePending=null;$('progress-panel').hidden=true;status('Upload cancelled.');}catch(e){status(e.message,true);}}
});
$('compose').addEventListener('submit',async e=>{
 e.preventDefault();if(running)return;
 const msg=$('message').value.trim();if(!msg&&!selected.length)return;
 lock(true);status();paused=false;cancelRequested=false;controller=new AbortController();
 try{
  if(msg){noteId??=crypto.randomUUID().replaceAll('-','');await api('/api/note',{method:'POST',body:{id:noteId,text:msg}});$('message').value='';noteId=null;await refresh(true);}
  while(selected.length){abortIf(controller.signal);await upload(selected[0],controller.signal);selected.shift();drawSelection();await refresh(true);}
  $('progress-panel').hidden=true;status('Saved. Available on your other devices.');
 }catch(e){
  if(cancelRequested&&activePending){try{await api('/api/uploads/'+activePending.id,{method:'DELETE'});localRemove(activePending.key);activePending=null;$('progress-panel').hidden=true;status('Upload cancelled.');}catch(x){status(x.message,true);}}
  else if(cancelRequested){$('progress-panel').hidden=true;status('Upload cancelled.');}
  else if(paused){status('Paused. Tap Send to continue.');}
  else{status(e.message+(selected.length?' Tap Send to retry.':''),true);}
  await refresh(true);
 }finally{controller=null;lock(false);$('pause').disabled=true;$('cancel').disabled=!activePending;}
});
window.addEventListener('beforeunload',e=>{if(running){e.preventDefault();e.returnValue='';}});
init();
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
