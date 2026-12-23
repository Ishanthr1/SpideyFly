import * as T from 'three'
import {light, HAZE_ONLY, surface} from './look.js'
import {sat} from './util.js'

// Every line on screen: the one Tern hangs from, the ones just let go, and the
// short pairs used by zips and pulls. All of them share a single strip buffer.
const V = T.Vector3
const COUNT = 8, SEGMENTS = 44, ROW = (SEGMENTS + 1) * 2

export function makeLines(scene) {
  const g = new T.BufferGeometry(), index = []
  const at = new Float32Array(COUNT * ROW * 3), next = new Float32Array(COUNT * ROW * 3), info = new Float32Array(COUNT * ROW * 4)
  for (let k = 0; k < COUNT; k++) for (let i = 0; i < SEGMENTS; i++) { const a = k * ROW + i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  const aAt = new T.BufferAttribute(at, 3).setUsage(T.DynamicDrawUsage), aNext = new T.BufferAttribute(next, 3).setUsage(T.DynamicDrawUsage), aInfo = new T.BufferAttribute(info, 4).setUsage(T.DynamicDrawUsage)
  g.setAttribute('position', aAt); g.setAttribute('aNext', aNext); g.setAttribute('aInfo', aInfo); g.setIndex(index)
  const tint = {value: new T.Color(0xff5a3c)}
  const material = new T.ShaderMaterial({
    side: T.DoubleSide, transparent: true, uniforms: {...light, tint, pixel: {value: .001}},
    // Never thinner than about a pixel and a half, so it holds up at range.
    vertexShader: `attribute vec3 aNext;attribute vec4 aInfo;uniform float pixel;varying vec3 vWorld;varying vec4 vInfo;varying vec3 vSide;
      void main(){vec3 d=normalize(aNext-position+1e-6),eye=cameraPosition-position;float far=length(eye);vec3 s=normalize(cross(d,eye));
        float w=max(.021,far*pixel);vInfo=aInfo;vInfo.w*=clamp(.021/w*2.2,.5,1.);vWorld=position+s*w*aInfo.y;vSide=s;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`,
    fragmentShader: `${HAZE_ONLY}
      varying vec4 vInfo;varying vec3 vSide;uniform vec3 tint;
      void main(){if(vInfo.w<.01)discard;
        // Three-strand cord: the lay runs diagonally across the strip.
        float y=vInfo.y,lay=vInfo.x*9.+y*.45;float px=fwidth(lay);
        float strand=fract(lay);float groove=mix(smoothstep(0.,.18,strand)*smoothstep(1.,.82,strand),.8,smoothstep(.2,.7,px));
        vec3 c=mix(tint,vec3(.92,.88,.78),step(.66,fract(lay/3.))*(1.-smoothstep(.3,1.,px)));
        float round_=sqrt(max(0.,1.-y*y));
        vec3 n=normalize(vSide*y+normalize(cameraPosition-vWorld)*round_);
        float sunny=max(0.,dot(n,uSunDir))*farShade(vWorld)*(1.-.8*uWet);
        vec3 lit=c*(uHaze*.75+uSunTint*mix(1.25,.35,uNight)*sunny+.10)*(.55+.45*groove)*(.6+.4*round_);
        lit+=tint*(.10+.55*uNight)*.45;
        gl_FragColor=vec4(haze(lit,vWorld),vInfo.w);}`
  })
  const mesh = new T.Mesh(g, material); mesh.frustumCulled = false; mesh.renderOrder = 4; scene.add(mesh)

  // The cleat that bites into whatever the line lands on.
  const claw = new T.BufferGeometry(); {
    const p = [], ring = (r, y) => [0, 1, 2, 3, 4, 5].map(i => [Math.cos(i * Math.PI / 3) * r, y, Math.sin(i * Math.PI / 3) * r])
    const lathe = (list, m) => { for (let j = 0; j + 1 < list.length; j++) { const a = ring(...list[j]), b = ring(...list[j + 1]); for (let i = 0; i < 6; i++) { const k = (i + 1) % 6; for (const v of [a[i], b[i], a[k], a[k], b[i], b[k]]) p.push(...new V(...v).applyMatrix4(m).toArray()) } } }
    lathe([[.0, -.02], [.045, 0], [.045, .13], [.02, .2], [0, .2]], new T.Matrix4())
    for (let i = 0; i < 3; i++) lathe([[0, 0], [.022, .02], [.012, .2], [0, .24]], new T.Matrix4().makeRotationY(i * 2.094).multiply(new T.Matrix4().makeRotationZ(1.95)).setPosition(0, .03, 0))
    claw.setAttribute('position', new T.Float32BufferAttribute(p, 3)); claw.computeVertexNormals()
  }
  const claws = new T.InstancedMesh(claw, surface({color: 0xd9a441, metalness: .9, roughness: .34}, {name: 'claw'}), COUNT)
  claws.frustumCulled = false; claws.castShadow = true; scene.add(claws)

  const slots = Array.from({length: COUNT}, () => ({on: false, held: false, hand: 1, points: [], shot: 0, age: 0, free: 0, wave: 0, sag: 0, last: 1, alpha: 1, foot: new V(), fall: new V(), direct: null}))
  let turn = 0
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new V(), d = new V(), s1 = new V(), s2 = new V(), prev = new V(), UP = new V(0, 1, 0), one = new V(1, 1, 1), zero = new V()
  function open(hand) {
    let k = slots.find(s => !s.on) || slots[turn = (turn + 1) % COUNT]
    k.on = true; k.held = true; k.hand = hand; k.age = 0; k.free = 0; k.wave = 1; k.sag = 0; k.alpha = 1; k.direct = null; k.points = []; k.last = 9; k.shot = 0
    return k
  }

  // Line physics lives in body.js. This only decides what the cord looks like.
  function update(dt, time, hero, camera, held) {
    material.uniforms.pixel.value = .0011 * Math.tan(camera.fov * Math.PI / 360) * (1080 / innerHeight) * 1.7
    let any = false
    for (let k = 0; k < COUNT; k++) {
      const s = slots[k]
      if (!s.on) { info.fill(0, k * ROW * 4, (k + 1) * ROW * 4); m.compose(zero, q.identity(), zero); claws.setMatrixAt(k, m); continue }
      any = true; s.age += dt
      if (s.held && s === current && held) { s.points.length = 0; s.points.push(held.anchor); for (let i = held.bends.length - 1; i >= 0; i--) s.points.push(held.bends[i]); s.sag = held.taut ? Math.max(0, s.sag - dt * 5) : .5; s.wave = Math.max(held.load * .4, s.wave * Math.exp(-dt * 5)) }
      if (s.held) hero.muzzle(s.hand, s.foot)
      else {
        s.free += dt; s.fall.y -= 20 * dt; s.foot.addScaledVector(s.fall, dt)
        // Winds back toward its anchor and is gone in under a second.
        s.foot.lerp(s.points[0], 1 - Math.exp(-dt * 5.5)); s.wave = Math.min(1.6, s.wave + dt * 5); s.sag = Math.min(1.2, s.sag + dt * 4)
        s.alpha = sat(1 - (s.free - .35) / .35); if (s.alpha <= 0) { s.on = false }
      }
      if (s.held && s.last < 5 && s.age > s.last) loose(s)
      s.shot = Math.min(1, s.age / .10)
      // Points: hand, first anchor, then older bends.
      const chain = [s.foot, ...s.points]
      let total = 0; const len = []
      for (let i = 1; i < chain.length; i++) { const l = chain[i].distanceTo(chain[i - 1]); len.push(l); total += l }
      const reach = total * s.shot
      let run = 0, seg = 0
      for (let i = 0; i <= SEGMENTS; i++) {
        const t = Math.pow(i / SEGMENTS, 1.25), want = t * reach
        while (seg < len.length - 1 && want > run + len[seg]) { run += len[seg]; seg++ }
        const f = len[seg] ? (want - run) / len[seg] : 0
        p.copy(chain[seg]).lerp(chain[seg + 1], Math.min(1, f))
        if (seg === 0) {
          d.subVectors(chain[1], chain[0]).normalize(); s1.crossVectors(d, UP).normalize(); s2.crossVectors(s1, d)
          const span = Math.min(1, f) * Math.PI, env = Math.sin(span), l = len[0]
          const amp = s.wave * Math.min(.9, l * .022) * (s.shot < 1 ? 1.6 : 1), ph = want * 1.15 - time * 38
          p.addScaledVector(s1, Math.sin(ph) * amp * env * .55).addScaledVector(s2, Math.cos(ph * .83) * amp * env * .45)
          p.y -= s.sag * l * .05 * env
        }
        const j = (k * ROW + i * 2)
        for (const side of [0, 1]) { at[(j + side) * 3] = p.x; at[(j + side) * 3 + 1] = p.y; at[(j + side) * 3 + 2] = p.z; info[(j + side) * 4] = want; info[(j + side) * 4 + 1] = side * 2 - 1; info[(j + side) * 4 + 2] = t; info[(j + side) * 4 + 3] = s.alpha }
        if (i) for (const side of [-2, -1]) { next[(j + side) * 3] = p.x; next[(j + side) * 3 + 1] = p.y; next[(j + side) * 3 + 2] = p.z }
        if (i === SEGMENTS) for (const side of [0, 1]) { next[(j + side) * 3] = p.x * 2 - prev.x; next[(j + side) * 3 + 1] = p.y * 2 - prev.y; next[(j + side) * 3 + 2] = p.z * 2 - prev.z }
        prev.copy(p)
      }
      d.subVectors(chain.at(-2), chain.at(-1)).normalize().negate(); q.setFromUnitVectors(UP, d)
      m.compose(p, q, one.setScalar(s.alpha * (s.shot > .2 ? 1 : 0))); claws.setMatrixAt(k, m); one.set(1, 1, 1)
    }
    aAt.needsUpdate = aNext.needsUpdate = aInfo.needsUpdate = claws.instanceMatrix.needsUpdate = true
    mesh.visible = claws.visible = any
  }
  let current = null
  function loose(s) { s.held = false; s.free = 0; s.fall.set(0, -2, 0); if (s === current) current = null }
  return {
    update, tint: tint.value,
    hold(hand) { if (current) loose(current); current = open(hand) },
    release(velocity) { if (current) { const s = current; loose(s); if (velocity) s.fall.copy(velocity).multiplyScalar(.25) } },
    // A short-lived line: zips, pulls, hooks.
    shoot(hand, point, seconds) { const s = open(hand); s.points = [point.clone()]; s.last = seconds; return s },
    clear() { for (const s of slots) s.on = false; current = null }
  }
}
