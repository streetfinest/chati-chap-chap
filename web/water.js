export function startWater(canvas,container){
  const ctx=canvas.getContext('2d');
  if(!ctx)return null;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let target=0,level=0,raf=0,ended=false,previous=0;
  canvas.hidden=false;
  const resize=()=>{
    const r=container.getBoundingClientRect(),ratio=Math.min(2,devicePixelRatio||1);
    canvas.width=Math.max(1,Math.round(r.width*ratio));canvas.height=Math.max(1,Math.round(r.height*ratio));
  };
  const observer=new ResizeObserver(resize);observer.observe(container);resize();
  function wave(y,x,t,a,phase){
    return y+Math.sin(x*8.4+t*1.05+phase)*a+Math.sin(x*15.0-t*.53+phase)*a*.25;
  }
  function frame(now){
    if(ended)return;
    const dt=Math.min(50,now-(previous||now));previous=now;
    level+= (target-level)*(reduced?1:1-Math.pow(.91,dt/16.67));
    const w=canvas.width,h=canvas.height,t=reduced?0:now*.001;
    ctx.clearRect(0,0,w,h);
    if(level>.0005){
      const y=h*(1-level),amplitude=h*.024*Math.sin(Math.PI*Math.min(.98,Math.max(.02,level)))+h*.007;
      function drawLayer(offset,phase,colors,opacity){
        ctx.beginPath();ctx.moveTo(0,wave(y+offset,0,t,amplitude,phase));
        for(let px=1;px<=w;px+=Math.max(1,w/110))ctx.lineTo(px,wave(y+offset,px/w,t,amplitude,phase));
        ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath();
        const g=ctx.createLinearGradient(0,Math.max(0,y-amplitude),w,h);
        colors.forEach(([at,color])=>g.addColorStop(at,color));
        ctx.globalAlpha=opacity;ctx.fillStyle=g;ctx.fill();ctx.globalAlpha=1;
      }
      drawLayer(-h*.011,1.7,[[0,'#ffe9a1'],[.13,'#d29c3b'],[.63,'#7e4c10'],[1,'#392006']],.9);
      drawLayer(h*.016,4.2,[[0,'#7b4a0e'],[.20,'#efc16a'],[.46,'#a36919'],[1,'#eab553']],.86);
      ctx.save();
      ctx.beginPath();ctx.moveTo(0,wave(y,0,t,amplitude,0));
      for(let px=1;px<=w;px+=Math.max(1,w/115))ctx.lineTo(px,wave(y,px/w,t,amplitude,0));
      ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath();ctx.clip();
      const g=ctx.createRadialGradient(w*.30,h*.98,0,w*.36,h*.97,w*.85);
      g.addColorStop(0,'#ffecc580');g.addColorStop(.35,'#e7a93f2e');g.addColorStop(1,'#351b0010');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
      const hi=ctx.createRadialGradient(w*.84,h*.77,0,w*.84,h*.77,w*.26);
      hi.addColorStop(0,'#fff3be70');hi.addColorStop(1,'#fff9df00');ctx.fillStyle=hi;ctx.fillRect(0,0,w,h);ctx.restore();
      ctx.beginPath();ctx.moveTo(0,wave(y,0,t,amplitude,0));
      for(let px=1;px<=w;px+=Math.max(1,w/140))ctx.lineTo(px,wave(y,px/w,t,amplitude,0));
      ctx.lineWidth=Math.max(1,w*.007);ctx.strokeStyle='#ffe6a1';ctx.shadowColor='#f7c76c';ctx.shadowBlur=w*.025;ctx.stroke();ctx.shadowBlur=0;
    }
    if(!reduced)raf=requestAnimationFrame(frame);
  }
  const setLevel=p=>{target=Math.max(0,Math.min(1,p));if(reduced)frame(performance.now())};
  raf=requestAnimationFrame(frame);
  return {setLevel,stop(){ended=true;cancelAnimationFrame(raf);observer.disconnect();canvas.hidden=true}};
}
