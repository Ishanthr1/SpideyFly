import * as T from 'three'
import {light, NOISE} from './look.js'
import {damp, lerp} from './util.js'

const V = T.Vector3, C = h => new T.Color(h)
// Three hours and one kind of weather. Colours are linear after T.Color.
export const HOURS = {
  morning: {
    label: 'Morning', sun: [-.62, .50, .60], sunColor: 0xfff0d2, sunPower: 3.9, zenith: 0x2f86b8, mid: 0x8fc9d6, low: 0xe9efe0,
    haze: 0x9cc3cc, hazeSun: 0xf3e6c8, amount: .00078, ambient: .84, cloud: 0xffffff, cloudShade: 0x9fbccb, night: 0, exposure: 1.0
  },
  golden: {
    label: 'Golden', sun: [-.80, .335, -.50], sunColor: 0xffb873, sunPower: 5.4, zenith: 0x174a78, mid: 0x6f9fb0, low: 0xf2a56c,
    haze: 0x9c8590, hazeSun: 0xf0a468, amount: .00088, ambient: .74, cloud: 0xffbf92, cloudShade: 0x6d5f80, night: .22, exposure: .96
  },
  night: {
    label: 'Night', sun: [.46, .56, -.52], sunColor: 0x93b4e6, sunPower: 1.05, zenith: 0x060d20, mid: 0x10264a, low: 0x2b4a68,
    haze: 0x172b48, hazeSun: 0x2f527c, amount: .0017, ambient: .62, cloud: 0x31486a, cloudShade: 0x0d1830, night: 1, exposure: 1.18
  }
}
export const HOUR_ORDER = ['golden', 'night', 'morning']

const skyFragment = /* glsl */`
varying vec3 vDir;
uniform vec3 zenith,mid,low,sunDir,sunColor,cloudLight,cloudShade;
uniform float clock,night,storm;
${NOISE}
void main(){
  vec3 d=normalize(vDir);
  float h=max(d.y,0.);
  float glow=max(0.,dot(d,sunDir));
  vec3 c=mix(low,mid,smoothstep(0.,.17,h));
  c=mix(c,zenith,smoothstep(.06,.52,h));
  c+=sunColor*(.20*pow(glow,7.)+.42*pow(glow,64.))*(1.-.8*night)*(1.-storm);
  // Two decks of cloud on a flat ceiling, lit from the sun's side.
  if(d.y>.012){
    vec2 q=d.xz/(d.y+.09);
    vec2 w=q*1.15+vec2(clock*.006,clock*.0022);
    float body=fbm2(w+fbm2(w*.7)*.9);
    float edge=mix(.53,.28,storm);
    float dens=smoothstep(edge,edge+.30,body);
    float toSun=fbm2(w+normalize(sunDir.xz+1e-4)*.16+fbm2(w*.7)*.9);
    float lit=clamp(.5+(body-toSun)*3.2,0.,1.);
    vec3 cl=mix(cloudShade,cloudLight,lit)+sunColor*pow(glow,10.)*.5*(1.-night)*(1.-storm);
    float streak=smoothstep(.52,.86,fbm2(vec2(q.x*.55-clock*.004,q.y*2.3)))*.26;
    c=mix(c,cloudLight,streak*smoothstep(.06,.3,d.y)*(1.-night*.7));
    c=mix(c,cl,dens*smoothstep(.015,.17,d.y)*mix(.86,.98,storm));
  }
  if(night>.5){
    vec2 cell=vec2(atan(d.x,d.z)*150.,d.y*180.);vec2 id=floor(cell);
    float star=step(.988,hash2(id))*smoothstep(.34,.0,length(fract(cell)-.5));
    c+=star*vec3(.8,.9,1.)*(.5+.5*sin(clock*2.+hash2(id+3.)*40.))*smoothstep(.05,.4,d.y)*(1.-storm)*.9;
  }
  float disc=smoothstep(.99955,.99978,glow);
  c+=sunColor*disc*mix(9.,1.6,night)*(1.-storm);
  if(d.y<0.)c=mix(low,low*.55,smoothstep(0.,-.35,d.y));
  gl_FragColor=vec4(c,1.);
}`

