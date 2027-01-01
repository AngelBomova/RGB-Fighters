import { credit } from './damage.js'
import { nearest, clampX } from './arena.js'
import { touches } from './pose.js'
import { active, invincible, roster, chargeDamage, chargeRadius } from './moves.js'

const sounds = {
  iceball:'iceball', snowflake:'iceball', sloworb:'sloworb', poisonorb:'poisonball', greenarc:'poisonball',
  whiteball:'white_low', whitedrop:'white_drop', blackball:'voidball', chargeball:'chargeball',
  tripleball:'orange_triple', shotgunpellet:'orange_triple', downshot:'orange_triple', purpleball:'purple_damage',
  boost:'purple_boost', haste:'orange_orb', armor:'purple_boost', reflect:'reflect', heal:'heal',
  yellowspear:'yellow_spear', yellowwave:'yellow_spear', orangeharpoon:'yellow_spear', dash:'dash',
  purpleroll:'dash', fireanti:'uppercut', grayhammer:'uppercut', transparentpound:'white_drop',
}

function shoot(g,p,m,opts={}) {
  g.shots.push({type:m.id,move:m,owner:p.id,team:p.team,rgb:p.color==='ultimate' || p.originalColor==='ultimate',x:p.x+p.facing*18,
    y:p.y-(m.type==='Low'?12:m.type==='High'?53:37),vx:p.facing*(m.speed || 10),vy:0,
    radius:m.radius || 9,color:p.hex,life:420,...opts})
}

export function peakShape(b) {
  const x=b.x+b.width/2
  return [[x,b.y+b.radius],[x,b.y+b.height-b.radius]]
}

export function cast(g,p,spawn) {
  const a=p.action,m=a.move,id=m.id,target=nearest(g,p)
  if (!target) return
  const elapsed=a.frame-m.startup
  if (id==='rainbowball' && elapsed%12===0) shoot(g,p,m,{radius:7,life:115})
  if (id==='heal' && a.hold%m.healInterval===0) p.health=Math.min(p.maxHealth,p.health+1)
  if (id==='grayhammer' && elapsed%30===0) a.victims=[]
  if (elapsed || (m.channel && a.hold)) return
  if (id==='orangeharpoon' && p.tether) {
    a.pullTarget=p.tether
    p.tether=null
    g.sounds.push('yellow_spear')
    return
  }
  g.sounds.push(sounds[id] || 'fireball')
  const haste=p.status.haste ? .5 : 1
  p.cooldowns[id]=Math.ceil(m.cooldown*haste*(1+p.flakes.length*.5))
  switch (id) {
    case 'boost': p.status.boost=480; break
    case 'haste': p.status.haste=600; break
    case 'armor': p.status.armor=300; break
    case 'summon': {
      const color=roster[Math.floor(g.random()*11)]
      const ally=spawn({slot:'ally-'+p.id,team:p.team,color,aiDifficulty:p.level},clampX(p.x+p.facing*56))
      ally.maxHealth=ally.health=15
      ally.owner=p.id
      p.summoned=true
      break
    }
    case 'pinkteleport':
      if (!p.marker) {
        p.marker={x:p.x,y:p.y,facing:p.facing}
        p.cooldowns[id]=180
      } else {
        p.x=p.marker.x
        p.y=p.marker.y
        p.marker=null
        p.vy=0
        a.explode=true
        g.effects.push({x:p.x,y:p.y-36,life:14,blast:true,rgb:p.color==='ultimate',radius:m.range,color:'#f9a8d4'})
      }
      break
    case 'transparentrise': p.vy=-18; p.grounded=false; break
    case 'orangeharpoon': shoot(g,p,m); break
    case 'yellowspear': shoot(g,p,m,{color:'#facc15'}); break
    case 'chargeball': {
      const damage=chargeDamage(a)
      shoot(g,p,{...m,damage,hitstun:Math.min(30,10+damage),push:Math.min(24,6+Math.floor(damage/2))},
        {radius:chargeRadius(a)})
      break
    }
    case 'shotgunpellet':
    case 'downshot':
      for (const s of [-.22,-.07,.07,.22]) {
        shoot(g,p,m,id==='downshot'?{x:p.x,y:p.y-39,vx:s*43,vy:11,radius:5}:
          {vx:p.facing*13,vy:s*13,radius:5})
      }
      if (id==='downshot') { p.vy=-22; p.grounded=false }
      break
    case 'pinkplus':
      for (let i=0;i<8;i++) {
        const angle=i*Math.PI/4
        shoot(g,p,{...m,type:i%4===0?'High':i<4?'Overhead':'Low'},
          {x:p.x,y:p.y-39,vx:Math.cos(angle)*8.5,vy:Math.sin(angle)*8.5})
      }
      break
    case 'tripleball':
      for (const delay of [0,3,6]) shoot(g,p,m,{delay})
      break
    case 'whitedrop': shoot(g,p,m,{x:target.x,y:-36,vx:0,vy:13,radius:12}); break
    case 'yellowwave': shoot(g,p,m,{x:target.x,y:g.ground+22,vx:0,vy:-3.25,radius:29,width:60,height:60}); break
    case 'graypeak': shoot(g,p,m,{x:clampX(p.x+p.facing*m.range)-40,y:p.y-132,vx:0,width:80,height:132,radius:40,life:120}); break
    case 'greenarc': shoot(g,p,m,{x:p.x,y:p.y-37,vx:(target.x-p.x)/42,vy:(target.y-p.y)/42-10.32,gravity:.48}); break
    case 'rainbowgrenade': shoot(g,p,m,{vx:p.facing*6.6,vy:-11.5,gravity:.62,radius:20,bounces:0}); break
    case 'fireball': case 'sloworb': case 'iceball': case 'snowflake': case 'whiteball':
    case 'purpleball': case 'poisonorb': case 'blackball': case 'graywind':
    case 'browncolorball': case 'transparentdebuff': case 'monochromeball': case 'monochromewave':
      shoot(g,p,m)
  }
}

