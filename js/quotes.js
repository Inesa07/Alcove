// A quote of the day: tap the picture on the wall of your room.
// It comes from a small list of kind, motivating words, or from the quotes you saved from your books.
// The same quote stays for the whole day; "Another one" shows the next.

import { getState, setField, todayISO } from './store.js'
import { esc, toast } from './ui.js'

const track = (name, props) => window.dispatchEvent(new CustomEvent('planner:track', { detail: { name, props } }))

// [text, who]. Old authors and our own warm words.
export const QUOTES = [
  ['A journey of a thousand miles begins with a single step.', 'Lao Tzu'],
  ['No great thing is created suddenly.', 'Epictetus'],
  ['First say to yourself what you would be; and then do what you have to do.', 'Epictetus'],
  ['Very little is needed to make a happy life.', 'Marcus Aurelius'],
  ['Waste no more time arguing about what a good person should be. Be one.', 'Marcus Aurelius'],
  ['Begin at once to live.', 'Seneca'],
  ['While we are postponing, life speeds by.', 'Seneca'],
  ['Well begun is half done.', 'Aristotle'],
  ['Write it on your heart that every day is the best day in the year.', 'Ralph Waldo Emerson'],
  ['Go confidently in the direction of your dreams. Live the life you have imagined.', 'Henry David Thoreau'],
  ['I’m not afraid of storms, for I’m learning how to sail my ship.', 'Louisa May Alcott'],
  ['Optimism is the faith that leads to achievement.', 'Helen Keller'],
  ['Great things are done by a series of small things brought together.', 'Vincent van Gogh'],
  ['Nothing in life is to be feared, it is only to be understood.', 'Marie Curie'],
  ['Tomorrow is always fresh, with no mistakes in it yet.', 'L. M. Montgomery'],
  ['There is no charm equal to tenderness of heart.', 'Jane Austen'],
  ['To love oneself is the beginning of a lifelong romance.', 'Oscar Wilde'],
  ['No one is useless in this world who lightens the burdens of another.', 'Charles Dickens'],
  ['Why, sometimes I’ve believed as many as six impossible things before breakfast.', 'Lewis Carroll'],
  ['Hope is the thing with feathers that perches in the soul.', 'Emily Dickinson'],
  ['Small steps every day still take you far.', 'Alcove'],
  ['You don’t have to do everything today. Just the next small thing.', 'Alcove'],
  ['Rest is part of the work.', 'Alcove'],
  ['Be as kind to yourself as you are to your friends.', 'Alcove'],
  ['A slow day is still a day you showed up.', 'Alcove'],
  ['Your story is still being written. Today is a good page.', 'Alcove'],
  ['Water your plants, and yourself.', 'Alcove'],
  ['Done is better than perfect.', 'Alcove'],
  ['It’s okay to start again. Every morning is a new page.', 'Alcove'],
  ['You are allowed to be proud of small things.', 'Alcove'],
  ['Choose one thing today that makes you happy, and do it.', 'Alcove'],
  ['The best time to begin was yesterday. The next best is now.', 'Alcove'],
]

const SOURCES = { mix: 'Mixed', motivation: 'Motivation', books: 'From my books' }

// your saved quotes, as [text, "Book · page"]
function bookQuotes() {
  const out = []
  for (const b of getState().books || []) for (const q of b.quotes || []) if (q.text?.trim()) out.push([q.text.trim(), b.title + (b.author ? ` · ${b.author}` : '')])
  return out
}

function pool(src) {
  const mine = bookQuotes()
  if (src === 'books' && mine.length) return mine
  if (src === 'motivation' || !mine.length) return QUOTES
  return [...QUOTES, ...mine, ...mine] // mixed: your own quotes come up a bit more often
}

// the same number for the same day, so the quote stays all day
const dayNumber = (iso) => [...iso].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

export function quoteOfDay(step = 0) {
  const src = getState().quotes?.src || 'mix'
  const list = pool(src)
  return list[(dayNumber(todayISO()) + step) % list.length]
}

let step = 0
export function openQuote() {
  step = 0
  const d = document.createElement('dialog')
  d.className = 'sheet-dialog quote-dialog'
  document.body.appendChild(d)
  d.addEventListener('close', () => d.remove())
  const draw = () => {
    const src = getState().quotes?.src || 'mix'
    const has = bookQuotes().length > 0
    const [text, who] = quoteOfDay(step)
    d.innerHTML = `<div class="qd-card">
      <p class="qd-label">${step ? 'Another quote' : 'Quote of the day'}</p>
      <span class="qd-mark" aria-hidden="true">“</span>
      <blockquote class="qd-text">${esc(text)}</blockquote>
      <p class="qd-who">${who === 'Alcove' ? '' : '— ' + esc(who)}</p>
      <div class="qd-actions">
        <button class="ghost small" data-q-copy>Copy</button>
        <button class="primary small" data-q-next>Another one</button>
      </div>
      <div class="chips qd-src" role="radiogroup" aria-label="Quotes from">
        ${Object.entries(SOURCES).map(([k, name]) => `<button class="chip ${src === k ? 'on' : ''}" role="radio" aria-checked="${src === k}" data-q-src="${k}" ${k === 'books' && !has ? 'disabled title="Save quotes from your books first"' : ''}>${name}</button>`).join('')}
      </div>
      ${has ? '' : '<p class="qd-note">Save quotes from the books you read, and they show up here too.</p>'}
      <button class="qd-close" data-close aria-label="Close">×</button>
    </div>`
  }
  d.addEventListener('click', (e) => {
    const t = e.target
    if (t === d || t.closest('[data-close]')) return d.close()
    if (t.closest('[data-q-next]')) { step++; track('quote_next'); return draw() }
    if (t.closest('[data-q-copy]')) {
      const [text, who] = quoteOfDay(step)
      navigator.clipboard?.writeText(who === 'Alcove' ? text : `“${text}” — ${who}`).then(() => toast('Copied'), () => {})
      return
    }
    const s = t.closest('[data-q-src]')
    if (s && !s.disabled) { setField({ quotes: { ...(getState().quotes || {}), src: s.dataset.qSrc } }); step = 0; draw() }
  })
  draw()
  d.showModal()
  track('quote_open')
}
