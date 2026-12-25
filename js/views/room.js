import * as db from '../db.js'
// "My room": the room fills the page. Objects open their pages,
// one input sorts what you write, and "Decorate" lets you change the room piece by piece.

import { getState, subscribe, setRoom, add, todayISO, streak, pick, NOTE_COLORS, COVER_COLORS, setMood, MOODS, setField, setDiaryBook } from '../store.js'
import { drawRoom, roomTheme, seasonOf, timeOfDay, WALLS, FLOORS, WOODS, FABRICS, RUGS, STYLES, stylesFor, PET_COLORS, THEMES, THEME_PRESETS, DEFAULT_ROOM, GIFTS, giftSVG } from '../room.js'
import { $, esc, toast, moodFace } from '../ui.js'
import { kitPending, kitLoad } from '../kit.js'
import { plantGrowth } from '../habits.js'
import { guideCard, guideClick, guideTip, guideDecorated, newVisit } from '../guide.js'
import { weatherOn, turnOnWeather, turnOffWeather, currentWeather } from '../weather.js'
import { SOUNDS, play, stop, playing, getVolume, setVolume } from '../sounds.js'
import { openQuote } from '../quotes.js'
import { musicPlaying, openMusic, letterState, tapLetters, letterReminder, onThisDay, snowNow, noticeSnow, petAgeDays, petAgeText, moodWeek, openFocus, openVision, roomStory } from '../life.js'

// Normal mode: objects open pages.
const PAGES = { bed: ['diary', 'Diary'], shelf: ['books', 'Books'], board: ['notes', 'Notes'], desk: ['calendar', 'Calendar'] }

// Decorate mode: what you can change on each part of the room.
const PARTS = {
  bed: { name: 'Bed', options: [['Style', 'bedStyle', 'styles'], ['Bed colour', 'bedWood', WOODS], ['Blanket', 'blanket', FABRICS], ['Pet', 'pet', 'styles'], ['Pet colour', 'petColor', PET_COLORS], ['Pet name', 'petName', 'text']] },
  shelf: { name: 'Bookshelf', options: [['Style', 'shelfStyle', 'styles'], ['Colour', 'shelfWood', WOODS]] },
  desk: { name: 'Desk', options: [['Style', 'deskStyle', 'styles'], ['Colour', 'deskWood', WOODS]] },
  chair: { name: 'Chair', options: [['Style', 'chairStyle', 'styles'], ['Colour', 'chairColor', FABRICS]] },
  rug: { name: 'Rug', options: [['Colour', 'rug', RUGS]] },
  art: { name: 'Picture', options: [['Picture on the wall', 'art', 'styles']] },
  window: { name: 'Window', options: [['Your own view', 'windowPhoto', 'photo']] },
  walls: { name: 'Walls', options: [['Colour', 'wall', WALLS], ['Texture', 'wallStyle', 'styles']] },
  floor: { name: 'Floor', options: [['Colour', 'floor', FLOORS], ['Pattern', 'floorStyle', 'styles']] },
  lamp: { name: 'Lamp', options: [['Style', 'lampStyle', 'styles']] },
  plant: { name: 'Plant', options: [['Style', 'plantStyle', 'styles']] },
  vase: { name: 'Flowers', options: [['Flowers', 'vase', 'styles']] },
  clock: { name: 'Clock', options: [['Clock', 'clockStyle', 'styles']] },
  deco: { name: 'Wall decoration', options: [['Decoration', 'deco', 'styles']] },
}
// Every room has its own furniture; in each one you can change the colours of everything
const CAN = {
  bed: ['bedStyle', 'bedWood', 'blanket', 'pet', 'petColor', 'petName'], shelf: ['shelfStyle', 'shelfWood'], desk: ['deskStyle', 'deskWood'], chair: ['chairStyle', 'chairColor'],
  rug: ['rug'], art: ['art'], window: ['windowPhoto'], walls: ['wall'], floor: ['floor'],
  lamp: ['lampStyle'], plant: ['plantStyle'], vase: ['vase'], clock: ['clockStyle'], deco: ['deco'],
}
const canIn = (theme, id) => !(theme === 'seaside' && id === 'desk') && CAN[id] // the seaside studio has a wall calendar, not a desk
// Order matters: later ones sit on top, so furniture wins over walls and floor.
const DECOR_ORDER = ['window', 'deco', 'art', 'clock', 'rug', 'desk', 'chair', 'shelf', 'bed', 'plant', 'lamp', 'vase'] // small things last so they stay tappable

