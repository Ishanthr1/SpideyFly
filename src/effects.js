import * as T from 'three'
import {light, HAZE_ONLY} from './look.js'

// Particles are written once, when they are born. Their whole flight is a
// closed formula in the vertex shader, so a full pool costs the CPU nothing.
const V = T.Vector3
const quad = () => { const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g }
function pool(scene, count, fields, vertexShader, fragmentShader, extra = {}) {
  const g = quad(), arrays = {}, attrs = {}
  for (const [name, size] of Object.entries(fields)) { arrays[name] = new Float32Array(count * size); g.setAttribute(name, attrs[name] = new T.InstancedBufferAttribute(arrays[name], size).setUsage(T.DynamicDrawUsage)) }
  g.instanceCount = count
  const {uniforms, ...rest} = extra
  const material = new T.ShaderMaterial({vertexShader, fragmentShader, uniforms: {...light, ...uniforms}, transparent: true, depthWrite: false, side: T.DoubleSide, ...rest})
  const mesh = new T.Mesh(g, material); mesh.frustumCulled = false; mesh.renderOrder = 6; scene.add(mesh)
  let at = 0
  return {mesh, material, spawn(values) {
    for (const [name, v] of Object.entries(values)) { const size = fields[name]; if (size === 1) arrays[name][at] = v; else for (let i = 0; i < size; i++) arrays[name][at * size + i] = v[i]; attrs[name].needsUpdate = true }
    at = (at + 1) % count
  }}
}

