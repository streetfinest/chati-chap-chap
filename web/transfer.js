export const MIB=1024*1024;
export function formatBytes(n){
  if(!Number.isFinite(n)||n<0)return '—';
  for(const [unit,factor] of [['GB',1024**3],['MB',MIB],['KB',1024]])if(n>=factor)return (n/factor).toFixed(n/factor>=10?1:2)+' '+unit;
  return n+' B';
}
export function after(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
export function estimate(done,total,elapsed){
  const rate=elapsed>0?done/elapsed:0;
  const eta=rate>0?Math.ceil((total-done)/rate):null;
  return {rate,eta,percent:total?Math.min(100,Math.floor(done/total*100)):0};
}
export function partBounds(number,chunk,size){
  if(!Number.isInteger(number)||number<1||!Number.isSafeInteger(chunk)||chunk<1||!Number.isSafeInteger(size)||size<1||number>Math.ceil(size/chunk))throw Error('Invalid part');
  return [(number-1)*chunk,Math.min(number*chunk,size)];
}
export async function fingerprint(file,keep,compress){
  const start=new Uint8Array(await file.slice(0,65536).arrayBuffer());
  const end=new Uint8Array(await file.slice(Math.max(0,file.size-65536)).arrayBuffer());
  const head=new TextEncoder().encode(JSON.stringify([file.name,file.size,file.lastModified,keep,compress]));
  const data=new Uint8Array(head.length+start.length+end.length);
  data.set(head);data.set(start,head.length);data.set(end,head.length+start.length);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  return Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
}
export function xhrPart(url,blob,signal,progress){
  return new Promise((resolve,reject)=>{
    const x=new XMLHttpRequest();
    const abort=()=>x.abort();
    const cleanup=()=>signal?.removeEventListener('abort',abort);
    if(signal?.aborted){reject(new DOMException('Paused','AbortError'));return;}
    x.open('PUT',url);x.timeout=120000;
    x.upload.onprogress=e=>progress(e.loaded);
    x.onload=()=>{cleanup();x.status>=200&&x.status<300?resolve():reject(Error('Storage returned '+x.status));};
    x.onerror=()=>{cleanup();reject(Error('Connection interrupted'));};
    x.ontimeout=()=>{cleanup();reject(Error('Transfer timed out'));};
    x.onabort=()=>{cleanup();reject(new DOMException('Paused','AbortError'));};
    signal?.addEventListener('abort',abort,{once:true});x.send(blob);
  });
}
