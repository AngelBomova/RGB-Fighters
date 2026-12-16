import { active } from './moves.js'
import { clampX, land } from './arena.js'
import { createBuffer } from './input.js'
import { onSpecialHit } from './specials.js'

export function interrupt(p) {
  p.action=null
  p.burrow=p.phase=p.blocking=p.ducking=false
  p.walk=0
  p.buffer={...createBuffer(),held:p.buffer.held}
}

export function breaker(g,q) {
  if (!q.buffer.breaker || !q.breakers || q.down || q.dizzy || q.blocking || q.action ||
      !(q.juggle || (q.combo?.hits>=2 && (q.stun || q.status.freeze)))) return false
  const p=g.fighters.find(f=>f.id===q.combo?.owner)
  if (!p || p.health<=0) return false
  q.breakers--
  const dir=q.x>=p.x?1:-1
  const mid=Math.max(102,Math.min(798,(p.x+q.x)/2))
  for (const f of [p,q]) {
    interrupt(f)
    f.combo=f.counter=f.pull=f.tether=null
    f.stun=f.blockstun=f.juggle=f.status.freeze=f.down=f.force=f.vy=0
    f.breakTime=18
    f.protect=23
    f.x=mid+(f===q?dir:-dir)*80
    f.y=g.ground
    f.grounded=true
  }
  g.shots=g.shots.filter(b=>b.owner!==p.id && b.owner!==q.id)
  g.sounds.push('reflect')
  g.stop=0
  return true
}

export const guards=(p,type)=>p.blocking && type!=='Unblockable' &&
  (type!=='Low' || p.ducking) && (type!=='Overhead' || !p.ducking)

function impulse(p,q,distance) {
  const dir=Math.sign(q.x-p.x) || p.facing
  const clipped=q.x+dir*distance-clampX(q.x+dir*distance)
  q.force=dir*distance*.2
  if (clipped && Math.abs(q.x-p.x)<100) p.force=-clipped*.2
}

function damage(p,n) {
  if (p.form) {
    p.form=Math.max(0,p.form-n)
    if (!p.form) { p.color='brown'; p.hex=p.originalHex }
  } else p.health=Math.max(0,Math.round((p.health-n)*100)/100)
}

function vulnerable({q,m,reflected}) {
  if (q.down || q.protect || q.phase || q.burrow || q.status.armor) return false
  if (active(q.action) && q.action.move.id==='rainbowball' && !reflected) return false
  return !(q.ducking && !q.blocking && m.type==='High')
}

// Determine both sides' contact and guard before interrupting either attack.
export function resolve(g,contacts) {
  const hits=contacts.filter(vulnerable).map(c=>{
    const {q,p,m}=c
    if (!c.projectile && active(q.action) && q.action.move.id==='parry' &&
        (q.ducking? !['High','Overhead'].includes(m.type) : m.type!=='Low')) {
      return {p:q,q:p,m:q.action.move,counter:true}
    }
    return {...c,blocked:guards(q,m.type)}
  })
  for (const {p,q,m,blocked,projectile,counter} of hits) {
    if (q.down || q.protect || q.health<=0) continue
    if (q.dizzy) { g.finished=true; g.sounds.push('hit'); return }
    if (p.action && !projectile) {
      p.action.contact=blocked?'block':'hit'
      if (counter) p.action.frame=m.startup+m.active-1
    }
    const power=m.damage>=8 || !!m.launch || !!m.knockdown
    g.stop=Math.max(g.stop,blocked?1:power?4:2)
    g.effects.push({x:q.x-Math.sign(q.x-p.x)*12,y:q.y-({High:60,Low:10}[m.type] || 37),
      life:power?10:7,color:blocked?'#93c5fd':'#fff4ba',power:power && !blocked})
    if (blocked) {
      if (m.special) damage(q,Math.min(Math.max(0,q.health-1),Math.min(1,m.damage*.1)))
      q.blockstun=Math.max(q.blockstun,m.blockstun)
      impulse(p,q,Math.max(9,m.push*.5))
      g.sounds.push('block')
      continue
    }
    const prior=q.combo
    const hits=1+(prior?.hits || 0)
    const scale=Math.max(.25,1-.1*(hits-1))
    const amount=Math.min(q.form || q.health,Math.round(m.damage*scale*
      (p.status.weaken ? .5 : 1)*(q.status.amplify?2:1)*100)/100)
    damage(q,amount)
    g.sounds.push('hit')
    if (m.id==='poisonorb') { onSpecialHit(g,p,q,m); continue }
    interrupt(q)
    q.status.freeze=0
    q.blockstun=0
    q.stun=Math.max(1,m.hitstun-2*Math.max(0,hits-3))
    q.combo={owner:p.id,hits,damage:(prior?.damage || 0)+amount}
    if (hits>=2) p.counter={...q.combo,combo:q.combo,ttl:68}
    impulse(p,q,m.push)
    if (m.special) onSpecialHit(g,p,q,m)
    if (hits>=10 || q.juggle>=5) {
      q.status.freeze=q.stun=0
      q.downKind='fall'
      if (q.grounded) land(q)
      else { q.juggle=6; q.vy=Math.max(10,q.vy); q.protect=30 }
    } else if (!q.grounded || m.launch || q.juggle) {
      q.juggle++
      q.grounded=false
      q.downKind='fall'
      q.vy=-Math.max(3,(m.launch || 11)-2*(q.juggle-1))
    } else if (m.knockdown) {
      q.downKind=m.knockdown
      land(q)
    }
  }
}
