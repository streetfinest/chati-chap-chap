import {formatBytes} from './transfer.js';
import {CATEGORIES,category,fileType,titleOf,dayKey,dayLabel,timeLabel,duration,matchItem} from './model.js';
import {uploadFile,abortPending} from './uploader.js';
import {icon,paintIcons} from './icons.js';
import {startLiquid} from './liquid.js';
import {startWater} from './water.js';

const $=id=>document.getElementById(id);
const el=(tag,cl,text)=>{const n=document.createElement(tag);if(cl)n.className=cl;if(text!==undefined)n.textContent=text;return n};
let water=null;
let page='welcome',signedIn=false,csrf='',maxBytes=0,items=[],version='',filter='All',query='',refreshing=null,selectedItem=null,detailOrigin='library',startPromise,stopLiquid=null,toastTimer=null,noteId=null,saving=false,running=false,finalizing=false,cancelling=false,controller=null,pending=null,queue=[],progress=null,timer=null;
const pageIds=['welcome','library','upload','progress','text','detail'];
const categoryIcons={All:'grid',Documents:'file',Photos:'photo',Videos:'video',Text:'text',Other:'more'};
const byte=n=>formatBytes(n).replace(/\.0+(?= )/, '');
const textSize=s=>byte(new TextEncoder().encode(s||'').length);
function iconButton(name,label,fn){
  const b=el('button','icon-button');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.append(icon(name));b.onclick=fn;return b;
}
function button(label,cl,glyph,fn){const b=el('button',cl);b.type='button';if(glyph)b.append(icon(glyph));b.append(document.createTextNode(label));b.onclick=fn;return b}
function fileIcon(item){const type=fileType(item),n=el('span','file-icon '+type);n.append(icon(type==='note'?'text':type));return n}
function message(id,text='',bad=false){const n=$(id);n.textContent=text;n.hidden=!text;n.classList.toggle('error',bad)}
function toast(text){const n=$('toast');n.textContent=text;n.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.hidden=true,3200)}
async function api(path,{method='GET',body}={}){
  const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{'X-Chati':'1','X-CSRF':csrf,...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  let data;try{data=await r.json()}catch{}
  if(!r.ok){const e=Error(typeof data?.detail==='string'?data.detail:'Request failed ('+r.status+').');e.code=r.status;throw e}
  return data;
}
function show(to,scroll=true){
  if(!pageIds.includes(to))return;
  if(page==='welcome'&&to!=='welcome'&&stopLiquid){stopLiquid();stopLiquid=null}
  if(page==='progress'&&to!=='progress'&&water){water.stop();water=null;$('orb-liquid').hidden=false}
  page=to;$('app').dataset.page=to;
  for(const p of pageIds)$(p).hidden=p!==to;
  document.querySelectorAll('[data-go]').forEach(b=>{
    const active=b.dataset.go===to||(b.dataset.go==='upload'&&to==='progress')||(b.dataset.go==='library'&&to==='detail');
    b.classList.toggle('active',active);if(b.closest('nav'))b.setAttribute('aria-current',active?'page':'false')
  });
  if(scroll)window.scrollTo(0,0);
  if(to==='progress'&&!water){water=startWater($('water-canvas'),$('glass-orb').querySelector('.orb-inner'));if(water)$('orb-liquid').hidden=true}
  if(to==='welcome'&&!stopLiquid)stopLiquid=startLiquid($('liquid-canvas'),$('liquid-fallback'),$('welcome-art'));
  if(to==='library'){renderLibrary();refresh()}
  if(to==='text'){renderNotes();refresh()}
}
async function navigate(to){
  if(running&&to!=='progress'){toast('Finish or cancel the current upload first.');return}
  if(to==='welcome'){show(to);return}
  await startPromise;
  if(!signedIn){await init()}
  if(!signedIn){toast('Unable to open the workspace. Check your connection and retry.');return}
  show(to);
}
function applySession(s){signedIn=!!s.signedIn;csrf=s.csrf||'';maxBytes=s.maxBytes||maxBytes}
let renewing=null;
async function renewSession(){
  if(renewing)return renewing;
  renewing=(async()=>{const s=await api('/api/session');applySession(s);return s})();
  try{return await renewing}finally{renewing=null}
}
async function init(){
  $('open-space').disabled=true;
  try{
    await renewSession();
    if(signedIn)await refresh(true);
    message('welcome-status');
  }catch(e){signedIn=false;message('welcome-status',e.message,true)}
  finally{$('open-space').disabled=false}
}
document.addEventListener('click',e=>{const b=e.target.closest('button[data-go]');if(b)navigate(b.dataset.go)});
$('open-space').onclick=()=>navigate('library');

function renderCategories(){
  const list=$('categories');list.replaceChildren(...CATEGORIES.map(cat=>{
    const b=el('button','category'+(filter===cat?' active':''));b.type='button';b.setAttribute('aria-pressed',String(filter===cat));b.append(icon(categoryIcons[cat]));
    const label=el('span','cat-label',cat),count=items.filter(x=>cat==='All'||category(x)===cat).length;label.append(el('small','',count+(count===1?' item':' items')));b.append(label);b.onclick=()=>{filter=cat;renderLibrary()};return b;
  }));
}
function makeFileRow(item){
  const row=el('article','file-row'),info=el('div','file-main');row.append(fileIcon(item));info.append(el('div','file-name',titleOf(item)),el('div','file-meta',(item.name?byte(item.size):textSize(item.text))+' · '+timeLabel(item.created)));row.append(info);
  row.append(iconButton('more','Open '+titleOf(item),()=>openDetail(item,'library')));
  return row;
}
function renderLibrary(){
  renderCategories();
  const found=items.filter(i=>matchItem(i,filter,query)),groups=new Map();
  for(const item of found){const key=dayKey(item.created);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item)}
  $('files-list').replaceChildren(...Array.from(groups.values(),group=>{
    const g=el('section','group'),body=el('div','file-list');g.append(el('h2','',dayLabel(group[0].created)));body.append(...group.map(makeFileRow));g.append(body);return g;
  }));
  $('empty').hidden=found.length>0;
  $('empty-title').textContent=items.length?'No matching items':'Nothing saved yet';
  $('empty-copy').textContent=items.length?'Try a different search or category.':'Upload a file or save some text.';
  $('empty-action').hidden=items.length>0;
}
function renderNotes(){
  const notes=items.filter(x=>!x.name),list=$('notes-list');
  list.replaceChildren(...notes.map(item=>{
    const row=el('article','note-row'),info=el('div','file-main');row.append(fileIcon(item));
    info.append(el('div','file-name',titleOf(item)),el('div','file-meta',textSize(item.text)+' · '+dayLabel(item.created)+' · '+timeLabel(item.created)));row.append(info);
    row.append(iconButton('copy','Copy '+titleOf(item),()=>copy(item.text)),iconButton('more','Open '+titleOf(item),()=>openDetail(item,'text')));return row;
  }));
  $('notes-empty').hidden=notes.length>0;
}
async function refresh(force=false){
  if(!signedIn)return;
  if(refreshing){await refreshing;if(!force)return}
  if(refreshing)return;
  $('refresh').classList.add('spinning');
  refreshing=(async()=>{
    try{
      let result;
      try{result=await api('/api/inbox'+(!force&&version?'?version='+encodeURIComponent(version):''))}
      catch(e){if(e.code!==401)throw e;await renewSession();result=await api('/api/inbox')}
      if(!result.unchanged){version=result.version;items=result.items;renderLibrary();renderNotes();if(page==='detail'&&selectedItem){const current=items.find(x=>x.id===selectedItem.id);if(current){selectedItem=current;renderDetail()}else{selectedItem=null;show('library');toast('Item no longer exists.')}}}
      message('sync-error');
    }catch(e){
      message('sync-error','Unable to sync. '+e.message,true);
    }finally{$('refresh').classList.remove('spinning')}
  })();
  try{await refreshing}finally{refreshing=null}
}
$('refresh').onclick=()=>refresh(true);
$('search').oninput=e=>{query=e.target.value.trim();renderLibrary()};
setInterval(()=>{if(!document.hidden&&signedIn)refresh()},12000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&signedIn)refresh()});
window.addEventListener('online',()=>refresh(true));