export function makeView(canvas, settings) {
  const renderer = new T.WebGLRenderer({canvas, antialias: false, alpha: false, powerPreference: 'high-performance'})
  renderer.toneMapping = T.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.info.autoReset = false
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(62, 1, .1, 5200)
  const sun = new T.DirectionalLight(0xffffff, 4)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, {left: -88, right: 88, top: 88, bottom: -88, near: 1, far: 620})
  sun.shadow.bias = -.00025; sun.shadow.normalBias = .06
  const hemi = new T.HemisphereLight(0xffffff, 0x998877, .35)
  scene.add(sun, sun.target, hemi)

  const skyUniforms = {
    zenith: {value: C(0)}, mid: {value: C(0)}, low: {value: C(0)}, sunDir: light.uSunDir, sunColor: light.uSunTint,
    cloudLight: {value: C(0)}, cloudShade: {value: C(0)}, clock: light.uTime, night: light.uNight, storm: light.uWet
  }
  const skyMaterial = new T.ShaderMaterial({side: T.BackSide, depthWrite: false, depthTest: true, uniforms: skyUniforms,
    vertexShader: 'varying vec3 vDir;void main(){vDir=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
    fragmentShader: skyFragment})
  const sky = new T.Mesh(new T.SphereGeometry(100, 40, 24), skyMaterial)
  sky.frustumCulled = false; sky.renderOrder = -10
  scene.add(sky)
  const probeScene = new T.Scene(), probeSky = new T.Mesh(new T.SphereGeometry(100, 40, 24), skyMaterial)
  probeSky.frustumCulled = false; probeScene.add(probeSky)
  const pmrem = new T.PMREMGenerator(renderer)
  let environment = null

  // ------------------------------------------------- still map of the town
  const farCamera = new T.OrthographicCamera(-760, 760, 520, -520, 10, 2400)
  const farDepth = new T.MeshDepthMaterial()
  let farTarget = null, farDirty = true
  function drawFar(size) {
    if (!size) { light.uFarOn.value = 0; return }
    if (!farTarget || farTarget.width !== size) {
      farTarget?.dispose()
      farTarget = new T.WebGLRenderTarget(size, size, {depthTexture: new T.DepthTexture(size, size, T.UnsignedIntType), minFilter: T.NearestFilter, magFilter: T.NearestFilter})
      light.uFarMap.value = farTarget.depthTexture
    }
    farCamera.position.copy(light.uSunDir.value).multiplyScalar(1200).add(new V(0, 0, -40))
    farCamera.lookAt(0, 0, -40); farCamera.updateMatrixWorld(); farCamera.updateProjectionMatrix()
    farCamera.layers.set(1)
    const before = renderer.getRenderTarget(), skyWas = sky.visible
    sky.visible = false; scene.overrideMaterial = farDepth
    light.uFarOn.value = 0
    renderer.shadowMap.needsUpdate = false
    renderer.setRenderTarget(farTarget); renderer.clear(); renderer.render(scene, farCamera)
    renderer.setRenderTarget(before); scene.overrideMaterial = null; sky.visible = skyWas
    light.uFarMatrix.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1)
      .multiply(farCamera.projectionMatrix).multiply(farCamera.matrixWorldInverse)
    light.uFarOn.value = 1
  }

  // ----------------------------------------------------------------- post
  const main = new T.WebGLRenderTarget(4, 4, {type: T.HalfFloatType, samples: 4})
  main.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType)
  const chain = [0, 1, 2, 3].map(() => [0, 1].map(() => new T.WebGLRenderTarget(4, 4, {type: T.HalfFloatType, depthBuffer: false})))
  const flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), page = new T.Scene()
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)); quad.frustumCulled = false; page.add(quad)
  const cover = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}'
  const pass = (fragmentShader, uniforms) => new T.ShaderMaterial({vertexShader: cover, fragmentShader, uniforms, depthTest: false, depthWrite: false})
  const pick = pass(`varying vec2 v;uniform sampler2D src;uniform vec2 px;uniform float cut;
    void main(){vec3 c=vec3(0.);
      for(int i=0;i<4;i++){vec2 o=vec2(float(i%2)-.5,float(i/2)-.5)*2.;vec3 s=min(textureLod(src,v+o*px,0.).rgb,vec3(12.));
        float l=max(s.r,max(s.g,s.b));c+=s*(cut<0.?1.:smoothstep(cut,cut+1.4,l));}
      gl_FragColor=vec4(c*.25,1.);}`, {src: {value: null}, px: {value: new T.Vector2()}, cut: {value: 1}})
  const blur = pass(`varying vec2 v;uniform sampler2D src;uniform vec2 d;
    void main(){vec3 c=texture2D(src,v).rgb*.227;
      c+=(texture2D(src,v+d*1.385).rgb+texture2D(src,v-d*1.385).rgb)*.316;
      c+=(texture2D(src,v+d*3.231).rgb+texture2D(src,v-d*3.231).rgb)*.0703;
      gl_FragColor=vec4(c,1.);}`, {src: {value: null}, d: {value: new T.Vector2()}})
  const finish = pass(/* glsl */`varying vec2 v;
    uniform sampler2D src,depth,b0,b1,b2,b3;uniform vec2 px;uniform float exposure,bloom,occlude,rush,hurt,near,far,night,clock,storm;
    float z(vec2 p){float d=textureLod(depth,p,0.).r;return near*far/(far-d*(far-near));}
    // A filmic curve with a soft shoulder and slightly lifted, cooler toe.
    vec3 film(vec3 x){x=max(vec3(0.),x);return clamp((x*(2.43*x+.05))/(x*(2.36*x+.62)+.13),0.,1.);}
    void main(){
      vec2 q=v-.5;
      vec3 c;
      if(rush>.02){
        // Speed smears the frame outward and leaves the middle sharp.
        float k=rush*.052*smoothstep(.13,.62,length(q*vec2(1.,.8)));
        c=vec3(0.);float n=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
        for(int i=0;i<6;i++)c+=textureLod(src,v-q*k*(float(i)+n)/6.,0.).rgb;
        c/=6.;
      }else c=texture2D(src,v).rgb;
      if(occlude>.5){
        float d=z(v);
        if(d<220.){
          float r=clamp(.72/d,.0016,.05),range=.32+d*.045,o=0.,a=6.283*fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
          for(int i=0;i<8;i++){a+=2.4;
            vec2 s=vec2(cos(a)*px.x/px.y,sin(a))*r*(.18+.1*float(i));
            float p=z(v+s),n=z(v-s);
            // Only a pair of taps that both sit in front, and close, is a crease.
            // One near tap alone is just somebody else's silhouette.
            float hp=(d-p)/range,hn=(d-n)/range;
            float sum=clamp(hp,-1.,1.)+clamp(hn,-1.,1.);
            o+=smoothstep(.03,.5,sum)*(1.-smoothstep(.8,1.6,max(hp,hn)));}
          c*=1.-min(.5,o*.11)*(1.-smoothstep(90.,220.,d));
        }
      }
      vec3 g=texture2D(b0,v).rgb*.30+texture2D(b1,v).rgb*.27+texture2D(b2,v).rgb*.24+texture2D(b3,v).rgb*.22;
      c+=g*bloom*mix(.55,.95,night);
      c*=exposure*(1.-.30*dot(q,q)*1.6);
      c=film(c);
      float l=dot(c,vec3(.2126,.7152,.0722));
      // Teal in the shade, warm in the light. Held back in rain.
      c=mix(c,c*mix(vec3(.90,1.01,1.09),vec3(1.05,1.005,.955),smoothstep(.05,.62,l)),.85);
      c=mix(vec3(l),c,mix(1.13,.86,storm));
      c=mix(c,c*vec3(1.1,.55,.5)+vec3(.06,0.,0.),hurt*smoothstep(.2,.7,length(q)));
      c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
      c+=(fract(43758.5*sin(dot(gl_FragCoord.xy+clock,vec2(12.9898,78.233))))-.5)*.011;
      gl_FragColor=vec4(c,1.);
    }`, {src: {value: main.texture}, depth: {value: main.depthTexture}, px: {value: new T.Vector2()}, exposure: {value: 1}, bloom: {value: 1}, occlude: {value: 1},
    rush: {value: 0}, hurt: {value: 0}, near: {value: .1}, far: {value: 5200}, night: light.uNight, clock: light.uTime, storm: light.uWet,
    b0: {value: null}, b1: {value: null}, b2: {value: null}, b3: {value: null}})
  function draw(material, target) { quad.material = material; renderer.setRenderTarget(target); renderer.render(page, flat) }

  let ratio = 1, quality = {}, hour = 'golden', storm = 0, stormWant = 0, lastCentre = new V(1e6, 0, 0), lastShadow = -1, width = 0, height = 0, exposure = 1
  function resize() {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix()
    const touch = matchMedia('(pointer:coarse)').matches
    const cap = Math.sqrt((touch ? 1.7e6 : 6.4e6) / (innerWidth * innerHeight))
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2, cap) * ratio * (quality.resolution ?? 1))
    renderer.setSize(innerWidth, innerHeight, false)
  }
  function configure(q) {
    quality = q
    const near = [0, 1024, 2048, 3072][q.shadows]
    if (sun.shadow.mapSize.x !== near) {
      sun.shadow.map?.dispose(); sun.shadow.map = null
      sun.castShadow = near > 0; if (near) sun.shadow.mapSize.set(near, near)
    }
    if (main.samples !== q.aa) { main.dispose(); main.samples = q.aa }
    finish.uniforms.occlude.value = q.occlusion ? 1 : 0
    farDirty = true; lastCentre.set(1e6, 0, 0); ratio = 1
    resize()
  }
  function setHour(name) {
    hour = name; apply()
  }
  function apply() {
    const h = HOURS[hour], wet = storm
    light.uSunDir.value.set(...h.sun).normalize()
    light.uSunTint.value.set(h.sunColor)
    light.uNight.value = Math.max(h.night, wet * .45)
    sun.color.set(h.sunColor); sun.intensity = h.sunPower * (1 - .82 * wet)
    const grey = hour === 'night' ? C(0x1a2738) : C(0x74858f)
    const u = skyUniforms
    u.zenith.value.set(h.zenith).lerp(grey, wet * .8); u.mid.value.set(h.mid).lerp(grey, wet * .85); u.low.value.set(h.low).lerp(grey, wet * .7)
    u.cloudLight.value.set(h.cloud).lerp(C(0x8f9ca5), wet * (hour === 'night' ? .2 : .8)); u.cloudShade.value.set(h.cloudShade).lerp(C(0x3e4b57), wet * .8)
    light.uHaze.value.set(h.haze).lerp(grey, wet * .8); light.uHazeSun.value.set(h.hazeSun).lerp(grey, wet * .8)
    light.uHazeAmount.value = h.amount * (1 + 1.7 * wet)
    hemi.color.copy(u.mid.value).lerp(C(0xffffff), .3); hemi.groundColor.set(hour === 'night' ? 0x2a3a50 : 0xa98f78)
    hemi.intensity = h.ambient * .55
    exposure = h.exposure
    const next = pmrem.fromScene(probeScene, 0, .1, 1000)
    environment?.dispose(); environment = next
    scene.environment = next.texture; scene.environmentIntensity = h.ambient * 1.05
    farDirty = true; lastCentre.set(1e6, 0, 0)
  }
  function setStorm(v, now = false) { stormWant = v; if (now) { storm = v; light.uWet.value = v; apply() } }

  const centre = new V()
  let weatherStep = 0
  function render(time, focus, look = {}) {
    if (width !== canvas.width || height !== canvas.height) {
      width = canvas.width; height = canvas.height
      main.setSize(width, height)
      chain.forEach((pair, i) => { const k = 2 ** (i + 2); for (const t of pair) t.setSize(Math.max(2, width / k | 0), Math.max(2, height / k | 0)) })
    }
    light.uTime.value = time
    if (Math.abs(storm - stormWant) > .001) {
      storm = damp(storm, stormWant, 1.6, look.dt ?? .016); if (Math.abs(storm - stormWant) < .004) storm = stormWant
      light.uWet.value = storm
      if (++weatherStep % 14 === 0 || storm === stormWant) apply()
    }
    renderer.info.reset()
    if (farDirty) { farDirty = false; drawFar([0, 1536, 3072, 4096][quality.shadows ?? 2]) }
    // Snap the near map to whole texels or edges crawl as the player moves.
    if (sun.castShadow && (focus.distanceToSquared(lastCentre) > 9 || time - lastShadow > .05 || time < lastShadow)) {
      lastCentre.copy(focus); lastShadow = time
      const texel = 176 / sun.shadow.mapSize.x
      sun.target.position.set(0, 0, 0); sun.position.copy(light.uSunDir.value); sun.updateMatrixWorld(); sun.target.updateMatrixWorld()
      const m = sun.shadow.camera
      m.position.copy(sun.position); m.lookAt(sun.target.position); m.updateMatrixWorld()
      centre.copy(focus).applyMatrix4(m.matrixWorldInverse.copy(m.matrixWorld).invert())
      centre.x = Math.round(centre.x / texel) * texel; centre.y = Math.round(centre.y / texel) * texel
      centre.applyMatrix4(m.matrixWorld)
      sun.target.position.copy(centre); sun.position.copy(centre).addScaledVector(light.uSunDir.value, 330)
      light.uCentre.value.copy(focus)
      renderer.shadowMap.needsUpdate = true
    }
    renderer.setRenderTarget(main); renderer.render(scene, camera)
    const info = {calls: renderer.info.render.calls, triangles: renderer.info.render.triangles}
    if (quality.bloom) {
      let from = main.texture, w = width, h = height
      chain.forEach(([a, b], i) => {
        pick.uniforms.src.value = from; pick.uniforms.px.value.set(1 / w, 1 / h); pick.uniforms.cut.value = i ? -1 : lerp(1.05, .8, light.uNight.value)
        draw(pick, a)
        blur.uniforms.src.value = a.texture; blur.uniforms.d.value.set(1 / a.width, 0); draw(blur, b)
        blur.uniforms.src.value = b.texture; blur.uniforms.d.value.set(0, 1 / a.height); draw(blur, a)
        finish.uniforms['b' + i].value = a.texture; from = a.texture; w = a.width; h = a.height
      })
    }
    const u = finish.uniforms
    u.bloom.value = quality.bloom ? 1 : 0; u.px.value.set(1 / width, 1 / height)
    u.exposure.value = exposure; u.rush.value = quality.blur ? look.rush ?? 0 : 0; u.hurt.value = look.hurt ?? 0
    draw(finish, null)
    return info
  }
  // Builds every shader before the first frame. Where the driver can compile in
  // the background the page stays live; elsewhere it breathes between programs.
  async function prepare(progress) {
    const gl = renderer.getContext(), parallel = !!gl.getExtension('KHR_parallel_shader_compile'), rest = () => new Promise(r => setTimeout(r, 30))
    renderer.setRenderTarget(main); renderer.compile(scene, camera)
    for (const m of [pick, blur, finish]) { quad.material = m; renderer.setRenderTarget(m === finish ? null : chain[0][0]); renderer.compile(page, flat) }
    renderer.setRenderTarget(null)
    const all = [...renderer.info.programs], total = all.length
    if (parallel) for (;;) {
      if (gl.isContextLost()) throw Error('WebGL context lost')
      const ready = all.filter(p => p.isReady()).length; progress(ready / total)
      if (ready === total) break; await rest()
    }
    else for (let i = 0; i < total; i++) { gl.getProgramParameter(all[i].program, gl.LINK_STATUS); progress((i + 1) / total); await new Promise(r => setTimeout(r)) }
  }
  configure(settings)
  addEventListener('resize', resize)
  return {
    scene, camera, renderer, sun, render, prepare, configure, resize, setHour, setStorm, get hour() { return hour }, get storm() { return stormWant },
    refresh() { farDirty = true }, scale(s) { if (s !== ratio) { ratio = s; resize() } }
  }
}