// Local attacks use the same joints as the renderer. Area effects have their
// own shapes and targets, separate from the body of the caster.
export function connects(p,q,body,other) {
  const {move:m,explode}=p.action
  const dx=q.x-p.x,dy=q.y-p.y
  if (m.id==='throw') return dx*p.facing>0 && dx*p.facing<=m.range+8 && Math.abs(dy)<18
  if (!m.special || ['dash','monochromegrab'].includes(m.id))
    return touches(body.strike,other.hurt)
  switch (m.id) {
    case 'purpleroll': return Math.abs(dx)<=m.range+10 && Math.abs(dy)<34
    case 'brownshift': return Math.abs(dx)<=m.range && Math.abs(dy)<52
    case 'fireanti': return dy < -35 && Math.hypot(dx,dy+36)<=m.range
    case 'transparentrise': return Math.abs(dx)<=m.range && Math.abs(dy)<95
    case 'transparentpound': return q.grounded
    case 'pinkteleport': return explode && Math.hypot(dx,dy)<=m.range
    case 'grayhammer': return Math.hypot(dx,dy)<=m.range
    default: return false
  }
}

export function onSpecialHit(g,p,q,m) {
  const s=q.status
  if (m.freeze && !s.thaw) { s.freeze=m.freeze; s.thaw=m.freeze+120 }
  switch (m.id) {
    case 'snowflake': q.flakes.push(180); break
    case 'sloworb': s.noJump=900; break
    case 'poisonorb': s.poison=m.ticks*60; q.poisoner=p.id; q.drain=m.drain; break
    case 'purpleball': s.amplify=300; break
    case 'blackball': s.seal=600; break
    case 'transparentdebuff': s.weaken=300; break
    case 'yellowspear':
      q.x=clampX(p.x+p.facing*45)
      q.y=p.y
      q.vy=q.force=q.juggle=0
      q.grounded=p.grounded
      break
    case 'orangeharpoon':
      if (p.color==='orange' || p.color==='ultimate') p.tether=q.id
      break
    case 'browncolorball':
      if (p.color!=='brown' && p.color!=='ultimate') break
      if (q.color==='brown' || q.color==='ultimate' || q.originalColor==='ultimate') p.health=Math.min(p.maxHealth,p.health+5)
      else { p.originalColor ||= p.color; p.form=5; p.color=q.color; p.hex=q.hex }
      break
  }
}

