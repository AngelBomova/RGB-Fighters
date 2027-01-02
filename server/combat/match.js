import { teamScores, credit } from './damage.js'
import { active, invincible, fatalHold, fatalDuration, fatalRange } from './moves.js'
import { createBuffer, sample, nextAttack } from './input.js'
import { clampX, nearest, physics, platforms, separate, movePlatforms } from './arena.js'
import { pose } from './pose.js'
import { cast, connects, projectiles } from './specials.js'
import { interrupt, resolve, breaker, landThrow, parrying } from './hits.js'
import { think, planFinish } from './ai.js'

const palette={
  red:'#ef4444', blue:'#3b82f6', green:'#22c55e', black:'#1f2937', white:'#f8fafc',
  purple:'#a855f7', yellow:'#facc15', orange:'#f97316', gray:'#6b7280', brown:'#92400e',
  ultimate:'#ff2020',pink:'#ec4899', rainbow:'#ec4899', monochrome:'#6b7280', transparent:'#e5e7eb',
}
const mirror={red:'#b91c1c', blue:'#1d4ed8', green:'#15803d', black:'#111827', white:'#cbd5e1',
  purple:'#7e22ce', yellow:'#ca8a04', orange:'#c2410c', gray:'#d1d5db',brown:'#451a03',pink:'#be185d'}

function spawn(g,entry,x,breakers=3) {
  const {slot,team,color,username,dummy,aiDifficulty}=entry
  if (color==='ultimate' && !g.config.ai.includes(entry)) throw new Error('AI-only ladder fighter')
  const maxHealth=color==='rainbow'?150:color==='monochrome'?120:100
  const hex=(g.fighters.some(p=>p.color===color) && mirror[color]) || palette[color]
  const p={id:slot,team,color,outfit:entry.outfit,hex,originalHex:hex,username,dummy,level:aiDifficulty || g.config.difficulty,
    secondFatal:!!entry.secondFatal || g.config.ai.includes(entry),
    human:g.config.humans.includes(entry),health:maxHealth,maxHealth,x,y:g.ground,grounded:true,
    walk:0,stride:0,vy:0,force:0,facing:team===1?1:-1,breakers,buffer:createBuffer(),
    status:{},cooldowns:{},flakes:[],action:null,stun:0,blockstun:0,juggle:0,down:0,
    protect:0,breakTime:0,landing:0}
  g.fighters.push(p)
  return p
}

export function newRound(g,practiceReset=false) {
  const previous=g.fighters
  g.fighters=[]
  g.shots=[]
  g.effects=[]
  g.stop=0
  g.time=7200
  g.secondChance=0
  g.phase=practiceReset?'fight':'countdown'
  g.remaining=240
  g.winner=null
  g.fatal=null
  g.drill=false
  const entries=[...g.config.humans,...g.config.ai].sort((a,b)=>a.team-b.team)
  entries.forEach((entry,i)=>{
    const x=entries.length===2?[170,720][i]:[140,240,670,780][i]
    const old=previous.find(f=>f.id===entry.slot)
    const p=spawn(g,entry,x,practiceReset?3:old?.breakers)
    if (old) p.buffer.held=old.buffer.held
    p.usedChance=!practiceReset && !!old?.usedChance
  })
}

// Both offline and friend ladders use zero-based battle indices.
export function teamLadderOpponents(index,order) {
  if (index===8) return ['transparent','monochrome']
  if (index===9) return ['rainbow','ultimate']
  return [order[index],order[(index+4)%order.length]]
}

export function createMatch(config,random=Math.random) {
  const terrain=platforms(config.stage || 'default')
  const g={config,random,scores:teamScores(config),platforms:terrain,ground:terrain.at(-1).y,tick:0,clock:0,
    rounds:[0,0],fighters:[],sounds:[],training:{}}
  newRound(g)
  return g
}

