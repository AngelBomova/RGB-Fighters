import { books, combatBook, roster, fatalRange, uppercutLimit, airLimit } from './moves.js'
import { nearest } from './arena.js'

const skill = {
  expert: { delay:4, defense:.96, string:.98, escape:.94, error:.015, juggle:.98, fatal:.45 },
  easy:   { delay:17, defense:.40, string:.36, escape:.10, error:.25, juggle:.30, fatal:.20 },
  medium: { delay:11, defense:.66, string:.70, escape:.40, error:.12, juggle:.65, fatal:.30 },
  hard:   { delay:6,  defense:.87, string:.91, escape:.74, error:.04, juggle:.92, fatal:.45 },
}

const profile=p=>skill[p.level] || skill.medium

// Make one decision per Checkmate. In co-op only the closest surviving CPU
// approaches, so a teammate cannot interrupt the hold or double the odds.
export function planFinish(g,loser) {
  const winners=g.fighters.filter(f=>f.team===g.winner && f.health>0)
  if (winners.some(f=>f.human)) return
  const distance=p=>Math.abs(p.x-loser.x)
  const actor=winners.sort((a,b)=>distance(a)-distance(b))[0]
  if (!actor) return
  const s=profile(actor)
  const roll=g.random()
  const mercy=roll>=.95 && !actor.usedChance
  actor.ai={mercy,fatal:roll<s.fatal,alternate:roll<s.fatal/2,ready:g.tick+s.delay}
}

function finishInput(g,p,q) {
  if (!p.ai || g.tick<p.ai.ready || p.action) return {}
  if (p.ai.mercy) return {duck:(g.tick-p.ai.ready)%12<6}
  const range=p.ai.fatal?fatalRange:52
  if (Math.abs(p.x-q.x)>range) return {[p.x<q.x?'moveRight':'moveLeft']:true}
  return p.ai.fatal?{block:true,duck:p.ai.alternate}:{attack1:!p.buffer.held.attack1}
}

function read(g,p,q) {
  const shot=g.shots.find(b=>b.team!==p.team && !b.delay && Math.abs(b.x-p.x)<220 &&
    Math.abs(b.y-p.y+38)<55 && (b.x-p.x)*b.vx<=0)
  const m=q.action?.move
  const striking=m && !['Self','Counter'].includes(m.type) && q.action.frame<m.startup+m.active &&
    Math.abs(q.y-p.y)<90 && Math.abs(q.x-p.x)<m.range+36
  return { ledge:q.grounded && supporting(g,q), x:q.x, y:q.y, vy:q.vy, air:!q.grounded, juggle:q.juggle, down:q.down,
    uppercuts:q.combo?.uppercuts || 0, ownCombo:q.combo?.owner===p.id,
    guard:q.blocking && (q.ducking?'low':'high'), duck:q.ducking, shot:!!shot,
    threat:shot?.move.type || (striking?m.type:null),
    plus:q.action?.contact==='block' && m.block>0,
    recovery:Math.max(p.color==='red'?0:q.status.freeze || 0,p.color==='red'?0:q.stun,m && q.action.frame>=m.startup+m.active ? m.total-q.action.frame : 0) }
}

function keys(p,symbol) {
  if (symbol==='1+3') return {attack1:true,attack3:true}
  if (symbol==='2+4') return {attack2:true,attack4:true}
  const result={}
  if (symbol.includes('U')) result.jump=true
  if (symbol.includes('D')) result.duck=true
  if (symbol.includes('F') || symbol.includes('B'))
    result[symbol.includes('F')===(p.facing>0)?'moveRight':'moveLeft']=true
  if (/\d$/.test(symbol)) result['attack'+symbol.at(-1)]=true
  return result
}

