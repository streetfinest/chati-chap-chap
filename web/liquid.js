const vertex='attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const fragment=`
precision highp float;
uniform vec2 res;uniform float t;uniform float intro;
mat2 rot(float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c);}
float torus(vec3 p,float R,float r){return length(vec2(length(p.xz)-R,p.y))-r;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float map(vec3 p){
 p.xy*=rot(.32+sin(t*.26)*.10);p.xz*=rot(.24+sin(t*.21)*.15);
 vec3 q=p;q.y+=.18*sin(q.x*2.8+t*.45);q.xy*=rot(.54*q.z+.35*sin(t*.33));
 float a=torus(q,.70,.205+.045*sin(3.*q.x+t*.6));
 vec3 r=p;r.yz*=rot(1.13+.15*sin(t*.27));r.xz*=rot(.62);r.y+=.145*cos(2.9*r.z-t*.42);
 float b=torus(r,.57,.166+.04*cos(r.y*4.+t*.52));
 float d=smin(a,b,.235);
 float fluid=d+.027*sin(p.x*5.+t*.7)*sin(p.y*4.-t*.4)*sin(p.z*4.2+t*.31);
 float drop=length(vec3(p.x,p.y*1.14,p.z))-.57;
 return mix(drop,fluid,smoothstep(0.,1.,intro));
}
vec3 normal(vec3 p){vec2 e=vec2(.0025,0.);return normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));}
vec3 env(vec3 d){
 vec3 warm=vec3(.76,.53,.30);
 vec3 color=vec3(.19,.12,.065);
 float broad=smoothstep(.05,.86,dot(d,normalize(vec3(-.7,.68,.47))));
 float bounce=smoothstep(-.1,.82,dot(d,normalize(vec3(.62,-.38,.62))));
 float softbox=(1.-smoothstep(.05,.19,abs(d.x+.38*d.y-.15)))*smoothstep(-.62,.38,d.y);
 float arc=(1.-smoothstep(.02,.15,abs(d.y+.43*d.z+.23)))*smoothstep(-.82,.52,d.x);
 float back=smoothstep(.25,.95,dot(d,normalize(vec3(-.24,-.40,-.8))));
 color+=warm*(broad*.58+bounce*.53+back*.35);
 color+=vec3(1.,.98,.92)*softbox*1.05;
 color+=vec3(.98,.78,.53)*arc*.70;
 color+=vec3(.60,.42,.22)*broad*.44;
 return clamp(color,0.,1.);
}
float linePattern(vec3 p){
 float q=p.x*3.8+p.z*2.7+.71*sin(p.y*3.8+p.z*2.1)+.29*sin(p.z*6.2-p.x*2.);
 float r=p.y*2.8-p.z*2.35+.45*sin(p.x*4.2+p.z*2.3);
 float a=1.-smoothstep(.009,.022,abs(sin(q)));
 float b=(1.-smoothstep(.010,.024,abs(sin(r))))*smoothstep(.12,.60,sin(p.x*6.2+p.z*1.6));
 return clamp(a+b*.62,0.,1.);
}
void main(){
 vec2 uv=(gl_FragCoord.xy-.5*res)/min(res.x,res.y);
 vec3 ro=vec3(0.,0.,3.15),rd=normalize(vec3(uv*2.13,-2.9));
 float dist=0.,hit=0.;vec3 pos=ro;
 for(int i=0;i<76;i++){pos=ro+rd*dist;float h=map(pos);if(h<.002){hit=1.;break;}dist+=max(h*.78,.002);if(dist>6.)break;}
 if(hit<.5){gl_FragColor=vec4(0.);return;}
 vec3 n=normal(pos);
 float facing=clamp(dot(-rd,n),0.,1.);
 float fres=.05+.95*pow(1.-facing,3.2);
 vec3 reflection=reflect(rd,n);
 vec3 insideDir=refract(rd,n,1./1.46);
 vec3 innerOrigin=pos+insideDir*.013-n*.004;
 float travel=0.;
 vec3 exitPos=innerOrigin;
 for(int j=0;j<55;j++){
  exitPos=innerOrigin+insideDir*travel;
  float k=map(exitPos);
  if(k>=-.0016&&j>2){break;}
  travel+=max(-k*.72,.004);
  if(travel>2.5)break;
 }
 vec3 exitNormal=normal(exitPos);
 vec3 outDir=refract(insideDir,-exitNormal,1.46);
 if(length(outDir)<.1)outDir=reflect(insideDir,-exitNormal);
 outDir=normalize(outDir);
 float thickness=clamp(travel,.02,1.5);
 vec3 absorption=exp(-thickness*vec3(.10,.28,.70));
 float rayConfidence=smoothstep(.68,.95,clamp(dot(insideDir,exitNormal),0.,1.));
 vec3 refracted=mix(env(normalize(insideDir+pos*.32)),env(outDir),.40*rayConfidence);
 vec3 innerReflection=env(reflect(insideDir,-exitNormal));
 vec3 transmitted=(refracted*.56+innerReflection*.08+vec3(.43,.35,.25))*absorption;
 vec3 reflected=env(reflection);
 vec3 col=mix(transmitted,reflected,.24+fres*.69);
 float cloud=.5+.5*sin(pos.x*4.1+pos.z*4.5+pos.y*2.7+t*.23);
 float soft=pow(max(0.,dot(n,normalize(vec3(-.66,.82,.71)))),1.2);
 col+=vec3(.17,.12,.065)*cloud*(.5+.5*soft);
 float spec=pow(max(0.,dot(reflection,normalize(vec3(-.64,.82,.75)))),52.);
 float spec2=pow(max(0.,dot(reflection,normalize(vec3(.85,-.1,.7)))),34.)*.38;
 col=mix(col,vec3(1.,.96,.86),clamp(spec*1.15+spec2+fres*.22,0.,.94));
 float seam=linePattern(pos);
 vec3 wire=mix(vec3(.23,.12,.025),vec3(.95,.73,.28),soft*.78+fres*.22);
 col=mix(col,wire,seam*.42);
 col=pow(clamp(col,0.,1.),vec3(.92));
 float alpha=.83+.17*fres;
 gl_FragColor=vec4(col,alpha);
}`;

export function startLiquid(canvas,fallback,container){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let gl;
  const useFallback=()=>{canvas.hidden=true;fallback.hidden=false};
  try{gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false,preserveDrawingBuffer:false,powerPreference:'low-power'})}catch{}
  if(!gl){useFallback();return ()=>{}}
  function compile(type,source){
    const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){gl.deleteShader(shader);return null}
    return shader;
  }
  const v=compile(gl.VERTEX_SHADER,vertex),f=compile(gl.FRAGMENT_SHADER,fragment);
  if(!v||!f){useFallback();return ()=>{}}
  const program=gl.createProgram();
  gl.attachShader(program,v);gl.attachShader(program,f);gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);gl.deleteShader(v);gl.deleteShader(f);useFallback();return ()=>{}}
  gl.useProgram(program);const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const loc=gl.getAttribLocation(program,'a');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
  const resolution=gl.getUniformLocation(program,'res'),time=gl.getUniformLocation(program,'t'),intro=gl.getUniformLocation(program,'intro');
  canvas.hidden=false;fallback.hidden=true;
  let raf=0,last=0,previous=0,slow=0,ended=false,limit=matchMedia('(max-width:700px)').matches?340:470;
  const start=performance.now();
  function render(now){
    if(ended||!canvas.isConnected||gl.isContextLost())return;
    if(previous&&now-previous>49){if(++slow>=9){limit=Math.max(220,Math.floor(limit*.86));slow=0}}else slow=Math.max(0,slow-1);
    previous=now;
    if(!document.hidden&&(now-last>=30||reduced)){
      last=now;
      const box=container.getBoundingClientRect(),scale=Math.min(1.3,limit/Math.max(box.width,box.height,1));
      const w=Math.max(1,Math.round(box.width*scale)),h=Math.max(1,Math.round(box.height*scale));
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h)}
      gl.uniform2f(resolution,w,h);gl.uniform1f(time,reduced?2.5:(now-start)/1000);gl.uniform1f(intro,reduced?1:Math.min(1,(now-start)/1650));
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    if(!reduced)raf=requestAnimationFrame(render);
  }
  const redraw=()=>{if(reduced&&!ended)render(performance.now())};
  const observer=new ResizeObserver(redraw);observer.observe(container);
  const loss=e=>{e.preventDefault();ended=true;cancelAnimationFrame(raf);useFallback()};
  canvas.addEventListener('webglcontextlost',loss);
  raf=requestAnimationFrame(render);
  return ()=>{ended=true;cancelAnimationFrame(raf);observer.disconnect();canvas.removeEventListener('webglcontextlost',loss);if(!gl.isContextLost()){gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.deleteShader(v);gl.deleteShader(f)}};
}
