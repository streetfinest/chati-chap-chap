import assert from 'node:assert/strict';
import {startIntro} from '../web/intro.js';

const eventTarget=()=>{
  const listeners=new Map();
  return {
    addEventListener(name,fn){listeners.set(name,fn)},
    removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name)},
    fire(name,event={}){listeners.get(name)?.(event)},
    listens(name){return listeners.has(name)}
  }
};
function environment(){
  let layer=null,focuses=0,removed=0,timeouts=0;
  const store=new Map(),skip=eventTarget();
  const host={...eventTarget(),sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},setTimeout(fn){timeouts++;this.fallback=fn;return timeouts},clearTimeout(){this.fallback=null}};
  const doc={...eventTarget(),hidden:false,createElement(){layer={...eventTarget(),className:'',innerHTML:'',setAttribute(){},querySelector(){return skip},remove(){removed++}};return layer}};
  const overlay={inert:false,hidden:false,querySelector(){return{focus(){focuses++}}}};
  const root={append(n){assert.equal(n,layer)}};
  return {doc,host,overlay,root,skip,state:()=>({layer,focuses,removed,timeouts})};
}
const glyph=n=>'<i>'+n+'</i>';
{
  const e=environment();
  assert(startIntro(e.root,e.overlay,glyph,{doc:e.doc,host:e.host}));
  assert(e.overlay.inert);
  const {layer}=e.state();
  assert.match(layer.innerHTML,/ccp-splash-file/);assert.match(layer.innerHTML,/ccp-splash-text/);assert.match(layer.innerHTML,/Skip/);
  layer.fire('animationend',{target:layer,animationName:'cccSplashOut'});
  assert.equal(e.overlay.inert,false);assert.equal(e.state().removed,1);assert.equal(e.state().focuses,1);
  assert.equal(e.doc.listens('visibilitychange'),false);
  assert.equal(startIntro(e.root,e.overlay,glyph,{doc:e.doc,host:e.host}),false);
}
{
  const e=environment();
  assert(startIntro(e.root,e.overlay,glyph,{doc:e.doc,host:e.host}));
  e.doc.hidden=true;e.doc.fire('visibilitychange');
  assert.equal(e.overlay.inert,false);assert.equal(e.state().removed,1);assert.equal(e.state().focuses,0);
}
{
  const e=environment();
  assert(startIntro(e.root,e.overlay,glyph,{doc:e.doc,host:e.host}));
  e.host.fire('pagehide');
  assert.equal(e.overlay.inert,false);assert.equal(e.state().removed,1);
}
{
  const e=environment();
  assert(startIntro(e.root,e.overlay,glyph,{doc:e.doc,host:e.host}));
  e.skip.fire('click');assert.equal(e.overlay.inert,false);assert.equal(e.state().removed,1);
}
{
  const e=environment();
  assert(startIntro(e.root,e.overlay,glyph,{doc:e.doc,host:e.host}));
  const fallback=e.host.fallback;fallback();assert.equal(e.overlay.inert,false);assert.equal(e.state().removed,1);
}
{
  const e=environment();
  assert.equal(startIntro(e.root,e.overlay,glyph,{doc:e.doc,host:e.host,reduced:true}),false);
  assert.equal(e.overlay.inert,false);assert.equal(e.state().timeouts,0);
}
console.log('Opening: first-load only, reduced motion, skip, timeout, and immediate tab hide/page exit verified');
