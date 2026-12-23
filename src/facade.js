import * as T from 'three'
import {surface} from './look.js'

// One shader draws every wall in Merrow. A facade is a grid of bays and
// floors measured in metres from the wall's own edge, so a window is never cut
// in half at a corner. Each opening is a recess: the view ray is followed to
// the pane, then on into a small room.
const vertexHead = `
attribute vec4 iForm;   // style, seed, floor height, shopfront
attribute vec3 iSize,iTint,iAccent;
varying vec3 vP;flat varying vec3 vFace,vSize,vTint,vAccent;flat varying vec4 vForm;`
const vertex = `vP=position*iSize;vFace=normal;vSize=iSize;vTint=iTint;vAccent=iAccent;vForm=iForm;`

// Seeds must be flat. Interpolated ones differ in the last bit from pixel to
// pixel, and a hash turns that into static on the curtains.
const head = `
varying vec3 vP;flat varying vec3 vFace,vSize,vTint,vAccent;flat varying vec4 vForm;
float edge(float a,float b,float x,float w){return smoothstep(a-w,a+w,x)*(1.-smoothstep(b-w,b+w,x));}
vec3 roomTone(float s){return s<.25?vec3(.55,.40,.30):s<.5?vec3(.42,.47,.46):s<.75?vec3(.62,.55,.42):vec3(.38,.33,.42);}
// Follow a ray into a box of size b from a point on its front face.
vec3 room(vec2 p,vec3 b,vec3 r,float s,out float depth){
  vec3 inv=1./max(abs(r),vec3(1.e-4));
  float tx=(r.x>0.?b.x-p.x:p.x)*inv.x,ty=(r.y>0.?b.y-p.y:p.y)*inv.y,tz=b.z*inv.z;
  float t=min(tx,min(ty,tz));vec3 h=vec3(p,0.)+r*t;depth=t;
  vec3 tone=roomTone(s);
  vec3 c;
  if(t==tz){c=tone*.95;
    // Something on the back wall: a frame, a shelf or a doorway.
    vec2 q=h.xy/b.xy;float k=fract(s*13.7);
    if(k<.4)c=mix(c,vec3(.75,.62,.4)*fract(s*91.),step(.3,q.x)*step(q.x,.62)*step(.38,q.y)*step(q.y,.72));
    else if(k<.75)c=mix(c,tone*.35,step(.58,q.x)*step(q.x,.86)*step(q.y,.72));
    else c*=.75+.25*step(.5,fract(q.y*5.));
  }else if(t==ty)c=r.y>0.?vec3(.86,.84,.78)+vec3(1.4)*step(length(h.xz-b.xz*.5),.42):mix(vec3(.42,.27,.17),vec3(.5,.45,.4),fract(s*7.3))*(.8+.2*step(.5,fract(h.x*1.6)));
  else c=tone*.72;
  return c*exp(-h.z*.07);
}
float wGlass,wRough,wBump;vec3 wEmit,wNormal;`

