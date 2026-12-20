import {fingerprint,partBounds,after,xhrPart} from './transfer.js';

const get=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}};
const set=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const remove=k=>{try{localStorage.removeItem(k)}catch{}};
const check=signal=>{if(signal.aborted)throw new DOMException('Upload cancelled','AbortError')};
const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');

export async function abortPending(api,pending){
  if(!pending)return;
  await api('/api/uploads/'+pending.id,{method:'DELETE'});
  remove(pending.key);
}

export async function uploadFile(file,{api,signal,onProgress,onPending}){
  const started=performance.now();
  let initial=0,committed=0;
  const live=new Map();
  const emit=(phase='uploading')=>{
    const done=Math.min(file.size,committed+Array.from(live.values()).reduce((a,b)=>a+b,0));
    const elapsed=(performance.now()-started)/1000,rate=elapsed>0?Math.max(0,done-initial)/elapsed:0;
    onProgress({name:file.name,total:file.size,done,started,elapsed,rate,eta:rate>0?Math.ceil((file.size-done)/rate):null,phase});
  };
  onPending(null);emit('preparing');
  const hash=await fingerprint(file,true,false),key='ccc-v3-pending-'+hash;
  check(signal);
  let resume=get(key),record=null;
  if(resume?.id){
    try{record=await api('/api/uploads/'+resume.id);if(record.size!==file.size||record.name!==file.name)throw Error('Select the original file to resume.')}
    catch(e){if(e.code===404||e.code===410){remove(key);resume=null;record=null}else throw e}
  }
  if(!record){
    check(signal);record=await api('/api/uploads',{method:'POST',body:{name:file.name,size:file.size,keep:true}});
    resume={id:record.id,hashes:{}};set(key,resume);
  }
  onPending({key,id:record.id});check(signal);
  if(!record.completed){
    const count=Math.ceil(file.size/record.chunk),finished=new Set(),todo=[];
    resume.hashes=resume.hashes||{};
    for(const n of record.parts||[]){
      check(signal);
      if(!resume.hashes[n])continue;
      const [a,b]=partBounds(n,record.chunk,file.size);
      if(await digest(file.slice(a,b))!==resume.hashes[n])throw Error('File changed. Cancel the upload and try again.');
      finished.add(n);committed+=b-a;
    }
    initial=committed;
    for(let n=1;n<=count;n++)if(!finished.has(n))todo.push(n);
    emit();
    for(let i=0;i<todo.length;i+=4){
      check(signal);
      const group=todo.slice(i,i+4),batch=new AbortController(),onAbort=()=>batch.abort();
      signal.addEventListener('abort',onAbort,{once:true});
      if(signal.aborted)batch.abort();
      try{
        const urls=(await api('/api/uploads/'+record.id+'/sign',{method:'POST',body:{parts:group}})).urls;
        const tasks=group.map(async n=>{
          const [a,b]=partBounds(n,record.chunk,file.size),part=file.slice(a,b),checksum=await digest(part);
          let url=urls[String(n)];
          for(let attempt=0;attempt<3;attempt++){
            check(batch.signal);
            try{
              await xhrPart(url,part,batch.signal,loaded=>{live.set(n,Math.min(b-a,loaded));emit()});
              resume.hashes[n]=checksum;set(key,resume);live.delete(n);committed+=b-a;emit();return;
            }catch(e){
              live.delete(n);emit();
              if(batch.signal.aborted||attempt===2){batch.abort();throw e}
              await after(550*(attempt+1));check(batch.signal);
              url=(await api('/api/uploads/'+record.id+'/sign',{method:'POST',body:{parts:[n]}})).urls[String(n)];
            }
          }
        });
        const results=await Promise.allSettled(tasks);
        const failed=results.find(x=>x.status==='rejected'&&x.reason.name!=='AbortError')||results.find(x=>x.status==='rejected');
        if(failed)throw failed.reason;
      }finally{signal.removeEventListener('abort',onAbort)}
    }
  }else{committed=file.size;initial=file.size}
  check(signal);emit('saving');
  const item=await api('/api/uploads/'+record.id+'/complete',{method:'POST'});
  remove(key);onPending(null);committed=file.size;emit('complete');
  return item;
}
