import {clamp, damp, sat, rng} from './util.js'

// Every sound is synthesised here: no samples, no downloads. Three buses
// (music, effects, air) feed one compressor.
export function makeSound(settings) {
  let ac = null, master, music, sfx, air, noise, wind, windTone, windGain, rush, rushGain, rainGain, hum, ready = false, muted = false
  const plucks = new Map()
  let room, volume = {...settings}

  function start() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return }
    const Kind = window.AudioContext || window.webkitAudioContext; if (!Kind) return
    ac = new Kind({latencyHint: 'interactive'})
    const squash = ac.createDynamicsCompressor(); squash.threshold.value = -16; squash.ratio.value = 5; squash.attack.value = .004; squash.release.value = .18
    master = ac.createGain(); master.connect(squash).connect(ac.destination)
    music = ac.createGain(); sfx = ac.createGain(); air = ac.createGain(); for (const b of [music, sfx, air]) b.connect(master)
    const n = ac.sampleRate * 2; noise = ac.createBuffer(1, n, ac.sampleRate); const d = noise.getChannelData(0); let last = 0
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = last * .55 + w * .45; d[i] = last * 1.3 }
    // A short bright street echo, generated as decaying noise.
    room = ac.createConvolver(); const ir = ac.createBuffer(2, ac.sampleRate * 1.5, ac.sampleRate)
    for (let c = 0; c < 2; c++) { const b = ir.getChannelData(c); let s = 0; for (let i = 0; i < b.length; i++) { const t = i / b.length; s += ((Math.random() * 2 - 1) - s) * (.7 - .5 * t); b[i] = s * Math.pow(1 - t, 3.4) } }
    room.buffer = ir; const wet = ac.createGain(); wet.gain.value = .26; room.connect(wet).connect(master)
    const loop = (type, f, q) => { const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; s.playbackRate.value = .8 + Math.random() * .3; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(air); s.start(0, Math.random()); return [fl, g] }
    ;[wind, windGain] = loop('bandpass', 320, .7); [windTone] = [wind]; [rush, rushGain] = loop('bandpass', 1500, 1.6); [, rainGain] = loop('highpass', 2600, .3); [, hum] = loop('lowpass', 120, .5)
    apply(); ready = true; nextBeat = ac.currentTime + .15
  }
  function apply() { if (!ac) return; const t = ac.currentTime; master.gain.setTargetAtTime(muted ? 0 : volume.volume, t, .03); music.gain.setTargetAtTime(volume.music * .55, t, .05); sfx.gain.setTargetAtTime(volume.effects, t, .05); air.gain.setTargetAtTime(volume.effects * .9, t, .05) }

  const out = (pan = 0, wet = 0, bus = sfx) => { const p = ac.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(bus); if (wet) { const w = ac.createGain(); w.gain.value = wet; p.connect(w).connect(room) } return p }
  const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d) }
  function hiss(at, {type = 'bandpass', from = 1000, to = from, q = 1, a = .004, d = .15, gain = .3, pan = 0, wet = .1}) {
    const s = ac.createBufferSource(); s.buffer = noise; const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + a + d)
    const g = ac.createGain(); env(g, at, a, gain, d); s.connect(f).connect(g).connect(out(pan, wet)); s.start(at, Math.random()); s.stop(at + a + d + .05)
  }
  function tone(at, {type = 'sine', from = 440, to = from, a = .003, d = .2, gain = .2, pan = 0, wet = .1, cut = 0, bus = sfx}) {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, at); if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(12, to), at + a + d)
    const g = ac.createGain(); env(g, at, a, gain, d); let node = o; if (cut) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; node = o.connect(f) }
    node.connect(g).connect(out(pan, wet, bus)); o.start(at); o.stop(at + a + d + .05)
  }
  // Struck metal: a handful of partials that do not quite line up.
  function bell(at, f, gain = .16, pan = 0, d = 1.4, bus = sfx) { [[1, 1], [2.01, .55], [2.76, .42], [5.4, .22], [8.1, .1]].forEach(([m, k]) => tone(at, {from: f * m, gain: gain * k, d: d / Math.sqrt(m), pan, wet: .5, bus})) }
  // Plucked string, rendered once per pitch by Karplus-Strong.
  function pluckBuffer(f, bright) {
    const key = Math.round(f * 10) + ':' + bright; if (plucks.has(key)) return plucks.get(key)
    const sr = ac.sampleRate, n = Math.floor(sr * 1.9), b = ac.createBuffer(1, n, sr), d = b.getChannelData(0), p = sr / f, m = Math.floor(p - .5), ring = new Float32Array(m), r = rng(Math.round(f * 7)), frac = p - .5 - m; let y = 0, z = 0
    for (let i = 0; i < m; i++) { y += ((r() * 2 - 1) - y) * bright; ring[i] = y }
    let i0 = 0, last = 0; const keep = Math.pow(.001, 1 / (f * (1.1 + 260 / f)))
    for (let i = 0; i < n; i++) { const a = ring[i0], c = ring[(i0 + 1) % m], v = (a * (.5 + (1 - frac) * .0) + c * .5) * keep; ring[i0] = v; i0 = (i0 + 1) % m; z += (a - last) * .5; last = a; d[i] = a * Math.min(1, i / 40) * (1 - i / n) }
    plucks.set(key, b); return b
  }
  function pluck(at, f, gain = .3, {bright = .6, pan = 0, wet = .22, bus = sfx, rate = 1} = {}) { const s = ac.createBufferSource(); s.buffer = pluckBuffer(f, bright); s.playbackRate.value = rate; const g = ac.createGain(); g.gain.value = gain; s.connect(g).connect(out(pan, wet, bus)); s.start(at) }

  const SCALE = [0, 2, 4, 7, 9], hz = n => 440 * Math.pow(2, (n - 69) / 12)
  let step = 0, ratchet = 0, ladder = 0
  const play = {
    throw(pan = 0, far = 20) { const t = ac.currentTime; hiss(t, {from: 900, to: 5200, d: .11, gain: .32, q: 1.8, pan}); tone(t, {type: 'triangle', from: 210, to: 520, d: .08, gain: .12, pan}); const hit = t + .09 + far * .0006; hiss(hit, {type: 'highpass', from: 2400, d: .03, gain: .2, pan: pan * .7, wet: .5}); tone(hit, {type: 'square', from: 1300, to: 700, d: .05, gain: .05, cut: 3200, wet: .5}) },
    taut(force) { const t = ac.currentTime; pluck(t, hz(33 + Math.round(force * 5)), .30 + force * .4, {bright: .35, wet: .1}); hiss(t, {from: 420, to: 180, d: .12, gain: .12 + force * .22, q: 3}); tone(t, {type: 'sawtooth', from: 84 + force * 30, to: 60, d: .22, gain: .06 + .08 * force, cut: 500}) },
    release(clean, chain) { const t = ac.currentTime; hiss(t, {from: 3800, to: 900, d: .09, gain: .22, q: 1.2}); if (clean) { const n = 74 + SCALE[chain % 5] + 12 * Math.min(1, Math.floor(chain / 5)); pluck(t, hz(n), .42, {bright: .9, wet: .4}); pluck(t + .07, hz(n + 7), .36, {bright: .9, wet: .5}) } },
    zip() { const t = ac.currentTime; play.throw(-.3, 10); play.throw(.3, 10); tone(t + .08, {type: 'sawtooth', from: 130, to: 620, d: .42, gain: .10, cut: 1800}); hiss(t + .08, {from: 600, to: 3400, d: .42, gain: .24, q: 2.4}) },
    pull() { const t = ac.currentTime; hiss(t, {from: 700, to: 4800, d: .13, gain: .34, pan: -.6}); hiss(t + .015, {from: 700, to: 4800, d: .13, gain: .34, pan: .6}); pluck(t + .09, hz(38), .6, {bright: .4}); hiss(t + .1, {from: 300, to: 1500, d: .3, gain: .25, q: .8}) },
    launch() { const t = ac.currentTime; pluck(t, hz(43), .6, {bright: .5}); hiss(t, {from: 260, to: 2400, d: .34, gain: .4, q: .9}) },
    jump(p) { hiss(ac.currentTime, {from: 300, to: 900 + 900 * p, d: .14 + .14 * p, gain: .10 + .16 * p, q: .9}) },
    land(f, roll) { const t = ac.currentTime, k = sat(f / 32); tone(t, {from: 120 + 30 * k, to: 38, d: .14 + .14 * k, gain: .25 + .5 * k}); hiss(t, {type: 'lowpass', from: 1500, to: 200, d: .12 + .14 * k, gain: .22 + .3 * k}); if (roll) { hiss(t + .12, {type: 'lowpass', from: 700, to: 200, d: .3, gain: .24}); hiss(t + .34, {type: 'lowpass', from: 900, to: 200, d: .09, gain: .24}) } },
    foot(k) { const t = ac.currentTime; step = 1 - step; tone(t, {from: 110 + 20 * step, to: 55, d: .05, gain: .10 * k, pan: step ? .1 : -.1, wet: 0}); hiss(t, {from: 1500 + 500 * step, to: 600, d: .045, gain: .10 * k, q: .8, pan: step ? .1 : -.1, wet: .05}) },
    whoosh(p = 1) { hiss(ac.currentTime, {from: 380, to: 1500 * p, a: .09, d: .26, gain: .30, q: 1.2, pan: Math.random() - .5}) },
    bump(k) { const t = ac.currentTime; tone(t, {from: 90, to: 40, d: .16, gain: .3 * k}); hiss(t, {type: 'lowpass', from: 900, to: 200, d: .1, gain: .3 * k}) },
    splash(k) { const t = ac.currentTime; hiss(t, {type: 'lowpass', from: 5200, to: 420, d: .8, gain: .55 * k, wet: .3}); hiss(t + .1, {type: 'highpass', from: 2600, to: 1500, d: .9, gain: .14 * k}); tone(t, {from: 160, to: 45, d: .3, gain: .4 * k}) },
    miss() { const t = ac.currentTime; hiss(t, {from: 1200, to: 500, d: .07, gain: .10}); tone(t, {type: 'triangle', from: 190, to: 150, d: .07, gain: .10}) },
    flag(n) { const t = ac.currentTime; hiss(t, {from: 1800, to: 900, d: .06, gain: .12, q: .8, pan: -.6}); pluck(t + .02, hz(62 + SCALE[n % 5] + 12 * Math.floor(n / 5 % 2)), .26, {bright: .7, pan: -.4}) },
    bank(k) { const t = ac.currentTime; hiss(t, {from: 500, to: 3600, d: .3, gain: .22, pan: -.6}); bell(t + .12, 784, .18, -.2); if (k > 2) bell(t + .30, 784, .18, -.1); if (k > 4) { bell(t + .62, 988, .18); bell(t + .8, 1175, .16) } },
    lose() { const t = ac.currentTime; for (let i = 0; i < 5; i++) { hiss(t + i * .06, {from: 1400 - i * 180, to: 300, d: .07, gain: .2, pan: -.5}); tone(t + i * .07, {type: 'triangle', from: 330 - i * 42, to: 200 - i * 30, d: .1, gain: .10}) } },
    gate(i) { const t = ac.currentTime, n = 67 + SCALE[i % 5] + 12 * Math.floor(i / 5 % 2); bell(t, hz(n + 12), .13); pluck(t, hz(n), .4, {bright: .8, wet: .4}) },
    lantern() { const t = ac.currentTime; [0, 4, 7, 11, 14].forEach((n, i) => { bell(t + i * .08, hz(79 + n), .09, (i - 2) * .2, 1.8); pluck(t + i * .08, hz(67 + n), .25, {bright: .8}) }) },
    medal(good) { const t = ac.currentTime; (good ? [0, 4, 7, 12, 16] : [0, 3, 7]).forEach((n, i) => { pluck(t + i * .11, hz(62 + n), .5, {bright: .8, wet: .4}); bell(t + i * .11, hz(74 + n), .10) }) },
    count(last) { bell(ac.currentTime, last ? 1318 : 880, last ? .22 : .14, 0, last ? 1.2 : .5) },
    strike(k = 1) { const t = ac.currentTime; tone(t, {from: 190, to: 42, d: .2, gain: .6 * k}); hiss(t, {type: 'lowpass', from: 5200, to: 400, d: .14, gain: .55 * k}); tone(t, {type: 'square', from: 520, to: 190, d: .09, gain: .12 * k, cut: 2400}) },
    crash(k = 1) { const t = ac.currentTime; hiss(t, {type: 'lowpass', from: 3800, to: 90, d: .9 * k, gain: .75, wet: .5}); tone(t, {from: 105, to: 26, d: .55 * k, gain: .75}); for (let i = 0; i < 7; i++) tone(t + .04 + Math.random() * .4, {type: 'square', from: 500 + Math.random() * 1700, to: 240, d: .07, gain: .05, cut: 4000, pan: Math.random() * 1.6 - .8, wet: .4}) },
    bolt(pan) { const t = ac.currentTime; tone(t, {type: 'sawtooth', from: 920, to: 210, d: .2, gain: .10, cut: 2600, pan, wet: .3}) },
    charge(pan) { tone(ac.currentTime, {type: 'square', from: 300, to: 980, d: .5, gain: .035, cut: 1800, pan}) },
    caw(pan) { const t = ac.currentTime; for (let i = 0; i < 3; i++) tone(t + i * .09, {type: 'sawtooth', from: 1250 - i * 90, to: 700, d: .06, gain: .05, cut: 3000, pan, wet: .4}) },
    hurt() { const t = ac.currentTime; tone(t, {type: 'sawtooth', from: 240, to: 60, d: .28, gain: .3, cut: 1400}); hiss(t, {from: 900, to: 200, d: .2, gain: .4}) },
    heal() { const t = ac.currentTime; [0, 7, 12].forEach((n, i) => pluck(t + i * .07, hz(69 + n), .3, {bright: .7})) },
    horn() { const t = ac.currentTime; for (const f of [98, 98.7, 147, 196.5]) tone(t, {type: 'sawtooth', from: f, a: .16, d: 2.1, gain: .11, cut: 700, wet: .6}) },
    tick() { tone(ac.currentTime, {type: 'triangle', from: 820, to: 520, d: .03, gain: .12, wet: 0}) },
    select() { const t = ac.currentTime; pluck(t, hz(62), .4, {bright: .7}); pluck(t + .05, hz(69), .34, {bright: .7}) },
    back() { const t = ac.currentTime; pluck(t, hz(69), .3, {bright: .6}); pluck(t + .05, hz(62), .3, {bright: .6}) },
    gull() { const t = ac.currentTime, pan = Math.random() * 1.6 - .8, n = 2 + Math.random() * 3 | 0; for (let i = 0; i < n; i++) tone(t + i * .24, {type: 'triangle', from: 1500 + Math.random() * 200, to: 1020, a: .03, d: .16, gain: .022, pan, wet: .8}) }
  }

  // ---------------------------------------------------------------- music
  // Eight-bar tunes in D, plucked strings over bass, squeezebox and brushes.
  // How much of the band plays follows how fast you are going.
  const CHORDS = [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 55, 59, 62, 67], [45, 52, 57, 61, 64], [50, 57, 62, 65, 69], [48, 55, 60, 64, 67], [43, 50, 55, 59, 62], [52, 55, 59, 64, 67]]
  const TUNES = [[0, 2, 1, 3], [0, 1, 2, 5], [4, 5, 6, 0], [7, 2, 0, 3], [0, 6, 1, 2]]
  let nextBeat = 0, tick = 0, tune = 0, heat = 0, wantHeat = 0, mood = 'free', phrase = []
  const r = rng(909)
  function newPhrase() { let n = 7; phrase = Array.from({length: 32}, (_, i) => { n = clamp(n + r.pick([-2, -1, -1, 1, 1, 2, 3, -3]), 2, 13); return r() < (i % 4 === 0 ? .85 : i % 2 ? .28 : .52) ? n : null }) }
  newPhrase()
  function band() {
    const bpm = mood === 'watch' ? 132 : mood === 'post' ? 124 : 112, len = 60 / bpm / 4
    while (nextBeat < ac.currentTime + .22) {
      const s16 = tick % 16, bar = Math.floor(tick / 16), chord = CHORDS[TUNES[tune][Math.floor(bar / 2) % 4]], t = nextBeat + (s16 % 2 ? len * .14 : 0), at = i => chord[i % 5] + 12 * Math.floor(i / 5), minor = mood === 'watch' ? -1 : 0
      const vel = .7 + .3 * r()
      // strings
      const pattern = [0, 2, 3, 1, 4, 2, 3, 2, 0, 3, 4, 2, 5, 3, 4, 2]
      if (s16 % 2 === 0 || heat > .45) pluck(t, hz(at(pattern[s16]) + 12), (.10 + .05 * heat) * vel, {bright: .55, pan: -.35 + (s16 % 4) * .2, bus: music, wet: .3})
      // bass
      if (heat > .12 && (s16 === 0 || s16 === 10 || (heat > .6 && s16 === 6) || (mood === 'watch' && s16 % 4 === 0))) pluck(t, hz(chord[0] - 12 + (s16 === 10 ? 7 : 0) + minor * 0), .42, {bright: .28, bus: music, wet: .05})
      // squeezebox
      if (s16 === 0 && bar % 2 === 0) for (const i of [1, 2, 3]) for (const d of [-4, 4]) { const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = hz(chord[i]); o.detune.value = d; f.type = 'lowpass'; f.frequency.value = 520 + 900 * heat; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.013 + .012 * heat, t + .35); g.gain.setValueAtTime(.013 + .012 * heat, t + len * 26); g.gain.linearRampToValueAtTime(0, t + len * 33); o.connect(f).connect(g).connect(out(d / 14, .4, music)); o.start(t); o.stop(t + len * 34) }
      // tune
      const n = phrase[tick % 32]; if (heat > .3 && n !== null && bar % 8 > 1) { const f = hz([62, 64, 66, 69, 71][n % 5] + 12 * Math.floor(n / 5)); pluck(t, f, .20 + .06 * heat, {bright: .85, pan: .25, bus: music, wet: .45}) }
      // brushes and a deck-box kick
      if (heat > .38) { if (s16 % 4 === 2 || (heat > .7 && s16 % 2 === 1)) { const g = ac.createGain(), s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = noise; f.type = 'highpass'; f.frequency.value = 5200; env(g, t, .004, (s16 === 4 || s16 === 12 ? .09 : .045) * heat, .06); s.connect(f).connect(g).connect(music); s.start(t, r()); s.stop(t + .1) } if (s16 === 0 || s16 === 8 || (heat > .75 && s16 === 11)) tone(t, {from: 118, to: 44, d: .13, gain: .30 * heat, bus: music, wet: 0}); if (s16 === 4 || s16 === 12) { const g = ac.createGain(), s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = noise; f.type = 'bandpass'; f.frequency.value = 1700; env(g, t, .002, .15 * heat, .11); s.connect(f).connect(g).connect(music); s.start(t, r()); s.stop(t + .2) } }
      tick++; nextBeat += len
      if (tick % 128 === 0) { tune = (tune + 1 + (r() * 3 | 0)) % TUNES.length; newPhrase() }
    }
  }

  let gullIn = 4
  return {
    start, get ready() { return ready }, get context() { return ac },
    set(v) { volume = {...volume, ...v}; apply() }, set muted(v) { muted = v; apply() }, get muted() { return muted },
    play: new Proxy(play, {get: (o, k) => (...a) => { if (ready && ac.state === 'running') o[k]?.(...a) }}),
    set mood(m) { mood = m },
    update(dt, s) {
      if (!ready || ac.state !== 'running') return
      const t = ac.currentTime, k = sat(s.speed / 62)
      windGain.gain.setTargetAtTime(s.paused ? .02 : .035 + .55 * k * k + (s.high ? .05 : 0), t, .08); wind.frequency.setTargetAtTime(230 + 720 * k, t, .1)
      rushGain.gain.setTargetAtTime(s.paused ? 0 : .22 * Math.pow(k, 3) + (s.diving ? .08 : 0), t, .1); rush.frequency.setTargetAtTime(900 + 1700 * k, t, .1)
      rainGain.gain.setTargetAtTime(s.storm * .10, t, .4); hum.gain.setTargetAtTime(s.paused ? .1 : .32 * (1 - sat(s.height / 130)), t, .4)
      // Winch pawl: clicks while line is being taken in.
      if (s.reeling > 1 && !s.paused) { ratchet += dt * s.reeling * 2.1; if (ratchet > 1) { ratchet %= 1; hiss(t, {type: 'highpass', from: 3200, d: .012, gain: .05, wet: 0}) } }
      gullIn -= dt; if (gullIn < 0) { gullIn = 3 + Math.random() * 9; if (!s.paused || s.menu) play.gull() }
      wantHeat = s.paused ? (s.menu ? .32 : .08) : clamp(.12 + k * .65 + (s.kinds || 0) * .06 + (mood !== 'free' ? .25 : 0), 0, 1)
      heat = damp(heat, wantHeat, wantHeat > heat ? 1.2 : .35, dt)
      if (volume.music > 0) band(); else nextBeat = t + .1
    }
  }
}