function command(p,ai,cmd,chosen) {
  for (const d of cmd.slice(0,2)) ai.queue.push(keys(p,d),keys(p,d),{})
  const move=chosen || books[p.color].specials.find(m=>m.command===cmd)
  if (p.color==='ultimate') ai.special=move.id
  const frames=move.channel ? move.startup+(move.id==='heal'?100:45) : move.chargeStep?75:1
  for (let i=0;i<frames;i++) ai.queue.push(keys(p,cmd[2]))
  ai.queue.push({})
}

// A -22 jump with 1.2 gravity rises 191 units. Leave a margin for
// steering on the descent and aim inside each ledge, even at the corners.
const inset=(l,x)=>Math.max(l.x+18,Math.min(l.x+l.width-18,x))
const supporting=(g,p)=>p.ledge || g.platforms.find(l=>l.y===p.y && p.x>=l.x && p.x<=l.x+l.width)
const steer=(p,x)=>Math.abs(x-p.x)<4?{}:{[x>p.x?'moveRight':'moveLeft']:true}

function nextLedge(g,start,goal,p) {
  const queue=[{ledge:start}], seen=new Set([start])
  for (const {ledge,first} of queue) {
    const candidates=g.platforms.filter(l=>!seen.has(l) && ledge.y-l.y<=190 &&
      Math.abs(inset(l,inset(ledge,l.x))-inset(ledge,l.x))<=120)
    candidates.sort((a,b)=>Math.abs(inset(a,p.x)-p.x)-Math.abs(inset(b,p.x)-p.x))
    for (const l of candidates) {
      if (l===goal) return first || l
      seen.add(l)
      queue.push({ledge:l,first:first || l})
    }
  }
}

function travel(g,p,t,ai) {
  const start=p.grounded && supporting(g,p)
  const goal=!t.air && supporting(g,t)
  if (!start || !goal || goal===start) return steer(p,t.x)
  if (p.status.noJump || p.buffer.held.jump) return {}
  if (goal.y>start.y) return {duck:true,jump:true}
  const step=nextLedge(g,start,goal,p)
  if (!step || step.y>start.y) return {duck:true,jump:true}
  const takeoff=inset(start,inset(step,p.x))
  if (Math.abs(takeoff-p.x)>4) return steer(p,takeoff)
  ai.destination=step.travel?step:null
  ai.landing=inset(step,p.x)
  return {...steer(p,ai.landing),jump:true}
}

function usableSpecial(m,p,t,dx,dy) {
  if (p.status.seal || p.cooldowns[m.id]) return false
  if (m.id==='fireanti') return t.air && t.y<p.y-35 && dx<80
  if (m.id==='downshot') return !p.grounded && t.y>p.y+25 && dx<55
  if (m.id==='reflect') return t.shot
  if (m.id==='heal') return dx>370 && p.health<p.maxHealth-5
  if (m.id==='summon') return !p.summoned && dx>120
  if (m.type==='Self') return dx>235 && !p.status[m.id]
  if (m.type==='Counter') return dx<85 && t.threat && !t.shot
  if (m.type==='High' && t.duck && !t.guard) return false
  if (m.travel) return dy<42 && dx<m.range+m.travel*m.active
  if (m.id==='graypeak') return Math.abs(dx-m.range)<35
  if (m.id==='chargeball') return dx>260
  if (m.id==='shotgunpellet' || m.id==='pinkplus') return dx<175
  return m.range+12>=dx
}

const plans={
  ultimate:['launch','pressure'],green:['counter','push'], blue:['extend','launch'], black:['carry','launch'],
  white:['space','reset'], purple:['pressure','cancel'], yellow:['confirm','punish'],
  orange:['pressure','carry'], pink:['cancel','extend'], brown:['pressure','down'],
  gray:['counter','punish'], transparent:['delay','evade'],
  monochrome:['trap','pressure'], rainbow:['extend','pressure'],
}

