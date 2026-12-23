import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {surface, light, NOISE} from './look.js'
import {facadeMaterial, facadeMesh} from './facade.js'
import {TILE, CANAL, SHORE, WATER, LAND, X0, PITCH, BLOCK} from './plan.js'
import {rng, TAU} from './util.js'

const V = T.Vector3, UP = new V(0, 1, 0)
const SECTOR = 170
const sectorOf = p => Math.floor(p.x / SECTOR) + ',' + Math.floor(p.z / SECTOR)
function sectors(list) {
  const out = new Map()
  for (const p of list) { const k = sectorOf(p); if (!out.has(k)) out.set(k, []); out.get(k).push(p) }
  return [...out.values()]
}
function paint(g, color, shade) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3), c = new T.Color(color)
  for (let i = 0; i < n; i++) { const k = shade ? shade(g, i) : 1; a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k }
  g.setAttribute('color', new T.BufferAttribute(a, 3)); return g
}
const plain = g => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g }

export function buildTown(scene, plan) {
  const root = new T.Group(); root.name = 'Merrow'; scene.add(root)
  const random = rng(77), near = []
  const still = (mesh, cast = true) => { mesh.castShadow = cast; mesh.receiveShadow = true; mesh.layers.enable(1); mesh.matrixAutoUpdate = false; root.add(mesh); return mesh }

  // --------------------------------------------------------------- facades
  const cube = new T.BoxGeometry(1, 1, 1), wall = facadeMaterial()
  for (const group of sectors(plan.parts)) still(facadeMesh(wall, group, cube)).name = 'Facades'

  // ----------------------------------------------------------- plain boxes
  const block = surface({}, {name: 'block', vertexHead: 'varying vec3 vObj;varying vec3 vNrm;', vertex: 'vObj=position;vNrm=normal;',
    head: 'varying vec3 vObj;varying vec3 vNrm;',
    color: `diffuseColor.rgb*=.86+.24*fbm2(vWorld.xz*.55+vWorld.y*.8);
      vec3 e=.5-abs(vObj);diffuseColor.rgb*=1.;`,
    rough: 'roughnessFactor=mix(.74,.36,uWet);'})
  const crate = surface({}, {name: 'crate', vertexHead: 'varying vec3 vNrm;', vertex: 'vNrm=normal;', head: 'varying vec3 vNrm;',
    color: `float k=abs(vNrm.x)>.5?vWorld.z:vWorld.x;float w=fwidth(k);
      float rib=abs(vNrm.y)>.5?1.:mix(.80+.26*smoothstep(.25,.75,abs(fract(k/.42)-.5)*2.),.94,smoothstep(.1,.4,w));
      diffuseColor.rgb*=rib*(.84+.26*fbm2(vWorld.xy*.6+vWorld.z));`, rough: 'roughnessFactor=.58;'})
  const boxes = (list, material, cast = true) => {
    const mesh = new T.InstancedMesh(cube, material, list.length), m = new T.Matrix4(), c = new T.Color()
    list.forEach((b, i) => { m.makeScale(b.w, b.h, b.d).setPosition(b.x, b.y, b.z); mesh.setMatrixAt(i, m); mesh.setColorAt(i, c.set(b.color)) })
    return still(mesh, cast)
  }
  const shown = plan.boxes.filter(b => !b.hidden)
  for (const g of sectors(shown.filter(b => b.layer !== 'near' && !b.container))) boxes(g, block).name = 'Boxes'
  for (const g of sectors(shown.filter(b => b.container))) boxes(g, crate).name = 'Containers'
  for (const g of sectors(shown.filter(b => b.layer === 'near'))) near.push(boxes(g, block))

  // ----------------------------------------------- cylinders, roofs, tanks
  const turned = surface({vertexColors: true}, {name: 'turned', color: 'diffuseColor.rgb*=.88+.2*fbm2(vWorld.xz*.8+vWorld.y*.6);', rough: 'roughnessFactor=mix(.62,.34,uWet);'})
  {
    const list = []
    for (const c of plan.cylinders) {
      if (c.glow) continue
      const add = (y, h, r0, r1, color) => { const g = plain(new T.CylinderGeometry(r1, r0, h, c.r > 3 ? 40 : 14)); g.translate(c.x, y, c.z); list.push(paint(g, color)) }
      if (c.band) {
        const bands = 7
        for (let i = 0; i < bands; i++) {
          const a = i / bands, b = (i + 1) / bands
          add(c.y - c.h / 2 + c.h * (a + b) / 2, c.h / bands, c.r + (c.top - c.r) * a, c.r + (c.top - c.r) * b, i % 2 ? c.band : c.color)
        }
      } else add(c.y, c.h, c.r, c.top, c.color)
    }
    for (const p of plan.prisms) {
      const w = p.w / 2, d = p.d / 2, h = p.h, a = p.alongX
        ? [[-w, 0, d, w, 0, d, w, h, 0, -w, h, 0], [w, 0, -d, -w, 0, -d, -w, h, 0, w, h, 0], [w, 0, d, w, 0, -d, w, h, 0], [-w, 0, -d, -w, 0, d, -w, h, 0]]
        : [[w, 0, d, w, 0, -d, 0, h, -d, 0, h, d], [-w, 0, -d, -w, 0, d, 0, h, d, 0, h, -d], [-w, 0, d, w, 0, d, 0, h, d], [w, 0, -d, -w, 0, -d, 0, h, -d]]
      const pos = []
      for (const f of a) { const at = i => f.slice(i * 3, i * 3 + 3); pos.push(...at(0), ...at(1), ...at(2)); if (f.length === 12) pos.push(...at(0), ...at(2), ...at(3)) }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals()
      g.translate(p.x, p.y, p.z); list.push(paint(g, p.color))
    }
    still(new T.Mesh(mergeGeometries(list), turned)).name = 'Turned'
    const lampGlass = new T.Mesh(new T.CylinderGeometry(2.9, 2.9, 6, 24), new T.MeshBasicMaterial({color: new T.Color(3.2, 2.1, .9)}))
    const l = plan.cylinders.find(c => c.glow); lampGlass.position.set(l.x, l.y, l.z); root.add(lampGlass)
  }
  {
    // Rooftop tanks: staves, hoops, a conical lid and four legs.
    const g = []
    const body = plain(new T.CylinderGeometry(1, 1, 1, 18)); body.translate(0, .5, 0); g.push(paint(body, 0xffffff, (geo, i) => .86 + .14 * Math.sin(Math.atan2(geo.attributes.position.getX(i), geo.attributes.position.getZ(i)) * 9)))
    const lid = plain(new T.ConeGeometry(1.1, .34, 18)); lid.translate(0, 1.17, 0); g.push(paint(lid, 0x55606a))
    for (const y of [.14, .5, .86]) { const h = plain(new T.CylinderGeometry(1.025, 1.025, .035, 18, 1, true)); h.translate(0, y, 0); g.push(paint(h, 0x3a434c)) }
    const tank = mergeGeometries(g), legs = []
    for (const a of [.785, 2.356, 3.927, 5.498]) { const l = plain(new T.BoxGeometry(.12, 1, .12)); l.translate(Math.cos(a) * .72, .5, Math.sin(a) * .72); legs.push(paint(l, 0x46515b)) }
    const base = mergeGeometries(legs)
    for (const group of sectors(plan.tanks)) {
      const a = new T.InstancedMesh(tank, turned, group.length), b = new T.InstancedMesh(base, turned, group.length), m = new T.Matrix4(), c = new T.Color()
      group.forEach((t, i) => {
        a.setMatrixAt(i, m.makeScale(t.r, t.h, t.r).setPosition(t.x, t.y + 2.4, t.z)); a.setColorAt(i, c.set(t.color))
        b.setMatrixAt(i, m.makeScale(t.r, 2.4, t.r).setPosition(t.x, t.y, t.z)); b.setColorAt(i, c.set(0xffffff))
      })
      still(a); still(b)
    }
  }

  // ------------------------------------------------ awnings, signs, lamps
  {
    const g = new T.BufferGeometry()
    // A slope with a scalloped drop. x: along, y: 0 wall .. 1 hem.
    const p = [], n = 24
    for (let i = 0; i < n; i++) {
      const a = i / n - .5, b = (i + 1) / n - .5
      p.push(a, .62, -.8, a, 0, .8, b, 0, .8, a, .62, -.8, b, 0, .8, b, .62, -.8)
      const m = (a + b) / 2
      p.push(a, 0, .8, m, -.2, .8, b, 0, .8)
    }
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.computeVertexNormals()
    const cloth = surface({side: T.DoubleSide}, {name: 'awning', vertexHead: 'varying float vX;', vertex: 'vX=position.x*instanceMatrix[0].x+position.x*instanceMatrix[0].z;vX=position.x*length(instanceMatrix[0].xyz);',
      head: 'varying float vX;', color: 'float s=step(.5,fract(vX/1.1));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.93,.89,.80),s);', lit: 'totalEmissiveRadiance+=diffuseColor.rgb*uSunTint*.10*(1.-uNight);'})
    for (const group of sectors(plan.awnings)) {
      const mesh = new T.InstancedMesh(g, cloth, group.length), m = new T.Matrix4(), q = new T.Quaternion(), c = new T.Color()
      group.forEach((a, i) => { mesh.setMatrixAt(i, m.compose(new V(a.x, a.y, a.z), q.setFromAxisAngle(UP, a.yaw), new V(a.len, 1, 1))); mesh.setColorAt(i, c.set(a.color)) })
      near.push(still(mesh))
    }
  }
  {
    // Blade signs carry signal-flag shapes instead of words.
    const sign = surface({}, {name: 'sign', vertexHead: 'varying vec3 vObj;varying vec3 vNrm;attribute float iSeed;flat varying float vS;', vertex: 'vObj=position;vNrm=normal;vS=iSeed;',
      head: 'varying vec3 vObj;varying vec3 vNrm;flat varying float vS;float gGlow;',
      color: `gGlow=0.;if(abs(vNrm.x)<.5||true){vec2 q=vec2(vObj.z,vObj.y*4.);vec2 i=floor(q+vec2(.5,0.)),f=fract(q+vec2(.5,0.))-.5;float k=floor(hash2(i+vS*40.)*5.);
        float s=k<1.?step(length(f),.3):k<2.?step(abs(f.x)+abs(f.y),.36):k<3.?step(f.x,0.)*step(max(abs(f.x),abs(f.y)),.36):k<4.?step(max(abs(f.x),abs(f.y)),.36)*step(.16,max(abs(f.x),abs(f.y))):step(max(abs(f.x),abs(f.y)),.36)*step(f.y,f.x);
        if(abs(vNrm.x)>.5){diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.96,.93,.84),s);gGlow=.25+.75*s;}}`,
      emissive: 'totalEmissiveRadiance+=diffuseColor.rgb*gGlow*uNight*2.1;'})
    const list = plan.signs, g = new T.InstancedBufferGeometry(); g.index = cube.index
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, cube.attributes[k])
    g.setAttribute('iSeed', new T.InstancedBufferAttribute(Float32Array.from(list, s => s.seed), 1))
    const mesh = new T.InstancedMesh(g, sign, list.length), m = new T.Matrix4(), c = new T.Color()
    list.forEach((s, i) => { mesh.setMatrixAt(i, m.makeScale(.3, s.h, 1.5).setPosition(s.x, s.y, s.z)); mesh.setColorAt(i, c.set(s.color)) })
    still(mesh)
  }
  {
    const g = [], post = plain(new T.CylinderGeometry(.06, .11, 6, 8)); post.translate(0, 3, 0); g.push(paint(post, 0x24504f))
    const foot = plain(new T.CylinderGeometry(.2, .26, .5, 8)); foot.translate(0, .25, 0); g.push(paint(foot, 0x24504f))
    const arm = plain(new T.BoxGeometry(.07, .07, 1.5)); arm.translate(0, 5.95, -.6); g.push(paint(arm, 0x24504f))
    const cap = plain(new T.ConeGeometry(.42, .26, 12)); cap.translate(0, 5.8, -1.25); g.push(paint(cap, 0xe2664f))
    const lamp = mergeGeometries(g), globe = new T.SphereGeometry(.2, 12, 8); globe.translate(0, 5.6, -1.25)
    const bulb = new T.ShaderMaterial({uniforms: {uNight: light.uNight}, vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
      fragmentShader: 'uniform float uNight;void main(){gl_FragColor=vec4(mix(vec3(.9,.86,.75),vec3(5.,3.2,1.4),smoothstep(.1,.6,uNight)),1.);}'})
    for (const group of sectors(plan.lamps)) {
      const a = new T.InstancedMesh(lamp, turned, group.length), b = new T.InstancedMesh(globe, bulb, group.length), m = new T.Matrix4()
      group.forEach((l, i) => { m.makeRotationY(l.yaw).setPosition(l.x, 0, l.z); a.setMatrixAt(i, m); b.setMatrixAt(i, m) })
      still(a); b.matrixAutoUpdate = false; root.add(b)
    }
    // Pools of light on the pavement at night, one draw for the whole town.
    const pool = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.ShaderMaterial({transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: {uNight: light.uNight, uWet: light.uWet},
      vertexShader: 'varying vec2 v;void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec2 v;uniform float uNight,uWet;void main(){float d=length(v)*2.;float a=pow(max(0.,1.-d),2.2);gl_FragColor=vec4(vec3(1.,.62,.28)*a*(.62+.4*uWet)*smoothstep(.15,.8,uNight),1.);}'}), plan.lamps.length)
    const m = new T.Matrix4()
    plan.lamps.forEach((l, i) => pool.setMatrixAt(i, m.makeScale(13, 1, 13).setPosition(l.x - Math.sin(l.yaw) * 1.25, .05, l.z - Math.cos(l.yaw) * 1.25)))
    pool.frustumCulled = false; pool.renderOrder = 1; root.add(pool)
  }

  // --------------------------------------------------- cables and bunting
  {
    const rod = new T.CylinderGeometry(1, 1, 1, 6, 1, true), list = [], flags = []
    const strand = (a, b, r, color) => list.push({a, b, r, color})
    const hang = (a, b, sag, r, color, bunting) => {
      const n = sag ? 14 : 1, at = t => new V().lerpVectors(a, b, t).addScaledVector(UP, -4 * sag * t * (1 - t))
      for (let i = 0; i < n; i++) strand(at(i / n), at((i + 1) / n), r, color)
      if (bunting) {
        const count = Math.floor(a.distanceTo(b) / 1.15)
        for (let i = 1; i < count; i++) flags.push({p: at(i / count), yaw: Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2, seed: random(), kind: Math.floor(random() * 6)})
      }
    }
    for (const c of plan.cables) hang(new V(...c.a), new V(...c.b), c.sag, c.r, c.color, c.flags)
    for (const b of plan.bunting) hang(new V(...b.a), new V(...b.b), b.sag, .025, TILE.ink, true)
    const t = plan.tram
    for (let i = 0; i < t.length; i++) for (const s of [-1, 1]) {
      const a = t[i], b = t[(i + 1) % t.length], dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz)
      hang(new V(a[0] - dz / l * 3.2 * s, a[1] + 1, a[2] + dx / l * 3.2 * s), new V(b[0] - dz / l * 3.2 * s, b[1] + 1, b[2] + dx / l * 3.2 * s), 2.2, .06, TILE.ink)
    }
    const mesh = new T.InstancedMesh(rod, block, list.length), m = new T.Matrix4(), q = new T.Quaternion(), d = new V(), c = new T.Color()
    list.forEach((s, i) => {
      d.subVectors(s.b, s.a); const len = d.length()
      mesh.setMatrixAt(i, m.compose(new V().addVectors(s.a, s.b).multiplyScalar(.5), q.setFromUnitVectors(UP, d.normalize()), new V(s.r, len, s.r))); mesh.setColorAt(i, c.set(s.color))
    })
    still(mesh); mesh.frustumCulled = false
    const flagGeo = new T.PlaneGeometry(.78, .72, 5, 1).translate(0, -.4, 0)
    const g = new T.InstancedBufferGeometry(); g.index = flagGeo.index
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, flagGeo.attributes[k])
    g.setAttribute('iKind', new T.InstancedBufferAttribute(Float32Array.from(flags.flatMap(f => [f.kind, f.seed])), 2))
    const cloth = surface({side: T.DoubleSide}, {name: 'bunting', vertexHead: 'attribute vec2 iKind;varying vec2 vUv2;flat varying vec2 vKind;uniform float uTime;',
      vertex: 'vUv2=uv;vKind=iKind;float drop=1.-uv.y;transformed.z+=sin(uTime*3.1+iKind.y*40.+position.x*5.)*.16*drop;transformed.y+=.05*drop*sin(uTime*2.3+iKind.y*20.);',
      head: 'varying vec2 vUv2;flat varying vec2 vKind;', color: `vec2 q=vUv2;float k=floor(vKind.x+.5);vec3 R=vec3(.78,.07,.06),Y=vec3(.98,.62,.05),B=vec3(.03,.13,.42),W=vec3(.93,.91,.85);
        diffuseColor.rgb=k<1.?(q.x<.5?W:R):k<2.?((q.x<.5)==(q.y<.5)?Y:vec3(.03)):k<3.?(abs(q.x-.5)<.13||abs(q.y-.5)<.13?Y:R):k<4.?(abs(q.y-.5)<.2?B:Y):k<5.?(q.x+q.y<1.?R:Y):(length(q-.5)<.24?B:W);`,
      lit: 'totalEmissiveRadiance+=diffuseColor.rgb*uSunTint*.12*(1.-uNight*.8);'})
    const bm = new T.InstancedMesh(g, cloth, flags.length)
    flags.forEach((f, i) => bm.setMatrixAt(i, m.makeRotationY(f.yaw).setPosition(f.p)))
    bm.castShadow = true; bm.frustumCulled = false; root.add(bm)
    // Furled sails on the Perpetua's yards.
    const sail = new T.CylinderGeometry(.55, .55, 1, 10).rotateX(Math.PI / 2)
    const sm = new T.InstancedMesh(sail, surface({color: 0xf4ead6}, {name: 'sail', color: 'diffuseColor.rgb*=.8+.2*smoothstep(-.4,.6,sin(vWorld.z*4.));'}), plan.sails.length)
    plan.sails.forEach((s, i) => sm.setMatrixAt(i, m.makeScale(1, 1, s.w).setPosition(s.x - .3, s.y + .35, s.z)))
    still(sm)
  }

  // ----------------------------------------------------------------- trees
  {
    const lump = (r, x, y, z, seed) => {
      const g = new T.IcosahedronGeometry(r, r > 1.12 ? 2 : 1), p = g.attributes.position, v = new V(), k = rng(seed)
      const a = k() * 9, b = k() * 9
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i)
        const n = 1 + .16 * Math.sin(v.x * 3.1 / r + a) * Math.cos(v.y * 3.7 / r + b) + .1 * Math.sin(v.z * 6.3 / r + a * 2)
        p.setXYZ(i, v.x * n + x, v.y * n * .82 + y, v.z * n + z)
      }
      return g
    }
    const crown = mergeGeometries([lump(1.5, 0, 4.6, 0, 1), lump(1.15, 1.1, 4.0, .4, 2), lump(1.1, -1, 4.1, -.5, 3), lump(.95, .2, 5.6, -.2, 4), lump(.9, -.3, 3.7, 1.1, 5)])
    crown.computeVertexNormals(); crown.deleteAttribute('uv')
    paint(crown, 0xffffff, (g, i) => .42 + .58 * Math.min(1, Math.max(0, (g.attributes.position.getY(i) - 2.9) / 3.1)))
    const trunk = new T.CylinderGeometry(.1, .2, 3.8, 7).translate(0, 1.9, 0)
    const leaf = surface({vertexColors: true}, {name: 'leaf', vertexHead: 'uniform float uTime;flat varying float vTone;attribute float iTone;', vertex: `vTone=iTone;vec3 at=instanceMatrix[3].xyz;
        float sway=sin(uTime*1.3+at.x*.2+at.z*.16)*.07;transformed.x+=sway*(position.y-2.);transformed+=normal*.05*sin(uTime*4.+position.x*8.+position.y*7.+at.x);`,
      head: 'flat varying float vTone;', color: `vec3 green=mix(vec3(.10,.22,.11),vec3(.25,.35,.10),fract(vTone*7.));
        vec3 bloom=vTone>.72?vec3(.33,.16,.46):vTone>.60?vec3(.62,.21,.17):green;
        float dab=noise2(vWorld.xz*3.6+vWorld.y*3.);diffuseColor.rgb*=mix(green,bloom,.86)*(.55+.95*dab);`,
      lit: 'totalEmissiveRadiance+=diffuseColor.rgb*uSunTint*pow(max(0.,dot(normalize(vWorld-cameraPosition),uSunDir)),3.)*.55*(1.-uNight);', rough: 'roughnessFactor=.78;'})
    const bark = surface({color: 0x6b5140}, {name: 'bark'})
    for (const group of sectors(plan.trees)) {
      const g = new T.InstancedBufferGeometry(); g.index = crown.index
      for (const k of ['position', 'normal', 'color']) g.setAttribute(k, crown.attributes[k])
      g.setAttribute('iTone', new T.InstancedBufferAttribute(Float32Array.from(group, t => t.tone), 1))
      const a = new T.InstancedMesh(g, leaf, group.length), b = new T.InstancedMesh(trunk, bark, group.length), m = new T.Matrix4(), q = new T.Quaternion()
      group.forEach((t, i) => { m.compose(new V(t.x, t.y, t.z), q.setFromAxisAngle(UP, t.tone * 40), new V(t.s, t.s * (.9 + .3 * t.tone), t.s)); a.setMatrixAt(i, m); b.setMatrixAt(i, m) })
      still(a); still(b)
    }
  }

  // ---------------------------------------------------------------- ground
  {
    const p = plan.park
    const ground = surface({}, {name: 'ground', head: `
      float gRough;
      float stripe(float x,float w,float a){return 1.-smoothstep(w*.5,w*.5+a,abs(x));}`,
      color: `
      vec2 w=vWorld.xz;float px=max(fwidth(w.x),fwidth(w.y));float ax=abs(w.x)-${X0}.;
      vec2 cell=vec2(floor(ax/${PITCH}.),floor((396.-w.y)/${PITCH}.));
      vec2 f=vec2(ax,396.-w.y)-cell*${PITCH}.;
      bool inX=f.x<${BLOCK}.,inZ=f.y<${BLOCK}.;
      float grain=fbm2(w*.45),speck=noise2(w*9.);gRough=.9;vec3 c;
      bool park=w.x>${p.x0}.&&w.x<${p.x1}.&&w.y>${p.z0}.&&w.y<${p.z1}.;
      if(ax<0.&&w.y<396.){
        // The canal walk is laid in waves of dark and pale stone.
        float t=(abs(w.x)-${CANAL}.)/12.;
        float wave=sin(w.y*.42)*1.15;float k=fract((abs(w.x)-23.+wave)/3.);
        vec3 pale=vec3(.66,.62,.54),dark=vec3(.13,.16,.18);
        float s=smoothstep(.5-px*.4,.5+px*.4,abs(k-.5)*2.);
        c=mix(dark,pale,mix(s,.5,smoothstep(.5,1.6,px)));
        c=mix(c,vec3(.55,.51,.45),step(t,.1)+step(.93,t));
        vec2 sett=abs(fract(w*5.5)-.5);c*=1.-.22*smoothstep(.40,.49,max(sett.x,sett.y))*(1.-smoothstep(.03,.12,px));gRough=.62;
      }else if(w.y>396.){
        c=vec3(.42,.41,.39)*(.75+.45*grain);
        vec2 s=abs(fract(w/7.)-.5);c*=1.-.3*smoothstep(.492-px*.06,.5,max(s.x,s.y));
        c=mix(c,vec3(.85,.52,.07),stripe(w.y-417.8,.45,px)*step(.5,fract(w.x/3.)));
        c=mix(c,vec3(.8,.78,.7),stripe(w.y-399.,.18,px));
      }else if(park){
        vec2 o=w-vec2(${(p.x0 + p.x1) / 2},${(p.z0 + p.z1) / 2});float ring=length(o*vec2(.91,1.));
        float walk=max(max(stripe(o.x,5.,.6),stripe(o.y,5.,.6)),1.-smoothstep(30.,30.6,ring));
        c=mix(vec3(.13,.20,.07),vec3(.24,.27,.09),grain)*(.7+.6*speck);
        c=mix(c,vec3(.60,.50,.37)*(.86+.2*speck),walk);
      }else if(inX&&inZ){
        vec2 s=fract(w/1.2);float j=hash2(floor(w/1.2));
        c=vec3(.52,.50,.46)*(.84+.18*j)*(.82+.3*grain);
        vec2 e=min(f,vec2(${BLOCK}.)-f);float kerb=min(e.x,e.y);
        c*=1.-.25*smoothstep(.47,.5,max(abs(s.x-.5),abs(s.y-.5)))*(1.-smoothstep(.05,.3,px));
        c=mix(c,vec3(.68,.65,.58),1.-smoothstep(.28,.32,kerb));gRough=.8;
      }else{
        // Asphalt. d is the distance from the centre line of the street.
        bool cross_=!inX&&!inZ;vec2 d=f-${BLOCK + 10}.;
        c=vec3(.115,.12,.135)*(.74+.5*grain)*(.86+.28*speck);
        float along=inX?w.x:w.y,off=inX?d.y:d.x,to=inX?min(f.x,${BLOCK}.-f.x):min(f.y,${BLOCK}.-f.y);
        if(!cross_){
          c*=1.-.22*(stripe(abs(off)-2.4,1.,.5)+stripe(abs(off)-7.,1.,.5));
          float go=step(6.,to);
          c=mix(c,vec3(.78,.50,.10),(stripe(abs(off)-.16,.11,px))*go);
          c=mix(c,vec3(.72,.71,.66),stripe(abs(off)-4.9,.13,px)*step(.55,fract(along/6.))*go);
          c=mix(c,vec3(.74,.73,.68),step(abs(to-3.),1.6)*smoothstep(.0,px*.7+.02,abs(fract(off/1.15)-.5)-.24)*step(abs(off),8.6)*(1.-smoothstep(.4,1.,px)*.5));
          c=mix(c,vec3(.72,.71,.66),stripe(to-5.4,.4,px)*step(abs(off),9.)*step(0.,off*(fract(along*.001)-.5)));
        }
        gRough=.86;
      }
      float puddle=smoothstep(.50,.62,fbm2(w*.21+3.))*uWet;
      c*=1.-.38*uWet;diffuseColor.rgb=c;gRough=mix(mix(gRough,.34,uWet),.04,puddle);`,
      rough: 'roughnessFactor=gRough;', metal: 'metalnessFactor=.25*uWet*step(gRough,.1);', open: 'mix(.62,1.,step(396.,vWorld.z))'})
    for (const s of [-1, 1]) {
      const w = LAND.maxX - CANAL, d = SHORE - LAND.north
      const g = new T.PlaneGeometry(w, d, 8, 8).rotateX(-Math.PI / 2), m = new T.Mesh(g, ground)
      m.position.set(s * (CANAL + w / 2), 0, (SHORE + LAND.north) / 2); m.updateMatrix(); m.matrixAutoUpdate = false; m.receiveShadow = true; m.layers.enable(1); root.add(m)
    }
    // Quay walls: weed at the waterline, iron rings, worn stone.
    const quay = surface({side: T.DoubleSide}, {name: 'quay', color: `vec2 q=vec2(vWorld.x+vWorld.z,vWorld.y);vec2 b=q/vec2(1.9,.8);b.x+=.5*mod(floor(b.y),2.);
      float j=hash2(floor(b));vec2 e=abs(fract(b)-.5);diffuseColor.rgb=vec3(.42,.38,.33)*(.7+.35*j)*(.8+.3*fbm2(q*.8));
      diffuseColor.rgb*=1.-.45*max(smoothstep(.47,.5,e.x),smoothstep(.44,.5,e.y));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.17,.09),smoothstep(-1.5,-2.8,vWorld.y+.7*noise2(q*.7)));`, rough: 'roughnessFactor=mix(.85,.4,smoothstep(-1.6,-2.6,vWorld.y));'})
    const walls = []
    for (const s of [-1, 1]) {
      const a = new T.PlaneGeometry(SHORE + 552, 9).rotateY(-s * Math.PI / 2).translate(s * CANAL, -4.4, (SHORE - 552) / 2); walls.push(a)
      walls.push(new T.PlaneGeometry(LAND.maxX - CANAL, 9).translate(s * (CANAL + LAND.maxX) / 2, -4.4, SHORE))
    }
    walls.push(new T.PlaneGeometry(CANAL * 2, 9).translate(0, -4.4, -552))
    const qm = new T.Mesh(mergeGeometries(walls), quay); qm.receiveShadow = true; root.add(qm)
  }
  // Hills across the water and behind the mills close the horizon.
  {
    const p = [], n = 160
    for (const [r, base, amp, seed] of [[1500, 40, 130, 1.7], [2300, 90, 230, 4.2]]) for (let i = 0; i < n; i++) {
      const h = a => base + amp * (.5 + .28 * Math.sin(a * 5 + seed) + .16 * Math.sin(a * 11 + seed * 3) + .08 * Math.sin(a * 23 + seed))
      const a = i / n * TAU, b = (i + 1) / n * TAU, at = (t, y, k = 1) => [Math.sin(t) * r * k, y, Math.cos(t) * r * k]
      p.push(...at(a, -20, .84), ...at(b, -20, .84), ...at(b, h(b)), ...at(a, -20, .84), ...at(b, h(b)), ...at(a, h(a)))
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.computeVertexNormals()
    const hills = new T.Mesh(g, surface({side: T.DoubleSide}, {name: 'hills', color: 'diffuseColor.rgb=mix(vec3(.20,.27,.17),vec3(.33,.31,.22),fbm2(vWorld.xz*.011))*(.7+.5*fbm2(vWorld.xz*.04+vWorld.y*.03));float t=step(.86,hash2(floor(vWorld.xz*.06)))*step(vWorld.y,110.);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.55,.46,.38),t*.22);'}))
    hills.frustumCulled = false; root.add(hills)
  }

  // ----------------------------------------------------------------- water
  const sea = new T.Mesh(new T.PlaneGeometry(6200, 6200).rotateX(-Math.PI / 2), surface({}, {name: 'sea', uniforms: {uWake: light.uWake ??= {value: new T.Vector4(0, 0, 0, 0)}},
    head: `uniform vec4 uWake;float sFoam;vec2 slope(vec2 p,float t,float k){
      float e=.35;vec2 a=p*.10+vec2(t*.16,t*.09),b=p*.31+vec2(-t*.24,t*.19),c=p*1.05+vec2(t*.5,-t*.42);
      float kb=smoothstep(.15,.6,k)*.42,kc=smoothstep(.45,.9,k)*.12;float h=fbm2(a)*1.7+noise2(b)*kb+noise2(c)*kc;
      float hx=fbm2(a+vec2(e*.10,0.))*1.7+noise2(b+vec2(e*.31,0.))*kb+noise2(c+vec2(e*1.05,0.))*kc;
      float hy=fbm2(a+vec2(0.,e*.10))*1.7+noise2(b+vec2(0.,e*.31))*kb+noise2(c+vec2(0.,e*1.05))*kc;
      return vec2(hx-h,hy-h)/e;}`,
    color: `vec2 w=vWorld.xz;float dist=distance(vWorld,cameraPosition);
      // Rings spread from the last place something broke the surface.
      vec2 to=w-uWake.xy;float rr=length(to),age=uWake.z;float ring=sin((rr-age*7.)*2.2)*exp(-abs(rr-age*7.)*.5)*exp(-age*1.1)*uWake.w;
      vec3 deep=mix(vec3(.012,.085,.10),vec3(.03,.16,.16),fbm2(w*.02));
      float edge=w.y<${SHORE}.?abs(abs(w.x)-${CANAL}.):abs(w.x)>${CANAL}.?w.y-${SHORE}.:9.;
      sFoam=smoothstep(.60,.78,noise2(w*1.4+vec2(uTime*.3,0.))+.5*exp(-edge*1.6)-.15)*exp(-edge*.9)*step(edge,5.);
      sFoam=max(sFoam,clamp(ring,0.,1.)*.7);
      diffuseColor.rgb=mix(deep*mix(1.,.35,uNight),vec3(.72,.80,.78),sFoam);`,
    normal: `{float k=1./(1.+distance(vWorld,cameraPosition)*.011);vec2 s=slope(vWorld.xz,uTime,k)*mix(1.,2.1,uWet);
      normal=normalize((viewMatrix*vec4(normalize(vec3(-s.x*.42*k-to.x*ring*.12/max(rr,.1),1.,-s.y*.42*k-to.y*ring*.12/max(rr,.1))),0.)).xyz);}`,
    rough: 'roughnessFactor=mix(mix(.13,.34,smoothstep(40.,500.,distance(vWorld,cameraPosition))),.7,sFoam);', metal: 'metalnessFactor=0.;', open: '1.',
    lit: 'float fres=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),4.);reflectedLight.indirectSpecular*=.78+.35*fres;'}))
  sea.position.y = WATER; sea.receiveShadow = true; root.add(sea)

  function update(camera) {
    // Small rooftop and shopfront pieces are skipped in distant sectors.
    for (const m of near) {
      if (!m.boundingSphere) m.computeBoundingSphere()
      m.visible = m.boundingSphere.center.distanceTo(camera.position) < m.boundingSphere.radius + 210
    }
  }
  return {root, sea, update}
}
