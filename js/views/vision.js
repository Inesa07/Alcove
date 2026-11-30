// The vision board: a wooden board with a sheet of paper in it. On the paper you put
// pictures, notes, words and stickers anywhere you like, like on a diary page:
// drag to move, pull the corner to resize, the round handle to turn.
// You can have a few boards (for example "2027" or "Travel"). When a dream comes true, you stamp it.

import * as db from '../db.js'
import { setRoom, getState, todayISO, uid } from '../store.js'
import { $, $$, esc, toast } from '../ui.js'
import { STICKERS, sticker } from '../stickers.js'
import { takeFind } from '../search.js'

export const BKEY = 'vboards'
const OLD_KEY = 'vision' // the first vision board kept a plain list of cards
const PAPERS = { cream: ['Cream', '#FBF5E9'], kraft: ['Kraft', '#E3CBA5'], pink: ['Rose', '#F8E4E6'], sky: ['Sky', '#E3EEF6'], mint: ['Mint', '#E4F0E4'], dots: ['Dotted', '#FBF8F2'] }
const NOTE_COLORS = ['#FBE7A6', '#F7CFD9', '#CFE4F5', '#D8EBD9', '#E6DCF5', '#FFFFFF']
const FONTS = ['hand', 'cut', 'serif'] // handwriting, cut from a magazine, elegant
const track = (name, props) => window.dispatchEvent(new CustomEvent('planner:track', { detail: { name, props } }))
const tilt = () => Math.round((Math.random() * 8 - 4) * 10) / 10

// the old list of cards becomes a board with the cards laid out in rows
function fromOld(list) {
  const items = (list || []).map((o, i) => {
    const x = 5 + (i % 6) * 15.5, y = 6 + Math.floor(i / 6) * 42
    return o.type === 'photo'
      ? { id: o.id, type: 'photo', src: o.src, x, y, w: 13, rot: o.rot || 0, done: o.done, ratio: 1 }
      : { id: o.id, type: 'note', text: o.text, color: o.color || NOTE_COLORS[0], x, y, w: 13, rot: o.rot || 0, done: o.done }
  })
  return { boards: [{ id: uid(), name: 'My dreams', paper: 'cream', items }], cur: 0 }
}

export async function loadBoards() {
  let data = await db.get(BKEY)
  if (!data) {
    data = fromOld(await db.get(OLD_KEY))
  }
  if (!data.boards?.length) data = fromOld([])
  return data
}

// the words on every board, for the search
export function boardText(it) { return it.text || '' }

