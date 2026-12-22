import {formatBytes} from './transfer.js';
import {duration} from './model.js';
import {normalizeItem,collectionFor} from './live-model.js';
import {uploadFile,abortPending} from './uploader.js';
import {glyph} from './crystal-icons.js';

(function(){
 const root=document.getElementById('aquaCrystalCanvas');if(!root)return;
 const app=root.querySelector('.ac-window'),body=root.querySelector('.ac-body'),modal=root.querySelector('.ac-modal-back'),dialog=root.querySelector('.ac-dialog'),filePicker=root.querySelector('.ac-file-picker'),glCanvas=root.querySelector('.ac-fluid');
 const icon=glyph;
 const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 const icons=()=>{root.querySelectorAll('[data-glyph]').forEach(n=>{if(!n.firstChild)n.innerHTML=icon(n.dataset.glyph)})};
 const cats=[{id:'Documents',icon:'file-text',hue:'#68b9ff'},{id:'Photos',icon:'image',hue:'#4cffe0'},{id:'Videos',icon:'film',hue:'#ffb278'},{id:'Applications',icon:'smartphone',hue:'#b695ff'},{id:'Text & links',icon:'clipboard',hue:'#ff8edc'},{id:'Other files',icon:'folder',hue:'#b5c4e7'},{id:'archive',icon:'archive',hue:'#ffc694'}];
 const catLabel=c=>c==='archive'?'Archives':c;
 const catInfo=c=>cats.find(x=>x.id===c)||{icon:'file',hue:'#b5c4e7'};
 let files=[],notes=[];
 let mode='welcome',collection='Documents',query='',sort='name',page=1,notePage=1,queuePage=1,queued=[],transfer=null,timer=null,waterFrame=0,toastTimer=null,selected=null,modalType='',next=100,editId=null,draftTitle='',draftText='',photoUrl=null;
 const navs=[['library','library','Library'],['transfer','cloud-upload','Transfer'],['text','clipboard-pen','Text']];
 const getAll=()=>files.concat(notes),getItem=id=>getAll().find(f=>f.id===id),isNote=f=>f.note===true,mobile=()=>app.clientWidth<=600;
 const fmt=n=>formatBytes(Math.max(0,Math.round(n||0)));
 let csrf='',signedIn=false,maxBytes=0,version='',opening=null,refreshing=null,mutating=false,lastFull=0,saveId=null;
 async function request(path,{method='GET',body:payload}={}){
  const response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{'X-Chati':'1','X-CSRF':csrf,...(payload!==undefined?{'Content-Type':'application/json'}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
  let data;try{data=await response.json()}catch{}
  if(!response.ok){const err=Error(typeof data?.detail==='string'?data.detail:'Request failed ('+response.status+').');err.code=response.status;throw err}
  return data
 }
 async function session(){
  if(opening)return opening;
  opening=(async()=>{const s=await request('/api/session');signedIn=!!s.signedIn;csrf=s.csrf||'';maxBytes=s.maxBytes||0;return s})();
  try{return await opening}finally{opening=null}
 }
 async function api(path,options={}){
  try{return await request(path,options)}catch(e){if(e.code!==401||path==='/api/session')throw e;await session();return request(path,options)}
 }
 function ingest(raw){const rows=raw.map(normalizeItem);files=rows.filter(i=>!i.note);notes=rows.filter(i=>i.note)}
 function upsert(raw){const f=normalizeItem(raw),a=f.note?notes:files;const i=a.findIndex(x=>x.id===f.id);if(i===-1)a.unshift(f);else a[i]=f}
 function repaintData(){
  if(rolling||selected||!modal.hidden)return;
  if(mode==='library'){const list=body.querySelector('.ac-library-index .ac-index');if(list)list.innerHTML=collectionRows();const stat=body.querySelector('.ac-index-stat');if(stat)stat.textContent=getAll().filter(x=>!x.archived).length+' active items'}
  else if(mode==='browse'||mode==='archive')drawFiles();
  else if(mode==='notes')savedNotes();
  else if(mode==='text'){const list=body.querySelector('.ac-saved-side .ac-note-list');if(list){const p=paging(notes.filter(n=>!n.archived),4,notePage);notePage=p.p;list.innerHTML=p.items.length?noteRows(p.items)+pagHTML(notes.filter(n=>!n.archived).length,p.p,p.total,'notes'):'<p class="ac-caption">No saved text</p>'}}
  icons()
 }
 async function refresh(force=false){
  if(!signedIn)return false;
  if(refreshing){await refreshing;if(!force)return true}
  if(refreshing)return refreshing;
  refreshing=(async()=>{
   try{const full=force||Date.now()-lastFull>45000;const data=await api('/api/inbox'+(!full&&version?'?version='+encodeURIComponent(version):''));
    if(full)lastFull=Date.now();if(!data.unchanged){version=data.version||'';ingest(data.items||[]);repaintData()}return true
   }catch(e){if(force)toast('Unable to sync. '+e.message);return false}
  })();
  try{return await refreshing}finally{refreshing=null}
 }
 async function enterWorkspace(){
  const open=body.querySelector('[data-go=library]');if(open?.disabled)return;if(open)open.disabled=true;
  try{if(!signedIn)await session();if(!await refresh(true))throw Error('Unable to load your files. Try again.');go('library')}catch(e){toast(e.message)}finally{if(open)open.disabled=false}
 }
 async function modify(id,payload,success){
  const result=await api('/api/inbox/'+encodeURIComponent(id),{method:'PATCH',body:payload});upsert(result);version='';closeModal();closeDetail();render();toast(success);await refresh(true)
 }
 async function writeAction(button,fn){
  if(mutating)return;
  mutating=true;button.disabled=true;
  try{await fn()}catch(e){toast(e.message||'Request failed. Try again.')}finally{mutating=false;button.disabled=false}
 }

 const count=c=>getAll().filter(f=>c==='archive'?f.archived:!f.archived&&f.cat===c).length;
 const filePageSize=()=>Math.max(2,Math.min(mobile()?5:6,Math.floor((app.clientHeight-(mobile()?265:245))/(mobile()?59:53))));
 const paging=(a,size,n)=>{const total=Math.max(1,Math.ceil(a.length/size)),p=Math.max(1,Math.min(n,total));return {p,total,items:a.slice((p-1)*size,p*size)}};
 const fileIcon=f=>'<span class="ac-file-ico" data-hue="'+esc(f.cat)+'">'+icon(catInfo(f.cat).icon)+'</span>';
 const toast=t=>{const e=root.querySelector('.ac-toast');e.textContent=t;e.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.hidden=true,2600)};
 function closeModal(){const wasItem=modalType==='item';modal.hidden=true;modalType='';if(wasItem){selected=null;if(photoUrl){URL.revokeObjectURL(photoUrl);photoUrl=null}}}
 function modalShow(type,title,html){modalType=type;modal.hidden=false;dialog.innerHTML='<div class="ac-dialog-head"><h2 id="ac-dialog-title">'+esc(title)+'</h2><button class="ac-icon-btn" data-close-modal aria-label="Close">'+icon('x')+'</button></div>'+html;icons()}
 function nav(){const active=mode==='browse'||mode==='archive'?'library':mode==='progress'?'transfer':mode==='notes'?'text':mode,idx=Math.max(0,navs.findIndex(n=>n[0]===active));
  root.querySelectorAll('.ac-command').forEach(n=>{if(!n.dataset.ready){n.innerHTML=navs.map(([m,i,label])=>'<button data-go="'+m+'">'+icon(i)+'<span>'+label+'</span></button>').join('');n.dataset.ready='1'}
   n.style.setProperty('--nav-pos',idx);
   const a=idx===1?'#20c4b99c':idx===2?'#de6de6aa':'#467bf3a9',b=idx===1?'#5370e5c4':idx===2?'#9c48cbbd':'#a455e9bd';
   n.style.setProperty('--nav-a',a);n.style.setProperty('--nav-b',b);
   n.querySelectorAll('button').forEach(b=>{const yes=b.dataset.go===active;b.classList.toggle('ac-active',yes);b.setAttribute('aria-current',yes?'page':'false')});
  })
 }
 // Preserve the outgoing pane until the new one has unrolled into the same canvas.
 let rolling=null,rollTimer=null,rollBack=false,firstWelcome=true;
 const sceneRank=m=>({welcome:0,library:1,browse:2,archive:2,transfer:3,progress:4,text:5,notes:6}[m]??1);
 function endRoll(){
  clearTimeout(rollTimer);
  if(rolling){rolling.old.remove();rolling.fresh.classList.remove('ac-entering');rolling=null}
  app.classList.remove('ac-rolling');app.classList.remove('ac-roll-back')
 }
 function capturePane(){
  const pane=body.firstElementChild;if(!pane||!pane.cloneNode||reduced())return null;
  const b=body.getBoundingClientRect(),r=pane.getBoundingClientRect(),copy=pane.cloneNode(true);
  copy.classList.remove('ac-entering');copy.classList.add('ac-outgoing');copy.setAttribute('aria-hidden','true');copy.inert=true;
  copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
  const orig=pane.querySelectorAll('canvas'),dupe=copy.querySelectorAll('canvas');
  orig.forEach((c,i)=>{try{dupe[i].width=c.width;dupe[i].height=c.height;dupe[i].getContext('2d')?.drawImage(c,0,0)}catch(e){}});
  Object.assign(copy.style,{left:(r.left-b.left)+'px',top:(r.top-b.top)+'px',width:r.width+'px',height:r.height+'px'});
  return copy
 }
 function rollPane(old,from,to){
  if(!old||reduced())return;
  const fresh=body.firstElementChild;if(!fresh)return;
  rollBack=sceneRank(to)<sceneRank(from);app.classList.add('ac-rolling');app.classList.toggle('ac-roll-back',rollBack);
  fresh.classList.add('ac-entering');body.append(old);rolling={old,fresh};
  rollTimer=setTimeout(()=>{endRoll();repaintData()},560);
 }
 function go(m,opts={}){
   if(m==='progress'&&!transfer){go('transfer');return}
   endRoll();const from=mode,change=m!==mode||(m==='browse'&&opts.cat&&opts.cat!==collection),old=change?capturePane():null;
   closeModal();closeDetail();cancelAnimationFrame(waterFrame);waterFrame=0;
   if(m==='archive'){collection='archive';query='';page=1}
   if(m==='browse'&&opts.cat){collection=opts.cat;query='';page=1}
   mode=m;app.dataset.mode=m;nav();render();icons();if(change)rollPane(old,from,m)
 }
 function render(){cancelAnimationFrame(waterFrame);waterFrame=0;const fn={welcome:welcome,library:index,browse:browse,archive:browse,transfer:upload,progress:progress,text:editor,notes:savedNotes}[mode]||index;fn();icons()}
 function welcome(){const intro=firstWelcome?' ac-welcome-intro':'';firstWelcome=false;body.innerHTML='<section class="ac-welcome'+intro+'"><div class="ac-welcome-copy"><h1><span class="ac-line"><span>Your files.</span></span><span class="ac-line"><em>In flow.</em></span></h1><p>Move files and keep your text within reach, on any device.</p><button class="ac-primary" data-go="library">Open workspace '+icon('arrow-up-right')+'</button></div></section>'}
 function collectionRows(){return cats.map(c=>'<button class="ac-index-row" data-collection="'+esc(c.id)+'" data-hue="'+esc(c.id)+'"><span class="ac-index-ico">'+icon(c.icon)+'</span><span class="ac-index-name">'+esc(catLabel(c.id))+'</span><span class="ac-item-count">'+count(c.id)+'</span>'+icon('chevron-right')+'</button>').join('')}
 function index(){body.innerHTML='<section class="ac-canvas"><div class="ac-library-index"><div class="ac-library-intro"><h1>My <span>space.</span></h1><p>Choose a collection to find your files.</p><span class="ac-index-stat">'+getAll().filter(f=>!f.archived).length+' active items</span></div><div class="ac-index" aria-label="Collections">'+collectionRows()+'</div></div></section>'}
 function current(){let a=collection==='archive'?getAll().filter(f=>f.archived):getAll().filter(f=>!f.archived&&(collection==='All files'||f.cat===collection));const q=query.trim().toLowerCase();if(q)a=a.filter(f=>f.name.toLowerCase().includes(q)||f.cat.toLowerCase().includes(q)||(isNote(f)&&f.text.toLowerCase().includes(q)));if(sort==='name')a.sort((a,b)=>a.name.localeCompare(b.name));if(sort==='size')a.sort((a,b)=>(b.size||0)-(a.size||0));if(sort==='date'){a.sort((a,b)=>b.created-a.created)}return a}
 function pagHTML(n,p,total,kind='files'){return '<div class="ac-paging"><span>'+n+' '+(n===1?'item':'items')+'</span><div class="ac-page-buttons"><button data-page="-1" data-kind="'+kind+'" '+(p===1?'disabled ':'')+'aria-label="Previous page">'+icon('chevron-left')+'</button><span>'+p+' / '+total+'</span><button data-page="1" data-kind="'+kind+'" '+(p===total?'disabled ':'')+'aria-label="Next page">'+icon('chevron-right')+'</button></div></div>'}
 function browse(){
  body.innerHTML='<section class="ac-canvas"><div class="ac-page-title"><div class="ac-browse-title"><button class="ac-collection-trigger" data-collections aria-label="Choose collection">'+icon('layers')+'<span>Collections</span>'+icon('chevron-down')+'</button><h1>'+esc(catLabel(collection))+'</h1></div>'+(collection==='archive'?'':'<button class="ac-primary" data-go="transfer">'+icon('plus')+' Upload</button>')+'</div><div class="ac-browse-body"><div class="ac-browser"><div class="ac-tools"><label class="ac-input-search">'+icon('search')+'<input class="ac-query" type="search" aria-label="Search files" placeholder="Search '+(collection==='archive'?'archives':'files')+'" value="'+esc(query)+'"></label><select class="ac-sort" aria-label="Sort files"><option value="name">Name A–Z</option><option value="size">Size</option><option value="date">Date added</option></select></div><div class="ac-file-results"></div></div></div></section>';
  const q=body.querySelector('.ac-query');q.oninput=()=>{query=q.value;page=1;drawFiles()};const s=body.querySelector('.ac-sort');s.value=sort;s.onchange=()=>{sort=s.value;page=1;drawFiles()};drawFiles();
 }
 function drawFiles(){
  const box=body.querySelector('.ac-file-results');if(!box)return;const a=current(),p=paging(a,filePageSize(),page);page=p.p;
  if(!a.length){box.innerHTML='<div class="ac-empty">'+icon(collection==='archive'?'archive':'folder-open')+'<h2>'+(collection==='archive'&&!query?'Nothing archived':'No matching items')+'</h2></div>';icons();return}
  box.innerHTML='<div class="ac-file-head"><span>Name</span><span>Size</span><span>Added</span><span></span></div>'+p.items.map(f=>'<div class="ac-row"><button class="ac-file-name" data-item="'+esc(f.id)+'" aria-label="Open '+esc(f.name)+'" data-tooltip="'+esc(f.name)+'">'+fileIcon(f)+'<span class="ac-file-meta"><strong>'+esc(f.name)+'</strong><span class="ac-file-sub">'+(isNote(f)?'Text':fmt(f.size))+' · '+esc(f.date)+'</span></span></button><span class="ac-file-dim">'+(isNote(f)?'Text':fmt(f.size))+'</span><span class="ac-file-dim">'+esc(f.date)+'</span><button class="ac-icon-btn" data-item="'+esc(f.id)+'" aria-label="Manage '+esc(f.name)+'">'+icon('ellipsis')+'</button></div>').join('')+pagHTML(a.length,p.p,p.total);icons()
 }
 function collectionMenu(){modalShow('collections','Collections','<div class="ac-index">'+collectionRows()+'</div>')}
 function detailMarkup(f){
  const note=isNote(f);let art=note?'<div class="ac-note-text">'+esc(f.text)+'</div>':'<div class="ac-detail-art">'+fileIcon(f)+'</div>';
  return art+'<div class="ac-detail-name">'+esc(f.name)+'</div><div class="ac-detail-meta"><div><span>Collection</span><strong>'+esc(f.cat)+'</strong></div><div><span>'+(note?'Characters':'Size')+'</span><strong>'+(note?f.text.length:fmt(f.size))+'</strong></div><div><span>Added</span><strong>'+esc(f.date)+'</strong></div>'+(f.archived?'<div><span>Status</span><strong>Archived</strong></div>':'')+'</div><div class="ac-detail-actions"><button class="ac-primary" '+(note?'data-copy':'data-download')+'="'+esc(f.id)+'">'+icon(note?'copy':'download')+' '+(note?'Copy text':'Download')+'</button><button class="ac-secondary" data-share="'+esc(f.id)+'">'+icon('link')+' Share</button><button class="ac-secondary" data-rename="'+esc(f.id)+'">'+icon('pencil')+' '+(note?'Edit':'Rename')+'</button><button class="ac-secondary" data-archive="'+esc(f.id)+'">'+icon(f.archived?'archive-restore':'archive')+' '+(f.archived?'Restore':'Archive')+'</button><button class="ac-danger" data-delete="'+esc(f.id)+'">'+icon('trash-2')+' Delete</button></div>'
 }
 function openItem(id,source){
  const f=getItem(id);if(!f)return;selected=id;
  if(!mobile()&&(mode==='browse'||mode==='archive')){
   const canvas=body.querySelector('.ac-canvas'),holder=body.querySelector('.ac-browse-body');holder.querySelector('.ac-detail')?.remove();
   const rect=source?.getBoundingClientRect();const panel=document.createElement('aside');panel.className='ac-detail';panel.innerHTML='<div class="ac-detail-top"><h2>'+ (isNote(f)?'Text details':'File details')+'</h2><button class="ac-icon-btn" data-close-detail aria-label="Close preview">'+icon('x')+'</button></div>'+detailMarkup(f);holder.append(panel);canvas.classList.add('ac-has-detail');
   if(rect&&!reduced()&&panel.animate){const b=panel.getBoundingClientRect();panel.animate([{opacity:.15,transform:'translate('+(rect.left-b.left)*.12+'px,'+(rect.top-b.top)*.15+'px) scale(.94)'},{opacity:1,transform:'none'}],{duration:360,easing:'cubic-bezier(.18,.85,.22,1)'})}icons()
  }else modalShow('item',isNote(f)?'Text details':'File preview','<div class="ac-detail">'+detailMarkup(f)+'</div>')
 }
 function closeDetail(){if(photoUrl){URL.revokeObjectURL(photoUrl);photoUrl=null}selected=null;body.querySelector('.ac-detail')?.remove();body.querySelector('.ac-canvas')?.classList.remove('ac-has-detail');}
 function classify(f){return collectionFor({name:f.name})}
 function addFiles(list){
  queuePage=1;const valid=Array.from(list).filter(f=>f.size>0&&f.size<=maxBytes);
  if(valid.length!==list.length)toast('Some files exceed the allowed size ('+fmt(maxBytes)+').');
  for(const f of valid)queued.push({id:'q'+next++,name:f.name,cat:classify(f),size:f.size,date:'Today',local:f,note:false});
  upload();icons()
 }
 function upload(){
  if(transfer&&transfer.state!=='complete'){body.innerHTML='<section class="ac-canvas"><div class="ac-page-title"><h1>Transfer</h1></div><div class="ac-empty">'+icon('cloud-upload')+'<h2>Transfer in progress</h2><button class="ac-primary" data-go="progress">View transfer '+icon('arrow-right')+'</button></div></section>';return}
  if(queued.length){const r=paging(queued,filePageSize(),queuePage);queuePage=r.p;body.innerHTML='<section class="ac-canvas"><div class="ac-page-title"><h1>Transfer</h1><button class="ac-secondary" data-browse-files>'+icon('plus')+' Add files</button></div><div class="ac-queue">'+r.items.map(f=>'<div class="ac-queue-row">'+fileIcon(f)+'<div class="ac-file-meta"><strong>'+esc(f.name)+'</strong><span class="ac-file-sub">'+fmt(f.size)+' · '+esc(f.cat)+'</span></div><button class="ac-icon-btn" data-remove="'+esc(f.id)+'" aria-label="Remove file">'+icon('x')+'</button></div>').join('')+(r.total>1?pagHTML(queued.length,r.p,r.total,'queue'):'')+'</div><div class="ac-queue-foot"><span class="ac-caption">'+queued.length+' files · '+fmt(queued.reduce((s,f)=>s+f.size,0))+'</span><button class="ac-primary" data-start>'+icon('upload-cloud')+' Start upload</button></div></section>';return}
  body.innerHTML='<section class="ac-canvas"><div class="ac-page-title"><h1>Transfer</h1></div><div class="ac-transfer-layout"><div class="ac-drop"><span class="ac-drop-glyph">'+icon('cloud-upload')+'</span><h2>Drop files here</h2><p>or choose files from your device.</p><button class="ac-primary" data-browse-files>Browse files '+icon('arrow-up-right')+'</button></div><div class="ac-transfer-side"><h2>Send files.<br>Keep them.</h2><p>Files are automatically organized in your Library after upload.</p><span class="ac-caption">Maximum file size: '+fmt(maxBytes)+'</span></div></div></section>';
  const d=body.querySelector('.ac-drop');d.ondragover=e=>{e.preventDefault();d.classList.add('ac-dragging')};d.ondragleave=()=>d.classList.remove('ac-dragging');d.ondrop=e=>{e.preventDefault();d.classList.remove('ac-dragging');addFiles(e.dataTransfer.files)}
 }
 function startUpload(){
  if(!queued.length||transfer&&transfer.state!=='complete')return;
  const valid=queued.filter(f=>f.local.size>0&&f.local.size<=maxBytes);
  if(!valid.length){toast('Choose valid files within your upload limit.');return}
  transfer={files:valid.slice(),total:valid.reduce((s,f)=>s+f.local.size,0),completedBytes:0,doneBytes:0,index:0,p:0,seconds:0,rate:0,eta:null,state:'running',phase:'preparing',pending:null,controller:null,active:false,elapsedBase:0,started:performance.now(),error:''};
  queued=[];go('progress');runTransfer()
 }
 async function finishCancel(f){
  try{
   if(f.pending)await abortPending(api,f.pending);
   if(transfer!==f)return;transfer=null;go('transfer');toast(f.completedBytes?'Remaining upload cancelled. Completed files were kept.':'Upload cancelled')
  }catch(e){f.state='error';f.error=e.message;f.phase='uploading';if(mode==='progress')progress();toast(e.message)}
 }
 async function runTransfer(){
  const f=transfer;if(!f||f.active||f.state!=='running')return;
  f.active=true;f.controller=new AbortController();f.started=performance.now();f.error='';
  clearInterval(timer);timer=setInterval(()=>{if(transfer===f&&f.state==='running'){f.seconds=f.elapsedBase+(performance.now()-f.started)/1000;updateProgress()}},200);
  try{
   while(f.index<f.files.length&&f.state==='running'){
    const file=f.files[f.index].local;
    const item=await uploadFile(file,{api,signal:f.controller.signal,onPending:p=>{if(p)f.pending=p},onProgress:p=>{
     if(transfer!==f)return;
     f.phase=p.phase;f.doneBytes=Math.min(f.total,f.completedBytes+p.done);f.p=Math.min(.999,f.doneBytes/f.total);f.rate=p.rate;f.eta=p.rate>0?Math.ceil((f.total-f.doneBytes)/p.rate):null;f.seconds=f.elapsedBase+(performance.now()-f.started)/1000;updateProgress()
    }});
    upsert(item);f.index++;f.completedBytes+=file.size;f.doneBytes=f.completedBytes;f.pending=null;version='';if(mode==='library'||mode==='browse'||mode==='notes')repaintData()
   }
   if(f.state==='cancelling'){await finishCancel(f);return}
   if(f.state==='pausing'&&f.index<f.files.length){f.state='paused';f.phase='paused';if(mode==='progress')progress();return}
   if(f.index===f.files.length){f.state='complete';f.phase='complete';f.p=1;f.doneBytes=f.total;f.eta=0;if(mode==='progress')progress();else toast('Upload complete');await refresh(true)}
  }catch(e){
   if(f.state==='cancelling'){await finishCancel(f)}
   else if(f.state==='pausing'){f.state='paused';f.phase='paused';if(mode==='progress')progress()}
   else{f.state='error';f.error=e.message||'Connection interrupted';f.phase='error';if(mode==='progress')progress();else toast(f.error)}
  }finally{f.seconds=f.elapsedBase+(performance.now()-f.started)/1000;f.elapsedBase=f.seconds;f.active=false;f.controller=null;clearInterval(timer);timer=null;updateProgress()}
 }
 function pauseResume(){
  const f=transfer;if(!f)return;
  if(f.phase==='saving'){toast('Saving file. Please wait.');return}
  if(f.state==='running'){f.state='pausing';f.controller?.abort();updateProgress();return}
  if((f.state==='paused'||f.state==='error')&&!f.active){f.state='running';f.phase='preparing';f.error='';progress();runTransfer()}
 }
 async function cancelTransfer(){
  const f=transfer;if(!f||f.state==='complete')return;
  if(f.phase==='saving'){toast('Saving file. Please wait.');return}
  f.state='cancelling';if(f.active)f.controller?.abort();else await finishCancel(f);updateProgress()
 }
 function progress(){
  if(!transfer){go('transfer');return}
  const f=transfer,done=f.state==='complete',paused=f.state==='paused',failed=f.state==='error';
  body.innerHTML='<section class="ac-canvas"><div class="ac-page-title"><h1>'+(done?'Upload complete':paused?'Upload paused':failed?'Upload interrupted':'Uploading')+'</h1></div><div class="ac-progress-layout"><div class="ac-liquid" role="progressbar" aria-label="Upload progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><canvas aria-hidden="true"></canvas><div class="ac-liquid-shine"></div><div class="ac-liquid-label"><strong class="ac-percent">0%</strong><span class="ac-status">Uploading</span></div></div><div class="ac-progress-info"><h2>'+esc(f.files.length===1?f.files[0].name:f.files.length+' files')+'</h2><p class="ac-progress-caption">'+esc(f.error||'Secure file transfer')+'</p><div class="ac-track"><span></span></div><div class="ac-track-label"><span class="ac-bytes">0 B</span><span>'+fmt(f.total)+'</span></div><div class="ac-stats"><div><span>Speed</span><strong class="ac-speed">—</strong></div><div><span>Elapsed</span><strong class="ac-elapsed">00:00</strong></div><div><span>Remaining</span><strong class="ac-remaining">—</strong></div></div><div class="ac-progress-actions">'+(done?'<button class="ac-primary" data-go="library">'+icon('check')+' Back to Library</button>':'<button class="ac-secondary" data-pause>'+icon(paused||failed?'play':'pause')+' '+(failed?'Retry':paused?'Resume':'Pause')+'</button><button class="ac-danger" data-cancel>Cancel</button>')+'</div></div></div></section>';
  updateProgress();water();icons()
 }
 function updateProgress(){
  if(!transfer||mode!=='progress')return;const f=transfer,p=f.state==='complete'?100:Math.min(99,Math.floor(f.p*100)),el=body.querySelector('.ac-percent');if(!el)return;
  el.textContent=p+'%';body.querySelector('.ac-liquid').setAttribute('aria-valuenow',String(p));
  const status=f.state==='complete'?'Complete':f.state==='paused'?'Paused':f.state==='error'?'Interrupted':f.state==='cancelling'?'Cancelling':f.state==='pausing'?'Pausing':f.phase==='saving'?'Saving':f.phase==='preparing'?'Preparing':'Uploading';
  body.querySelector('.ac-status').textContent=status;body.querySelector('.ac-track span').style.width=p+'%';body.querySelector('.ac-bytes').textContent=fmt(f.doneBytes);
  body.querySelector('.ac-speed').textContent=f.state==='running'&&f.rate>0?fmt(f.rate)+'/s':'—';body.querySelector('.ac-elapsed').textContent=duration(f.seconds);
  body.querySelector('.ac-remaining').textContent=f.state==='complete'?'Done':f.state==='running'&&f.phase!=='saving'?duration(f.eta):'—';
  const lock=f.phase==='saving'||f.state==='pausing'||f.state==='cancelling';const pause=body.querySelector('[data-pause]'),cancel=body.querySelector('[data-cancel]');if(pause)pause.disabled=lock;if(cancel)cancel.disabled=lock;
 }
 function water(){cancelAnimationFrame(waterFrame);let canvas=body.querySelector('.ac-liquid canvas');if(!canvas)return;let ctx=canvas.getContext('2d');if(!ctx)return;let level=transfer.p;function frame(ms){if(!canvas.isConnected||mode!=='progress')return;const r=canvas.getBoundingClientRect(),scale=Math.min(2,devicePixelRatio||1),w=Math.max(1,Math.round(r.width*scale)),h=Math.max(1,Math.round(r.height*scale));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}ctx.clearRect(0,0,w,h);level+=(transfer.p-level)*.07;const t=reduced()||transfer.state!=='running'?0:ms*.001,a=h*(.006+.021*Math.sin(Math.PI*level));if(level>.001){function layer(off,phase,stops,bright=false){const y=h*(1-level)+off;const wave=x=>y+a*Math.sin(x/w*8+t*1.6+phase)+a*.27*Math.cos(x/w*15-t*.86+phase);ctx.beginPath();ctx.moveTo(0,wave(0));for(let x=1;x<=w;x+=Math.max(1,w/140))ctx.lineTo(x,wave(x));ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath();let g=ctx.createLinearGradient(0,Math.max(0,y),w,h);stops.forEach(([p,c])=>g.addColorStop(p,c));ctx.fillStyle=g;ctx.fill();if(bright){ctx.beginPath();ctx.moveTo(0,wave(0));for(let x=1;x<=w;x+=Math.max(1,w/140))ctx.lineTo(x,wave(x));ctx.strokeStyle='#c9faffb8';ctx.lineWidth=Math.max(1,w*.005);ctx.shadowColor='#88defe';ctx.shadowBlur=w*.019;ctx.stroke();ctx.shadowBlur=0}}layer(-h*.012,1.3,[[0,'#c9fff2'],[.24,'#21c8d8'],[.6,'#4467ff'],[1,'#b43dd3']]);layer(h*.012,3.1,[[0,'#aaffefc7'],[.32,'#15bfcfba'],[.66,'#625bf2d9'],[1,'#e063cbad']],true);ctx.save();ctx.globalCompositeOperation='screen';let g=ctx.createRadialGradient(w*.2,h*.86,0,w*.2,h*.86,w*.7);g.addColorStop(0,'#77c8ff55');g.addColorStop(1,'#77c8ff00');ctx.fillStyle=g;ctx.fillRect(0,Math.max(0,h*(1-level)+a),w,h*level);ctx.restore()}waterFrame=requestAnimationFrame(frame)}waterFrame=requestAnimationFrame(frame)}
 function noteRows(list){return list.map(n=>'<div class="ac-note-row"><button class="ac-note-open" data-note-open="'+esc(n.id)+'"><strong>'+esc(n.name)+'</strong><span>'+esc(n.text)+'</span></button><button class="ac-icon-btn" data-copy="'+esc(n.id)+'" aria-label="Copy text">'+icon('copy')+'</button><button class="ac-icon-btn" data-item="'+esc(n.id)+'" aria-label="Manage text">'+icon('ellipsis')+'</button></div>').join('')}
 function editor(){const list=notes.filter(n=>!n.archived),p=paging(list,4,notePage);notePage=p.p;body.innerHTML='<section class="ac-canvas"><div class="ac-page-title"><h1>Text</h1><button class="ac-secondary ac-notes-mobile" data-go="notes">'+icon('list')+' Saved text</button></div><div class="ac-editor-layout"><div class="ac-editor"><label class="ac-label">Title<input class="ac-field ac-note-title" maxlength="160" placeholder="Untitled note" value="'+esc(draftTitle)+'"></label><label class="ac-label ac-label-grow">Text or link<textarea class="ac-field ac-text-area" maxlength="12000" placeholder="Paste or type your text…">'+esc(draftText)+'</textarea></label><div class="ac-editor-footer"><span class="ac-caption ac-count">'+draftText.length+' characters</span><div class="ac-editor-buttons">'+(editId?'<button class="ac-secondary" data-new-note>New</button>':'')+'<button class="ac-primary" data-save-text>'+icon('check')+' Save text</button></div></div></div><div class="ac-saved-side"><h2>Saved text</h2><div class="ac-note-list">'+(list.length?noteRows(p.items)+pagHTML(list.length,p.p,p.total,'notes'):'<p class="ac-caption">No saved text</p>')+'</div></div></div></section>';const tt=body.querySelector('.ac-note-title'),v=body.querySelector('.ac-text-area');tt.oninput=()=>{draftTitle=tt.value;saveId=null};v.oninput=()=>{draftText=v.value;saveId=null;body.querySelector('.ac-count').textContent=draftText.length+' characters'}}
 function savedNotes(){const list=notes.filter(n=>!n.archived),p=paging(list,5,notePage);notePage=p.p;body.innerHTML='<section class="ac-canvas"><div class="ac-page-title"><h1>Saved text</h1><button class="ac-primary" data-new-note>'+icon('plus')+' New text</button></div><div class="ac-note-list">'+(list.length?noteRows(p.items)+pagHTML(list.length,p.p,p.total,'notes'):'<div class="ac-empty">'+icon('clipboard')+'<h2>No saved text</h2></div>')+'</div></section>'}
 function editNote(id){const f=getItem(id);if(!f||!isNote(f))return;editId=id;saveId=null;draftTitle=f.title||'';draftText=f.text;go('text')}
 async function copy(v,msg){try{await navigator.clipboard.writeText(v);toast(msg)}catch{modalShow('copy','Copy','<label class="ac-label">Select and copy<textarea class="ac-field" readonly rows="4">'+esc(v)+'</textarea></label><button class="ac-secondary" data-close-modal>Done</button>')}}
 function rename(id){const f=getItem(id);if(!f)return;if(isNote(f)){editNote(id);return}selected=id;modalShow('rename','Rename file','<label class="ac-label">File name<input class="ac-field ac-rename" maxlength="180" value="'+esc(f.name)+'"></label><div class="ac-dialog-actions"><button class="ac-secondary" data-close-modal>Cancel</button><button class="ac-primary" data-confirm-rename>Save name</button></div>')}
 function deleteDialog(id){const f=getItem(id);if(!f)return;selected=id;modalShow('delete','Delete item','<p class="ac-caption">Permanently delete <strong>'+esc(f.name)+'</strong> from the workspace?</p><div class="ac-dialog-actions"><button class="ac-secondary" data-close-modal>Cancel</button><button class="ac-danger" data-confirm-delete>Delete</button></div>')}
 root.addEventListener('pointermove',e=>{const c=body.querySelector('.ac-canvas');if(c&&e.pointerType==='mouse'){const r=c.getBoundingClientRect();c.style.setProperty('--mx',((e.clientX-r.left)/r.width*100)+'%');c.style.setProperty('--my',((e.clientY-r.top)/r.height*100)+'%')}});
 root.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b||!root.contains(b)||b.disabled)return;const d=b.dataset;
  if(d.go){if(mode==='welcome'&&d.go==='library'){await enterWorkspace();return}if(d.go!=='welcome'&&!signedIn){await enterWorkspace();return}go(d.go);return}
  if(b.hasAttribute('data-search')){go('browse',{cat:'All files'});body.querySelector('.ac-query')?.focus();return}
  if(b.hasAttribute('data-collections')){collectionMenu();return}
  if(d.collection){if(d.collection==='archive')go('archive');else if(d.collection==='Text & links')go('notes');else go('browse',{cat:d.collection});return}
  if(d.item){openItem(d.item,b);return}
  if(b.hasAttribute('data-close-detail')){closeDetail();return}
  if(b.hasAttribute('data-close-modal')){closeModal();return}
  if(d.page){if(d.kind==='notes'){notePage+=+d.page;render()}else if(d.kind==='queue'){queuePage+=+d.page;render()}else{page+=+d.page;drawFiles()}return}
  if(b.hasAttribute('data-browse-files')){filePicker.click();return}
  if(d.remove){queued=queued.filter(f=>f.id!==d.remove);upload();icons();return}
  if(b.hasAttribute('data-start')){startUpload();return}
  if(b.hasAttribute('data-pause')){pauseResume();return}
  if(b.hasAttribute('data-cancel')){await cancelTransfer();return}
  if(d.archive){const f=getItem(d.archive);if(f)await writeAction(b,()=>modify(f.id,{archived:!f.archived},f.archived?'Restored to '+f.cat:'Moved to Archives'));return}
  if(d.copy){const f=getItem(d.copy);if(f&&isNote(f))await copy(f.text,'Text copied');return}
  if(d.share){const f=getItem(d.share);if(!f)return;
   if(isNote(f)){await copy(f.text,'Text copied for sharing');return}
   await writeAction(b,async()=>{const data=await api('/api/share/'+encodeURIComponent(f.id),{method:'POST'});modalShow('share','Share link','<label class="ac-label">Link<input class="ac-field ac-share-url" readonly value="'+esc(data.url)+'"></label><p class="ac-caption">This link expires in 24 hours.</p><div class="ac-dialog-actions"><button class="ac-secondary" data-close-modal>Close</button><button class="ac-primary" data-share-copy>'+icon('copy')+' Copy link</button></div>')});return
  }
  if(b.hasAttribute('data-share-copy')){await copy(dialog.querySelector('.ac-share-url').value,'Link copied');return}
  if(d.download){const f=getItem(d.download);if(f&&!isNote(f)){try{await session();window.location.href='/api/download/'+encodeURIComponent(f.id)}catch(e){toast(e.message)}}return}
  if(d.rename){rename(d.rename);return}
  if(b.hasAttribute('data-confirm-rename')){const f=getItem(selected),v=dialog.querySelector('.ac-rename').value.trim();if(!f||!v){toast('Enter a file name');return}await writeAction(b,()=>modify(f.id,{name:v},'File renamed'));return}
  if(d.delete){deleteDialog(d.delete);return}
  if(b.hasAttribute('data-confirm-delete')){const f=getItem(selected);if(!f)return;await writeAction(b,async()=>{await api('/api/inbox/'+encodeURIComponent(f.id),{method:'DELETE'});files=files.filter(x=>x.id!==f.id);notes=notes.filter(x=>x.id!==f.id);version='';closeModal();closeDetail();render();toast('Item deleted');await refresh(true)});return}
  if(d.noteOpen){editNote(d.noteOpen);return}
  if(b.hasAttribute('data-new-note')){editId=null;saveId=null;draftTitle='';draftText='';go('text');return}
  if(b.hasAttribute('data-save-text')){
   const text=draftText.trim(),title=draftTitle.trim(),id=editId;if(!text){toast('Enter text first');return}if(text.length>12000){toast('Text must be at most 12,000 characters.');return}
   await writeAction(b,async()=>{let result;if(id)result=await api('/api/inbox/'+encodeURIComponent(id),{method:'PATCH',body:{title,text}});else{saveId??=crypto.randomUUID().replaceAll('-','');result=await api('/api/note',{method:'POST',body:{id:saveId,title,text}})}
    upsert(result);version='';editId=null;saveId=null;draftTitle='';draftText='';notePage=1;render();toast('Text saved');await refresh(true)});return
  }
 });
 filePicker.onchange=()=>{if(filePicker.files.length){addFiles(filePicker.files);filePicker.value=''}};
 modal.onclick=e=>{if(e.target===modal)closeModal()};root.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!modal.hidden)closeModal();else closeDetail()}});
 const resize=new ResizeObserver(()=>{if((mode==='browse'||mode==='archive')&&!selected)drawFiles()});resize.observe(app);
 // Real-time optical surface: independent of content, rendered once per frame with physically inspired highlights.
 // A damped two-dimensional wave equation. Disturbances propagate and interfere on the height field.
 function makeWater(w,h){
  const n=w*h,px=new Uint8Array(n*4),damping=new Float32Array(n);
  let a=new Float32Array(n),b=new Float32Array(n),c=new Float32Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const dist=Math.min(x,y,w-x-1,h-y-1);damping[y*w+x]=.991-.14*Math.max(0,1-dist/13)**2}
  const reset=()=>{a.fill(0);b.fill(0);c.fill(0);for(let i=0;i<px.length;i+=4){px[i]=px[i+1]=px[i+2]=128;px[i+3]=255}};
  function drop(u,v,amp,radius){
   const x0=u*(w-1),y0=v*(h-1),extent=Math.ceil(radius*3);
   for(let y=Math.max(1,Math.floor(y0)-extent);y<=Math.min(h-2,Math.ceil(y0)+extent);y++){
    for(let x=Math.max(1,Math.floor(x0)-extent);x<=Math.min(w-2,Math.ceil(x0)+extent);x++){
     const power=Math.exp(-((x-x0)**2+(y-y0)**2)/(radius*radius))*amp,i=y*w+x;
     a[i]=Math.min(.55,a[i]+power);b[i]=Math.min(.55,b[i]+power*.94);
    }
   }
  }
  function step(){
   for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,lap=a[i-1]+a[i+1]+a[i-w]+a[i+w]-4*a[i];
    c[i]=a[i]+(a[i]-b[i])*damping[i]+.24*lap;
   }
   const old=b;b=a;a=c;c=old
  }
  const clip=x=>Math.max(0,Math.min(255,Math.round(x)));
  function normals(){
   const scale=17,curve=6;
   for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,j=i*4;
    px[j]=clip(128+(a[i+1]-a[i-1])*scale*102);
    px[j+1]=clip(128+(a[i+w]-a[i-w])*scale*102);
    px[j+2]=clip(128+(a[i+1]+a[i-1]+a[i+w]+a[i-w]-4*a[i])*curve*510);
    px[j+3]=255;
   }
   return px
  }
  reset();return {w,h,pixels:px,reset,drop,step,normals,energy:()=>a.reduce((s,x)=>s+x*x,0)}
 }

 let graphicsEvents=null;
 function aurora(){
  glCanvas.hidden=true;
  if(graphicsEvents)graphicsEvents.abort();
  graphicsEvents=new AbortController();const listenerOptions={signal:graphicsEvents.signal};
  let gl;try{gl=glCanvas.getContext('webgl',{alpha:false,antialias:false,powerPreference:'low-power',preserveDrawingBuffer:true})}catch(e){}if(!gl){glCanvas.hidden=true;return}
  const vs='attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const fs=`precision highp float;
uniform vec2 res;
uniform float time;
uniform vec2 pointer;
uniform float intro;
uniform sampler2D waveTex;
uniform vec2 grid;
float g(float x,float w){return exp(-x*x/(w*w));}
float htex(vec2 uv){
 vec4 a=texture2D(waveTex,clamp(uv,0.,1.));
 return (a.r*255.+a.g)/255.-.5;
}
float swell(vec2 p,float t){
 return .095*sin(p.x*8.5+p.y*3.9+t*.95)+
 .056*sin(p.x*-4.9+p.y*10.6-t*.74)+
 .032*sin(p.x*15.1+p.y*-8.3+t*.48)+
 .019*sin(p.x*19.7+p.y*12.8-t*.91);
}
vec3 colorWell(vec2 p,float t){
 float a=.5+.5*sin(3.1*p.x+1.7*p.y+t*.09);
 float b=.5+.5*sin(-2.4*p.x+5.2*p.y-t*.10+1.);
 vec3 cyan=vec3(.006,1.2,1.30), cobalt=vec3(.005,.105,1.55);
 vec3 mint=vec3(.007,1.25,.54), purple=vec3(.81,.008,1.42);
 vec3 coral=vec3(1.60,.13,.026), fuchsia=vec3(1.7,.015,.46);
 vec3 cold=mix(mix(cobalt,cyan,smoothstep(.12,.94,a)),mint,smoothstep(.70,1.,b)*.7);
 vec3 warm=mix(mix(purple,fuchsia,smoothstep(.16,.81,b)),coral,smoothstep(.60,1.,a)*.96);
 return mix(cold,warm,smoothstep(-.35,.53,p.x-.46*p.y+.13*sin(p.y*6.7)));
}
vec3 studio(vec3 r){
 vec3 c=vec3(.004,.008,.025);
 c+=vec3(.015,.35,2.2)*g(r.x+.47,.32)*(.54+.46*r.y);
 c+=vec3(.03,2.6,2.3)*g(r.y-.52,.24)*g(r.x+.10,.46);
 c+=vec3(2.5,.035,.52)*g(r.x-.66,.29)*g(r.y+.24,.54);
 c+=vec3(2.4,.72,.18)*g(r.x-.37,.30)*g(r.y-.57,.21);
 c+=vec3(2.5,3.2,3.5)*g(r.x+.47+.32*r.y,.073)*g(r.y-.1,.75);
 c+=vec3(3.2,2.2,2.9)*g(r.y-.30+.48*r.x,.057)*g(r.x-.36,.65);
 c+=vec3(.28,1.7,2.4)*g(r.y+.54-.24*r.x,.084);
 return c;
}
void main(){
 vec2 uv=gl_FragCoord.xy/res, p=(gl_FragCoord.xy-.5*res)/min(res.x,res.y);
 float aspect=res.x/res.y, t=time*.72;
 vec2 center=aspect<.80?vec2(.02,.30):vec2(.35,.05);
 vec2 q=p-center;
 float d=length(q*vec2(aspect<.80?1.02:.90,aspect<.80?.89:1.06));
 float angle=atan(q.y,abs(q.x)<.000001?(q.x<0.?-.000001:.000001):q.x);
 float shape=d+.064*sin(angle*3.+t*.26)+.032*sin(angle*5.-t*.17);
 // Continuous, gently curved water body. A propagating surface wave perturbs it.
 float mask=1.-smoothstep(.77,.94,shape);
 float e=.0027;
 vec2 texel=1./grid;vec4 field=texture2D(waveTex,uv)*.5;field+=(texture2D(waveTex,uv+vec2(texel.x,0.))+texture2D(waveTex,uv-vec2(texel.x,0.))+texture2D(waveTex,uv+vec2(0.,texel.y))+texture2D(waveTex,uv-vec2(0.,texel.y)))*.125;
 vec2 waveGrad=(field.rg-.5)*2.5;
 float waveLap=(field.b-.5)*.5;
 float kx=(swell(q+vec2(e,0.),t)-swell(q-vec2(e,0.),t))/(2.*e);
 float ky=(swell(q+vec2(0.,e),t)-swell(q-vec2(0.,e),t))/(2.*e);
 // Smooth round meniscus slopes up at the outer contour.
 float lip=g(shape-.87,.10);
 vec2 slope=vec2(kx,ky)*.24 + waveGrad*.8 - (q/max(length(q),.000001))*lip*.82;
 vec3 n=normalize(vec3(-slope,1.)),r=reflect(vec3(0.,0.,-1.),n);
 vec3 tangent=refract(vec3(0.,0.,-1.),n,1./1.333);
 vec2 bent=q+tangent.xy*.44;
 vec3 tint=colorWell(bent,t);
 vec3 env=studio(r);
 float fres=.025+.975*pow(clamp(1.-n.z,0.,1.),2.8);
 // Curved refractive surface focuses bright colored light in distorted veins, not a translated texture.
 float veins=.5+.5*sin(bent.x*11.+bent.y*6.+1.8*sin(bent.y*9.-t*.42));
 float veins2=.5+.5*sin(bent.y*15.-bent.x*5.+1.3*sin(bent.x*9.+t*.37));
 float caustic=pow(clamp(veins,0.,1.),9.)*.22+pow(clamp(veins2,0.,1.),13.)*.17;
 float pulse=clamp(abs(waveLap)*1.1,0.,.20);
 vec3 water=tint*(.24+.39*pow(clamp(n.z,0.,1.),1.4)+caustic*.3+pulse)+env*(.22+.60*fres);
 water+=vec3(.75,1.12,1.22)*pow(max(0.,dot(r,normalize(vec3(-.46,.4,.78)))),52.)*1.22;
 water+=vec3(.13,.95,.81)*lip*.48;water+=tint*min(.32,length(waveGrad)*.26);
 vec3 bg=vec3(.004,.007,.021)+colorWell(q*.72,t)*.09*exp(-d*d*1.4);
 // A single impact reveals the surface from its center during the opening.
 float front=mix(.04,2.1,pow(clamp(intro,0.,1.),.78));
 float reveal=1.-smoothstep(front-.18,front+.09,d);
 float openingLip=g(d-front,.045)*(1.-smoothstep(.65,1.,intro));
 vec3 col=mix(bg,water,mask*reveal);
 col+=colorWell(q,t)*openingLip*.35*mask;
 float v=aspect<.80?mix(.29,1.,smoothstep(.08,.79,uv.y)):mix(.28,1.,smoothstep(.08,.76,uv.x));
 col*=v;
 col*=1.-.17*length((uv-.5)*vec2(.8,1.));
 col=1.-exp(-col*1.36);
 col=pow(max(col,0.),vec3(.78));
 float gray=dot(col,vec3(.2126,.7152,.0722));
 col=clamp(mix(vec3(gray),col,1.16),0.,1.);
 gl_FragColor=vec4(col,1.);
}
`;
  function compile(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);return null}return s}
  const v=compile(gl.VERTEX_SHADER,vs),f=compile(gl.FRAGMENT_SHADER,fs);if(!v||!f){glCanvas.hidden=true;return}
  const program=gl.createProgram();gl.attachShader(program,v);gl.attachShader(program,f);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS)){glCanvas.hidden=true;return}
  gl.useProgram(program);const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);const attr=gl.getAttribLocation(program,'a');gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
  const opticalSource=`precision highp float;
uniform sampler2D scene;
uniform vec2 res;
uniform vec4 boxes[3];
uniform vec3 radius;
uniform float time;
float gaussian(float x,float w){float u=x/w;return exp(-u*u);}
float sdRound(vec2 p,vec2 halfSize,float r){
 vec2 q=abs(p)-max(halfSize-vec2(r),vec2(1.));
 return min(max(q.x,q.y),0.)+length(max(q,0.))-r;
}
vec3 sampleScene(vec2 p){return texture2D(scene,clamp(p/res,0.,1.)).rgb;}
vec3 shadeLens(vec2 p,vec4 box,float r,vec3 base){
 if(box.z<2.0||box.w<2.0)return base;
 vec2 local=p-(box.xy+box.zw*.5);
 float d=sdRound(local,box.zw*.5,r);
 if(d>1.0)return base;
 float inside=-d;
 vec2 normal=normalize(vec2(sdRound(local+vec2(.65,0.),box.zw*.5,r)-sdRound(local-vec2(.65,0.),box.zw*.5,r),sdRound(local+vec2(0.,.65),box.zw*.5,r)-sdRound(local-vec2(0.,.65),box.zw*.5,r))+vec2(.0001));
 // The curved edge of a lens strongly bends light; the center acts almost flat.
 float bend=exp(-max(inside,0.)/15.5);
 float edgeBand=gaussian(inside-8.,10.5);
 vec2 central=local/max(box.zw*.5,vec2(1.));
 float depth=.65+.35*cos(local.y*.020+local.x*.013+time*.46);
 vec2 shift=normal*(32.*bend+7.*edgeBand)+central*(2.7+2.1*depth);
 float split=(1.5+3.8*bend)*edgeBand;
 vec2 ray=p-shift;
 vec3 refracted=sampleScene(ray);
 refracted.r=sampleScene(ray-normal*split).r;
 refracted.b=sampleScene(ray+normal*split).b;
 // Very light haze across the flat part, no blur on the curved polished rim.
 float blur=2.2*(1.-bend);
 vec3 haze=(sampleScene(ray+vec2(blur,0.))+sampleScene(ray-vec2(blur,0.))+sampleScene(ray+vec2(0.,blur))+sampleScene(ray-vec2(0.,blur)))*.25;
 refracted=mix(refracted,haze,.32*(1.-bend));
 float F=.035+.52*pow(bend,2.05);
 float lighting=clamp(dot(normal,normalize(vec2(-.57,.8))),0.,1.);
 float rim=gaussian(inside-.85,1.5);
 float secondary=gaussian(inside-12.,3.2);
 vec3 glass=refracted*(.42+.32*bend)+vec3(.023,.038,.076)*(1.-bend);
 glass+=mix(vec3(.19,.16,.33),vec3(.73,1.,1.),lighting)*F*.27;
 glass+=vec3(.77,.97,1.)*rim*(.24+.40*lighting);
 glass+=refracted*secondary*.19;
 return mix(base,clamp(glass,0.,1.),1.-smoothstep(-.75,1.,d));
}
void main(){
 vec2 p=gl_FragCoord.xy;vec3 col=sampleScene(p);
 col=shadeLens(p,boxes[0],radius.x,col);
 col=shadeLens(p,boxes[1],radius.y,col);
 col=shadeLens(p,boxes[2],radius.z,col);
 gl_FragColor=vec4(col,1.);
}
`;
  const opticalFrag=compile(gl.FRAGMENT_SHADER,opticalSource);
  let opticsProgram=null,sceneTexture=null,framebuffer=null,opticsLocations=null,targetW=0,targetH=0,opticsReady=false;
  if(opticalFrag){
   opticsProgram=gl.createProgram();gl.attachShader(opticsProgram,v);gl.attachShader(opticsProgram,opticalFrag);gl.linkProgram(opticsProgram);
   if(gl.getProgramParameter(opticsProgram,gl.LINK_STATUS)){
    sceneTexture=gl.createTexture();framebuffer=gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,sceneTexture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.useProgram(opticsProgram);
    opticsLocations={a:gl.getAttribLocation(opticsProgram,'a'),scene:gl.getUniformLocation(opticsProgram,'scene'),res:gl.getUniformLocation(opticsProgram,'res'),boxes:gl.getUniformLocation(opticsProgram,'boxes[0]'),radius:gl.getUniformLocation(opticsProgram,'radius'),time:gl.getUniformLocation(opticsProgram,'time')};
    gl.uniform1i(opticsLocations.scene,1);
   }else opticsProgram=null;
  }
  function setupTarget(w,h){
   if(!opticsProgram)return false;
   if(w===targetW&&h===targetH)return opticsReady;
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,sceneTexture);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
   gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,sceneTexture,0);
   opticsReady=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);targetW=w;targetH=h;
   app.classList.toggle('ac-optics-on',opticsReady);
   return opticsReady;
  }
  function paintGlass(w,h,clock){
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   gl.useProgram(opticsProgram);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
   gl.enableVertexAttribArray(opticsLocations.a);gl.vertexAttribPointer(opticsLocations.a,2,gl.FLOAT,false,0,0);
   const r=app.getBoundingClientRect(),sx=w/r.width,sy=h/r.height;
   const elements=[mode==='welcome'?null:body.querySelector('.ac-canvas:not(.ac-outgoing)'),mode==='welcome'?null:root.querySelector(mobile()?'.ac-mobile-cmd':'.ac-desktop-cmd'),modal.hidden?null:dialog];
   const packed=new Float32Array(12);
   elements.forEach((el,i)=>{if(!el)return;const b=el.getBoundingClientRect();if(b.width<1||b.height<1)return;let x=(b.left-r.left)*sx,y=(r.bottom-b.bottom)*sy,bw=b.width*sx,bh=b.height*sy;
    
    packed.set([x,y,bw,bh],i*4)});
   gl.uniform2f(opticsLocations.res,w,h);gl.uniform4fv(opticsLocations.boxes,packed);gl.uniform3f(opticsLocations.radius,25*sx,19*sx,23*sx);gl.uniform1f(opticsLocations.time,clock);
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,sceneTexture);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }

  gl.useProgram(program);
  const res=gl.getUniformLocation(program,'res'),t=gl.getUniformLocation(program,'time'),p=gl.getUniformLocation(program,'pointer'),intro=gl.getUniformLocation(program,'intro'),fieldUniform=gl.getUniformLocation(program,'waveTex'),gridUniform=gl.getUniformLocation(program,'grid');
  const waveTexture=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,waveTexture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(fieldUniform,0);
  let sim=null,start=performance.now(),last=0,nextDrop=0,dropIndex=0,clock=0,acc=0,limit=930,lastMove=0,lastX=-1,lastY=-1,pendingImpact=true;
  function prepare(w,h){
   const max=224,ratio=w/h,gw=Math.max(72,Math.round(ratio>=1?max:max*ratio)),gh=Math.max(72,Math.round(ratio>=1?max/ratio:max));
   if(sim&&Math.abs(gw-sim.w)<4&&Math.abs(gh-sim.h)<4)return;
   sim=makeWater(gw,gh);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,waveTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gw,gh,0,gl.RGBA,gl.UNSIGNED_BYTE,sim.pixels);gl.uniform2f(gridUniform,gw,gh);pendingImpact=true;dropIndex=0;nextDrop=.62
  }
  function strike(first=false){
   if(!sim)return;const phone=sim.w<sim.h;
   const points=phone?[[.52,.72],[.80,.82],[.25,.62],[.74,.51],[.38,.9]]:[[.72,.58],[.91,.77],[.52,.78],[.83,.31],[.60,.51]];
   const pos=points[dropIndex++%points.length];sim.drop(pos[0],pos[1],first?.26:.13,first?4.7:4.2);
  }
  const touchWater=(e,strong)=>{if(!sim||reduced())return;const now=performance.now(),r=app.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=1-(e.clientY-r.top)/r.height;if(x<0||x>1||y<0||y>1)return;
   if(now-lastMove<(strong?38:105)||(!strong&&Math.hypot(x-lastX,y-lastY)<.034))return;
   lastMove=now;lastX=x;lastY=y;sim.drop(x,y,strong?.21:.062,strong?4.5:3.5);
  };
  app.addEventListener('pointermove',e=>{if(mode==='welcome')touchWater(e,!!e.buttons)},listenerOptions);
  app.addEventListener('pointerdown',e=>{if(mode==='welcome')touchWater(e,true)},listenerOptions);
  function frame(now){
   if(!glCanvas.isConnected||gl.isContextLost()||listenerOptions.signal.aborted)return;
   const quiet=reduced(),interval=quiet?300:mobile()?32:24;
   if(!document.hidden&&now-last>interval){
    const r=app.getBoundingClientRect(),s=Math.min(1.35,limit/Math.max(r.width,r.height,1)),w=Math.max(1,Math.round(r.width*s)),h=Math.max(1,Math.round(r.height*s));
    if(glCanvas.width!==w||glCanvas.height!==h){if(glCanvas.width!==w)glCanvas.width=w;if(glCanvas.height!==h)glCanvas.height=h;gl.viewport(0,0,w,h)}
    const optical=setupTarget(w,h);gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);gl.activeTexture(gl.TEXTURE0);
    prepare(w,h);
    if(pendingImpact){strike(true);pendingImpact=false}
    let dt=last?Math.min(.082,(now-last)/1000):.025;clock+=quiet?0:dt;
    if(!quiet){
     if(clock>=nextDrop){strike(false);nextDrop=clock+(dropIndex<3?.64:1.8)}
     acc+=dt;let steps=0;while(acc>=1/120&&steps<10){sim.step();acc-=1/120;steps++}
    }
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,waveTexture);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,sim.w,sim.h,gl.RGBA,gl.UNSIGNED_BYTE,sim.normals());
    gl.uniform2f(res,w,h);gl.uniform1f(t,quiet?2:clock);gl.uniform2f(p,0,0);gl.uniform1f(intro,quiet?1:Math.min(1,(now-start)/1850));
    gl.bindFramebuffer(gl.FRAMEBUFFER,optical?framebuffer:null);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);if(optical)paintGlass(w,h,clock);glCanvas.hidden=false;last=now
   }
   requestAnimationFrame(frame)
  }
  glCanvas.addEventListener('webglcontextlost',e=>{e.preventDefault();glCanvas.hidden=true;app.classList.remove('ac-optics-on')},listenerOptions);
  glCanvas.addEventListener('webglcontextrestored',()=>aurora(),listenerOptions);requestAnimationFrame(frame);
 }
 go('welcome');aurora();session().then(()=>refresh()).catch(e=>toast(e.message));setInterval(()=>{if(!document.hidden&&signedIn)refresh()},12000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&signedIn)refresh()});window.addEventListener('online',()=>{if(signedIn)refresh(true)});if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
})();
