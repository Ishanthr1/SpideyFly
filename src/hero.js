import * as T from 'three'
import {surface, light} from './look.js'

// Tern on screen: the baked mesh, its palette, and two streamers that hang off
// the collar. Poses come from motion.js; this file never decides how to move.
const V = T.Vector3

// Slots, in the order models/tern.mjs writes them:
// jacket, ink, accent, trousers, metal, leather, lamp, sole
export const RIGS = [
  {id: 'tern', name: 'Tern', note: 'The house colours. Balanced in everything.', price: 0,
    tint: [0xf1ece0, 0x20222c, 0xff5a3c, 0x55606e, 0xd9a441, 0x9a5a2c, 0xffab2e, 0x1b1c22], stats: {}},
  {id: 'gannet', name: 'Gannet', note: 'Built for the drop. Dives harder, throws shorter.', price: 6,
    tint: [0xf6f1df, 0x17181c, 0xf6c445, 0x2f3238, 0xe9e2cf, 0x5d5548, 0x7fe0ff, 0x17181c], stats: {dive: 1.18, reach: .92}},
  {id: 'skua', name: 'Skua', note: 'Heavier line, quicker winch. Lands on the target.', price: 10,
    tint: [0x6b4d3c, 0x241d1b, 0xf0e2c4, 0x3b332f, 0xb86b3a, 0x2c211c, 0xffd36b, 0x1a1513], stats: {reel: 1.25, jump: .95}},
  {id: 'petrel', name: 'Petrel', note: 'Storm gear. Long line, light boots.', price: 14,
    tint: [0x26436b, 0x0e1830, 0xe8f2ff, 0x18263f, 0xb7c4d4, 0x3d5f8c, 0xff6a4d, 0x0c1220], stats: {reach: 1.16, dive: .94}},
  {id: 'frigate', name: 'Frigate', note: 'Three pulls instead of two. Slower on foot.', price: 18,
    tint: [0x1c1d22, 0x0d0d10, 0xd8232a, 0x26282f, 0xc9ccd2, 0x59121a, 0xffffff, 0x101014], stats: {charges: 3, speed: .97}},
  {id: 'kittiwake', name: 'Kittiwake', note: 'Tuned for speed. Everything else gives a little.', price: 24,
    tint: [0xbfd6d8, 0x2a4a55, 0xffcf3f, 0xf4f1e8, 0x2a4a55, 0x3f8f8a, 0xff4d6a, 0x233c45], stats: {speed: 1.1, reel: .94, jump: 1.05}}
]

// Tern's own colours, the same in every rig: skin, hair, earbud.
const SELF = [0xc99677, 0x1b1613, 0xe9e4dc]

// The face is one picture projected straight onto the front of the head. Its
// alpha says where it applies; models/face.py writes it.
async function readFace(bytes) {
  const picture = await createImageBitmap(new Blob([bytes], {type: 'image/webp'}), {premultiplyAlpha: 'none', colorSpaceConversion: 'none'})
  const face = new T.Texture(picture)
  Object.assign(face, {flipY: false, colorSpace: T.SRGBColorSpace, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, anisotropy: 8, needsUpdate: true})
  return face
}

export async function readTern(bytes, picture) {
  const raw = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()
  const n = new DataView(raw).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n)).replace(/\0+$/, ''))
  let at = 4 + n
  const take = (Kind, count) => { const a = new Kind(raw, at, count); at += Math.ceil(a.byteLength / 4) * 4; return a }
  const v = head.vertices, packed = take(Int16Array, v * 3), position = new Float32Array(v * 3)
  for (let i = 0; i < packed.length; i++) position[i] = packed[i] / 16000
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(position, 3))
  g.setAttribute('normal', new T.BufferAttribute(take(Int8Array, v * 3), 3, true))
  g.setAttribute('aLook', new T.BufferAttribute(take(Uint8Array, v * 4), 4))
  g.setAttribute('skinIndex', new T.BufferAttribute(take(Uint8Array, v * 4), 4))
  g.setAttribute('skinWeight', new T.BufferAttribute(take(Uint8Array, v * 4), 4, true))
  g.setIndex(new T.BufferAttribute(take(head.wide ? Uint32Array : Uint16Array, head.indices), 1))
  return {geometry: g, bones: head.bones, face: await readFace(picture)}
}

