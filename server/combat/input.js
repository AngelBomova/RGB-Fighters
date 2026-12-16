import { books } from './moves.js'

export const buttons = ['attack1','attack2','attack3','attack4']
export const actions = ['moveLeft','moveRight','jump','duck','block',...buttons,'breaker']
export const direction = (keys, facing) => keys.duck ? 'D' :
  !!keys.moveLeft === !!keys.moveRight ? '' : !!keys.moveRight === (facing > 0) ? 'F' : 'B'

export function createBuffer() {
  return { held:{}, directions:[], attacks:[], jump:0, breaker:false }
}

// Capture every transition, even a tap entirely between two simulation ticks.
export function sample(p, keys, tick) {
  const b = p.buffer
  const prev = b.held
  const dir = direction(keys,p.facing)
  if (keys.breaker && !prev.breaker) b.breaker = true
  if (keys.jump && !prev.jump) b.jump = tick + 5
  if (dir && dir !== direction(prev,p.facing)) {
    b.directions.push({dir,tick})
    b.directions = b.directions.slice(-2)
  }
  const index = buttons.findIndex(key => keys[key] && !prev[key])
  if (index >= 0) {
    const [first,last] = b.directions
    const digit = String(index+1)
    const special = last && tick-first.tick <= 24 && tick-last.tick <= 9 &&
      books[p.color].specials.find(m => m.command === first.dir+last.dir+digit)
    const key = (p.grounded ? dir : 'J') + digit
    if (special) b.attacks = []
    if (b.attacks.length < 3) b.attacks.push({key, special, tick})
    b.directions = []
  }
  b.held = keys
}

export function nextAttack(p,tick) {
  const book = books[p.color]
  const b = p.buffer
  const a = p.action
  while (b.attacks.length) {
    const {key,special,tick:at} = b.attacks[0]
    // Holding the opening direction through repeated buttons is also valid.
    const path = a ? [...a.path,key] : [key]
    const findLink = () => book.strings.find(s =>
      path.every((part,i) => s.hits[i]?.command === part))?.hits[path.length-1]
    let link = a && !special && findLink()
    if (a && !special && !link && /^[FB]/.test(key) && a.path[0].startsWith(key[0])) {
      path[path.length-1] = key[1]
      link = findLink()
    }
    const pull = special?.id === 'orangeharpoon' && p.tether
    if (tick-at > (link ? 36 : special ? 16 : 9)) {
      b.attacks.shift()
      continue
    }
    if (special && (p.status.seal || (!pull && p.cooldowns[special.id]) ||
        (special.id === 'summon' && p.summoned))) {
      b.attacks.shift()
      continue
    }
    if (a && !(pull && a.move.id==='orangeharpoon')) {
      if (!link && !(special && a.move.cancel && a.contact)) return
      const window = a.move.startup + (a.contact && !link?.gap ? 0 : a.move.active-1)
      if (a.frame < window + (link?.gap || 0)) return
    }
    b.attacks.shift()
    const move = special || link || book.normals[key]
    if (!move || (!link && !special && key.startsWith('J') === p.grounded)) continue
    return {move, path:link ? path : [move.command], frame:1, victims:[], hold:0}
  }
}

// A bounded FIFO keeps quick press/release pairs intact during socket bursts.
export function queueInput(queue, raw) {
  if (!raw || typeof raw !== 'object') return
  const keys = Object.fromEntries(actions.filter(k => raw[k] === true).map(k => [k,true]))
  if (queue.length && actions.every(k => queue.at(-1)[k] === keys[k])) return
  if (queue.length===12) queue.pop() // Always preserve a final release.
  queue.push(keys)
}