function chooseRoute(p,routes,t,ai,s,pick,rand,punish=false) {
  if (!plans[p.color] || rand()<s.error) return pick(routes)
  if (p.level==='easy') return pick(routes.filter(r=>r.hits.length<=2)) || pick(routes)
  const desired=t.guard==='low'?'Overhead':t.guard==='high'?'Low':null
  const priority=r=>{
    const first=r.hits[0],end=r.hits.at(-1)
    let score=plans[p.color].includes(r.role)?2:0
    if (punish) score+=end.launch?6:end.cancel?3:0
    else if (desired) {
      if (first.type===desired || end.type===desired) score+=5
      else if (end.block<-6) score-=4
      if (end.block>0) score+=2
    } else if (end.launch) score+=2
    if (ai.route===r.command) score-=4
    return score+rand()*4
  }
  return routes.map(r=>[r,priority(r)]).sort((a,b)=>b[1]-a[1])[0][0]
}

function dial(p,ai,route) {
  ai.route=route.command
  if (route.role==='launch' && ['hard','expert'].includes(p.level)) {
    ai.confirm=route
    return dialPrefix(p,ai,route.hits.slice(0,-1))
  }
  return dialPrefix(p,ai,route.hits)
}

function dialPrefix(p,ai,hits) {
  for (const next of hits.slice(1)) ai.queue.push({},{},{},{},keys(p,next.command),{})
  return hits[0]
}

// Only past, visible state enters decisions. Plans emit the same input edges
// as a human, including releases between repeated directions and buttons.
function chaseLaunch(p,ai,t,s,book,rand,dx) {
  if (!t.ownCombo || !t.juggle || t.juggle>=airLimit || !p.grounded) return
  if (dx>69) return p.action?{}:{[t.x>p.x?'moveRight':'moveLeft']:true}
  if (p.buffer.attacks.length || ai.attempt===t.juggle) return {}
  if (p.action && p.action.contact!=='hit') return {}
  ai.attempt=t.juggle
  if (rand()>=s.juggle) return {}
  // Queue through the normal input buffer, which times the falling catch.
  if (t.juggle===1 && t.uppercuts<uppercutLimit && rand()<s.juggle*.5) return keys(p,'D1')
  const routes=book.strings.filter(r=>(r.hits[0].command==='1' || r.role==='extend' && dx<50) && !r.hits.some(m=>m.gap))
  if (routes.length && rand()<s.string) {
    return keys(p,dial(p,ai,routes[Math.floor(rand()*routes.length)]).command)
  }
  return keys(p,'1')
}

