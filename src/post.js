import * as T from 'three'
import {surface, light, HAZE_ONLY} from './look.js'
import {ROUTES, layout, medal, HOOP, lanternSpots} from './routes.js'
import {damp, sat, TAU} from './util.js'

// Parcel post: a chain of rope hoops against the clock. The hoop you want is
// yellow, the one after it is white, and a column of light marks the last.
const V = T.Vector3
export const clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`

function hoopMesh() {
  const parts = [], ring = new T.TorusGeometry(HOOP, .2, 8, 72).toNonIndexed(), n = 26
  const pos = [...ring.attributes.position.array], nor = [...ring.attributes.normal.array], cloth = new Array(ring.attributes.position.count).fill(-1)
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, b = a + .19, m = (a + b) / 2, p = (t, r) => [Math.cos(t) * r, Math.sin(t) * r, 0]
    for (const v of [p(a, HOOP - .1), p(b, HOOP - .1), p(m, HOOP - 1.5)]) { pos.push(...v); nor.push(0, 0, 1); cloth.push(i % 4) }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('aCloth', new T.Float32BufferAttribute(cloth, 1))
  return g
}

export function makePost(ctx) {
  const {scene, fx, sound} = ctx, geometry = hoopMesh()
  const make = () => {
    const uniforms = {uGlow: {value: 1}, uHue: {value: new T.Color(1, .62, .05)}}
    const m = new T.Mesh(geometry, surface({side: T.DoubleSide, roughness: .7}, {name: 'hoop', uniforms, vertexHead: 'attribute float aCloth;varying float vCloth;uniform float uTime;', vertex: 'vCloth=aCloth;if(aCloth>-.5){float k=1.-length(position.xy)/' + HOOP.toFixed(1) + ';transformed.z+=sin(uTime*7.+position.x*2.+position.y)*k*2.2;}',
      head: 'varying float vCloth;uniform float uGlow;uniform vec3 uHue;', color: 'float k=floor(vCloth+.5);diffuseColor.rgb=k<0.?uHue:k<1.?vec3(.68,.02,.03):k<2.?vec3(1.,.57,.02):k<3.?vec3(.01,.07,.38):vec3(.9);', emissive: 'totalEmissiveRadiance+=diffuseColor.rgb*uGlow*mix(.85,1.3,uNight);'}))
    m.visible = false; m.castShadow = false; scene.add(m); return {mesh: m, uniforms}
  }
  const hoops = [make(), make()]
  const beam = new T.Mesh(new T.CylinderGeometry(1.5, 1.5, 420, 20, 1, true), new T.ShaderMaterial({transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: {...light, hue: {value: new T.Color(1, .7, .2)}}, vertexShader: 'varying vec3 vWorld;varying vec3 vN;varying float vY;void main(){vY=uv.y;vWorld=(modelMatrix*vec4(position,1.)).xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}',
    fragmentShader: `uniform vec3 hue;varying vec3 vWorld,vN;varying float vY;void main(){float f=abs(dot(normalize(cameraPosition-vWorld),vN));gl_FragColor=vec4(hue*pow(f,2.5)*.30*(1.-vY),1.);}`}))
  beam.visible = false; beam.frustumCulled = false; scene.add(beam)
  let run = null
  const side = new V(), last = new V()

  function start(id) {
    const route = ROUTES.find(r => r.id === id) || ROUTES[0], l = layout(route)
    run = {route, l, next: 0, time: 0, count: 3.2, beat: 4, splits: [], done: false, off: 0}
    ctx.place(l.from, route.yaw, true); last.copy(ctx.body.pos); aim(); return run
  }
  function aim() {
    for (const [i, h] of hoops.entries()) {
      const g = run && !run.done && run.l.hoops[run.next + i]; h.mesh.visible = !!g; if (!g) continue
      h.mesh.position.copy(g.at); h.mesh.lookAt(side.copy(g.at).add(g.dir)); const final = run.next + i === run.l.hoops.length - 1
      h.uniforms.uGlow.value = i ? .12 : .8; h.uniforms.uHue.value.set(i ? 0xf4ecda : final ? 0xff3b30 : 0xffb81c); h.mesh.scale.setScalar(i ? .82 : 1)
    }
    const g = run && !run.done && run.l.hoops[run.next]; beam.visible = !!g; if (g) beam.position.copy(g.at).setY(g.at.y + 214)
  }
  function stop() { run = null; aim() }
  // Which side of the hoop's plane are we on, and did we cross inside it?
  function step(dt, body) {
    if (!run || run.done) return
    if (run.count > 0) {
      run.count -= dt; const b = Math.ceil(run.count); if (b < run.beat) { run.beat = b; sound.play.count(b <= 0); ctx.flash(b > 0 ? String(b) : 'Cast off') }
      if (run.count > 0) { body.pos.copy(run.l.from); body.vel.set(0, 0, 0); return }
      const y = run.route.yaw; body.vel.set(-Math.sin(y) * 15, 7, -Math.cos(y) * 15)
    }
    run.time += dt
    const g = run.l.hoops[run.next], a = side.copy(last).setY(last.y + 1.1).sub(g.at), da = a.dot(g.dir), ax = a.clone()
    const b = side.copy(body.pos).setY(body.pos.y + 1.1).sub(g.at), db = b.dot(g.dir), near = b.lengthSq()
    let hit = false
    if (da < 0 && db >= 0) { const t = da / (da - db); hit = ax.lerp(b, t).length() < HOOP + 1.6 }
    if (!hit && near < 9) hit = true
    last.copy(body.pos)
    if (hit) {
      run.splits.push(run.time); run.next++; ctx.score('gate'); sound.play.gate(run.next)
      fx.pennants(g.at, body.vel, 26, 14); fx.ring(g.at, g.dir, HOOP * 1.7, .6, [1, .75, .2], .9)
      if (run.next >= run.l.hoops.length) finish()
      aim()
    }
  }
  function finish() {
    run.done = true
    const m = medal(run.l, run.time), best = ctx.save.data.posts[run.route.id], better = !best || run.time < best.time
    if (better) ctx.save.data.posts[run.route.id] = {time: run.time, medal: Math.max(m, best?.medal || 0)}
    else if (m > best.medal) best.medal = m
    ctx.save.write(); sound.play.medal(m > 0)
    ctx.finishPost({route: run.route, time: run.time, medal: m, best: better ? run.time : best.time, record: better, layout: run.l})
  }
  return {
    start, stop, step, get run() { return run }, routes: ROUTES,
    animate(time) { for (const h of hoops) if (h.mesh.visible) { h.mesh.rotateZ(.0035); if (h === hoops[0]) h.uniforms.uGlow.value = .7 + .25 * Math.sin(time * 5) } },
    get goal() { return run && !run.done ? run.l.hoops[run.next].at : null }
  }
}

export function makeLanterns(ctx, plan) {
  const {scene, fx, sound} = ctx, spots = lanternSpots(plan), found = new Set(ctx.save.data.lanterns)
  const paper = new T.LatheGeometry([[.0, -.42], [.17, -.42], [.34, -.28], [.40, 0], [.34, .28], [.17, .42], [0, .42]].map(p => new T.Vector2(...p)), 16)
  const mesh = new T.InstancedMesh(paper, surface({color: 0xffb648, roughness: .9}, {name: 'lantern', vertexHead: 'varying float vL;', vertex: 'vL=position.y;', head: 'varying float vL;', color: 'float rib=smoothstep(.3,.5,abs(fract(vL*9.)-.5));diffuseColor.rgb*=1.-.35*rib;', emissive: 'totalEmissiveRadiance+=vec3(1.,.50,.13)*(1.9-.9*rib)*mix(1.,1.7,uNight);'}), spots.length)
  const halo = new T.InstancedMesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: light, vertexShader: 'varying vec2 vQ;void main(){vQ=position.xy*2.;vec4 c=viewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);float s=length(instanceMatrix[0].xyz);float far=-c.z;c.xy+=position.xy*s*(3.2+far*.022);gl_Position=projectionMatrix*c;}', fragmentShader: 'varying vec2 vQ;uniform float uNight;void main(){float r=length(vQ);float a=pow(max(0.,1.-r),2.4);gl_FragColor=vec4(vec3(1.,.52,.16)*a*mix(.55,1.,uNight),1.);}'}), spots.length)
  mesh.frustumCulled = halo.frustumCulled = false; scene.add(mesh, halo)
  const m = new T.Matrix4(), p = new V()
  return {
    spots, found, get left() { return spots.length - found.size },
    update(time, body, active) {
      spots.forEach((s, i) => {
        const on = !found.has(i); m.makeRotationY(time * .5 + i); m.scale(p.setScalar(on ? 1.5 : 0)); m.setPosition(s.x, s.y + 1.45 + Math.sin(time * 1.6 + i) * .13, s.z); mesh.setMatrixAt(i, m); halo.setMatrixAt(i, m)
        if (on && active && Math.hypot(body.pos.x - s.x, body.pos.y + .2 - s.y, body.pos.z - s.z) < 3.1) {
          found.add(i); ctx.save.data.lanterns = [...found]; ctx.save.write(); ctx.score('lantern'); sound.play.lantern(); fx.pennants(p.set(s.x, s.y + 1.5, s.z), body.vel, 34, 12); fx.ring(p, new V(0, 1, 0), 7, .9, [1, .6, .2]); ctx.toast(`Lantern ${found.size} of ${spots.length}`, 'I')
        }
      })
      mesh.instanceMatrix.needsUpdate = halo.instanceMatrix.needsUpdate = true
    },
    near(pos, reach) { return spots.map((s, i) => ({s, i, d: s.distanceTo(pos)})).filter(x => !found.has(x.i) && x.d < reach).sort((a, b) => a.d - b.d) }
  }
}