export function mount(el) {
  let data = null
  let selected = null
  let action = null
  let pop = null
  let mine = []
  let gone = false
  db.get('mystickers').then((v) => { mine = v || [] })

  const board = () => data.boards[Math.min(data.cur, data.boards.length - 1)]
  const find = (id) => board().items.find((i) => i.id === id)
  let saveTimer = null
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => db.set(BKEY, data), 250) }

  /* ---------- drawing ---------- */

  function itemHTML(it) {
    const style = `left:${it.x}%;top:${it.y}%;width:${it.w}%;--rot:${it.rot || 0}deg${it.color ? `;--c:${it.color}` : ''}`
    let inner = ''
    if (it.type === 'photo') inner = `<figure class="vpl-photo"><img src="${it.src}" alt="${esc(it.text || 'A picture')}" draggable="false" style="aspect-ratio:${1 / (it.ratio || 1)}"><span class="tape" aria-hidden="true"></span></figure>`
    if (it.type === 'note') inner = `<div class="vpl-note"><span class="vb-pin" data-grip aria-hidden="true"></span><div class="text" data-text spellcheck="true" role="textbox" aria-label="Note"></div></div>`
    if (it.type === 'text') inner = `<span class="grip" data-grip aria-hidden="true"></span><div class="text font-${it.font || 'hand'}" data-text spellcheck="true" role="textbox" aria-label="Words"></div>`
    if (it.type === 'sticker') inner = it.src ? `<img class="my-sticker" src="${it.src}" alt="Sticker" draggable="false">` : sticker(it.sticker)
    const canDone = it.type === 'photo' || it.type === 'note'
    return `<div class="item vpl-item item-${it.type} ${selected === it.id ? 'selected' : ''} ${it.done ? 'done' : ''}" data-id="${it.id}" style="${style}">
      ${inner}
      ${it.done ? '<span class="vb-stamp" aria-hidden="true">Came true</span>' : ''}
      <button class="item-del" data-del aria-label="Remove">×</button>
      <span class="item-size" data-resize aria-hidden="true"></span>
      <span class="item-rot" data-rotate title="Turn" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/></svg></span>
      <span class="vpl-acts">${canDone ? `<button data-done aria-pressed="${!!it.done}">${it.done ? '✓ Came true' : '✓ It came true'}</button>` : ''}${it.type === 'note' ? '<button data-recolor aria-label="Another colour"><i style="background:var(--c)"></i></button>' : ''}${it.type === 'text' ? '<button data-font aria-label="Another style">Aa</button>' : ''}</span>
    </div>`
  }

  function render() {
    if (gone || !data) return
    const b = board()
    const all = data.boards.flatMap((x) => x.items).filter((i) => i.type === 'photo' || i.type === 'note')
    const done = all.filter((i) => i.done).length
    const onWall = getState().room?.art === 'vision'
    el.innerHTML = `<section class="vision-page">
      <header class="page-head vp-head"><div><h2>Vision board</h2>
        <p>Pictures, notes and stickers of the life you want. When a dream comes true, stamp it.</p></div>
        <div class="vp-side">${all.length ? `<div class="vp-stats"><b>${all.length}</b><span>${all.length === 1 ? 'dream' : 'dreams'}</span><b>${done}</b><span>came true</span></div>` : ''}
          <p class="vp-wall">${onWall ? 'On the wall in your room ✦ <a href="#room">See it</a>' : '<button class="link-btn" data-wall>Hang it on my room wall</button>'}</p></div>
      </header>

      <div class="vp-bar"><div class="vp-tabs" role="tablist" aria-label="Your boards">
        ${data.boards.map((x, i) => `<button role="tab" class="vp-tab" aria-selected="${x === b}" data-board="${i}">${esc(x.name)}</button>`).join('')}
        <button class="vp-tab vp-new" data-new-board aria-label="New board">＋ New board</button>
      </div>

      <div class="vp-tools" role="toolbar" aria-label="Add to your board">
        <label class="vp-tool"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg><span>Picture</span><input type="file" accept="image/*" multiple class="sr-only" data-photo></label>
        <button class="vp-tool" data-add="note"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/></svg><span>Note</span></button>
        <button class="vp-tool" data-add="text"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 6h14M12 6v13M9 19h6"/></svg><span>Words</span></button>
        <button class="vp-tool" data-pop="stickers" aria-expanded="${pop === 'stickers'}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/></svg><span>Stickers</span></button>
        <button class="vp-tool" data-pop="paper" aria-expanded="${pop === 'paper'}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg><span>Paper</span></button>
        ${pop ? `<div class="popover vp-pop" role="dialog" aria-label="${pop === 'stickers' ? 'Stickers' : 'Board'}">${popHTML()}</div>` : ''}
      </div></div>

      <div class="vp-stage"><div class="vp-frame">
        <div class="vp-paper paper-${b.paper}" style="--paper:${(PAPERS[b.paper] || PAPERS.cream)[1]}" data-sheet>
          ${b.items.map(itemHTML).join('')}
          ${b.items.length ? '' : '<p class="vp-empty">Add pictures, notes and stickers<br>of the life you want ✦</p>'}
        </div>
      </div></div>

    </section>`
    // the words go in as plain text, so nothing typed can break the page
    for (const it of b.items) {
      const t = el.querySelector(`[data-id="${it.id}"] [data-text]`)
      if (t) { t.textContent = it.text || ''; if (selected === it.id) t.contentEditable = 'true' }
    }
  }

  function popHTML() {
    if (pop === 'stickers') return `<p class="pop-title">Stickers</p><div class="sticker-grid">${Object.keys(STICKERS).map((n) => `<button data-sticker="${n}" aria-label="${n} sticker" title="${n}">${sticker(n)}</button>`).join('')}</div>
      ${mine.length ? `<p class="pop-title">My own stickers</p><div class="sticker-grid mine">${mine.map((m) => `<span class="my-st"><button data-my-sticker="${m.id}" aria-label="Your sticker"><img src="${m.src}" alt=""></button></span>`).join('')}</div>` : '<p class="pop-note">Your own stickers, made in the diary, show up here too.</p>'}`
    const b = board()
    return `<p class="pop-title">Board name</p><input class="field" data-board-name maxlength="30" value="${esc(b.name)}">
      <p class="pop-title">Paper</p><div class="vp-papers">${Object.entries(PAPERS).map(([k, [name, c]]) => `<button class="vp-paper-pick paper-${k} ${b.paper === k ? 'on' : ''}" data-paper="${k}" style="--paper:${c}" aria-pressed="${b.paper === k}"><i></i><span>${name}</span></button>`).join('')}</div>
      ${data.boards.length > 1 ? '<button class="link-btn danger" data-del-board>Delete this board</button>' : ''}`
  }

  /* ---------- adding ---------- */

  // how tall a thing is, in % of the paper's height (the paper is 16:9)
  const tall = (it) => it.w * (16 / 9) * (it.type === 'photo' ? (it.ratio || 1) * 0.9 + 0.2 : it.type === 'note' ? 0.75 : it.type === 'text' ? 0.3 : 1)
  // the freest place on the paper, so new things do not land on top of others
  function spot(it) {
    const h = tall(it), others = board().items
    let best = [], score = Infinity
    for (let y = 4; y <= 96 - h; y += 4) for (let x = 3; x <= 97 - it.w; x += 4) {
      let o = 0
      for (const b of others) {
        const bh = tall(b)
        o += Math.max(0, Math.min(x + it.w, b.x + b.w) - Math.max(x, b.x)) * Math.max(0, Math.min(y + h, b.y + bh) - Math.max(y, b.y))
      }
      // a little pull towards the middle
      o += (Math.abs(x + it.w / 2 - 50) + Math.abs(y + h / 2 - 50)) * 0.15
      if (o < score - 1) { score = o; best = [{ x, y }] } else if (Math.abs(o - score) <= 1) best.push({ x, y })
    }
    return best.length ? best[Math.floor(Math.random() * best.length)] : { x: 40, y: 40 }
  }
  function add(it) {
    const full = { id: uid(), rot: tilt(), ...it }
    Object.assign(full, spot(full))
    board().items.push(full)
    selected = full.id
    pop = null
    save(); render()
    track('vision_added', { type: it.type })
    if (it.type === 'note' || it.type === 'text') {
      const t = el.querySelector(`[data-id="${full.id}"] [data-text]`)
      t?.focus()
    }
  }

  async function addPhotos(files) {
    let i = 0
    for (const f of files) {
      try {
        const { src, ratio } = await db.shrinkImage(f, 900)
        add({ type: 'photo', src, ratio: ratio || 1, w: 18 })
        i++
      } catch (err) { toast(err.message) }
    }
    if (i) toast(i === 1 ? 'Pinned. Drag it where you like ✦' : `${i} pictures pinned ✦`)
  }

  /* ---------- clicks ---------- */

  el.addEventListener('click', (e) => {
    const t = e.target
    const tab = t.closest('[data-board]')
    if (tab) { data.cur = Number(tab.dataset.board); selected = null; pop = null; save(); return render() }
    if (t.closest('[data-new-board]')) {
      data.boards.push({ id: uid(), name: `Board ${data.boards.length + 1}`, paper: Object.keys(PAPERS)[data.boards.length % 6], items: [] })
      data.cur = data.boards.length - 1; selected = null; pop = 'paper'
      save(); render(); $('[data-board-name]', el)?.select()
      return
    }
    const ad = t.closest('[data-add]')
    if (ad) {
      if (ad.dataset.add === 'note') return add({ type: 'note', text: '', color: NOTE_COLORS[board().items.filter((i) => i.type === 'note').length % 5], w: 14 })
      return add({ type: 'text', text: '', font: 'hand', w: 24, rot: 0 })
    }
    const pp = t.closest('[data-pop]')
    if (pp) { pop = pop === pp.dataset.pop ? null : pp.dataset.pop; return render() }
    const st = t.closest('[data-sticker]')
    if (st) return add({ type: 'sticker', sticker: st.dataset.sticker, w: 8 })
    const ms = t.closest('[data-my-sticker]')
    if (ms) { const m = mine.find((x) => x.id === ms.dataset.mySticker); if (m) add({ type: 'sticker', src: m.src, w: 10 }); return }
    const pa = t.closest('[data-paper]')
    if (pa) { board().paper = pa.dataset.paper; save(); return render() }
    if (t.closest('[data-del-board]')) {
      const b = board()
      if (b.items.length && !confirm(`Delete “${b.name}” with everything on it?`)) return
      data.boards.splice(data.cur, 1); data.cur = 0; pop = null; selected = null
      save(); return render()
    }
    if (t.closest('[data-wall]')) { setRoom({ art: 'vision' }); toast('Your vision board is on the wall now ✦'); return render() }

    const itemEl = t.closest('.vpl-item')
    if (itemEl) {
      const it = find(itemEl.dataset.id)
      if (t.closest('[data-del]')) { board().items = board().items.filter((i) => i !== it); selected = null; save(); return render() }
      if (t.closest('[data-done]')) {
        it.done = !it.done; it.doneOn = it.done ? todayISO() : null
        save(); render()
        if (it.done) { toast('It came true! ✦'); track('vision_done') }
        return
      }
      if (t.closest('[data-recolor]')) { it.color = NOTE_COLORS[(NOTE_COLORS.indexOf(it.color) + 1) % NOTE_COLORS.length]; save(); return render() }
      if (t.closest('[data-font]')) { it.font = FONTS[(FONTS.indexOf(it.font || 'hand') + 1) % FONTS.length]; save(); return render() }
    }
    // a tap outside the popover closes it
    if (pop && !t.closest('.vp-pop')) { pop = null; render() }
  })

  el.addEventListener('change', (e) => {
    if (e.target.matches('[data-photo]')) { addPhotos([...e.target.files]); e.target.value = '' }
  })
  el.addEventListener('input', (e) => {
    const n = e.target.closest('[data-board-name]')
    if (n) { board().name = n.value.trim() || 'My board'; save(); const tb = el.querySelector('.vp-tab[aria-selected="true"]'); if (tb) tb.textContent = board().name; return }
    const tx = e.target.closest('[data-text]')
    if (tx) { const it = find(tx.closest('.vpl-item').dataset.id); if (it) { it.text = tx.innerText.replace(/\n$/, '').slice(0, 300); save() } }
  })
  el.addEventListener('focusout', (e) => {
    // an empty note or words left behind: take it away
    const tx = e.target.closest?.('[data-text]')
    if (!tx) return
    const it = find(tx.closest('.vpl-item').dataset.id)
    if (it && !it.text?.trim()) setTimeout(() => {
      if (document.activeElement === tx || !find(it.id) || it.text?.trim()) return
      board().items = board().items.filter((i) => i !== it); selected = null; save(); render()
    }, 200)
  })

  /* ---------- moving, resizing, turning ---------- */

  function select(id) {
    if (selected === id) return
    selected = id
    $$('.vpl-item', el).forEach((n) => {
      const on = n.dataset.id === id
      n.classList.toggle('selected', on)
      const t = $('[data-text]', n)
      if (t) t.contentEditable = on ? 'true' : 'false'
    })
  }

  el.addEventListener('pointerdown', (e) => {
    const sheet = e.target.closest('[data-sheet]')
    if (!sheet) return
    const itemEl = e.target.closest('.vpl-item')
    if (!itemEl) { select(null); document.activeElement?.blur?.(); return }
    if (e.target.closest('[data-del], [data-done], [data-recolor], [data-font]')) return
    const it = find(itemEl.dataset.id)
    const wasSelected = selected === it.id
    select(it.id)
    // bring it to the front
    const list = board().items
    if (list[list.length - 1] !== it) { list.splice(list.indexOf(it), 1); list.push(it); sheet.appendChild(itemEl); save() }
    // typing inside a note that is already chosen
    if (wasSelected && e.target.closest('[data-text]') && !e.target.closest('[data-grip]')) return
    const rect = sheet.getBoundingClientRect()
    if (e.target.closest('[data-rotate]')) {
      const r = itemEl.getBoundingClientRect()
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2
      action = { kind: 'rotate', it, itemEl, cx, cy, start: Math.atan2(e.clientY - cy, e.clientX - cx), rot: it.rot || 0 }
    } else {
      action = { kind: e.target.closest('[data-resize]') ? 'resize' : 'move', it, itemEl, rect, sx: e.clientX, sy: e.clientY, x: it.x, y: it.y, w: it.w, moved: false }
    }
    itemEl.setPointerCapture(e.pointerId)
    itemEl.classList.add('dragging')
    e.preventDefault()
  })
  el.addEventListener('pointermove', (e) => {
    if (!action) return
    const a = action
    if (a.kind === 'rotate') {
      let deg = a.rot + ((Math.atan2(e.clientY - a.cy, e.clientX - a.cx) - a.start) * 180) / Math.PI
      deg = ((deg + 540) % 360) - 180
      if (Math.abs(deg) < 4) deg = 0
      a.it.rot = Math.round(deg * 10) / 10
      a.itemEl.style.setProperty('--rot', a.it.rot + 'deg')
      return
    }
    const dx = ((e.clientX - a.sx) / a.rect.width) * 100
    const dy = ((e.clientY - a.sy) / a.rect.height) * 100
    if (Math.abs(e.clientX - a.sx) + Math.abs(e.clientY - a.sy) > 3) a.moved = true
    if (a.kind === 'move') {
      a.it.x = Math.max(-6, Math.min(100 - a.it.w + 6, a.x + dx))
      a.it.y = Math.max(-4, Math.min(96, a.y + dy))
      a.itemEl.style.left = a.it.x + '%'
      a.itemEl.style.top = a.it.y + '%'
    } else {
      a.it.w = Math.max(6, Math.min(90, a.w + dx))
      a.itemEl.style.width = a.it.w + '%'
    }
  })
  const end = () => {
    if (!action) return
    const a = action
    action = null
    a.itemEl.classList.remove('dragging')
    save()
    // a tap (no move) on a note or words starts typing
    if (!a.moved && a.kind === 'move') { const t = $('[data-text]', a.itemEl); if (t) { t.contentEditable = 'true'; t.focus() } }
  }
  el.addEventListener('pointerup', end)
  el.addEventListener('pointercancel', end)

  const onKey = (e) => {
    if (!selected || e.target.closest?.('input, textarea, [contenteditable="true"]')) return
    if (e.key === 'Delete' || e.key === 'Backspace') { board().items = board().items.filter((i) => i.id !== selected); selected = null; save(); render() }
    if (e.key === 'Escape') { select(null); if (pop) { pop = null; render() } }
  }
  document.addEventListener('keydown', onKey)

  /* ---------- search, other devices ---------- */

  function onFind() {
    const f = takeFind('vision')
    if (!f || !data) return
    const bi = data.boards.findIndex((b) => b.items.some((i) => i.id === f.id))
    if (bi < 0) return
    data.cur = bi; selected = null; render()
    const n = el.querySelector(`[data-id="${f.id}"]`)
    n?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    n?.classList.add('found'); setTimeout(() => n?.classList.remove('found'), 2600)
  }
  window.addEventListener('planner:find', onFind)
  const onSync = async () => {
    if (action || el.contains(document.activeElement) && document.activeElement.isContentEditable) return
    data = await loadBoards(); render()
  }
  window.addEventListener('planner:synced', onSync)

  loadBoards().then((d) => { if (gone) return; data = d; render(); onFind() })
  return () => {
    gone = true
    if (saveTimer) { clearTimeout(saveTimer); db.set(BKEY, data) }
    document.removeEventListener('keydown', onKey)
    window.removeEventListener('planner:find', onFind)
    window.removeEventListener('planner:synced', onSync)
  }
}