export function think(g,p) {
  const q=nearest(g,p)
  if (!q) return {}
  if (g.phase==='checkmate') return finishInput(g,p,q)
  const ai=p.ai ||= {history:[],queue:[],next:0,jumpAt:0,held:{},bias:0}
  const s=profile(p)
  ai.history.push(read(g,p,q))
  if (ai.history.length<=s.delay) return {}
  const t=ai.history.shift()
  const scout=g.scouting
  if (scout && g.clock%6===0 && !t.down && !t.juggle) {
    const stats=scout.observed
    stats.samples++
    if (t.guard) stats[t.guard]++
    if (t.air) stats.jumps++
  }
  if (p.color==='ultimate' && !p.action && !ai.queue.length && !p.buffer.attacks.length && !ai.confirm && !p.tether &&
      (!p.kit || g.tick>=ai.switchAt)) {
    p.kit=roster[Math.floor(g.random()*roster.length)]
    ai.switchAt=g.tick+45
  }
  const rand=g.random, book=combatBook(p)
  if (p.stun || p.juggle || p.down || p.status.freeze || p.breakTime) {
    ai.landing=null
    ai.confirm=null
    ai.queue=[]
    ai.held={}
    if (p.breakers && p.combo && (p.juggle || p.combo.hits>=2) &&
        g.tick>=(ai.escapeAt || 0) && ai.seen===p.combo.owner) {
      ai.escapeAt=g.tick+25
      return {breaker:rand()<s.escape}
    }
    if (!ai.seen) { ai.seen=p.combo?.owner; ai.escapeAt=g.tick+s.delay }
    return {}
  }
  ai.seen=null
  const dx=Math.abs(t.x-p.x), dy=Math.abs(t.y-p.y)
  if (!t.juggle) ai.attempt=0
  if (ai.queue.length) return ai.queue.shift()
  if (ai.confirm) {
    const a=p.action, route=ai.confirm
    if (a && a.path[0]===route.hits[0].command && a.frame<a.move.startup+a.move.active) {
      if (!a.contact || a.path.length<route.hits.length-1) return {}
      ai.confirm=null
      if (a.contact==='hit') return keys(p,route.hits.at(-1).command)
    } else ai.confirm=null
  }
  const chase=chaseLaunch(p,ai,t,s,book,rand,dx)
  if (chase) return chase
  if (p.action) {
    if (plans[p.color] && p.buffer.attacks.length) return {}
    if (p.action.contact==='block' && p.action.move.block>0 && plans[p.color] &&
        p.action.frame===p.action.move.total && rand()<s.defense) {
      const check=t.duck?'D2':'1'
      if (dx<=book.normals[check].range) return keys(p,check)
    }
    if (p.action.contact==='hit' && p.action.move.cancel && !ai.tried && p.level!=='easy') {
      ai.tried=true
      const casts=book.specials.filter(m=>m.damage && m.startup<=18 && usableSpecial(m,p,t,dx,dy))
      const m=plans[p.color] && casts.find(m=>m.freeze || m.launch) || casts[0]
      if (m && rand()<s.string*.65) command(p,ai,m.command,m)
    }
    return {}
  }
  if (ai.landing!=null) {
    if (!p.grounded) return steer(p,ai.destination?inset(ai.destination,p.x):ai.landing)
    ai.landing=null
    ai.held={}
  }
  // Navigation needs precise takeoff and jump-release edges between decisions.
  if (!t.air && !t.threat && !t.juggle && (dy>68 ||
      (p.grounded && dx>75 && supporting(g,p)!==supporting(g,t))))
    return travel(g,p,t,ai)
  if (g.tick<ai.next) return ai.held
  ai.next=g.tick+Math.ceil(s.delay*(.55+rand()*.65))
  ai.held={}
  ai.tried=false
  const pick=list=>list[Math.floor(rand()*list.length)]
  const retreat=t.x>p.x?'moveLeft':'moveRight'
  ai.bias=ai.bias*.88+(t.guard==='low'?-1:t.guard==='high'?1:0)
  if (scout) {
    const {prior,observed}=scout
    const high=prior.high+observed.high, low=prior.low+observed.low
    // Bias the opening mix-up toward the guard the opponent tends to leave open.
    ai.bias+=.45*(high-low)/(high+low+10)
    if (!t.threat && t.air && t.vy>0 && t.y<p.y && dy<150 && dx<76 && p.grounded &&
        t.uppercuts<uppercutLimit && (prior.jumps+observed.jumps)>.2*(prior.samples+observed.samples+20))
      return keys(p,'D1')
  }
  if (plans[p.color] && p.grounded && rand()<s.defense) {
    if (t.shot && (p.color==='yellow' || p.color==='ultimate') && !p.cooldowns.reflect && !p.status.seal && dx>150) {
      command(p,ai,'DB2',books.yellow.specials[1])
      return {}
    }
    if (t.plus && dx<90 && !t.threat) return ai.held={block:true,duck:ai.bias<0}
    if (t.threat && !t.shot && dx<70 && (p.color==='pink' || p.color==='ultimate') && !p.cooldowns.parry && !p.status.seal && rand()<.35) {
      command(p,ai,'DB2',books.pink.specials[1])
      return {}
    }
    if (t.threat && !t.shot && dx>67 && ['green','white','gray','transparent'].includes(p.color) && rand()<.4)
      return ai.held={[retreat]:true}
  }
  if (t.threat && rand()<s.defense && !t.juggle) {
    if (t.shot && t.threat==='High' && rand()<s.defense) return ai.held={duck:true}
    if (t.threat==='Unblockable' && ai.jumpAt<=g.tick) {
      ai.jumpAt=g.tick+55
      return {jump:true,[retreat]:true}
    }
    if (t.threat!=='Unblockable') {
      const low=(t.threat==='Low')!==(rand()<s.error)
      return ai.held={block:true,duck:low}
    }
  }
  // Favor Call Ally at safe distances without changing the move's cooldown.
  if (p.color==='rainbow' && p.grounded && !t.threat && !t.juggle &&
      !p.summoned && !p.cooldowns.summon && !p.status.seal && dx>120 &&
      g.tick>=(ai.castAt || 0) && rand()<.5) {
    ai.last='summon'
    ai.castAt=g.tick+90
    command(p,ai,'DD2')
    return {}
  }
  if (p.tether && !t.down && (p.color==='orange' || p.color==='ultimate')) {
    command(p,ai,'FB1')
    return {}
  }
  if (t.down>s.delay+12) return ai.held=dx<62?{[retreat]:true}:travel(g,p,t,ai)
  if (t.air && t.vy>0 && t.y<p.y && dy<165 && dx<71 && p.grounded &&
      t.uppercuts<uppercutLimit && rand()<s.defense) return keys(p,'D1')
  if (p.color==='ultimate' && !p.grounded && t.y>p.y+25 && dx<55 && !p.cooldowns.downshot && !p.status.seal && rand()<s.string) {
    command(p,ai,'DD2',books.orange.specials[1])
    return {}
  }
  if (dy>68) return ai.held=travel(g,p,t,ai)
  if (!p.grounded && dx<80) return keys(p,pick(['1','2','3','4']))

  const options=Object.values(book.normals).filter(m=>!m.command.startsWith('J') &&
    m.range+12+(m.step || 0)>=dx && !(m.type==='High' && t.duck && !t.guard) &&
    !(m.pose==='upper' && t.uppercuts>=uppercutLimit))
  // Punish only when the opening remains after the observation delay.
  const punish=options.filter(m=>m.startup<=t.recovery-s.delay)
  const mix=options.filter(m=>m.type===(ai.bias>1?'Low':'Overhead'))
  const routes=book.strings.filter(r=>options.includes(r.hits[0]) && r.hits[0].command!==ai.last)
  let m
  if (p.grounded && punish.length && rand()>=s.error) {
    const openers=routes.filter(r=>punish.includes(r.hits[0]) && !r.hits.some(h=>h.gap))
    m=openers.length && rand()<s.string ? dial(p,ai,chooseRoute(p,openers,t,ai,s,pick,rand,true)) :
      punish.sort((a,b)=>b.damage-a.damage)[0]
  } else if (p.grounded && mix.length && Math.abs(ai.bias)>=1 && rand()<s.defense) {
    m=pick(mix)
  }
  if (!m && !t.juggle && g.tick>=(ai.castAt || 0) && rand()<(dx>100?.22:.09)) {
    const specials=book.specials.filter(m=>m.id!==ai.last && usableSpecial(m,p,t,dx,dy))
    if (specials.length) {
      const special=pick(specials)
      ai.last=special.id
      ai.castAt=g.tick+90
      command(p,ai,special.command,special)
      return {}
    }
  }
  if (!m && ((dx>75 && (!plans[p.color] || !options.length)) || !p.grounded)) return ai.held=travel(g,p,t,ai)
  if (!m && rand()<s.error) return ai.held=rand()<.5?{}:{[retreat]:true}
  if (!m && routes.length && rand()<s.string) {
    const launchers=routes.filter(r=>r.hits.at(-1).launch)
    m=dial(p,ai,plans[p.color]?chooseRoute(p,routes,t,ai,s,pick,rand):pick(launchers.length && rand()<s.juggle?launchers:routes))
  }
  m ||= pick(options.filter(m=>m.command!==ai.last)) || book.normals.F3
  ai.last=m.command
  return keys(p,m.command)
}