async function copy(value){
  try{await navigator.clipboard.writeText(value)}
  catch{
    const t=el('textarea');t.value=value;t.setAttribute('readonly','');t.hidden=false;document.body.append(t);t.select();let ok=false;try{ok=document.execCommand('copy')}finally{t.remove()}
    if(!ok){window.prompt('Copy text',value);return}
  }
  toast('Text copied');
}
function openDetail(item,from){
  selectedItem=item;detailOrigin=from;$('detail-title').textContent=item.name?'File preview':'Text preview';renderDetail();show('detail');
}
function renderDetail(){
  if(!selectedItem)return;
  const item=selectedItem,art=el('div','detail-art'),info=el('div','detail-info');art.append(fileIcon(item));info.append(el('h2','',titleOf(item)));
  if(!item.name&&item.text)info.append(el('div','note-content',item.text));
  if(item.name&&item.text)info.append(el('div','note-content',item.text));
  const meta=el('dl','detail-meta');
  for(const [label,value] of [['Size',item.name?byte(item.size):textSize(item.text)],['Type',category(item)],['Saved',dayLabel(item.created)+' · '+timeLabel(item.created)]]){
    meta.append(el('dt','',label),el('dd','',value));
  }
  info.append(meta);
  const actions=el('div','detail-actions');
  if(item.name){const a=el('a','gold-button');a.href='/api/download/'+encodeURIComponent(item.id);a.append(icon('download'),document.createTextNode('Download'));actions.append(a)}
  else actions.append(button('Copy text','gold-button','copy',()=>copy(item.text)));
  if(item.name&&item.text)actions.append(button('Copy text','outline-button','copy',()=>copy(item.text)));
  actions.append(button('Delete','outline-button','trash',()=>deleteItem(item)));info.append(actions);
  $('detail-panel').replaceChildren(art,info);
}
$('detail-back').onclick=()=>show(detailOrigin);
async function deleteItem(item){
  const dialog=$('delete-dialog');if(dialog.open)return;
  $('delete-name').textContent=titleOf(item)+' will be permanently deleted from this space.';
  dialog.returnValue='cancel';dialog.showModal();
  await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
  if(dialog.returnValue!=='delete')return;
  try{await api('/api/inbox/'+encodeURIComponent(item.id),{method:'DELETE'});selectedItem=null;show(detailOrigin);await refresh(true);toast('Item deleted')}
  catch(e){toast(e.message)}
}
for(const input of [$('note-title'),$('note-text')])input.addEventListener('input',()=>{noteId=null});
$('note-form').addEventListener('submit',async e=>{
  e.preventDefault();if(saving)return;
  const text=$('note-text').value.trim(),title=$('note-title').value.trim();
  if(!text){message('note-status','Write something first.',true);return}
  saving=true;$('save-note').disabled=true;message('note-status');
  try{
    noteId??=crypto.randomUUID().replaceAll('-','');
    await api('/api/note',{method:'POST',body:{id:noteId,title,text}});
    $('note-title').value='';$('note-text').value='';noteId=null;await refresh(true);toast('Text saved');
  }catch(e){message('note-status',e.message,true)}
  finally{saving=false;$('save-note').disabled=false}
});
$('browse').onclick=()=>$('files').click();
$('files').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';startFiles(files)};
$('drop').ondragover=e=>{e.preventDefault();if(!running)$('drop').classList.add('dragging')};
$('drop').ondragleave=()=>$('drop').classList.remove('dragging');
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('dragging');startFiles(Array.from(e.dataTransfer.files))};
function startFiles(files){
  if(running||!signedIn)return;
  message('upload-error');
  if(!files.length)return;
  const rejected=files.filter(f=>f.size<1||f.size>maxBytes),valid=files.filter(f=>f.size>0&&f.size<=maxBytes);
  if(rejected.length){message('upload-error','File size outside your limit ('+byte(maxBytes)+'): '+rejected.map(x=>x.name).join(', '),true);if(!valid.length)return;toast(rejected.length+' file(s) exceeded the size limit')}
  queue=valid;pending=null;startQueue();
}
function paintProgress(){
  if(!progress)return;
  const p=progress,elapsed=p.phase==='complete'||!running?p.elapsed:(performance.now()-p.started)/1000;
  const n=p.phase==='complete'?100:Math.min(99,Math.floor(p.done/p.total*100));
  $('progress-percent').textContent=p.phase==='complete'?'✓':n+'%';
  $('glass-orb').setAttribute('aria-valuenow',String(n));$('orb-liquid').style.setProperty('--level',n+'%');$('progress-fill').style.width=n+'%';if(water)water.setLevel(n/100);
  $('progress-name').textContent=p.name;$('progress-bytes').textContent=byte(p.done)+' / '+byte(p.total);
  const liveRate=elapsed>0?p.rate*p.elapsed/elapsed:0;
  $('elapsed').textContent=duration(elapsed);$('remaining').textContent=p.phase==='complete'?'00:00':p.phase==='saving'?'—':duration(liveRate>0?Math.ceil((p.total-p.done)/liveRate):null);
  $('speed').textContent=liveRate>0?byte(liveRate)+'/s':'—';
  $('progress-title').textContent=p.phase==='preparing'?'Preparing upload':p.phase==='saving'?'Saving file':p.phase==='complete'?'Upload complete':'Uploading';
  $('queue-info').hidden=queue.length<=1;$('queue-info').textContent=queue.length+' files remaining';
}
function progressUpdate(p){progress=p;finalizing=p.phase==='saving';$('cancel-upload').disabled=finalizing||cancelling;$('progress-back').disabled=finalizing;paintProgress()}
async function startQueue(){
  if(running||!queue.length)return;
  running=true;cancelling=false;finalizing=false;controller=new AbortController();
  $('cancel-upload').hidden=false;$('cancel-upload').disabled=false;$('retry-upload').hidden=true;$('done-upload').hidden=true;$('progress-back').disabled=false;
  message('progress-message');show('progress');
  clearInterval(timer);timer=setInterval(paintProgress,200);
  let completed=null;
  try{
    while(queue.length){
      const f=queue[0];
      completed=await uploadFile(f,{api,signal:controller.signal,onProgress:progressUpdate,onPending:p=>pending=p});
      queue.shift();await refresh(true);
    }
    progress.phase='complete';progress.done=progress.total;$('cancel-upload').hidden=true;$('retry-upload').hidden=true;$('done-upload').hidden=false;message('progress-message','File saved and ready to download.');paintProgress();
  }catch(e){
    if(cancelling){
      try{if(pending)await abortPending(api,pending);pending=null;queue=[];show('upload');toast('Upload cancelled')}
      catch(error){message('progress-message',error.message,true);$('retry-upload').hidden=false;$('cancel-upload').disabled=false}
    }else{
      message('progress-message',e.message+' Retry to continue.',true);$('retry-upload').hidden=false;$('cancel-upload').disabled=false;
    }
  }finally{
    running=false;finalizing=false;cancelling=false;controller=null;clearInterval(timer);$('progress-back').disabled=false;paintProgress();
  }
}
async function cancelUpload(){
  if(finalizing)return;
  if(running){cancelling=true;$('cancel-upload').disabled=true;controller?.abort();return}
  try{if(pending)await abortPending(api,pending);pending=null;queue=[];show('upload');toast('Upload cancelled')}
  catch(e){message('progress-message',e.message,true)}
}
$('cancel-upload').onclick=cancelUpload;
$('retry-upload').onclick=startQueue;
$('done-upload').onclick=()=>{filter='All';query='';$('search').value='';show('library')};
$('progress-back').onclick=()=>{if(running||pending)cancelUpload();else show('library')};
window.addEventListener('beforeunload',e=>{if(running){e.preventDefault();e.returnValue=''}});
paintIcons();
show('welcome',false);
startPromise=init();
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