const swatchColor = (v) => v.c ?? v.l?.[0] ?? v.a ?? v.base ?? null

export function mount(el) {
  el.innerHTML = `
    <section class="room-page">
      <header class="room-top">
        <p class="room-hint" id="room-hint">Tap something in your room</p>
        <div class="room-actions" id="room-actions"></div>
      </header>
      <div class="room-stage">
        <div class="room" id="room"></div>
      </div>
      <aside class="decor" id="decor" hidden aria-live="polite"></aside>
      <div class="amb" id="amb" hidden></div>
      <dialog class="gallery" id="gallery" aria-labelledby="gallery-title"></dialog>
    </section>`

  const page = $('.room-page', el)
  let flash = ''
  let decorating = false
  let draft = null      // room settings while decorating; saved only with "Save"
  let part = null       // the part being changed

  const room = () => (decorating ? draft : getState().room)

  // the weather outside, when you turned it on
  let weather = null
  const getWeather = () => currentWeather().then((w) => { weather = w; noticeSnow(w); renderRoom(); renderTop() })
  getWeather()

  /* ---------- the room ---------- */

  // your own window view, kept in IndexedDB
  let windowPhoto = null
  db.get('dream:window').then((v) => { if (v) { windowPhoto = v; renderRoom() } })
  el.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-window-photo]')) return
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    try {
      const { src } = await db.shrinkImage(f, 1200)
      windowPhoto = src
      await db.set('dream:window', src)
      renderRoom(); renderPanel()
      toast('Your view is in the window')
    } catch (err) { toast(err.message) }
  })

  // book covers live in IndexedDB; read the ones the shelf shows, then draw again
  const covers = new Map()
  ;(async () => {
    const ids = getState().books.map((b) => b.id)
    for (const id of ids) covers.set(id, (await db.get('cover:' + id)) || null)
    if (ids.some((id) => covers.get(id))) renderRoom()
  })()

  // everything the room needs to draw itself (also used for the picture for stories)
  function roomOpts(s = getState(), today = todayISO(), list = null) {
    list = list || [...s.books].sort((a, b) => ((b.status === 'reading') - (a.status === 'reading')) || (b.createdAt || 0) - (a.createdAt || 0))
    return {
      windowPhoto,
      gifts: s.gifts || [],
      memories: (s.diaryBook.hearts || []).length,
      moods: Object.entries(s.moods || {}).filter(([d]) => d.slice(0, 7) === today.slice(0, 7)).sort().map(([, v]) => MOODS[v - 1].c),
      bookList: list.map((b) => ({ id: b.id, title: b.title, author: b.author, color: b.color, cover: covers.get(b.id)?.src })),
      room: room(),
      tod: timeOfDay(),
      weather,
      season: room().seasonal === 'off' ? null : seasonOf(),
      books: s.books.length,
      notes: s.notes.length,
      events: s.events.filter((e) => e.date === today).length,
      diaryToday: s.diaryDays.includes(today),
      leaves: 3 + streak() + plantGrowth().leaves,
      bloom: plantGrowth().bloom,
      selected: decorating ? part : null,
      music: musicPlaying(),
      firstSnow: snowNow(),
      letters: letterState(),
      mood: moodWeek(),
      petAge: petAgeDays(),
    }
  }

  function renderRoom() {
    const box = $('#room', el)
    if (!box) return // the page was closed
    queueMicrotask(() => { if (kitPending()) kitLoad().then(() => { if (el.isConnected) renderRoom() }) })
    const stage = $('.room-stage', el)
    if (stage) { if (decorating) stage.querySelector('.guide')?.remove(); else guideCard(stage) }
    const s = getState()
    const today = todayISO()
    // books you are reading now come first, so they stand with their covers out on the shelf
    const list = [...s.books].sort((a, b) => ((b.status === 'reading') - (a.status === 'reading')) || (b.createdAt || 0) - (a.createdAt || 0))
    const { svg, spots, shapes, bookSpots } = drawRoom(roomOpts(s, today, list))

    let overlay
    if (decorating) {
      const shape = (id, poly) => `<button class="spot shape ${part === id ? 'on' : ''}" data-part="${id}" aria-label="Change the ${PARTS[id].name.toLowerCase()}" style="clip-path:polygon(${poly})"></button>`
      const th = roomTheme(room().theme)
      overlay =
        shapes.floor.map((p) => shape('floor', p)).join('') +
        shapes.walls.map((p) => shape('walls', p)).join('') +
        DECOR_ORDER.map((id) => {
          const b = spots[id]
          if (!b || !canIn(th, id)) return '' // this room has no such part (no window in the Japanese room)
          return `<button class="spot decor-spot ${part === id ? 'on' : ''}" data-part="${id}" aria-label="Change the ${PARTS[id].name.toLowerCase()}"
            style="left:${b.l}%;top:${b.t}%;width:${b.w}%;height:${b.h}%"><span class="tag">${PARTS[id].name}</span></button>`
        }).join('')
    } else {
      const counts = { shelf: s.books.length, board: s.notes.length, desk: s.events.filter((e) => e.date === today).length, bed: '' }
      overlay = Object.entries(PAGES).map(([id, [view, label]]) => {
        const b = spots[id]
        if (!b) return ''
        return `<a class="spot ${flash === id ? 'flash' : ''}" href="#${view}" aria-label="Open ${label}"
          style="left:${b.l}%;top:${b.t}%;width:${b.w}%;height:${b.h}%">
          <span class="tag" style="${b.tx != null ? `left:${b.tx}%;top:${b.ty}%` : ''}">${label}${counts[id] ? `<b>${counts[id]}</b>` : ''}</span>
        </a>`
      }).join('')
    }
    if (!decorating && spots.gifts) overlay += spots.gifts.map((b, i) => { const g = s.gifts.slice(-3)[i]; return `<button class="pet-spot gift-spot" data-gift="${esc(g.id)}" style="left:${b.l}%;top:${b.t}%;width:${b.w}%;height:${b.h}%" aria-label="${esc(GIFTS[g.kind] || 'A gift')} from ${esc(g.from)}"></button>` }).join('')
    if (!decorating && spots.jar) overlay += `<button class="pet-spot jar-spot" data-jar style="left:${spots.jar.l}%;top:${spots.jar.t}%;width:${spots.jar.w}%;height:${spots.jar.h}%" aria-label="Mood jar: how are you today?"></button>`
    if (!decorating) {
      const btn = (b, attr, label, cls = '') => b ? `<button class="pet-spot ${cls}" ${attr} style="left:${b.l}%;top:${b.t}%;width:${b.w}%;height:${b.h}%" aria-label="${label}"></button>` : ''
      overlay += btn(spots.player, 'data-player', musicPlaying() ? 'Your music: change or stop it' : 'Record player: play your own music', 'player-spot')
      const L = letterState()
      overlay += btn(spots.letter, 'data-letter', L.ready ? 'A letter from your past self is ready' : 'Letters to future you', L.ready ? 'letter-spot ready' : 'letter-spot')
      const art = room().art, th = roomTheme(room().theme)
      if (art === 'vision') overlay += btn(spots.art, 'data-vision', 'Open your vision board', 'vision-spot')
      // any other picture on the wall gives you a quote of the day (the small rooms only when one hangs there)
      else if (art === 'quote' || (th !== 'seaside' && th !== 'pastel')) overlay += btn(spots.art, 'data-quote', 'Quote of the day', 'quote-spot')
      overlay += btn(spots.plant, 'data-habits', 'Your plant: your habits', 'plant-spot')
    }
    if (!decorating && spots.pet) {
      const pn = room().petName || (room().pet === 'dog' ? 'your dog' : 'your cat')
      overlay += `<button class="pet-spot" data-pet style="left:${spots.pet.l}%;top:${spots.pet.t}%;width:${spots.pet.w}%;height:${spots.pet.h}%" aria-label="Pet ${esc(pn)}"></button>`
    }
    if (!decorating) {
      // every book on the shelf shows its title and author when you point at it
      const byId = new Map(s.books.map((b) => [b.id, b]))
      overlay += bookSpots.map((b) => {
        const bk = byId.get(b.id)
        if (!bk) return ''
        const cv = covers.get(b.id)?.src
        return `<a class="book-spot" href="#books" style="left:${b.l}%;top:${b.t}%;width:${Math.max(b.w, 1.2)}%;height:${b.h}%" aria-label="${esc(bk.title)}${bk.author ? ' by ' + esc(bk.author) : ''}">
          <span class="book-tip">${cv ? `<img src="${cv}" alt="">` : `<i style="background:${bk.color || '#8E7CC3'}"></i>`}<span><b>${esc(bk.title)}</b>${bk.author ? `<em>${esc(bk.author)}</em>` : ''}${bk.status === 'reading' ? `<em class="tip-reading">Reading now${bk.pages ? ` · ${Math.round(((bk.page || 0) / bk.pages) * 100)}%` : ''}</em>` : bk.rating ? `<em class="tip-stars">${'★'.repeat(bk.rating)}</em>` : ''}</span></span></a>`
      }).join('')
    }
    box.innerHTML = svg + overlay
  }

  /* ---------- top bar ---------- */

  function renderTop() {
    $('#room-hint', el).textContent = decorating ? 'Tap anything in the room: the bed, lamp, clock, plant, flowers, walls… Each has its own styles' : 'Tap something in your room'
    $('#room-actions', el).innerHTML = decorating
      ? `<button class="ghost-dark" data-gallery>Change room</button><button class="ghost-dark" data-cancel>Cancel</button><button class="primary" data-save>Save</button>`
      : `<button class="decorate-btn" data-amb aria-expanded="${!$('#amb', el).hidden}" aria-label="Weather and sounds">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17 9.5a3.5 3.5 0 0 1 .5 7"/>${playing() ? '<path d="M12 13v7M12 13l3-1"/>' : ''}</svg>
          <span class="amb-label">${weather ? `${weather.temp}°` : playing() ? SOUNDS[playing()] : 'Ambience'}</span>
        </button>
        <button class="decorate-btn" data-focus title="Sit at your desk and focus">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M10 3h4"/></svg>
          <span class="amb-label">Focus</span>
        </button>
        <button class="decorate-btn icon-only" data-story title="A picture of your room for stories" aria-label="Save a picture of your room for stories">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M12 8v6M9.5 11.5L12 14l2.5-2.5"/></svg>
        </button>
        <button class="decorate-btn" data-gallery>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 10l9-6 9 6v10H3z"/><path d="M9 20v-6h6v6"/></svg>
          Rooms
        </button>
        <button class="decorate-btn" data-decorate>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19 3l2 2-9 9-3 1 1-3z"/><path d="M5 13c-2 0-3 2-3 4 0 1.5-1 2.5-1 2.5S3 21 5 21c3 0 4-2 4-4 0-2-2-4-4-4z"/></svg>
          Decorate
        </button>`
    page.classList.toggle('decorating', decorating)
    document.body.classList.toggle('decorating', decorating)
  }

  /* ---------- options for one part ---------- */

  function renderPanel() {
    const panel = $('#decor', el)
    page.classList.toggle('has-part', !!(decorating && part))
    if (!decorating || !part) { panel.hidden = true; return }
    const r = draft
    const rows = PARTS[part].options.filter(([, key]) => (CAN[part] || []).includes(key)).map(([label, key, list]) => {
      if (list === 'photo') {
        return `<section><p class="sub">Put a photo of a place you love outside the window: the sea, your city, mountains…</p>
          <div class="photo-row"><label class="primary small photo-pick">Choose a photo<input type="file" accept="image/*" class="sr-only" data-window-photo></label>
          ${windowPhoto ? '<button class="ghost-dark small" data-window-clear>Remove</button>' : ''}</div></section>`
      }
      if (list === 'text') {
        return `<section><h3>${label}</h3><input class="decor-input" data-set-text="${key}" maxlength="20" placeholder="Mochi" value="${esc(r[key] || '')}"></section>`
      }
      if (list === 'styles') {
        return `<section><h3>${label}</h3><div class="chips">${Object.entries(stylesFor(roomTheme(r.theme), key)).map(([id, name]) =>
          `<button class="chip ${r[key] === id ? 'on' : ''}" data-set="${key}" data-val="${id}" aria-pressed="${r[key] === id}">${esc(name)}</button>`).join('')}</div></section>`
      }
      return `<section><h3>${label}</h3><div class="swatches" role="radiogroup" aria-label="${label}">${Object.entries(list).map(([id, v]) => {
        const c = swatchColor(v)
        return `<button role="radio" aria-checked="${r[key] === id}" data-set="${key}" data-val="${id}" title="${esc(v.name)}" aria-label="${esc(v.name)}" class="sw ${c ? '' : 'none'}" style="--sw:${c || 'transparent'}"></button>`
      }).join('')}</div></section>`
    }).join('')
    panel.innerHTML = `
      <div class="decor-head"><h2>${PARTS[part].name}</h2><button class="icon-btn" data-done aria-label="Done with the ${PARTS[part].name.toLowerCase()}">×</button></div>
      <div class="decor-body">${rows}</div>`
    panel.hidden = false
  }

  function render() { renderTop(); renderRoom(); renderPanel() }

  /* ---------- weather and sounds ---------- */

  function renderAmb() {
    const box = $('#amb', el)
    box.innerHTML = `
      <section>
        <h3>Weather in the window</h3>
        <p class="sub">${weatherOn() ? (weather ? `Now: ${weather.name.toLowerCase()}, ${weather.temp}°C` : 'Looking at the sky…') : 'Show the real weather where you are: rain, snow, clouds or sun.'}</p>
        <button class="${weatherOn() ? 'ghost-dark' : 'primary'} small" data-weather>${weatherOn() ? 'Turn off' : 'Show my weather'}</button>
      </section>
      ${seasonOf() ? `<section>
        <h3>Seasonal decoration</h3>
        <p class="sub">${{ winter: 'A little Christmas tree with gifts', love: 'Heart balloons for Valentine’s', spring: 'A cherry blossom branch', summer: 'Sunflowers in a vase', autumn: 'Pumpkins and autumn leaves' }[seasonOf()]} in your room.</p>
        <button class="ghost-dark small" data-seasonal>${getState().room.seasonal === 'off' ? 'Show it' : 'Hide it'}</button>
      </section>` : ''}
      <section>
        <h3>Your music</h3>
        <p class="sub">${musicPlaying() ? 'Your music is playing on the record player.' : 'Play a song or playlist from Spotify, YouTube, Apple Music or SoundCloud.'}</p>
        <button class="${musicPlaying() ? 'ghost-dark' : 'primary'} small" data-music>${musicPlaying() ? 'Change the music' : 'Put on a record'}</button>
      </section>
      <section>
        <h3>Sounds</h3>
        <div class="chips">
          <button class="chip ${!playing() ? 'on' : ''}" data-sound="">Quiet</button>
          ${Object.entries(SOUNDS).map(([id, n]) => `<button class="chip ${playing() === id ? 'on' : ''}" data-sound="${id}" aria-pressed="${playing() === id}">${n}</button>`).join('')}
        </div>
        <label class="vol"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${getVolume()}" data-volume></label>
      </section>`
  }
  function toggleAmb(open = $('#amb', el).hidden) {
    $('#amb', el).hidden = !open
    if (open) renderAmb()
    renderTop()
  }
  document.addEventListener('pointerdown', function away(e) {
    if (!el.isConnected) return document.removeEventListener('pointerdown', away)
    const box = $('#amb', el)
    if (!box.hidden && !e.target.closest('#amb') && !e.target.closest('[data-amb]')) toggleAmb(false)
  })

  /* ---------- the mood jar ---------- */

  const jarDlg = document.createElement('dialog')
  jarDlg.className = 'sheet-dialog mood-dialog'
  el.appendChild(jarDlg)
  function openMoodJar() {
    const s = getState(), today = todayISO(), moods = s.moods || {}
    const d0 = new Date(); d0.setDate(1)
    const days = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate()
    const lead = (d0.getDay() + 6) % 7
    const cells = Array.from({ length: lead }, () => '<i class="mm-empty"></i>').join('') + Array.from({ length: days }, (_, i) => {
      const iso = today.slice(0, 8) + String(i + 1).padStart(2, '0'), v = moods[iso]
      return `<i class="mm-day ${iso === today ? 'today' : ''}" style="${v ? `--m:${MOODS[v - 1].c}` : ''}" title="${i + 1}${v ? ' · ' + MOODS[v - 1].name : ''}">${i + 1}</i>`
    }).join('')
    const mood = moods[today]
    jarDlg.innerHTML = `<div class="book-form">
      <h3>How are you today?</h3>
      <div class="mood-big">${MOODS.map((m) => `<button data-jar-mood="${m.v}" class="${mood === m.v ? 'on' : ''}" style="--m:${m.c}">${moodFace(m.v, m.c)}<span>${m.name}</span></button>`).join('')}</div>
      <p class="acc-label">${d0.toLocaleDateString('en-GB', { month: 'long' })}</p>
      <div class="mood-month"><b>M</b><b>T</b><b>W</b><b>T</b><b>F</b><b>S</b><b>S</b>${cells}</div>
      <div class="bf-actions"><span class="grow"></span><button class="primary" data-jar-close>Done</button></div></div>`
    if (!jarDlg.open) jarDlg.showModal()
  }
  jarDlg.addEventListener('click', (e) => {
    if (e.target === jarDlg || e.target.closest('[data-jar-close]')) return jarDlg.close()
    const m = e.target.closest('[data-jar-mood]')
    if (m) { setMood(todayISO(), Number(m.dataset.jarMood)); openMoodJar() }
  })

  /* ---------- gifts from friends ---------- */

  const giftDlg = document.createElement('dialog')
  giftDlg.className = 'sheet-dialog gift-dialog'
  el.appendChild(giftDlg)
  function openGift(id) {
    const g = (getState().gifts || []).find((x) => x.id === id)
    if (!g) return
    const name = GIFTS[g.kind] || 'A gift'
    const words = g.text && g.text !== name ? `<p class="gift-words">“${esc(g.text)}”</p>` : ''
    giftDlg.innerHTML = `<div class="book-form gift-card">
      <img class="gift-img" src="${'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(giftSVG(g.kind))}" alt="">
      <h3>${esc(name)} from ${esc(g.from)}</h3>${words}
      <p class="muted">${new Date(g.at || Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</p>
      <div class="bf-actions"><button class="ghost" data-gift-away="${esc(g.id)}">Put it away</button><span class="grow"></span><button class="primary" data-gift-close>Keep it here</button></div></div>`
    if (!giftDlg.open) giftDlg.showModal()
  }
  giftDlg.addEventListener('click', (e) => {
    if (e.target === giftDlg || e.target.closest('[data-gift-close]')) return giftDlg.close()
    const away = e.target.closest('[data-gift-away]')
    if (away) {
      setField({ gifts: (getState().gifts || []).filter((g) => g.id !== away.dataset.giftAway) })
      giftDlg.close()
      toast('Put away. Thank you for the gift!')
    }
  })

  /* ---------- choosing a whole room ---------- */

  const looks = {}
  const lookOf = (id) => {
    if (looks[id]) return looks[id]
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      drawRoom({ room: { ...DEFAULT_ROOM, ...THEME_PRESETS[id], theme: id, v: 2 }, tod: 'day', books: 8, notes: 3, events: 1, leaves: 7 }).svg
        .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '))
    // keep the picture only once its furniture is drawn; then show the rooms again
    if (kitPending()) kitLoad().then(() => { const g = $('#gallery', el); if (g && !g.hidden) openGallery() })
    else looks[id] = url
    return url
  }

  function openGallery() {
    const g = $('#gallery', el)
    const t0 = (decorating ? draft : getState().room).theme
    const now = roomTheme(t0)
    g.innerHTML = `
      <div class="gallery-head">
        <div><h2 id="gallery-title">Choose your room</h2><p>Each room has its own shape and furniture. You can still change the blanket, the picture, the window view and your pet.</p></div>
        <button class="icon-btn" data-close-gallery aria-label="Close">×</button>
      </div>
      <div class="gallery-list">${Object.entries(THEMES).map(([id, t]) => `
        <button class="room-card ${now === id ? 'on' : ''}" data-pick-room="${id}" aria-pressed="${now === id}">
          <span class="room-card-img"><img src="${lookOf(id)}" alt=""></span>
          <span class="room-card-text"><b>${esc(t.name)}</b><span>${esc(t.note)}</span></span>
          <span class="room-card-use">${now === id ? 'Your room now' : 'Move in'}</span>
        </button>`).join('')}
      </div>`
    g.showModal()
  }

  $('#gallery', el).addEventListener('click', (e) => {
    const g = $('#gallery', el)
    if (e.target === g || e.target.closest('[data-close-gallery]')) return g.close()
    const pick = e.target.closest('[data-pick-room]')
    if (!pick) return
    const id = pick.dataset.pickRoom
    if (decorating) { draft = { ...draft, ...THEME_PRESETS[id], theme: id, v: 2 }; renderRoom(); renderPanel() }
    else { setRoom({ ...THEME_PRESETS[id], theme: id, v: 2 }); renderRoom(); toast(`Welcome to your ${THEMES[id].name.toLowerCase()}`) }
    window.dispatchEvent(new CustomEvent('planner:track', { detail: { name: 'room', props: { theme: id } } }))
    g.close()
  })

  /* ---------- clicks ---------- */

  el.addEventListener('click', (e) => {
    const t = e.target
    if (t.closest('[data-decorate]')) { decorating = true; draft = { ...getState().room }; part = null; return render() }
    if (t.closest('[data-cancel]')) { decorating = false; draft = null; part = null; return render() }
    if (t.closest('[data-save]')) {
      setRoom(draft)
      guideDecorated()
      decorating = false; draft = null; part = null
      render()
      return toast('Your room is saved')
    }
    const p = t.closest('[data-part]')
    if (p) { part = p.dataset.part; return render() }
    if (t.closest('[data-done]')) { part = null; return render() }
    if (t.closest('[data-gallery]')) return openGallery()
    if (t.closest('[data-window-clear]')) { windowPhoto = null; db.del('dream:window'); renderRoom(); renderPanel(); return }
    if (guideClick(t)) return
    if (t.closest('[data-jar]')) return openMoodJar()
    if (t.closest('[data-player]') || t.closest('[data-music]')) { toggleAmb(false); return openMusic() }
    if (t.closest('[data-letter]')) return tapLetters()
    if (t.closest('[data-vision]')) return openVision()
    if (t.closest('[data-quote]')) return openQuote()
    if (t.closest('[data-habits]')) { location.hash = '#habits'; return }
    if (t.closest('[data-focus]')) return openFocus()
    if (t.closest('[data-story]')) return roomStory(roomOpts())
    const otd = t.closest('[data-otd]')
    if (otd) { if (otd.dataset.otd !== '') setDiaryBook({ spread: Math.floor(Number(otd.dataset.otd) / 2) }); location.hash = otd.dataset.otdGo; return }
    if (t.closest('[data-otd-x]')) { t.closest('.otd').remove(); try { localStorage.setItem('planner.otd', todayISO()) } catch {} ; return }
    const gf = t.closest('[data-gift]')
    if (gf) return openGift(gf.dataset.gift)
    if (t.closest('[data-amb]')) return toggleAmb()
    if (t.closest('[data-seasonal]')) { setRoom({ seasonal: getState().room.seasonal === 'off' ? 'on' : 'off' }); renderRoom(); renderAmb(); return }
    const snd = t.closest('[data-sound]')
    if (snd) { if (snd.dataset.sound) play(snd.dataset.sound); else stop(); renderAmb(); renderTop(); return }
    if (t.closest('[data-weather]')) {
      if (weatherOn()) { turnOffWeather(); weather = null; renderRoom(); renderAmb(); renderTop(); return }
      $('#amb .sub', el).textContent = 'Asking your browser where you are…'
      turnOnWeather().then((w) => { weather = w; renderRoom(); renderAmb(); renderTop(); window.dispatchEvent(new CustomEvent('planner:track', { detail: { name: 'weather_on' } })) })
        .catch((err) => { turnOffWeather(); toast(err.message); renderAmb() })
      return
    }
    const pt = t.closest('[data-pet]')
    if (pt) {
      // the pet is happy: a little hop, hearts, and a word
      const r = room(), name = r.petName || (r.pet === 'dog' ? 'Your dog' : 'Your cat')
      $('.room svg .pet-g', el)?.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-6px)' }, { transform: 'translateY(0)' }, { transform: 'translateY(-3px)' }, { transform: 'translateY(0)' }], { duration: 700, easing: 'ease-out' })
      for (let i = 0; i < 3; i++) {
        const h = document.createElement('span')
        h.className = 'pet-heart'
        h.textContent = '♥'
        h.style.left = 30 + i * 20 + '%'
        h.style.animationDelay = i * 0.15 + 's'
        pt.appendChild(h)
        setTimeout(() => h.remove(), 1600)
      }
      toast(`${r.pet === 'dog' ? `${name} wags happily` : `${name} purrs`}. ${petAgeText(r.petName || (r.pet === 'dog' ? 'your dog' : 'your cat'), r.pet === 'dog')}`)
      return
    }
    const opt = t.closest('[data-set]')
    if (opt && decorating) { draft = { ...draft, [opt.dataset.set]: opt.dataset.val }; renderRoom(); renderPanel() }
  })

  el.addEventListener('input', (e) => {
    if (e.target.matches('[data-volume]')) return setVolume(Number(e.target.value))
    const k = e.target.dataset?.setText
    if (k && decorating) { draft = { ...draft, [k]: e.target.value.trim() }; renderRoom() }
  })

  render()
  newVisit()
  const tipTimer = setTimeout(guideTip, 2200)
  letterReminder()
  // a memory from a year, half a year or a month ago
  let seen = ''
  try { seen = localStorage.getItem('planner.otd') } catch {}
  if (seen !== todayISO()) onThisDay().then((m) => {
    if (!m || !el.isConnected) return
    const go = m.kind === 'page' ? 'diary' : m.kind === 'note' ? 'notes' : m.kind === 'book' ? 'books' : 'diary'
    const card = document.createElement('div')
    card.className = 'otd'
    card.innerHTML = `<button class="otd-main" data-otd="${m.kind === 'page' ? m.page : ''}" data-otd-go="${go}"><span class="otd-kicker">✦ ${esc(m.label)} today</span>
      <span class="otd-text">${m.kind === 'page' ? 'You wrote: ' : m.kind === 'note' ? 'You noted: ' : ''}${m.kind === 'page' || m.kind === 'note' ? `“${esc(m.text)}”` : esc(m.text)}</span></button>
      <button class="otd-x" data-otd-x aria-label="Hide">×</button>`
    $('.room-stage', el)?.appendChild(card)
  })
  const onMusic = () => { renderRoom(); if (!$('#amb', el).hidden) renderAmb(); renderTop() }
  window.addEventListener('planner:music', onMusic)
  const off = subscribe(renderRoom)
  const tick = setInterval(() => { renderRoom(); getWeather() }, 5 * 60 * 1000)
  return () => { off(); clearInterval(tick); clearTimeout(tipTimer); document.querySelectorAll('.tip, .tip-ring').forEach((n) => n.remove()); window.removeEventListener('planner:music', onMusic); document.body.classList.remove('decorating') }
}
