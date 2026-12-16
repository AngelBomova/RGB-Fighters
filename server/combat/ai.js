import { books, fatalRange } from './moves.js'
import { nearest } from './arena.js'

const skill = {
  easy:   { delay:19, defense:.31, string:.28, escape:.10, error:.31 },
  medium: { delay:12, defense:.57, string:.62, escape:.40, error:.16 },
  hard:   { delay:7,  defense:.79, string:.87, escape:.74, error:.07 },
}

function read(g,p,q) {
  const shot=g.shots.find(b=>b.team!==p.team && Math.abs(b.x-p.x)<220 &&
    Math.abs(b.y-p.y+38)<55 && (b.x-p.x)*b.vx<=0)
  const m=q.action?.move
  return { x:q.x, y:q.y, air:!q.grounded, juggle:q.juggle, down:q.down,
    guard:q.blocking && (q.ducking?'low':'high'), threat:shot?.move.type ||
      (m && q.action.frame<m.startup+m.active && Math.abs(q.x-p.x)<m.range+36 ? m.type:null),
    recovery:m && q.action.frame>=m.startup+m.active ? m.total-q.action.frame : 0 }
}

function keys(p,symbol) {
  const result={}
  if (symbol.includes('D')) result.duck=true
  if (symbol.includes('F') || symbol.includes('B'))
    result[symbol.includes('F')===(p.facing>0)?'moveRight':'moveLeft']=true
  if (/\d$/.test(symbol)) result['attack'+symbol.at(-1)]=true
  return result
}

function command(p,ai,cmd) {
  for (const d of cmd.slice(0,2)) ai.queue.push(keys(p,d),keys(p,d),{})
  const move=books[p.color].specials.find(m=>m.command===cmd)
  const frames=move.channel ? move.startup+(move.id==='heal'?100:45) : move.chargeStep?75:1
  for (let i=0;i<frames;i++) ai.queue.push(keys(p,cmd[2]))
  ai.queue.push({})
}

function travel(g,p,t,ai) {
  let x=t.x
  const above=t.y<p.y-64
  if (above && p.grounded) {
    // Prefer an intermediate ledge when the destination is above jump height.
    const step=g.platforms.filter(l=>l.y<p.y-30 && l.y>=p.y-190)
      .map(l=>({x:Math.min(l.x+l.width-20,Math.max(l.x+20,t.x)),y:l.y}))
      .sort((a,b)=>Math.hypot(a.x-t.x,a.y-t.y)-Math.hypot(b.x-t.x,b.y-t.y))[0]
    if (step) x=step.x
  }
  const dir=x>p.x?'moveRight':'moveLeft'
  if (p.grounded && t.y>p.y+65 && Math.abs(p.x-t.x)<110) return {duck:true,jump:true}
  if (above && p.grounded && ai.jumpAt<=g.tick && Math.abs(x-p.x)<150) {
    ai.jumpAt=g.tick+46
    return {[dir]:true,jump:true}
  }
  return Math.abs(x-p.x)>10?{[dir]:true}:{}
}

// Only past, visible state enters decisions. Plans emit the same input edges
// as a human, including releases between repeated directions and buttons.
export function think(g,p) {
  const q=nearest(g,p)
  if (!q) return {}
  if (g.phase==='checkmate') {
    if (Math.abs(p.x-q.x)<=fatalRange) return {block:true}
    return {[p.x<q.x?'moveRight':'moveLeft']:true}
  }
  const ai=p.ai ||= {history:[],queue:[],next:0,jumpAt:0,held:{},bias:0}
  const s=skill[p.level] || skill.medium
  ai.history.push(read(g,p,q))
  if (ai.history.length<=s.delay) return {}
  const t=ai.history.shift()
  const rand=g.random, book=books[p.color]
  if (p.stun || p.juggle || p.down || p.status.freeze || p.breakTime) {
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
  if (ai.queue.length) return ai.queue.shift()
  if (p.action) {
    if (p.action.contact==='hit' && p.action.move.cancel && !ai.tried && p.level!=='easy') {
      ai.tried=true
      const m=book.specials.find(m=>!p.cooldowns[m.id] && m.damage && m.startup<=18)
      if (m && rand()<s.string*.65) command(p,ai,m.command)
    }
    return {}
  }
  if (g.tick<ai.next) return ai.held
  ai.next=g.tick+Math.ceil(s.delay*(.55+rand()*.65))
  ai.held={}
  ai.tried=false
  const dx=Math.abs(t.x-p.x), dy=Math.abs(t.y-p.y)
  const pick=list=>list[Math.floor(rand()*list.length)]
  const retreat=t.x>p.x?'moveLeft':'moveRight'
  ai.bias=ai.bias*.88+(t.guard==='low'?-1:t.guard==='high'?1:0)
  if (g.phase!=='checkmate' && t.threat && rand()<s.defense && !t.juggle) {
    if (t.threat==='Unblockable' && ai.jumpAt<=g.tick) {
      ai.jumpAt=g.tick+55
      return {jump:true,[retreat]:true}
    }
    if (t.threat!=='Unblockable') {
      const low=(t.threat==='Low')!==(rand()<s.error)
      return ai.held={block:true,duck:low}
    }
  }
  if (p.tether && !t.down && p.color==='orange') {
    command(p,ai,'FB1')
    return {}
  }
  if (t.down>16) return ai.held=dx<62?{[retreat]:true}:travel(g,p,t,ai)
  if (dy>68 && !t.juggle) return ai.held=travel(g,p,t,ai)
  const specials=book.specials.filter(m=>!p.cooldowns[m.id] && !p.status.seal && m.id!==ai.last &&
    (m.range>=dx-15 || m.travel || m.type==='Self' || m.type==='Counter') &&
    (m.id!=='heal' || p.health<p.maxHealth-5) && (m.type!=='Counter' || dx<85))
  if (specials.length && !t.juggle && g.phase!=='checkmate' && g.tick>=(ai.castAt || 0) &&
      rand()<(dx>100?.19:.10)) {
    const m=pick(specials)
    ai.last=m.id
    ai.castAt=g.tick+90
    command(p,ai,m.command)
    return {}
  }
  if (dx>63 || dy>85) return ai.held=travel(g,p,t,ai)
  if (rand()<s.error && g.phase!=='checkmate') return ai.held=rand()<.5?{}:{[retreat]:true}
  if (!p.grounded) return keys(p,pick(['1','2','3','4']))
  const options=Object.values(book.normals).filter(m=>!m.command.startsWith('J') &&
    m.range+13>=dx && m.command!==ai.last)
  const punish=options.filter(m=>m.startup<=t.recovery-s.delay)
  const mix=options.filter(m=>m.type===(ai.bias>1?'Low':'Overhead'))
  const routes=book.strings.filter(r=>options.includes(r.hits[0]))
  let m
  if (t.juggle || t.air) m=book.normals[dy>38?'D2':'1']
  else if (punish.length) m=punish.sort((a,b)=>b.damage-a.damage)[0]
  else if (mix.length && Math.abs(ai.bias)>1 && rand()<s.defense) m=pick(mix)
  else if (routes.length && rand()<s.string) {
    const route=pick(routes)
    m=route.hits[0]
    for (const next of route.hits.slice(1)) ai.queue.push({},{},{},{},keys(p,next.command),{})
  } else m=pick(options) || book.normals.F3
  ai.last=m.command
  return keys(p,m.command)
}