function blast(g,b,p,contacts,direct) {
  const goo=b.type==='greenarc'
  for (const q of g.fighters) {
    if (q.team===p.team || q.health<=0) continue
    if (q===direct || Math.hypot(q.x-b.x,q.y-30-b.y)<=(goo?55:65))
      contacts.push({p,q,m:b.move,projectile:true})
  }
  if (goo) shoot(g,p,b.move,{type:'greenresidue',x:b.x,y:direct?.y || b.y,vx:0,radius:60,life:180})
  g.effects.push({x:b.x,y:b.y,color:b.color,life:14,blast:true,rgb:b.rgb})
}

export function projectiles(g,poses,contacts) {
  const peaks=g.shots.filter(b=>b.type==='graypeak')
  for (const b of [...g.shots]) {
    if (b.delay>0) { b.delay--; continue }
    const p=g.fighters.find(f=>f.id===b.owner)
    if (!p || b.life--<=0) continue
    if (b.type==='greenresidue') {
      for (const q of g.fighters) {
        if (q.dizzy || q.team===p.team || invincible(q) || !q.grounded || Math.abs(q.x-b.x)>60 || Math.abs(q.y-b.y)>16) continue
        q.status.goo=14
        if (b.life%60===0 && !q.protect && !q.down) {
          credit(g,p.id,Math.min(2,q.health))
          q.health-=2
        }
      }
      continue
    }
    const peak=b.type==='graypeak'
    const grenade=b.type==='rainbowgrenade'
    const explosive=grenade || b.type==='greenarc'
    if (b.move.homing) {
      const t=nearest(g,p)
      if (t) {
        const angle=Math.atan2(t.y-42-b.y,t.x-b.x)
        b.vx=Math.cos(angle)*b.move.speed
        b.vy=Math.sin(angle)*b.move.speed
      }
    }
    b.vy+=b.gravity || 0
    b.x+=b.vx
    b.y+=b.vy
    if (explosive && b.vy>0) {
      const floor=g.platforms.find(l=>b.x>=l.x && b.x<=l.x+l.width && b.y>=l.y && b.y-b.vy<=l.y)
      if (floor) {
        b.y=floor.y
        if (grenade && ++b.bounces<3) b.vy*=-.72
        else { blast(g,b,p,contacts); b.life=0; continue }
      }
    }
    if (!peak) {
      const wall=peaks.find(w=>w.life && b.x>=w.x && b.x<=w.x+w.width && b.y>=w.y && b.y<=w.y+w.height)
      if (wall) { wall.life=b.life=0; continue }
    }
    for (const q of g.fighters) {
      if (q.health<=0 || q.team===p.team || q.burrow || q.phase) continue
      const body=poses.get(q)
      const shape=peak ? peakShape(b) : [[b.x,b.y-(b.height || 0)/2]]
      if (peak && body.strike && touches(body.strike,shape.map(point=>[point,b.radius]))) { b.life=0; break }
      if (!touches(shape,body.hurt,b.radius)) continue
      if (active(q.action) && q.action.move.id==='reflect' && !grenade && !peak) {
        b.owner=q.id
        b.team=q.team
        b.vx=Math.sign(p.x-q.x || q.facing)*Math.max(8,Math.abs(b.vx))
        b.vy=0
        b.reflected=true
        g.sounds.push('reflect')
        break
      }
      if (b.move.type==='High' && q.ducking && !q.blocking) continue
      if (explosive) blast(g,b,p,contacts,q)
      else contacts.push({p,q,m:b.move,projectile:true,reflected:b.reflected})
      b.life=0
      break
    }
  }
  g.shots=g.shots.filter(b=>b.life>0 && b.x>-50 && b.x<950 && b.y<590 && b.y>-400)
}