function fabric(tints, face) {
  return surface({roughness: .8}, {
    name: 'tern', fine: true, uniforms: {uTint: {value: tints}, uFlash: {value: 0}, uFace: {value: face}},
    vertexHead: `attribute vec4 aLook;flat varying vec2 vSlot;centroid varying float vCut,vShade;centroid varying vec3 vBind;`,
    vertex: `vSlot=aLook.yz;vShade=aLook.x/255.;float c=aLook.w>127.5?aLook.w-256.:aLook.w;vCut=c/127.*.03;vBind=position;`,
    head: `flat varying vec2 vSlot;centroid varying float vCut,vShade;centroid varying vec3 vBind;uniform vec3 uTint[11];uniform float uFlash;uniform sampler2D uFace;
      float slotNow,weave,near,pictured;`,
    color: `float w=max(fwidth(vCut),1e-5),edge=vCut;
      // Where hair meets skin the border is broken up and soft, not piping.
      if(vSlot.x>7.5&&vSlot.y>8.5&&vSlot.y<9.5){
        float soft=.0048;
        edge+=(noise2(vec2(vBind.x*1500.+vBind.z*1500.,vBind.y*820.))-.5)*soft*.8;w=max(w,soft*1.5);
      }
      float side=smoothstep(-w,w,edge);
      slotNow=side>.5?vSlot.y:vSlot.x;
      vec3 dye=mix(uTint[int(vSlot.x+.5)],uTint[int(vSlot.y+.5)],side);
      // Cloth has a weave up close and a little unevenness from the dye bath.
      near=1.-smoothstep(2.5,7.,distance(vWorld,cameraPosition));
      weave=(sin((vBind.x+vBind.y)*1900.)*sin((vBind.y-vBind.x+vBind.z)*1900.))*near;
      bool cloth=slotNow<3.5;
      dye*=1.+(cloth?.05*weave:0.)+.10*(noise2(vBind.xy*21.+vBind.z*13.)-.5);
      if(slotNow>8.5&&slotNow<9.5){ // strands
        float s=noise2(vec2((vBind.x+vBind.z*.6)*420.,vBind.y*46.))*.6+noise2(vec2((vBind.x-vBind.z)*900.,vBind.y*80.))*.4;
        dye*=mix(1.,.55+1.15*s,near);
      }
      // The patch matches HALF, TOP and BOTTOM in models/face.py.
      vec4 pic=texture2D(uFace,vec2(.5-vBind.x/.17,(1.775-vBind.y)/.24));
      pictured=vSlot.x>7.5&&vSlot.x<8.5?pic.a*smoothstep(-.016,-.044,vBind.z)*step(abs(vBind.x),.085)*step(abs(vBind.y-1.655),.12):0.;
      dye=mix(dye,pic.rgb*1.12,pictured);
      if(pictured>.5)slotNow=8.;
      dye*=mix(mix(.62,.92,pictured),1.,slotNow>8.5&&slotNow<9.5?mix(.7,vShade,near):vShade);
      diffuseColor.rgb=dye;`,
    rough: `roughnessFactor=slotNow<.5?.74:slotNow<1.5?.62:slotNow<2.5?.70:slotNow<3.5?.84:slotNow<4.5?.30:slotNow<5.5?.52:slotNow<6.5?.08:slotNow<7.5?.9:slotNow<8.5?.52:slotNow<9.5?.78:.2;
      if(pictured>.5)roughnessFactor=mix(.95,.58,smoothstep(.03,.22,dye.g)); // brows and beard don't shine`,
    metal: `metalnessFactor=slotNow>3.5&&slotNow<4.5?.92:0.;`,
    emissive: `if(slotNow>5.5&&slotNow<6.5){ // the lamp at each line guide
        totalEmissiveRadiance+=uTint[6]*.6*(1.+uNight*.9);diffuseColor.rgb*=.28;
      }`,
    lit: `reflectedLight.indirectDiffuse*=vShade;reflectedLight.indirectSpecular*=vShade*vShade;`,
    last: `{ // Sky light wraps the outline so Tern reads against dark facades.
        vec3 eye=normalize(cameraPosition-vWorld);
        vec3 worldN=inverseTransformDirection(normal,viewMatrix);
        float rim=pow(1.-clamp(dot(worldN,eye),0.,1.),3.2);
        vec3 sky=mix(uHaze,uHazeSun,.5+.5*dot(worldN,uSunDir));
        if(slotNow>8.5&&slotNow<9.5)rim*=.10+.22*near; // thin strands would sparkle
        outgoingLight+=sky*rim*(.30+.35*max(0.,worldN.y))*mix(1.,3.6,uNight)*(.35+.65*vShade)*(dye*.6+.4);
        outgoingLight+=dye*uNight*(.10+.10*max(0.,worldN.y));
        outgoingLight=mix(outgoingLight,vec3(1.6,1.1,.9),uFlash);
      }`
  })
}