// The previous frame has completed. A positive counter still locks this tick.
// Keeping combo ownership until that last locked tick distinguishes true links.
function control(g,p) {
  const b=p.buffer,keys=b.held
  p.walk=0
  p.flakes=p.flakes.map(n=>n-1).filter(n=>n>0)
  for (const timers of [p.status,p.cooldowns]) for (const key in timers)
    if (--timers[key]<=0) delete timers[key]
  if (p.status.poison && p.status.poison%60===1 && !invincible(p)) {
    credit(g,p.poisoner,Math.min(p.health,p.drain))
    p.health-=p.drain
    const owner=g.fighters.find(o=>o.id===p.poisoner && o.health>0)
    if (owner) owner.health=Math.min(owner.health+p.drain,owner.maxHealth)
  }
  if (p.counter) {
    const continuing=g.fighters.some(f=>f.combo===p.counter.combo)
    if (!continuing && --p.counter.ttl<=0) p.counter=null
  }
  if (p.landing) p.landing--
  if (p.protect) p.protect--
  if (p.breakTime) { p.breakTime--; return }
  if (p.down) {
    if (!--p.down) { p.protect=10; p.downKind=undefined }
    return
  }
  if (p.stun || p.status.freeze || p.juggle) {
    if (p.stun) p.stun--
    return
  }
  p.combo=null
  if (p.blockstun) {
    p.blockstun--
    p.ducking=!!keys.duck
    return
  }
  if (p.action?.move.id==='yellowspear' && active(p.action) &&
      g.shots.some(b=>b.owner===p.id && b.type==='yellowspear')) return
  if (p.action && p.action.frame===p.action.move.total) {
    p.action=null
    p.phase=p.burrow=false
  }
  const old=p.action
  const attack=nextAttack(p,g.clock-1,nearest(g,p))
  if (attack) {
    p.action=attack
    p.lastMove=attack.move
    p.blocking=false
    p.ducking=attack.move.command.startsWith('D') && !attack.move.special ||
      attack.move.id==='purpleroll'
    if (attack.move.special && (attack.move.chargeStep || attack.move.startup>=24)) g.sounds.push('charge_start')
  } else if (old) {
    const m=old.move
    const held=keys['attack'+m.command.at(-1)]
    if (m.channel && !held && old.frame<m.startup) p.action=null
    else if (m.channel && held && active(old) && (m.id!=='heal' || p.health<p.maxHealth)) old.hold++
    else if (m.hold==='release' && held && old.frame<m.startup) {
      old.hold++
      if (old.frame<m.startup-1) old.frame++
    }
    else if (old.frame===m.startup-1 && old.hold<m.hold && held) old.hold++
    else old.frame++
  }
  if (p.action) {
    const a=p.action,m=a.move
    if (m.step && p.grounded && a.frame<m.startup)
      p.walk=p.facing*m.step/(m.startup-1)
    if (m.pose==='upper' && a.frame>=m.startup/2) p.ducking=false
    p.burrow=m.id==='transparentrise' && a.frame<m.startup
    p.phase=m.id==='brownshift' && active(a) && !a.contact
    if (!p.grounded && m.command.startsWith('J')) p.walk=p.drift || 0
    if (p.burrow) {
      p.y=g.ground
      p.walk=(keys.moveLeft?-1:keys.moveRight?1:p.facing)*7
      if (p.x<=20 || p.x>=880) p.facing=p.x<=20?1:-1
    } else if (active(a)) {
      if (m.travel && !a.contact) p.walk=m.travel*p.facing
      if (m.special) cast(g,p,(entry,x)=>spawn(g,entry,x))
      else if (a.frame===m.startup) g.sounds.push(m.pose==='upper'?'uppercut':m.pose==='sweep'?'sweep':
        /kick|wheel|knee|axe/i.test(m.pose)?'kick':'punch')
    }
    const mobile=(m.id==='chargeball' && a.frame<m.startup) || (m.id==='grayhammer' && active(a))
    if (!mobile) return
    const target=nearest(g,p)
    if (target) p.facing=Math.sign(target.x-p.x) || p.facing
  }
  p.ducking=p.grounded && !!keys.duck
  p.blocking=!p.action && p.grounded && !!keys.block && !p.status.seal
  if (p.blocking) return
  if (b.dropTaps?.length>=3 && p.grounded && p.y<g.ground && !p.action) {
    p.buffer={...createBuffer(),held:keys}
    p.y++
    p.vy=2
    p.grounded=p.ducking=false
    p.drift=0
    return
  }
  if (b.jump && b.jump>=g.clock && !p.status.noJump && (p.grounded || (p.status.boost && !p.doubleJump))) {
    b.jump=0
    if (!p.human && p.ducking && p.y<g.ground) { p.y++; p.vy=2 }
    else { p.doubleJump=!p.grounded; p.vy=-22 }
    p.grounded=p.ducking=false
  }
  if (!p.ducking) {
    const speed=(p.action?.move.chargeStep ? .4 : 1)*(p.status.boost?6:5)*(p.status.poison ? .75 : 1)*(p.status.goo ? .5 : 1)
    p.walk=(Number(!!keys.moveRight)-Number(!!keys.moveLeft))*speed
    p.drift=p.walk
    p.stride+=Math.abs(p.walk)*.065
  }
}

