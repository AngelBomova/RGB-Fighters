import { books, combatBook, nextFallSpeed, airLimit } from './moves.js'

export const buttons = ['attack1','attack2','attack3','attack4']
export const actions = ['moveLeft','moveRight','jump','duck','block',...buttons,'throw','breaker']
export const direction = (keys, facing) => keys.duck ? 'D' :
  !!keys.moveLeft === !!keys.moveRight ? '' : !!keys.moveRight === (facing > 0) ? 'F' : 'B'

export function createBuffer() {
  return { held:{}, directions:[], attacks:[], jump:0, breaker:false }
}

// Capture every transition, even a tap entirely between two simulation ticks.
export function sample(p, keys, tick) {
  const b = p.buffer
  const prev = b.held
  if (!keys.block || !!keys.duck!==!!prev.duck) p.fatalHold=0
  const dir = direction(keys,p.facing)
  if (keys.breaker && !prev.breaker) b.breaker = true
  if (keys.jump && !prev.jump) b.jump = tick + 5
  if (dir && dir !== direction(prev,p.facing)) {
    b.directions.push({dir,tick})
    b.directions = b.directions.slice(-2)
  }
  const index = buttons.findIndex(key => keys[key] && !prev[key])
  if (keys.throw && !prev.throw) {
    b.attacks = p.grounded ? [{key:'T',tick}] : []
    b.directions = []
  } else if (index >= 0) {
    const [first,last] = b.directions
    const digit = String(index+1)
    const special = last && tick-first.tick <= 24 && tick-last.tick <= 9 &&
      books[p.color].specials.find(m => m.command === first.dir+last.dir+digit &&
        (p.color!=='ultimate' || m.id===p.ai?.special))
    const upKick = p.color==='pink' && p.grounded && keys.jump && digit==='3' &&
      (p.action?.path[0]==='F4' || b.attacks[0]?.key==='F4')
    if (upKick) b.jump=0
    const opener=p.action?.path[0] || b.attacks[0]?.key
    const chord=keys.attack2 && keys.attack4?'2+4':keys.attack1 && keys.attack3?'1+3':null
    const dual=chord && books[p.color].strings.some(r=>r.hits[0].command===opener &&
      r.hits.some(m=>m.command===chord))
    const key = dual ? chord : (upKick ? 'U' : p.grounded ? dir : 'J') + digit
    if (special) b.attacks = []
    if (b.attacks.length < 4) b.attacks.push({key, special, tick})
    b.directions = []
  }
  b.held = keys
}

// A player can dial the next strike during a launcher. Predict where the
// falling opponent will be on its first active frame, without moving either fighter.
function tooHigh(p,q,m) {
  let y=q.y,vy=q.vy
  for (let i=0;i<m.startup;i++) {
    vy=nextFallSpeed(vy,q.juggle)
    y+=vy
  }
  const height=m.type==='High'?56:m.type==='Low'?11:m.pose==='upper'?47:32
  return p.y-y>height
}

export function nextAttack(p,tick,target) {
  const book = combatBook(p)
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
    const normal=key==='T' ? book.grab : link || book.normals[key]
    const juggle=key!=='T' && !special && normal && p.grounded && target?.juggle && target.juggle<airLimit &&
      target.combo?.owner===p.id && Math.abs(p.x-target.x)<=normal.range+25
    const pull = special?.id === 'orangeharpoon' && p.tether
    if (tick-at > (juggle ? 46 : link ? 36 : special ? 16 : 9)) {
      b.attacks.shift()
      continue
    }
    if (special && (p.status.seal || (!pull && p.cooldowns[special.id]) ||
        (special.id === 'summon' && p.summoned))) {
      b.attacks.shift()
      continue
    }
    if (a && !(pull && a.move.id==='orangeharpoon')) {
      const juggleCancel=juggle && a.move.id!=='throw' && a.contact==='hit' && !a.move.special && !a.move.launch
      if (!link && !juggleCancel && !(special && a.move.cancel && a.contact)) return
      const window = a.move.startup + (a.contact && !link?.gap ? 0 : a.move.active-1)
      if (a.frame < window + (link?.gap || 0)) return
    }
    if (juggle && tooHigh(p,target,normal)) return
    b.attacks.shift()
    const move = special || normal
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