const color = `
vec3 nF=normalize(vFace);wGlass=0.;wRough=.82;wBump=0.;wEmit=vec3(0.);wNormal=vec3(0.);
vec3 wall=vTint,trim=vAccent;
float style=floor(vForm.x+.5),seed=vForm.y,fh=vForm.z,shop=vForm.w;
if(abs(nF.y)>.5){
  // Roofs: pale membrane, a darker gutter, patches where it was mended.
  vec2 e=vSize.xz*.5-abs(vP.xz);float rim=min(e.x,e.y);
  float grain=fbm2(vWorld.xz*.7+seed*40.);
  diffuseColor.rgb=mix(vec3(.50,.47,.43),wall*.55+.16,.45)*(.72+.42*grain);
  diffuseColor.rgb*=mix(.62,1.,smoothstep(.3,1.3,rim));
  vec2 g=abs(fract(vWorld.xz/3.4)-.5);
  float px=fwidth(vWorld.x)+fwidth(vWorld.z);
  diffuseColor.rgb*=1.-.16*smoothstep(.485-px*.2,.5,max(g.x,g.y))*(1.-smoothstep(.1,.5,px));
  wRough=.93;
}else{
  bool side=abs(nF.x)>.5;
  float dirS=side?-sign(nF.x):sign(nF.z);
  float u=(side?vP.z:vP.x)*dirS,W=side?vSize.z:vSize.x;
  float y=vP.y+vSize.y*.5,H=vSize.y;
  vec3 ray=normalize(vWorld-cameraPosition);
  vec3 r=vec3((side?ray.z:ray.x)*dirS,ray.y,max(.02,-dot(ray,nF)));
  float bay=style<.5?2.7:style<1.5?1.75:style<2.5?3.3:style<3.5?4.5:style<4.5?2.1:3.;
  vec4 o=style<.5?vec4(.17,.83,.14,.90):style<1.5?vec4(.035,.965,.20,.97):style<2.5?vec4(.27,.73,.24,.80):style<3.5?vec4(.11,.89,.20,.86):style<4.5?vec4(0.,1.,.32,.86):vec4(2.,2.,2.,2.);
  float recess=style<.5?.42:style<1.5?.07:style<2.5?.30:style<3.5?.34:.22;
  float base=0.;
  if(shop>.5&&y<4.6){bay=4.2;o=vec4(.06,.94,.10,.74);recess=.5;base=1.;fh=4.6;}
  float margin=style>.5&&style<1.5?.5:1.1;
  float n=max(1.,floor((W-2.*margin)/bay)),bw=(W-2.*margin)/n;
  float cu=(u+W*.5-margin)/bw,cv=y/fh,col=floor(cu),row=floor(cv);
  vec2 f=vec2(cu-col,cv-row);
  float du=fwidth(u)/bw,dv=fwidth(y)/fh;
  float inside=step(0.,cu)*step(cu,n);
  if(style>3.5&&style<4.5&&base<.5)o.xy=vec2(-.1,1.1);
  // Far away the grid dissolves into its own average instead of shimmering.
  float fine=1.-smoothstep(.22,.62,max(du,dv));
  float hole=edge(o.x,o.y,f.x,max(du*.7,.002))*edge(o.z,o.w,f.y,max(dv*.7,.002))*inside;
  float cover=(min(o.y,1.)-max(o.x,0.))*(o.w-o.z)*inside;
  // ------------------------------------------------------------- the wall
  float id=hash2(vec2(col,row)+seed*91.);
  vec2 wp=vec2(u,y);
  float near=1.-smoothstep(.02,.10,max(fwidth(u),fwidth(y)));
  if(style<.5||style>3.5){
    // Glazed tile, 30 cm. Each one catches the light at its own angle.
    vec2 t=wp/.3,ti=floor(t),tf=fract(t)-.5;vec2 jit=hash22(ti+seed*17.);
    float grout=smoothstep(.455,.49,max(abs(tf.x),abs(tf.y)));
    wall*=1.+near*(jit.x-.5)*.20;wall=mix(wall,wall*.62,grout*near);
    wNormal.xy+=near*(jit-.5)*.055;wRough=mix(.42,.27+.2*jit.y,near);
  }else if(style>1.5){
    vec2 t=wp/vec2(.42,.14);t.x+=.5*mod(floor(t.y),2.);vec2 tf=abs(fract(t)-.5);float j=hash2(floor(t)+seed*9.);
    wall*=1.+near*(j-.5)*.26;wall=mix(wall,wall*.72+.05,near*max(smoothstep(.46,.49,tf.x),smoothstep(.40,.47,tf.y)));
    wRough=.86;
  }else{wall=mix(wall,vec3(dot(wall,vec3(.33))),.35)*.72;wRough=.38;}
  // Painted tile panels under the windows, a different pattern per building.
  if(base<.5&&style!=1.&&style<4.8){
    float band=edge(0.,o.z,f.y,dv)*inside*(style<.5?edge(o.x,o.y,f.x,du):style>3.5?1.:0.);
    float px=fwidth(u)+fwidth(y);
    vec2 q=wp/.6,qi=floor(q),qf=fract(q)-.5;float k=floor(seed*4.);
    float pat=k<1.?step(length(abs(qf)-.5),.34)+step(length(qf),.12):k<2.?step(abs(qf.x)+abs(qf.y),.33):k<3.?step(.5,fract((q.x+q.y)*1.)):step(abs(length(qf)-.3),.075)+step(max(abs(qf.x),abs(qf.y)),.1);
    vec3 painted=mix(wall,trim,clamp(pat,0.,1.)*.86);
    wall=mix(wall,mix(mix(wall,trim,.34),painted,1.-smoothstep(.12,.42,px)),band);
  }
  float line=edge(.945,1.1,f.y,dv)+edge(-.1,.028,f.y,dv);
  if(style>1.5&&style<3.5)wall=mix(wall,mix(wall,trim,.6),clamp(line,0.,1.)*fine*(style>2.5?1.:step(.5,hash1(row+seed*31.))));
  // Lintel and sill cast a little shade.
  if(style>1.5&&style<3.5&&base<.5){
    float sill=edge(o.x-.05,o.y+.05,f.x,du)*(edge(o.z-.07,o.z,f.y,dv)+edge(o.w,o.w+.06,f.y,dv))*inside;
    wall=mix(wall,trim*.95,sill*fine);
  }
  wall=mix(wall,trim,step(W*.5-margin*.55,abs(u))*(style<.5?.75:style>3.5?.5:.0));
  wall*=.90+.16*fbm2(wp*vec2(.55,.12)+seed*30.);
  wall*=mix(.74,1.,smoothstep(0.,3.2,vWorld.y))*mix(1.,.86,smoothstep(1.6,0.,H-y));
  // ----------------------------------------------------------- the opening
  vec3 paneC=vec3(.06,.09,.11);float glass=0.,rough=.08;vec3 emit=vec3(0.);
  float lamp=hash2(vec2(col+3.,row*1.7)+seed*53.);
  float lit=step(1.-mix(.10,.50,uNight)*(base>.5?1.75:1.)*(style>.5&&style<1.5?.8:1.),lamp);
  vec3 lampTone=mix(vec3(1.,.66,.34),vec3(1.,.86,.62),hash1(lamp*77.));
  if(fract(lamp*31.)>.93)lampTone=vec3(.55,.85,.9);
  if(fine>.01){
    vec2 hitUV=f+r.xy/r.z*recess/vec2(bw,fh);
    float out_=max(max(o.x-hitUV.x,hitUV.x-o.y),max(o.z-hitUV.y,hitUV.y-o.w));
    if(out_>0.){
      // The ray met the side of the recess before the glass.
      bool vert=max(o.z-hitUV.y,hitUV.y-o.w)>max(o.x-hitUV.x,hitUV.x-o.y);
      paneC=mix(wall,trim,.5)*(vert?(hitUV.y>o.w?.34:.80):.56);rough=.8;
    }else{
      glass=1.;
      vec2 p=hitUV-o.xz,s=vec2(o.y-o.x,o.w-o.z);vec2 q=p/s;
      float px=max(du,dv)*2.4;
      vec2 panes=style<.5?vec2(2.,2.):style<1.5?vec2(1.,1.):style<2.5?vec2(2.,3.):style<3.5?vec2(4.,4.):vec2(1.,1.);
      if(base>.5)panes=vec2(3.,1.);
      vec2 g=abs(fract(q*panes)-.5);vec2 bars=smoothstep(vec2(.5)-panes*vec2(.045/(s.x*bw),.045/(s.y*fh))-px,vec2(.5)-panes*vec2(.03/(s.x*bw),.03/(s.y*fh)),g);
      float frame=max(bars.x,bars.y);
      float s1=hash2(vec2(col,row)*1.31+seed*29.),dep;
      vec3 inC=room(vec2(p.x*bw+.12,p.y*fh+.3),vec3(s.x*bw+.24,s.y*fh+.55,base>.5?6.:3.6),r,s1,dep);
      // Curtains and blinds, drawn to different heights.
      float drawn=fract(s1*57.);
      if(base<.5&&drawn<.42){float c=step(drawn*2.1,1.-q.y);float w=fract(s1*17.)>.5?step(abs(q.x-.5),.5-.24):1.;
        inC=mix(inC,mix(vec3(.80,.74,.62),trim*.8+.1,step(.7,fract(s1*5.)))*(.8+.2*sin(q.x*70.)),max(1.-c,1.-w)*.94);}
      paneC=mix(vec3(.035,.055,.065),inC*.16,.6);
      emit=inC*(lit*lampTone*mix(.34,1.5,uNight)+(1.-lit)*mix(vec3(.105,.115,.12),vec3(.008,.012,.02),uNight));
      paneC=mix(paneC,trim*.32,frame);emit*=1.-frame;glass*=1.-frame;rough=mix(.06+.05*s1,.5,frame);
      wNormal.xy=mix(wNormal.xy,(vec2(s1,fract(s1*9.))-.5)*.022,hole*fine);
      // A soft inner shadow under the lintel.
      emit*=mix(.55,1.,smoothstep(0.,.35,1.-q.y));
    }
  }
  vec3 farPane=vec3(.05,.075,.09),farEmit=lampTone*lit*mix(.16,.62,uNight);
  paneC=mix(farPane,paneC,fine);emit=mix(farEmit,emit,fine);glass=mix(1.,glass,fine);rough=mix(.14,rough,fine);
  float m=mix(cover,hole,fine);
  if(base>.5){
    // Fascia board above each shop.
    float sign_=edge(.79,.95,f.y,dv)*edge(.04,.96,f.x,du)*inside;
    vec3 board=mix(vAccent,vTint,step(.5,hash1(floor(col*.5)+seed*7.)));
    float mark=edge(.83,.91,f.y,dv)*step(.52,hash2(vec2(floor(f.x*22.),col)+seed*3.))*step(.2,f.x)*step(f.x,.8);
    wall=mix(wall,board*.9,sign_);wall=mix(wall,mix(vec3(.95,.9,.8),vec3(.1),step(.42,dot(board,vec3(.33)))),mark*sign_*fine);
    wEmit+=board*sign_*uNight*.35;
  }
  diffuseColor.rgb=mix(wall,paneC,m);
  wEmit+=emit*m;wGlass=glass*m;wRough=mix(wRough,rough,m);
}
wRough=mix(wRough,wRough*.55,uWet*(1.-wGlass));diffuseColor.rgb*=1.-.22*uWet*(1.-wGlass);`

