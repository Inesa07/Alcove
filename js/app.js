import { getState, subscribe, setName, todayISO, setMood, MOODS } from './store.js'
import { timeOfDay } from './room.js'
import { startReminders, upcoming } from './reminders.js'
import { $, $$, esc, dayLabel, toast, moodFace } from './ui.js'
import * as roomView from './views/room.js'
import * as diaryView from './views/diary.js'
import * as booksView from './views/books.js'
import * as notesView from './views/notes.js'
import * as calendarView from './views/calendar.js'
import { setupAccount } from './account.js'
import * as adminView from './views/admin.js'
import * as friendsView from './views/friends.js'
import * as yearView from './views/year.js'
import * as habitsView from './views/habits.js'
import * as visionView from './views/vision.js'
import { habits, toggleDay } from './habits.js'
import { trackView } from './analytics.js'
import { initSearch } from './search.js'

const VIEWS = { room: roomView, diary: diaryView, books: booksView, notes: notesView, calendar: calendarView, friends: friendsView, year: yearView, habits: habitsView, vision: visionView, admin: adminView }
const GREETING = { morning: 'Good morning', day: 'Good afternoon', evening: 'Good evening', night: 'Good night' }

let current = null
let unmount = null

/* ---------- menu side ---------- */

function renderSide() {
  const s = getState()
  const now = new Date()
  $('#date').textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  $('#greeting').textContent = GREETING[timeOfDay(now)] + (s.name ? ', ' + s.name : '')
  $('#name-form').hidden = !!s.name
  $('#count-books').textContent = s.books.length || ''
  $('#count-notes').textContent = s.notes.length || ''
  const today = todayISO()
  const todays = s.events.filter((e) => e.date === today).length
  $('#count-events').textContent = todays ? todays + ' today' : ''

  const mood = (s.moods || {})[today]
  $('#mood-pick').innerHTML = `<span>${mood ? 'Today you feel ' + MOODS[mood - 1].name.toLowerCase() : 'How are you today?'}</span><div>${MOODS.map((m) => `<button class="mood-dot ${mood === m.v ? 'on' : ''}" data-mood="${m.v}" style="--m:${m.c}" aria-pressed="${mood === m.v}" aria-label="${m.name}">${moodFace(m.v, m.c)}<small>${m.name}</small></button>`).join('')}</div>`
  // today's habits, one tap each
  const hs = habits()
  $('#habits-today').hidden = false
  $('#habits-today').innerHTML = hs.length ? `<span>Habits today · ${hs.filter((h) => h.days[today]).length} of ${hs.length}</span><div>${hs.slice(0, 6).map((h) => `<button class="hb-chip ${h.days[today] ? 'on' : ''}" data-habit="${h.id}" aria-pressed="${!!h.days[today]}" title="${esc(h.name)}" aria-label="${esc(h.name)}" style="--c:${h.color}">${h.icon}</button>`).join('')}<a class="hb-chip more" href="#habits">All ›</a></div>` : '<div><a class="hb-chip more" href="#habits">🌱 Start a habit ›</a></div>'
  const next = upcoming(3)
  $('#side-foot').innerHTML = next.length
    ? `<h3>Coming up</h3><ul>${next.map((e) => `<li><span>${esc(e.title)}</span><em>${esc(dayLabel(e.date))}${e.time ? ', ' + e.time : ''}</em></li>`).join('')}</ul>`
    : `<h3>Coming up</h3><p>Nothing planned. Add something in the calendar and I will remind you.</p>`
}

$('#habits-today').addEventListener('click', (e) => {
  const b = e.target.closest('[data-habit]')
  if (b) toggleDay(b.dataset.habit)
})
$('#mood-pick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mood]')
  if (b) setMood(todayISO(), Number(b.dataset.mood))
})

$('#name-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const name = $('#name-input').value.trim()
  if (name) setName(name)
})

/* ---------- pages ---------- */

function show() {
  const name = location.hash.slice(1).split('/')[0] || 'room'
  const view = VIEWS[name] ? name : 'room'
  if (view === current) return
  if (unmount) unmount()
  current = view
  // a fresh page element each time, so listeners from the page before do not stay behind
  const old = $('#view')
  const el = old.cloneNode(false)
  old.replaceWith(el)
  el.className = 'view view-' + view
  trackView(view)
  unmount = VIEWS[view].mount(el) || null
  $$('#nav a').forEach((a) => {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
  el.focus?.()
  window.scrollTo(0, 0)
}

window.addEventListener('hashchange', show)
subscribe(renderSide)
setInterval(renderSide, 60 * 1000)

startReminders((ev) => toast(`Reminder: ${ev.title}${ev.time ? ' at ' + ev.time : ''}`))

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {})
}

// New things arrived from another device: draw the page again (unless you are typing right now).
window.addEventListener('planner:synced', () => {
  renderSide()
  const a = document.activeElement
  if (a && $('#view').contains(a) && (a.isContentEditable || /INPUT|TEXTAREA/.test(a.tagName))) return
  current = null
  show()
})

renderSide()
initSearch()
setupAccount()
show()