export function makeEffects(scene) {
  const now = {value: 0}, eyeVel = {value: new V()}, amount = {value: 0}
  const puffs = pool(scene, 520, {iPos: 3, iVel: 3, iTime: 4, iColor: 4}, `
    attribute vec3 iPos,iVel;attribute vec4 iTime,iColor;uniform float now;varying vec2 vQ;varying vec4 vC;varying float vT;varying vec3 vWorld;
    // iTime: birth, life, size, drag (negative drag means it is heavy and falls)
    void main(){float t=now-iTime.x,u=t/iTime.y;vT=u;vQ=position.xy;vC=iColor;if(u<0.||u>1.||iTime.y<=0.){gl_Position=vec4(2.);return;}
      float k=abs(iTime.w);vec3 p=iPos+iVel*(1.-exp(-k*t))/k;p.y+=iTime.w<0.?-9.*t*t:.5*t;
      float s=iTime.z*(iTime.w<0.?1.:.35+1.1*sqrt(u));if(iTime.w>0.)p.y+=s*.7;vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
      float a=iTime.x*7.+t*.4;vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*position.xy*s;vWorld=p+r*q.x+up*q.y;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`, `
    ${HAZE_ONLY} varying vec2 vQ;varying vec4 vC;varying float vT;
    void main(){float r=length(vQ);if(r>1.||vT<0.)discard;float n=noise2(vQ*2.3+vC.xy*9.+vT);
      float a=smoothstep(1.,.25,r+(n-.5)*.7)*vC.a*(1.-vT)*smoothstep(0.,.08,vT);if(a<.004)discard;
      vec3 c=vC.rgb*(uHaze*.9+uSunTint*mix(.55,.12,uNight)*(.6+.4*vQ.y));gl_FragColor=vec4(haze(c,vWorld),a);}`, {uniforms: {now}})

  // Hard little shapes that tumble: torn pennants, splinters, sparks.
  const flecks = pool(scene, 640, {iPos: 3, iVel: 3, iTime: 4, iColor: 4, iSpin: 4}, `
    attribute vec3 iPos,iVel;attribute vec4 iTime,iColor,iSpin;uniform float now;varying vec2 vQ;varying vec4 vC;varying float vT;varying vec3 vWorld,vN;
    void main(){float t=now-iTime.x,u=t/iTime.y;vT=u;vQ=position.xy;vC=iColor;if(u<0.||u>1.||iTime.y<=0.){gl_Position=vec4(2.);return;}
      float k=max(.05,abs(iTime.w));vec3 p=iPos+iVel*(1.-exp(-k*t))/k;p.y-=iTime.w<0.?(1.2*t+.9*t*t):8.5*t*t;
      float a=iSpin.w*t+iSpin.x*6.;vec3 ax=normalize(iSpin.xyz-.5+1e-3);vec3 q=vec3(position.xy*iTime.z*(1.-smoothstep(.75,1.,u)),0.);
      if(iColor.a>1.5){vec3 d=normalize(iVel*exp(-k*t)-vec3(0.,17.*t,0.));vec3 s=normalize(cross(d,cameraPosition-p));q=d*position.x*iTime.z*5.+s*position.y*iTime.z*.5;vN=vec3(0.,1.,0.);}
      else{float c=cos(a),s=sin(a);q=q*c+cross(ax,q)*s+ax*dot(ax,q)*(1.-c);vec3 z=vec3(0.,0.,1.);vN=z*c+cross(ax,z)*s+ax*ax.z*(1.-c);}
      vWorld=p+q;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`, `
    ${HAZE_ONLY} varying vec2 vQ;varying vec4 vC;varying float vT;varying vec3 vN;
    void main(){if(vC.a>1.5){gl_FragColor=vec4(vC.rgb*3.*(1.-vT),(1.-vT)*(1.-abs(vQ.y)));return;}
      if(vC.a<.75&&vQ.x+1.>2.*(1.-abs(vQ.y)))discard;
      vec3 n=normalize(vN)*(gl_FrontFacing?1.:-1.);vec3 c=vC.rgb*(uHaze*.8+.12+uSunTint*mix(1.2,.3,uNight)*max(0.,abs(dot(n,uSunDir))));gl_FragColor=vec4(haze(c,vWorld),1.);}`, {uniforms: {now}})

  // Air you can see. A box of streaks travels with the camera and wraps.
  const streakSource = (box, count, shader) => {
    const g = quad(), base = new Float32Array(count * 3); for (let i = 0; i < base.length; i++) base[i] = Math.random()
    g.setAttribute('iBase', new T.InstancedBufferAttribute(base, 3)); g.instanceCount = count
    const mesh = new T.Mesh(g, new T.ShaderMaterial({...shader, transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: {...light, now, eyeVel, amount, box: {value: new V(...box)}, drops: {value: 0}}})); mesh.frustumCulled = false; mesh.renderOrder = 7; scene.add(mesh); return mesh
  }
  const wind = streakSource([46, 30, 46], 150, {
    vertexShader: `attribute vec3 iBase;uniform vec3 box,eyeVel;uniform float amount;varying vec2 vQ;varying float vA;
      void main(){vec3 p=mod(iBase*box-cameraPosition,box)-box*.5;vec3 d=normalize(eyeVel+1e-4);vec3 s=normalize(cross(d,p+1e-4));float away=length(p-d*dot(p,d));
        vA=smoothstep(2.2,7.,away)*smoothstep(23.,14.,length(p))*amount;vQ=position.xy;
        vec3 w=cameraPosition+p+d*position.x*(1.+3.4*amount)+s*position.y*.013*(1.+.06*length(p));gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader: `varying vec2 vQ;varying float vA;uniform vec3 uHazeSun;uniform float uNight;void main(){float a=vA*(1.-vQ.x*vQ.x)*(1.-abs(vQ.y))*mix(.42,.22,uNight);if(a<.004)discard;gl_FragColor=vec4(mix(vec3(1.),uHazeSun,.35)*mix(1.,.6,uNight),a);}`})
  const rain = streakSource([38, 26, 38], 2600, {
    vertexShader: `attribute vec3 iBase;uniform vec3 box,eyeVel;uniform float now,drops;varying vec2 vQ;varying float vA;
      void main(){if(iBase.z>drops){gl_Position=vec4(2.);return;}
        vec3 fall=vec3(3.2,-24.,1.4);vec3 b=vec3(iBase.xy,fract(iBase.z*91.7));vec3 p=mod(b*box+fall*now-cameraPosition,box)-box*.5;
        vec3 d=normalize(fall-eyeVel*.75);vec3 s=normalize(cross(d,p+1e-4));vA=smoothstep(.6,2.5,length(p))*smoothstep(19.,9.,length(p));vQ=position.xy;
        vec3 w=cameraPosition+p+d*position.x*.42+s*position.y*.0075;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader: `varying vec2 vQ;varying float vA;uniform vec3 uHaze;void main(){gl_FragColor=vec4(uHaze*1.5+.12,vA*.34*(1.-abs(vQ.y))*(1.-vQ.x*vQ.x));}`})

  // Flat rings that open and fade: clean releases, landings, splashes.
  const rings = pool(scene, 18, {iPos: 3, iDir: 3, iTime: 4, iColor: 4}, `
    attribute vec3 iPos,iDir;attribute vec4 iTime,iColor;uniform float now;varying vec2 vQ;varying vec4 vC;varying float vT;varying vec3 vWorld;
    void main(){float t=now-iTime.x,u=t/iTime.y;vT=u;vQ=position.xy;vC=iColor;if(u<0.||u>1.||iTime.y<=0.){gl_Position=vec4(2.);return;}
      vec3 n=normalize(iDir),a=normalize(cross(n,abs(n.y)>.9?vec3(1.,0.,0.):vec3(0.,1.,0.))),b=cross(n,a);float s=mix(iTime.z*.25,iTime.z,1.-pow(1.-u,3.));
      vWorld=iPos+(a*position.x+b*position.y)*s;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`, `
    ${HAZE_ONLY} varying vec2 vQ;varying vec4 vC;varying float vT;
    void main(){float r=length(vQ);float w=mix(.16,.015,vT);float a=smoothstep(1.,1.-.02-w*.3,r)*smoothstep(1.-w-.05,1.-w,r)*(1.-vT)*vC.a;if(a<.005)discard;gl_FragColor=vec4(haze(vC.rgb*mix(1.1,1.5,uNight),vWorld),a);}`, {uniforms: {now}})

  const FLAGS = [[.75, .02, .03], [1, .57, .02], [.01, .07, .38], [.9, .88, .82]], r = () => Math.random() - .5
  const tmp = new V()
  const api = {
    dust(p, n = 8, power = 1, color = [.62, .56, .48]) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = (1.5 + Math.random() * 4) * power; puffs.spawn({iPos: [p.x + Math.cos(a) * .25, p.y + .08, p.z + Math.sin(a) * .25], iVel: [Math.cos(a) * s, .4 + Math.random() * 1.2 * power, Math.sin(a) * s], iTime: [now.value, .5 + Math.random() * .6, .2 + Math.random() * .4 * power, 3.2], iColor: [...color, .34]}) } },
    puff(p, v, size, life, color, alpha = .6) { puffs.spawn({iPos: [p.x, p.y, p.z], iVel: [v.x, v.y, v.z], iTime: [now.value, life, size, 1.6], iColor: [...color, alpha]}) },
    splash(p, power) {
      for (let i = 0; i < 46; i++) { const a = Math.random() * 6.283, s = 2 + Math.random() * 6 * power; puffs.spawn({iPos: [p.x + Math.cos(a) * .4, p.y, p.z + Math.sin(a) * .4], iVel: [Math.cos(a) * s, 5 + Math.random() * 13 * power, Math.sin(a) * s], iTime: [now.value, .8 + Math.random() * .7, .12 + Math.random() * .4, -1.1], iColor: [.86, .95, .97, .8]}) }
      api.ring(p, new V(0, 1, 0), 6 * power + 2, .9, [.9, 1, 1], .8)
    },
    pennants(p, v, n = 16, spread = 7) { for (let i = 0; i < n; i++) { const c = FLAGS[i % 4]; flecks.spawn({iPos: [p.x + r() * .8, p.y + r() * .8, p.z + r() * .8], iVel: [v.x * .55 + r() * spread, v.y * .5 + r() * spread + 2, v.z * .55 + r() * spread], iTime: [now.value, 1 + Math.random() * .9, .07 + Math.random() * .09, -2.2], iColor: [...c, .5], iSpin: [Math.random(), Math.random(), Math.random(), 6 + Math.random() * 12]}) } },
    chips(p, normal, n = 10, color = [.6, .5, .42], size = .06, speed = 7) { for (let i = 0; i < n; i++) flecks.spawn({iPos: [p.x, p.y, p.z], iVel: [normal.x * speed * Math.random() + r() * speed, normal.y * speed * Math.random() + r() * speed + 2, normal.z * speed * Math.random() + r() * speed], iTime: [now.value, .6 + Math.random() * .9, size * (.4 + Math.random()), .5], iColor: [...color, 1], iSpin: [Math.random(), Math.random(), Math.random(), 8 + Math.random() * 14]}) },
    sparks(p, n = 14, speed = 14, color = [1, .62, .22]) { for (let i = 0; i < n; i++) { tmp.set(r(), r() + .15, r()).normalize().multiplyScalar(speed * (.3 + Math.random())); flecks.spawn({iPos: [p.x, p.y, p.z], iVel: [tmp.x, tmp.y, tmp.z], iTime: [now.value, .25 + Math.random() * .45, .05 + Math.random() * .05, 1.4], iColor: [...color, 2], iSpin: [0, 0, 0, 0]}) } },
    ring(p, n, size, life, color = [1, .8, .3], alpha = .9) { rings.spawn({iPos: [p.x, p.y, p.z], iDir: [n.x, n.y, n.z], iTime: [now.value, life, size, 0], iColor: [...color, alpha]}) },
    update(dt, velocity, gust, storm) {
      now.value += dt; eyeVel.value.lerp(velocity, 1 - Math.exp(-dt * 9)); amount.value = gust
      wind.visible = gust > .02; rain.visible = storm > .02; rain.material.uniforms.drops.value = storm
    }
  }
  return api
}