const LINKS = 11, SPAN = .098
function streamer(material) {
  const g = new T.BufferGeometry(), index = []
  const p = new Float32Array(LINKS * 6), n = new Float32Array(LINKS * 6), uv = new Float32Array(LINKS * 4)
  for (let i = 0; i < LINKS; i++) { uv.set([0, i / (LINKS - 1), 1, i / (LINKS - 1)], i * 4); if (i) { const a = i * 2 - 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) } }
  g.setAttribute('position', new T.BufferAttribute(p, 3).setUsage(T.DynamicDrawUsage)); g.setAttribute('normal', new T.BufferAttribute(n, 3).setUsage(T.DynamicDrawUsage))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(index)
  const mesh = new T.Mesh(g, material); mesh.frustumCulled = false; mesh.castShadow = true
  const now = [], old = []
  for (let i = 0; i < LINKS; i++) { now.push(new V()); old.push(new V()) }
  return {mesh, now, old, p, n, g, warm: false}
}

export function makeHero(scene, data) {
  const root = new T.Group(), bones = {}, list = []
  for (const b of data.bones) {
    const bone = new T.Bone(); bone.name = b.name; bones[b.name] = bone; list.push(bone)
    const from = b.parent ? data.bones.find(x => x.name === b.parent).at : [0, 0, 0]
    bone.position.set(b.at[0] - from[0], b.at[1] - from[1], b.at[2] - from[2])
    if (b.parent) bones[b.parent].add(bone); else root.add(bone)
  }
  const rest = data.bones.map((b, i) => list[i].position.clone())
  root.updateMatrixWorld(true)
  const skeleton = new T.Skeleton(list), tints = Array.from({length: 11}, (_, i) => new T.Color(SELF[i - 8] ?? 0))
  const material = fabric(tints, data.face), mesh = new T.SkinnedMesh(data.geometry, material)
  mesh.bind(skeleton, new T.Matrix4()); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true
  // The skeleton is placed in world space, so the mesh itself never moves.
  mesh.bindMode = T.DetachedBindMode
  scene.add(root, mesh)

  const cloth = surface({roughness: .7, side: T.DoubleSide, color: 0xffffff}, {name: 'streamer', uniforms: {uTint: {value: tints}},
    head: 'varying float vUvS;uniform vec3 uTint[11];', color: 'diffuseColor.rgb=uTint[2]*(vUvS>.86?.72:1.);', vertexHead: 'varying float vUvS;', vertex: 'vUvS=uv.y;',
    lit: 'reflectedLight.indirectDiffuse*=1.25;', last: 'outgoingLight+=uTint[2]*(.05+uNight*.06);'})
  const tails = [streamer(cloth), streamer(cloth)]
  for (const t of tails) scene.add(t.mesh)

  const knot = new V(), step = new V(), across = new V(), along = new V(), face = new V(), q = new T.Quaternion(), back = new V()
  let left = 0
  function updateTails(dt, wind, time) {
    bones.neck.getWorldQuaternion(q)
    back.set(0, 0, 1).applyQuaternion(q)
    left = Math.min(left + dt, .05)
    const h = 1 / 90, soft = 1 / (1 + wind.length() * .06)
    let runs = 0
    while (left >= h) { left -= h; runs++ }
    for (let k = 0; k < 2; k++) {
      const t = tails[k], s = k ? 1 : -1, len = SPAN * (k ? 1 : .84)
      knot.set(s * .026, .028, .086).applyQuaternion(q).add(step.setFromMatrixPosition(bones.neck.matrixWorld))
      if (!t.warm || t.now[0].distanceToSquared(knot) > 25) {
        t.warm = true
        for (let i = 0; i < LINKS; i++) { t.now[i].copy(knot).addScaledVector(back, i * len * .4).y -= i * len * .8; t.old[i].copy(t.now[i]) }
      }
      for (let r = 0; r < runs; r++) {
        const u = (r + 1) / runs
        for (let i = 1; i < LINKS; i++) {
          const p = t.now[i], o = t.old[i]
          step.subVectors(p, o); o.copy(p)
          // Air drag pulls each link toward the wind, with flutter that grows along the tail.
          const gust = Math.sin(time * 17 + i * 1.15 + k * 2.1 + r) * Math.min(1, .16 + wind.length() * .03) * i / LINKS
          p.addScaledVector(step, .93)
          p.addScaledVector(wind, -h * h * 26 * soft * (.6 + .4 * i / LINKS))
          p.y -= 9 * h * h
          p.x += gust * .010; p.y += gust * .007 * Math.cos(time * 11 + i); p.z += gust * .008
        }
        t.now[0].lerp(knot, u)
        for (let i = 1; i < LINKS - 1; i++) t.now[i].lerp(step.addVectors(t.now[i - 1], t.now[i + 1]).multiplyScalar(.5), .16)
        for (let it = 0; it < 5; it++) for (let i = 1; i < LINKS; i++) {
          const a = t.now[i - 1], b = t.now[i]
          step.subVectors(b, a); const d = step.length() || 1e-4
          const e = (d - len) / d
          if (i === 1) b.addScaledVector(step, -e); else { b.addScaledVector(step, -e * .5); a.addScaledVector(step, e * .5) }
          if (i > 1 && i === 2) t.now[0].copy(knot)
        }
        // Keep the tails outside the back and satchel, then walk out from the
        // knot so no link is ever longer than it should be.
        t.now[0].copy(knot)
        for (let i = 1; i < LINKS; i++) {
          step.subVectors(t.now[i], knot); const depth = step.dot(back), clear = Math.min(.13, .012 + i * .03)
          if (depth < clear && step.lengthSq() < .30) t.now[i].addScaledVector(back, (clear - depth) * .6)
          step.subVectors(t.now[i], t.now[i - 1]); const d = step.length()
          if (d > len) t.now[i].copy(t.now[i - 1]).addScaledVector(step, len / d)
        }
      }
      t.now[0].copy(knot)
      for (let i = 0; i < LINKS; i++) {
        along.subVectors(t.now[Math.min(LINKS - 1, i + 1)], t.now[Math.max(0, i - 1)]).normalize()
        across.set(1, 0, 0).applyQuaternion(q); across.addScaledVector(along, -across.dot(along)).normalize()
        const twist = Math.sin(time * 6 + i * .6 + k) * .5 * i / LINKS
        face.crossVectors(along, across); across.multiplyScalar(Math.cos(twist)).addScaledVector(face, Math.sin(twist)); face.crossVectors(along, across)
        // Swallow-tail: wide at the end, pinched at the knot.
        const w = .012 + .020 * Math.min(1, i / 5)
        const c = t.now[i], j = i * 6
        t.p[j] = c.x - across.x * w; t.p[j + 1] = c.y - across.y * w; t.p[j + 2] = c.z - across.z * w
        t.p[j + 3] = c.x + across.x * w; t.p[j + 4] = c.y + across.y * w; t.p[j + 5] = c.z + across.z * w
        for (let m = 0; m < 6; m += 3) { t.n[j + m] = face.x; t.n[j + m + 1] = face.y; t.n[j + m + 2] = face.z }
      }
      t.g.attributes.position.needsUpdate = true; t.g.attributes.normal.needsUpdate = true
    }
  }

  const muzzleAt = new V()
  let rig = RIGS[0]
  function setRig(id) {
    rig = RIGS.find(r => r.id === id) || RIGS[0]
    rig.tint.forEach((h, i) => tints[i].set(h))
    return rig
  }
  setRig('tern')
  return {
    root, bones, list, rest, mesh, material, updateTails, setRig, get rig() { return rig },
    // World position of the line guide on one forearm. 0 is left, 1 is right.
    muzzle(hand, out = muzzleAt) {
      const s = hand ? 1 : -1, b = bones[hand ? 'handR' : 'handL']
      return out.set(s * .032, .018, 0).applyMatrix4(b.matrixWorld)
    },
    settle() { for (const t of tails) t.warm = false },
    set visible(v) { mesh.visible = v; for (const t of tails) t.mesh.visible = v },
    set flash(v) { material.userData.flash = v }
  }
}
