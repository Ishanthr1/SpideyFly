import {flagURL} from './flags.js'
import {RIGS} from './hero.js'
import {ROUTES, layout} from './routes.js'
import {clock} from './post.js'
import {TRICKS} from './motion.js'
import {MOVES} from './hoist.js'
import {HOURS, HOUR_ORDER} from './view.js'

const $ = s => document.querySelector(s)
const img = id => `<img src="${flagURL(id)}" alt="">`
const pips = (n, of = 3) => `<span class="pips" aria-label="${n} of ${of}">${Array.from({length: of}, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`
const MEDALS = ['No medal', 'Bronze', 'Silver', 'Gold']
const keycaps = s => s.replace(/\{([^}]+)\}/g, '<kbd>$1</kbd>')

export function makeUI(game) {
  const {save, sound} = game, sheet = $('#sheet'), hoist = $('#hoist'), card = $('#card'), lesson = $('#lesson'), word = $('#word'), toast = $('#toast'), tail = $('#tail')
  let open = null, opener = null
  const band = ids => { const c = document.createElement('canvas'); c.width = 60 * ids.length; c.height = 44; const g = c.getContext('2d'); ids.forEach((id, i) => { const im = new Image(); im.onload = () => { g.drawImage(im, i * 60, 0, 60, 44); g.fillStyle = '#111319'; g.fillRect(i * 60 + 57, 0, 3, 44); const b = sheet.querySelector('.band'); if (b) b.style.backgroundImage = `url(${c.toDataURL()})` }; im.src = flagURL(id) }) }

  const ENTRIES = [
    ['free', 'H', 'Free line', 'The whole town, no clock. 24 lanterns to find'], ['post', 'M', 'Parcel post', 'Six timed rounds'], ['watch', 'U', 'Magpie watch', 'Six waves and an airship'],
    ['rigs', 'R', 'Rigging', 'Six outfits, each a little different'], ['learn', 'P', 'Learn the ropes', 'Eight short lessons', 1], ['settings', 'E', 'Settings', '', 1], ['manual', 'T', 'Manual', '', 1], ['credits', 'S', 'Credits', '', 1]]
  function menu() {
    hoist.innerHTML = ENTRIES.map(([id, flag, name, note, small], i) => `<button data-go="${id}" class="${small ? 'small' : ''}" style="--i:${i}">${img(flag)}<span>${name}</span>${note ? `<em>${note}</em>` : ''}</button>`).join('')
    refreshTail()
  }
  function refreshTail() { const s = save.data.settings; tail.innerHTML = `<button data-go="hour"><b>Hour</b>${HOURS[s.hour].label}</button><button data-go="weather"><b>Weather</b>${s.storm ? 'Rain' : 'Clear'}</button><button class="hide" data-go="mute"><b>Sound</b>${sound.muted ? 'Off' : 'On'}</button>` }

  function show(id, title, flags, body, {kind = '', close = true, shutLabel = 'Close'} = {}) {
    if (!open) opener = document.activeElement
    open = id; word.classList.remove('show'); sheet.className = kind; sheet.hidden = false; sheet.style.animation = 'none'; void sheet.offsetWidth; sheet.style.animation = ''
    sheet.innerHTML = `<div class="band"></div><header><h2>${title}</h2>${close ? `<button class="shut" data-go="shut">${shutLabel}</button>` : ''}</header><div class="body">${body}</div>`
    band(flags); (sheet.querySelector('.body button:not([disabled])') || sheet.querySelector('button'))?.focus({preventScroll: true})
    for (const b of hoist.children) b.classList.toggle('on', b.dataset.go === id)
  }
  function hide() { if (!open) return; open = null; sheet.hidden = true; for (const b of hoist.children) b.classList.remove('on'); opener?.focus?.({preventScroll: true}) }

  const sheets = {
    post() {
      show('post', 'Parcel post', 'MXCLD'.split(''), `<p>Fly through every hoop in order. Yellow is next, white is after that.</p><div class="rows" style="margin-top:14px">${ROUTES.map(r => { const best = save.data.posts[r.id], l = layout(r); return `<button class="row" data-post="${r.id}">${img(r.flag)}<span><strong>${r.name}</strong><small>${r.note}</small></span><span class="right">${pips(best?.medal || 0)}<small>${best ? 'Best ' + clock(best.time) : 'Gold ' + clock(l.gold)}</small></span></button>` }).join('')}</div>`)
    },
    rigs() {
      const marks = save.marks
      show('rigs', 'Rigging', 'RKYNO'.split(''), `<p>You have <strong>${marks} mark${marks === 1 ? '' : 's'}</strong>. Lanterns, medals and waves held each earn them.</p><div class="rows" style="margin-top:14px">${RIGS.map(r => { const locked = marks < r.price, on = save.data.rig === r.id, c = r.tint.map(t => '#' + t.toString(16).padStart(6, '0'))
        return `<button class="row ${on ? 'on' : ''}" data-rig="${r.id}" ${locked ? 'disabled' : ''}><svg width="52" height="42" viewBox="0 0 52 42" aria-hidden="true"><path fill="${c[0]}" d="M0 0h52v42H0z"/><path fill="${c[1]}" d="M0 0h52v13L26 21 0 13z"/><path fill="${c[2]}" d="M0 32h52v4H0z"/><path fill="${c[3]}" d="M0 36h52v6H0z"/><path fill="${c[6]}" d="M15 4h9v5h-9zM28 4h9v5h-9z"/></svg><span><strong>${r.name}</strong><small>${r.note}</small></span><span class="right"><small>${on ? 'Wearing' : locked ? r.price + ' marks' : 'Wear'}</small></span></button>` }).join('')}</div>`)
    },
    settings() {
      const s = save.data.settings, slide = (k, name, min, max, step) => `<label class="setting"><span>${name}</span><input type="range" data-set="${k}" min="${min}" max="${max}" step="${step}" value="${s[k]}"></label>`
      const pick = (k, name, list) => `<div class="setting"><span>${name}</span><div class="pick" role="group" aria-label="${name}">${list.map(([v, l]) => `<button data-pick="${k}" data-value='${JSON.stringify(v)}' class="${s[k] === v ? 'on' : ''}" aria-pressed="${s[k] === v}">${l}</button>`).join('')}</div></div>`, yn = [[true, 'On'], [false, 'Off']]
      show('settings', 'Settings', 'EJWQB'.split(''), `<h3 style="margin-top:4px">Picture</h3>${pick('quality', 'Quality', [['low', 'Low'], ['medium', 'Mid'], ['high', 'High'], ['ultra', 'Ultra']])}${slide('resolution', 'Resolution', .5, 1, .05)}${pick('adaptive', 'Hold frame rate', yn)}${pick('blur', 'Speed blur', yn)}${slide('fov', 'Field of view', 54, 84, 1)}${slide('shake', 'Camera shake', 0, 1, .05)}
        <h3>Sound</h3>${slide('volume', 'Master', 0, 1, .05)}${slide('music', 'Music', 0, 1, .05)}${slide('effects', 'Effects', 0, 1, .05)}
        <h3>Controls</h3>${slide('sensitivity', 'Look speed', .3, 2.5, .05)}${pick('invert', 'Invert look', yn)}${pick('follow', 'View follows your path', [[1, 'On'], [0, 'Off']])}
        <div class="go"><button class="alt" data-go="${game.playing ? 'pause' : 'shut'}">Done</button></div>`)
    },
    manual() {
      const k = (a, b) => `<dt>${keycaps(a)}</dt><dd>${b}</dd>`
      show('manual', 'Manual', 'TVPGK'.split(''), `<p>Tern carries a winch on each arm. Throw a line at anything taller than you, ride it down, and let go while you are still rising. The higher you dive from, the faster you leave.</p>
        <h3>Keyboard and mouse</h3><dl class="keys">${k('{W} {A} {S} {D}', 'Steer, on foot and in the air')}${k('{Shift} or {left mouse}', 'Hold a line. On foot, Shift sprints')}${k('{Space}', 'Jump. Hold to load a bigger one. Also leaps off a line, kicks off a wall')}${k('{E} or {right mouse}', 'Hook the white diamond: a perch, or a Magpie')}${k('{Space} on arrival', 'Catapult off a perch')}${k('{Q}', 'Throw two lines and pull')}${k('{C}', 'Dive')}${k('{F} + direction', 'Fly a trick')}${k('{R}', 'Back to a rooftop')}${k('{N} {O}', 'Hour, weather')}${k('{V} {M}', 'Hide the display, mute')}${k('{P} or {Esc}', 'Pause')}</dl>
        <h3>Gamepad</h3><dl class="keys">${k('{RT}', 'Line')}${k('{A} {B} {X} {Y}', 'Jump, dive, hook, trick')}${k('{RB}', 'Pull')}</dl>
        <h3>The hoist</h3><p>Each move in the air sends up a flag. Different flags raise the multiplier, up to nine. Land cleanly to be paid. Land in the middle of a trick, or in the harbour, and the hoist is lost.</p>
        <div class="rows" style="margin-top:12px">${TRICKS.map(t => `<div class="row" style="grid-template-columns:52px 1fr auto">${img(MOVES[t.id].flag)}<strong>${t.name}</strong><span class="right">${{left: 'F + A', right: 'F + D', back: 'F + S', front: 'F + W', none: 'F', high: 'F while rising fast', dive: 'F in a dive'}[t.key]}</span></div>`).join('')}</div>
        <div class="go"><button class="alt" data-go="${game.playing ? 'pause' : 'shut'}">Done</button></div>`, {kind: 'wide'})
    },
    credits() {
      show('credits', 'Credits', 'SIFZA'.split(''), `<p>Halyard, its town, its courier, its music and its sounds were made for this project. Every model, texture and tune is generated by the code in the repository.</p>
        <h3>Engineering reference</h3><p><strong>AEGIS by Mnilax</strong>. Halyard follows the way AEGIS is put together: swept-capsule collision, offline-baked models, a blended pose rig, a single offline file. It shares none of its art and is not endorsed by its author.<br><a href="https://github.com/Mnilax/aegis" target="_blank" rel="noopener">github.com/Mnilax/aegis</a> and <a href="https://x.com/mnilax" target="_blank" rel="noopener">x.com/mnilax</a></p>
        <h3>Libraries and type</h3><p>three.js (MIT). esbuild (MIT). Dela Gothic One by artakana and Familjen Grotesk by Familjen STHLM AB, both under the SIL Open Font License. The flags are the International Code of Signals.</p>
        <div class="go"><button class="alt" data-go="shut">Done</button></div>`)
    },
    pause() {
      const s = save.data.stats
      show('pause', game.mode === 'watch' ? 'Watch on hold' : game.mode === 'post' ? 'Round on hold' : 'Hove to', 'DCQJB'.split(''), `<div class="tally"><div><b>${game.hoist.total.toLocaleString('en-US')}</b><span>Points this run</span></div><div><b>${save.data.lanterns.length}/24</b><span>Lanterns</span></div><div><b>${Math.round(s.topSpeed * 1.944)} kn</b><span>Fastest ever</span></div><div><b>${(s.distance / 1000).toFixed(1)} km</b><span>Travelled</span></div></div>
        <div class="go"><button data-go="resume">Carry on</button>${game.mode === 'post' || game.mode === 'watch' ? '<button data-go="again">Start again</button>' : '<button data-go="reset">Back to a roof</button>'}</div><div class="go" style="margin-top:8px"><button class="alt" data-go="settings">Settings</button><button class="alt" data-go="manual">Manual</button><button class="alt" data-go="leave">Main menu</button></div>`, {kind: 'mid', close: false})
    }
  }
  function postDone(r) {
    const next = ROUTES[(ROUTES.findIndex(x => x.id === r.route.id) + 1) % ROUTES.length]
    show('done', r.route.name, [r.route.flag, 'X', 'Y', 'R', 'N'], `<div class="medal m${r.medal}">${img(['N', 'E', 'K', 'Y'][r.medal])}<span><b>${MEDALS[r.medal]}</b>${r.record ? 'A new best' : 'Best ' + clock(r.best)}</span></div><div class="tally"><div><b>${clock(r.time)}</b><span>Your time</span></div><div><b>${clock(r.layout.gold)}</b><span>Gold</span></div><div><b>${clock(r.layout.silver)}</b><span>Silver</span></div><div><b>${clock(r.layout.bronze)}</b><span>Bronze</span></div></div><div class="go"><button data-go="again">Again</button><button data-post="${next.id}">${next.name}</button><button class="alt" data-go="leave">Main menu</button></div>`, {kind: 'mid', close: false})
  }
  function watchDone(r) {
    show('done', r.won ? 'The post gets through' : 'Shot down', 'UVWLO'.split(''), `<p>${r.won ? 'The Collector is on the harbour floor and the parcels are on their way.' : r.wave > 6 ? 'You reached the airship. Its engines take a dive to break quickly.' : `Wave ${r.wave} got the better of you.`}</p><div class="tally"><div><b>${r.won ? 'All' : r.wave - 1}</b><span>Waves held</span></div><div><b>${r.kills}</b><span>Magpies down</span></div><div><b>${clock(r.time).slice(0, -3)}</b><span>Time</span></div><div><b>${game.hoist.total.toLocaleString('en-US')}</b><span>Points</span></div></div><div class="go"><button data-go="again">Again</button><button class="alt" data-go="leave">Main menu</button></div>`, {kind: 'mid', close: false})
  }
  function schoolDone() { show('done', 'You know the ropes', 'PHAYR'.split(''), `<p>Next, try a Milk round against the clock, or go and look for lanterns. There is one at the very top of the Strand bridge.</p><div class="go"><button data-post="milk">Milk round</button><button data-go="free">Free line</button><button class="alt" data-go="leave">Main menu</button></div>`, {kind: 'mid', close: false}) }

  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.closest('#touch')) return
    sound.start(); const d = b.dataset
    if (d.go) { sound.play[d.go === 'shut' || d.go === 'leave' ? 'back' : 'select'](); if (sheets[d.go] && d.go !== 'pause') sheets[d.go](); else if (d.go === 'shut') { if (game.playing) sheets.pause(); else hide() } else if (d.go === 'pause') sheets.pause(); else game.command(d.go) }
    else if (d.post) { sound.play.select(); game.begin('post', d.post) }
    else if (d.rig) { sound.play.select(); game.wear(d.rig); sheets.rigs(); sheet.querySelector(`[data-rig="${d.rig}"]`)?.focus() }
    else if (d.pick) { sound.play.tick(); save.data.settings[d.pick] = JSON.parse(d.value); for (const x of b.parentNode.children) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) } game.settings(d.pick) }
  })
  document.addEventListener('input', e => { const k = e.target.dataset?.set; if (k) { save.data.settings[k] = +e.target.value; game.settings(k) } })
  document.addEventListener('pointerover', e => { if (e.pointerType === 'mouse' && e.target.closest('#hoist button,.row,.go button')) sound.play.tick() })
  // Arrow keys and the gamepad walk whichever list is in front.
  function move(step) { const list = [...(open ? sheet : $('#menu')).querySelectorAll('button:not([disabled]),input')].filter(x => x.offsetParent); if (!list.length) return; const i = list.indexOf(document.activeElement); list[(i + step + list.length) % list.length].focus(); sound.play.tick() }
  addEventListener('keydown', e => { if (game.running || e.target.type === 'range' && /Left|Right/.test(e.key)) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1) } })

  let wordTimer = 0, cardWas = ''
  return {
    menu, refreshTail, hide, show: id => sheets[id]?.(), get open() { return open }, postDone, watchDone, schoolDone,
    pad(i) { if (i === 12) move(-1); else if (i === 13) move(1); else if (i === 0) document.activeElement?.click?.(); else if (i === 1) { if (open === 'done') game.command('leave'); else if (open === 'pause') game.command('resume'); else if (open) { if (game.playing) sheets.pause(); else hide() } } },
    word(main, sub = '', seconds = 1.5) { word.innerHTML = main + (sub ? `<small>${sub}</small>` : ''); word.style.setProperty('--t', seconds + 's'); word.classList.remove('show'); void word.offsetWidth; word.classList.add('show'); clearTimeout(wordTimer); wordTimer = setTimeout(() => word.classList.remove('show'), seconds * 1000 + 80) },
    toast(s, flag) { const d = document.createElement('div'); d.innerHTML = img(flag) + `<span>${s}</span>`; toast.append(d); while (toast.children.length > 3) toast.firstChild.remove(); setTimeout(() => d.remove(), 2650) },
    card(flag, title, sub) { if (!flag) { if (!card.hidden) card.hidden = true; cardWas = ''; return } const key = flag + sub; card.hidden = false; if (key !== cardWas) { cardWas = key; card.innerHTML = `${img(flag)}<div><strong></strong><small>${sub}</small></div>` } const t = card.querySelector('strong'); if (t.textContent !== title) t.textContent = title },
    lesson(l, n, of, i, device) { if (!l) { lesson.hidden = true; return } lesson.hidden = false; const how = keycaps(device === 'pad' ? l.pad : device === 'touch' ? l.touch : l.keys); lesson.className = n >= of ? 'done' : ''; lesson.innerHTML = `<div class="n">${i + 1}</div><div class="t"><strong>${l.title}${of > 1 ? pips(n, of) : ''}</strong>${n >= of ? 'Good' : how}</div>` }
  }
}