export function facadeMaterial() {
  return surface({}, {
    name: 'facade', vertexHead, vertex, head, color,
    rough: 'roughnessFactor=wRough;',
    metal: 'metalnessFactor=wGlass*.72;diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.4+vec3(.36,.44,.47),wGlass);',
    normal: `{vec3 nw=normalize(vFace);vec3 tu=abs(nw.x)>.5?vec3(0.,0.,-sign(nw.x)):vec3(sign(nw.z),0.,0.);
      vec3 bent=normalize(nw+tu*wNormal.x+vec3(0.,1.,0.)*wNormal.y);
      if(abs(nw.y)<.5)normal=normalize((viewMatrix*vec4(bent,0.)).xyz);}`,
    emissive: 'totalEmissiveRadiance+=wEmit;'
  })
}

export function facadeMesh(material, parts, geometry) {
  const g = new T.InstancedBufferGeometry()
  g.index = geometry.index
  for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, geometry.attributes[k])
  const n = parts.length, form = new Float32Array(n * 4), size = new Float32Array(n * 3), tint = new Float32Array(n * 3), accent = new Float32Array(n * 3)
  const mesh = new T.InstancedMesh(g, material, n), m = new T.Matrix4(), c = new T.Color()
  parts.forEach((p, i) => {
    m.makeScale(p.w, p.h, p.d).setPosition(p.x, p.y, p.z); mesh.setMatrixAt(i, m)
    form.set([p.style, p.seed, p.floor, p.shop], i * 4); size.set([p.w, p.h, p.d], i * 3)
    c.set(p.tint).toArray(tint, i * 3); c.set(p.accent).toArray(accent, i * 3)
  })
  g.setAttribute('iForm', new T.InstancedBufferAttribute(form, 4))
  g.setAttribute('iSize', new T.InstancedBufferAttribute(size, 3))
  g.setAttribute('iTint', new T.InstancedBufferAttribute(tint, 3))
  g.setAttribute('iAccent', new T.InstancedBufferAttribute(accent, 3))
  return mesh
}
