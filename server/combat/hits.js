import { credit } from './damage.js'
import { active, hitDamage, comboPercent, invincible, airLimit, comboLimit, uppercutLimit } from './moves.js'
import { clampX, land } from './arena.js'
import { createBuffer } from './input.js'
import { onSpecialHit } from './specials.js'

export function interrupt(p) {
  p.action=p.pull=p.thrown=null
  p.burrow=p.phase=p.blocking=p.ducking=false
  p.walk=0
  p.buffer={...createBuffer(),held:p.buffer.held}
}

export function breaker(g,q) {
  if (q.thrown?.grip || !q.buffer.breaker || !q.breakers || q.down || q.dizzy || q.blocking || q.action ||
      !(q.juggle || (q.combo?.hits>=2 && (q.stun || q.status.freeze)))) return false
  const p=g.fighters.find(f=>f.id===q.combo?.owner)
  if (!p || p.health<=0) return false
  q.breakers--
  const dir=q.x>=p.x?1:-1
  const gap=Math.max(0,160-Math.abs(q.x-p.x))
  for (const f of [p,q]) {
    if (f===p && invincible(f)) continue
    interrupt(f)
    f.combo=f.counter=f.pull=f.tether=null
    f.stun=f.blockstun=f.juggle=f.status.freeze=f.down=f.force=f.vy=0
    f.breakTime=18
    f.protect=23
    const sign=f===q?dir:-dir
    const other=f===q?p:q
    const room=Math.abs(other.x-clampX(other.x-sign*gap/2))
    f.force=sign*(gap-room)*.2
    f.breakerPose=f===q?'burst':'recoil'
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

function damage(g,source,p,n) {
  credit(g,source,Math.min(n,p.form || p.health))
  if (p.form) {
    p.form=Math.max(0,p.form-n)
    if (!p.form) { p.color=p.originalColor || 'brown'; p.hex=p.originalHex }
  } else p.health=Math.max(0,p.health-n)
}

export function landThrow(g,q) {
  const {amount,owner,combo}=q.thrown
  q.thrown=null
  q.force=0
  damage(g,owner,q,amount)
  const p=g.fighters.find(f=>f.id===owner)
  if (combo && p?.counter?.combo===combo) p.counter.damage+=amount
  g.effects.push({x:q.x,y:q.y-8,life:10,power:true,color:'#fff4ba'})
  g.sounds.push('hit')
}

export const parrying=q=>active(q.action) && q.action.move.id==='parry'

function vulnerable({q,m,reflected,projectile}) {
  if (!projectile && parrying(q)) return !invincible(q)
  if (m.id==='throw') {
    const ducked=q.ducking && !q.blocking && !q.stun && !q.status.freeze
    if (!q.grounded || q.juggle || ducked) return false
  }
  if (q.thrown || (q.action?.move.id==='monochromegrab' && q.action.frame<q.action.move.startup)) return false
  if (q.down || q.protect || q.phase || q.burrow || invincible(q)) return false
  if (active(q.action) && q.action.move.id==='rainbowball' && !reflected) return false
  return !(q.ducking && !q.blocking && m.type==='High')
}

// Determine both sides' contact and guard before interrupting either attack.
export function resolve(g,contacts) {
  const hits=contacts.filter(vulnerable).map(c=>{
    const {q,p,m}=c
    if (!c.projectile && parrying(q)) {
      return invincible(p) ? null : {p:q,q:p,m:q.action.move,counter:true}
    }
    return {...c,blocked:guards(q,m.type)}
  }).filter(Boolean)
  for (const {p,q,m,blocked,projectile,counter} of hits) {
    if (q.down || q.protect || q.health<=0 || q.thrown) continue
    if (m.id==='throw' && (!p.action || p.action.contact)) continue
    // Check the live chain here, including earlier contacts on this same tick.
    const uppercut=m.pose==='upper' && !m.special
    const uppercuts=q.combo?.uppercuts || 0
    if (uppercut && uppercuts>=uppercutLimit) continue
    if (p.action && !projectile) {
      p.action.contact=blocked?'block':'hit'
      if (counter || m.travel) p.action.frame=m.startup+m.active-1
    }
    const power=(m.baseDamage ?? m.damage)>=8 || !!m.launch || !!m.knockdown
    g.stop=Math.max(g.stop,blocked?1:power?4:2)
    g.effects.push({x:q.x-Math.sign(q.x-p.x)*12,y:q.y-({High:60,Low:10}[m.type] || 37),
      life:power?10:7,rgb:p.color==='ultimate' || p.originalColor==='ultimate',color:blocked?'#93c5fd':'#fff4ba',power:power && !blocked})
    if (blocked) {
      const chip=Math.floor((m.baseDamage ?? m.damage)/4)
      if (chip) damage(g,p.id,q,Math.min(Math.max(0,q.health-1),Math.ceil(chip*(m.damageRate ?? 100)/100)))
      q.blockstun=Math.max(q.blockstun,m.blockstun)
      impulse(p,q,Math.max(9,m.push*.5))
      g.sounds.push('block')
      continue
    }
    if (q.dizzy) {
      q.health=0
      q.finalHit=true
      q.grounded=false
      q.juggle=1
      q.launchFloor=q.y
      q.vy=-(m.launch || (power?14:9))
      impulse(p,q,Math.max(48,m.push))
      g.sounds.push('hit')
      return
    }
    if (m.id==='throw') {
      interrupt(q)
      q.status.freeze=q.blockstun=q.force=q.vy=0
      q.stun=21
      q.facing=-p.facing
      if (q.combo) {
        q.combo={...q.combo,owner:p.id,hits:q.combo.hits+1}
        p.counter={...q.combo,combo:q.combo,ttl:68}
      }
      q.thrown={owner:p.id,amount:m.damage,grip:20,style:p.color,combo:q.combo}
      p.action.grip=20
      p.force=0
      continue
    }
    const prior=q.combo
    const hits=1+(prior?.hits || 0)
    const percent=m.pellets?100:comboPercent(hits)
    const scaled=percent*(p.status.weaken ? .5 : 1)*(q.status.amplify?2:1)
    const amount=Math.min(q.form || q.health,Math.max(m.damage?1:0,hitDamage(m,scaled)))
    const throwing=m.id==='monochromegrab' && hits<comboLimit && q.juggle<airLimit-1
    if (!throwing) damage(g,p.id,q,amount)
    g.sounds.push('hit')
    if (m.id==='poisonorb') { onSpecialHit(g,p,q,m); continue }
    interrupt(q)
    q.status.freeze=0
    q.blockstun=0
    q.stun=Math.max(1,m.hitstun-2*Math.max(0,hits-3))
    q.combo={owner:p.id,hits,uppercuts:uppercuts+Number(uppercut),damage:(prior?.damage || 0)+(throwing?0:amount)}
    if (hits>=2) p.counter={...q.combo,combo:q.combo,ttl:68}
    impulse(p,q,q.juggle && !m.pellets && !m.fullPush ? Math.min(3,m.push*.25) : m.push)
    if (throwing) {
      q.x=clampX(p.x+p.facing*m.range)
      q.y=p.y
      q.thrown={amount,owner:p.id,vx:22*p.facing,combo:q.combo}
    }
    if (m.special) onSpecialHit(g,p,q,m)
    if (hits>=comboLimit || q.juggle>=airLimit-1) {
      q.status.freeze=q.stun=0
      q.downKind='fall'
      if (q.grounded) land(q)
      else { q.juggle=airLimit; q.vy=Math.max(10,q.vy); q.protect=120 }
    } else if (!q.grounded || m.launch || q.juggle) {
      if (!q.juggle) q.launchFloor=Math.min(g.ground,Math.max(p.y,q.y))
      q.juggle++
      q.grounded=false
      q.downKind='fall'
      q.vy=m.launch ? -Math.max(13,m.launch-1.5*(q.juggle-1)) : -Math.max(7,10-q.juggle*.25)
    } else if (m.knockdown) {
      q.downKind=m.knockdown
      land(q)
    }
  }
}