function finish(g) {
  g.phase='defeat'
  g.remaining=g.fatal?144:96
  const impact=g.fighters.some(p=>p.finalHit)
  if (!impact) { g.effects=[]; g.stop=0 }
  g.shots=[]
  for (const p of g.fighters) {
    const strike=impact && p.action?.contact ? p.action : null
    interrupt(p)
    p.action=strike
    p.dizzy=false
    if (p.team===g.winner && p.health>0) {
      p.victory=1
      p.vy=p.force=p.landing=0
      p.y=g.ground
      p.grounded=true
    }
    else if (!p.defeat) { p.defeat=1; p.health=0 }
  }
}

function judge(g) {
  if (g.config.practiceDummy) {
    if (g.drill && !g.fighters.some(p=>p.team===2 && p.health>0)) {
      g.winner=1
      checkmate(g)
    }
    return
  }
  const hp=[1,2].map(team=>g.fighters.reduce((sum,p)=>sum+(p.team===team && !p.owner?Math.max(0,p.health):0),0))
  if (hp[0] && hp[1] && g.time>0) return
  g.winner=hp[0]===hp[1]?0:hp[0]>hp[1]?1:2
  g.stop=0
  if (!g.winner || ++g.rounds[g.winner-1]<2) {
    g.phase='round'
    g.remaining=120
    return
  }
  checkmate(g)
}

export function practiceFatal(g) {
  if (!g.config.practiceDummy) return
  newRound(g,true)
  g.drill=true
  g.winner=1
  g.fighters[0].x=419
  g.fighters[1].x=471
  checkmate(g)
}

function checkmate(g) {
  g.phase='checkmate'
  g.secondChance=0
  g.remaining=420
  g.effects=[]
  g.stop=0
  g.shots=[]
  g.fighters=g.fighters.filter(p=>!p.owner)
  const knockout=!g.fighters.some(f=>f.team!==g.winner && f.health>0)
  const loser=g.fighters.filter(p=>p.team!==g.winner).sort((a,b)=>(a.defeat || 0)-(b.defeat || 0))[0]
  for (const p of g.fighters) {
    interrupt(p)
    if (p.form) { p.form=0; p.color=p.originalColor || 'brown'; p.hex=p.originalHex }
    p.ducks=[]
    p.stageReady=!!p.gaveMercy && p.team===g.winner && p.health>0 && knockout
    p.fatalHold=0
    p.status={}
    p.flakes=[]
    p.cooldowns={}
    p.combo=p.counter=p.pull=p.marker=p.tether=null
    p.downKind=undefined
    p.juggle=p.down=p.stun=p.blockstun=p.breakTime=p.protect=p.vy=p.force=0
    p.y=g.ground
    p.grounded=true
    p.summoned=false
    p.ai=null
    if (p===loser) { p.health=1; p.dizzy=true; p.defeat=0 }
    else if (p.team!==g.winner) { p.health=0; p.defeat=40 }
  }
  separate(g)
  planFinish(g,loser)
}

function startFatal(g,p,q,options) {
  g.phase='fatal'
  g.fatal={actor:p.id,target:q.id,color:p.color,...options}
  g.remaining=fatalDuration
  g.shots=[]
  g.effects=[]
  g.stop=0
  g.sounds.push('fatal_error')
}

function checkFinish(g,playing) {
  const q=g.fighters.find(f=>f.dizzy)
  if (!q.health) { finish(g); return }
  let holding=false
  for (const p of playing) {
    if (p.owner) continue
    p.ducks=p.ducks.filter(t=>g.tick-t<=120)
    if (p.stageReady && p.ducks.length>=5)
      return startFatal(g,p,q,{stage:g.config.stage || 'default'})
    if (!p.usedChance && p.ducks.length>=5) {
      p.gaveMercy=true
      p.usedChance=true
      const winningTeam=g.winner
      if (!g.drill) g.rounds[winningTeam-1]--
      g.winner=null
      g.phase='fight'
      g.time=Math.max(g.time,600)
      g.secondChance=60
      g.effects=[]
      g.shots=[]
      g.fighters=g.fighters.filter(f=>!f.owner)
      for (const f of g.fighters) {
        interrupt(f)
        f.ai=null
        f.summoned=false
        f.fatalHold=0
        f.ducks=[]
        f.stageReady=false
        f.tether=f.marker=null
      }
      for (const f of g.fighters) if (f.team!==winningTeam) {
        f.health=1
        f.defeat=0
        f.dizzy=false
      }
      separate(g)
      return
    }
    const close=p.grounded && Math.abs(p.x-q.x)<=fatalRange && p.y===q.y
    const alternate=!!p.buffer.held.duck
    p.fatalHold=close && p.blocking && p.buffer.held.block && (!alternate || p.secondFatal) ? p.fatalHold+1 : 0
    if (p.fatalHold) holding=true
    if (p.fatalHold<fatalHold) continue
    return startFatal(g,p,q,alternate?{variant:2}:{})
  }
  if (!g.drill && --g.remaining<=0 && (!holding || g.remaining<=-fatalHold)) finish(g)
}

