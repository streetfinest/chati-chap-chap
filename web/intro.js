const KEY='ccc-opening-6.5';
export function startIntro(root,overlay,icon,{reduced=false,doc=document,host=window}={}){
  if(reduced||doc.hidden||!root||!overlay)return false;
  try{
    const storage=host.sessionStorage;
    if(storage.getItem(KEY))return false;
    storage.setItem(KEY,'1');
  }catch{return false}
  const layer=doc.createElement('div');
  layer.className='ccp-splash';
  layer.setAttribute('aria-label','Chati Chap Chap opening');
  layer.innerHTML='<div class="ccp-splash-scene" aria-hidden="true"><div class="ccp-splash-aura"></div><div class="ccp-splash-orbit"></div><span class="ccp-splash-spark spark-a"></span><span class="ccp-splash-spark spark-b"></span><span class="ccp-splash-spark spark-c"></span><div class="ccp-splash-tile ccp-splash-file">'+icon('folder-open')+'</div><div class="ccp-splash-tile ccp-splash-text">'+icon('file-text')+'</div><div class="ccp-splash-mark">'+icon('arrow-left-right')+'<b></b></div><div class="ccp-splash-word">chati<span>chapchap</span><b>.</b></div></div><button class="ccp-splash-skip" type="button" aria-label="Skip opening animation">Skip</button>';
  root.append(layer);
  overlay.inert=true;
  let done=false,timer=null;
  const onHide=()=>{if(doc.hidden)finish()};
  function finish(){
    if(done)return;
    done=true;
    if(timer!==null)host.clearTimeout(timer);
    doc.removeEventListener('visibilitychange',onHide);
    host.removeEventListener('pagehide',finish);
    layer.remove();
    overlay.inert=false;
    if(!overlay.hidden&&!doc.hidden)overlay.querySelector('input')?.focus({preventScroll:true});
  }
  layer.querySelector('button').addEventListener('click',finish,{once:true});
  layer.addEventListener('animationend',e=>{if(e.target===layer&&e.animationName==='cccSplashOut')finish()});
  doc.addEventListener('visibilitychange',onHide);
  host.addEventListener('pagehide',finish,{once:true});
  timer=host.setTimeout(finish,3250);
  return true;
}