function trainingKeys(g,p) {
  const stance=g.training.guard
  const high=nearest(g,p)?.action?.move.type
  return {block:['stand','low','auto'].includes(stance),duck:stance==='low' ||
    stance==='duck' || (stance==='auto' && high==='Low')}
}

function sampleFighter(g,p,keys) {
  if (g.phase==='checkmate' && (!p.usedChance || p.stageReady) && keys.duck &&
      !keys.block && !p.buffer.held.duck && p.grounded && !p.action) {
    p.ducks.push(g.tick)
  }
  sample(p,keys,g.clock)
}

export function step(g,inputs={}) {
  if (g.phase==='over') return
  g.tick++
  for (const p of g.fighters) if (p.color==='ultimate' || p.originalColor==='ultimate') p.rgbTick=g.tick
  if (g.secondChance) g.secondChance--
  if (g.phase==='fatal') {
    if (--g.remaining<=0) finish(g)
    return
  }
  if (g.phase==='defeat') {
    if (g.stop) { g.stop--; g.remaining--; return }
    g.effects=g.effects.filter(e=>--e.life>0)
    for (const p of g.fighters) {
      if (p.finalHit && !p.grounded) physics(g,p)
      if (p.action) {
        const m=p.action.move
        p.action.frame=Math.max(p.action.frame+1,m.startup+m.active)
        if (p.action.frame>m.total) p.action=null
      } else if (p.victory) p.victory++
      if (p.defeat) p.defeat=Math.min(44,p.defeat+1)
    }
    if (--g.remaining<=0) {
      if (g.drill) practiceFatal(g)
      else g.phase='over'
    }
    return
  }
  for (const p of g.fighters) {
    if (p.health<=0) p.defeat=Math.min(44,(p.defeat || 0)+1)
    if (p.health<=0 && !p.grounded) physics(g,p)
    if (p.dizzy || p.health<=0) continue
    const target=nearest(g,p)
    if (target && !p.action && !p.down && !p.juggle && target.x!==p.x) p.facing=Math.sign(target.x-p.x)
    if (p.human) {
      if (!p.grounded || p.action || p.y>=g.ground) p.buffer.dropTaps=[]
      const changes=inputs[p.id]
      for (const keys of Array.isArray(changes)?changes:changes?[changes]:[]) {
        if (g.phase==='fight' && p.grounded && p.y<g.ground && !p.action && !p.down &&
            !p.stun && !p.blockstun && !p.breakTime && !p.status.freeze && !p.buffer.attacks.length &&
            !Object.keys(keys).some(key=>key!=='duck' && keys[key])) {
          if (keys.duck && !p.buffer.held.duck) {
            const taps=(p.buffer.dropTaps || []).filter(t=>g.tick-t<=36)
            p.buffer.dropTaps=[...taps,g.tick]
          }
        } else p.buffer.dropTaps=[]
        sampleFighter(g,p,keys)
      }
    }
  }
  if (g.phase==='countdown' || g.phase==='round') {
    for (const p of g.fighters) p.buffer={...createBuffer(),held:p.buffer.held}
    if (--g.remaining<=0) {
      if (g.phase==='round') newRound(g)
      else g.phase='fight'
    }
    return
  }
  if (g.phase==='fight' && !g.config.practiceDummy) g.time--
  const playing=g.fighters.filter(p=>p.health>0 && !p.dizzy)
  for (const p of playing) {
    if (!p.human && !g.stop) sampleFighter(g,p,p.dummy?trainingKeys(g,p):think(g,p))
    breaker(g,p)
    p.buffer.breaker=false
  }
  if (g.stop>0) { g.stop--; if (g.time<=0 && g.phase==='fight') judge(g); return }
  g.clock++
  movePlatforms(g)
  g.effects=g.effects.filter(e=>--e.life>0)
  for (const p of playing) {
    if (p.tether && !playing.some(f=>f.id===p.tether)) p.tether=null
    control(g,p)
    if (p.thrown?.grip) continue
    if (p.thrown) p.force=p.thrown.vx
    physics(g,p)
    if (p.thrown && p.grounded) landThrow(g,p)
    const a=p.action
    if (active(a) && a.move.travel && (p.x<=19 || p.x>=881))
      a.frame=a.move.startup+a.move.active-1
  }
  // Move the captured fighter with the thrower until release. A teammate
  // interrupting the windup frees the victim before any damage is dealt.
  for (const q of playing) {
    const t=q.thrown
    if (!t?.grip) continue
    const p=playing.find(f=>f.id===t.owner)
    if (!p?.action?.grip) {
      q.thrown=null
      q.stun=0
      continue
    }
    p.action.grip=--t.grip
    const dx=p.x+39*p.facing-q.x
    q.x=clampX(q.x+dx*.32)
    q.y=p.y
    if (t.grip) continue
    t.vx=p.facing*10
    q.grounded=false
    q.launchFloor=p.y
    q.juggle=1
    q.vy=-p.action.move.launch
    q.downKind='fall'
    g.sounds.push('kick')
  }
  // Pull after both players move so the stun lasts exactly 120 simulation ticks for either slot.
  for (const p of playing) {
    const a=p.action
    if (!a?.pullTarget) continue
    const q=playing.find(f=>f.id===a.pullTarget)
    delete a.pullTarget
    if (!q || q.protect || q.down || q.burrow || q.phase || invincible(q)) continue
    if (parrying(q)) {
      resolve(g,[{p,q,m:a.move}])
      continue
    }
    interrupt(q)
    q.pull=p.id
    q.stun=120
    q.vy=q.force=q.blockstun=q.juggle=q.status.freeze=0
    q.downKind=null
  }
  for (const q of playing) {
    if (!q.pull) continue
    const p=playing.find(f=>f.id===q.pull)
    if (!p || !q.stun) { q.pull=null; continue }
    const dx=p.x-q.x,dy=p.y-q.y
    const distance=Math.max(0,Math.abs(dx)-42)
    q.x+=Math.sign(dx)*Math.min(18,distance)
    q.y+=Math.sign(dy)*Math.min(18,Math.abs(dy))
    q.vy=q.force=0
    q.grounded=p.grounded && q.y===p.y
    if (distance<=18 && q.y===p.y) q.pull=null
  }
  separate(g)
  const poses=new Map(g.fighters.map(p=>[p,pose(p,g.clock)]))
  const contacts=[]
  for (const p of playing) {
    const a=p.action
    if (!active(a) || (a.move.id==='throw' && a.contact)) continue
    const targets=a.move.id==='monochromegrab' || a.move.id==='throw'
      ? [...g.fighters].sort((l,r)=>Math.abs(p.x-l.x)-Math.abs(p.x-r.x)) : g.fighters
    for (const q of targets) {
      if (q.team===p.team || q.health<=0 || a.victims.includes(q.id)) continue
      if (connects(p,q,poses.get(p),poses.get(q))) {
        a.victims.push(q.id)
        contacts.push({p,q,m:a.move})
        if (a.move.id==='monochromegrab') break
      }
    }
  }
  projectiles(g,poses,contacts)
  resolve(g,contacts)
  for (const p of g.fighters) {
    if (p.health>0 || p.defeat) continue
    interrupt(p)
    p.defeat=1
    if (p.owner) {
      const owner=g.fighters.find(f=>f.id===p.owner)
      if (owner) owner.summoned=false
    }
  }
  g.fighters=g.fighters.filter(p=>!p.owner || p.health>0)
  if (g.phase==='checkmate') {
    checkFinish(g,playing)
  } else judge(g)
}

export function fixedClock(run) {
  let debt=0
  return ms=>{
    debt+=ms*60
    while (debt>=1000-1e-7) { debt-=1000; run() }
  }
}

export function snapshot(g) {
  const {tick,clock,time,phase,remaining,winner,rounds,shots,effects,stop}=g
  const fighters=g.fighters.map(f=>{
    const copy={...f,health:f.dizzy?0:f.health}
    for (const key of ['ai','buffer','cooldowns','lastMove','originalHex']) delete copy[key]
    return copy
  })
  return {scores:phase==="over"?g.scores:undefined,tick,clock,time,phase,remaining,winner,rounds,fighters,effects,stop,secondChance:g.secondChance,fatal:g.fatal,drill:g.drill,
    shots:shots.map(b=>({type:b.type,x:b.x,y:b.y,vx:b.vx,color:b.color,radius:b.radius,
      rgb:b.rgb,width:b.width,height:b.height,delay:b.delay})),sounds:g.sounds.splice(0)}
}
