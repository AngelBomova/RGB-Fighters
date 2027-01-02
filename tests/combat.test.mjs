import { ladderOutcome, ladderTime } from '../src/ladder.js'
import { rgbGradient } from '../src/projectiles.js'
import { sample, nextAttack } from '../server/combat/input.js'
import { renderFatal } from '../src/fatal.js'
import { onSpecialHit } from '../server/combat/specials.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, step, fixedClock, snapshot, practiceFatal, newRound } from '../server/combat/match.js'
import { books, roster, active } from '../server/combat/moves.js'
import { platformPosition, platforms, stages } from '../server/combat/arena.js'
import { arenaZoom, render } from '../src/render.js'
import { fighterUnlocked, forcedColor, selectionColors, hasSecondFatal } from '../server/combat/access.js'
import { chargeDamage } from '../server/combat/moves.js'
import { visiblePins } from '../src/bindings.js'
import { allowedOutfit, items } from '../server/combat/cosmetics.js'
import { pose } from '../server/combat/pose.js'
import { ladderScores } from '../server/combat/damage.js'
import { guards, resolve, landThrow } from '../server/combat/hits.js'

function duel(color='red',distance=43,stage='default') {
  const g=createMatch({stage,humans:[{slot:'p1',color,team:1},{slot:'p2',color:'blue',team:2}],ai:[]})
  g.phase='fight'
  const [p,q]=g.fighters
  p.x=100
  q.x=p.x+distance
  return {g,p,q}
}
const advance=(g,n)=>{for(let i=0;i<n;i++) step(g)}
function key(symbol,facing=1) {
  if (symbol==='1+3') return {attack1:true,attack3:true}
  if (symbol==='2+4') return {attack2:true,attack4:true}
  const input={}
  if (symbol.includes('U')) input.jump=true
  if (symbol.includes('D')) input.duck=true
  if (symbol.includes('B') || symbol.includes('F'))
    input[symbol.includes('F')===(facing===1)?'moveRight':'moveLeft']=true
  if (/\d$/.test(symbol)) input['attack'+symbol.at(-1)]=true
  return input
}
function enter(g,m) {
  const f=g.fighters[0].facing
  if (m.special) for (const d of m.command.slice(0,2)) {
    step(g,{p1:key(d,f)})
    step(g,{p1:{}})
    advance(g,6)
  }
  step(g,{p1:key(m.special?m.command.at(-1):m.command,f)})
}
for (const color of roster) {
  const book=books[color]
  test(color+' normals, startup / active / recovery and damage',()=>{
    for (const m of Object.values(book.normals)) {
      const {g,p,q}=duel(color)
      if (m.command.startsWith('J')) { p.y-=25; p.grounded=false; p.vy=-5 }
      enter(g,m)
      assert.equal(p.action.move,m)
      advance(g,m.startup-2)
      assert.equal(q.health,100,m.command)
      assert.ok(!active(p.action))
      step(g)
      assert.ok(active(p.action))
      assert.equal(q.health,100-m.damage,m.command)
      advance(g,g.stop+m.active-1)
      assert.ok(active(p.action))
      advance(g,m.recovery)
      assert.equal(p.action.frame,m.total)
      assert.equal(q.health,100-m.damage)
      step(g)
      assert.equal(p.action,null)
    }
  })
  test(color+' all directional specials from either side',()=>{
    for (const m of book.specials) for (const facing of [-1,1]) {
      const {g,p,q}=duel(color,130)
      if (facing===-1) { p.x=370; p.facing=-1 }
      enter(g,m)
      assert.equal(p.action?.move,m,m.command)
      step(g,{p1:m.channel?key(m.command.at(-1)): {}})
      advance(g,m.startup-3)
      assert.equal(q.health,100)
      assert.ok(!p.cooldowns[m.id])
      step(g)
      assert.ok(active(p.action))
      assert.ok(p.cooldowns[m.id],m.id)
      const snap=JSON.parse(JSON.stringify(snapshot(g)))
      assert.equal(snap.fighters[0].action.move.id,m.id)
      step(g,{p1:{}})
      advance(g,m.total+130)
      assert.ok(!p.action)
      assert.ok(Number.isFinite(q.health))
    }
  })
  test(color+' dialed strings reach every hit',()=>{
    for (const route of book.strings) {
      const {g,p,q}=duel(color,40)
      const seen=[],damage=[]
      const inputs=route.hits.flatMap(m=>[key(m.command),{}])
      for (let i=0;i<110;i++) {
        step(g,{p1:inputs[i] || {}})
        if (p.action?.frame===1 && !g.stop) seen.push(p.action.move)
        const loss=100-q.health-damage.reduce((a,b)=>a+b,0)
        if (loss) damage.push(loss)
      }
      assert.deepEqual(seen.map(m=>m.name),route.hits.map(m=>m.name),route.command)
      assert.deepEqual(damage,route.damage.filter(Boolean),route.command)
      assert.equal(damage.length,route.hits.length)
    }
  })
}
for (const stage in stages) test(stage+' CPU approaches across every pair of platforms',()=>{
  const ledges=platforms(stage)
  for (const difficulty of ['easy','medium','hard','expert']) for (const start of ledges)
    for (const goal of ledges) for (const edge of [.1,.9]) {
      let seed=42
      const g=createMatch({stage,difficulty,humans:[{slot:'p1',color:'red',team:1}],
        ai:[{slot:'cpu',color:'blue',team:2}]},()=> (seed=seed*16807%2147483647)/2147483647)
      g.phase='fight'
      const [q,p]=g.fighters
      p.x=start.x+start.width*edge
      p.y=start.y
      q.x=goal.x+goal.width*(1-edge)
      q.y=goal.y
      const reached=()=>q.health<100 || (p.grounded && p.y===q.y && Math.abs(p.x-q.x)<80)
      for (let k=0;k<480 && !reached();k++) step(g)
      assert.ok(reached(),JSON.stringify({difficulty,start,goal,edge}))
    }
})

test('moving ledges carry grounded fighters and match the online clock',()=>{
  for (const stage of ['glitch','lair']){
    const moving=platforms(stage).filter(l=>l.travel)
    assert.equal(moving.length,stage==='glitch'?1:3)
    for(const start of moving){
      const {g,p,q}=duel('red',45,stage)
      p.x=start.x+start.width/2
      p.y=start.y
      q.x=880
      for(let i=0;i<start.period;i++){
        step(g)
        assert.ok(p.grounded)
        const pos=platformPosition(start,snapshot(g).clock)
        assert.ok(Math.abs(p.x-pos.x-start.width/2)<1e-6)
        assert.equal(p.y,pos.y)
        if(i===40) assert.notEqual(p.y,start.y)
      }
    }
  }
})

test('jumping and neutral triple duck release fighters from moving ledges',()=>{
  for(const stage of ['glitch','lair']) for(const jump of [true,false]){
    const {g,p,q}=duel('red',45,stage)
    const l=g.platforms[0]
    p.x=l.x+l.width/2
    p.y=l.y
    q.x=850
    advance(g,20)
    step(g,{p1:jump?{jump:true}:Array.from({length:3},()=>[{duck:true},{}]).flat()})
    assert.ok(!p.grounded)
    assert.ok(jump?p.y<l.y:p.y>l.y)
    step(g,{p1:{}})
    advance(g,70)
    assert.ok(p.grounded)
    if(!jump) assert.ok(p.y>l.y)
  }
})

test('Red grounded finishes and counters',()=>{
  for (const [i,route] of books.red.strings.entries()) {
    const {g,p,q}=duel()
    const inputs=route.hits.flatMap(m=>[key(m.command),{}])
    const contacts=[]
    for (let j=0;j<80;j++) {
      const hp=q.health
      step(g,{p1:inputs[j] || {}})
      if (q.health!==hp) contacts.push([q.downKind,q.down,q.stun,p.counter?.hits])
      assert.equal(q.juggle,0)
    }
    assert.equal(contacts.length,route.hits.length,route.command)
    if (route.command==='1 1 2') assert.ok(q.x-p.x>155)
    if (route.command==='3 3 3') {
      assert.ok(q.x-p.x>120)
      assert.equal(contacts.at(-1)[1],0)
    }
    if (route.command==='1 2 3 4') assert.equal(route.hits.at(-1).type,'Overhead')
    if (i<3) {
      assert.equal(contacts.at(-1)[0],['roll','fall',undefined][i])
      assert.equal(contacts.at(-1)[3],route.hits.length)
      assert.ok(q.x>190)
    }
  }
})
test('stance matrix, crouch evasion and same-tick trades',()=>{
  for(const duck of [false,true]) for(const type of ['High','Mid','Low','Overhead','Unblockable'])
    assert.equal(guards({blocking:true,ducking:duck},type),['High','Mid',duck?'Low':'Overhead'].includes(type))
  for(const defense of [{duck:true},{block:true},{attack1:true}]) {
    const {g,p,q}=duel()
    step(g,{p1:key('1'),p2:defense})
    advance(g,6)
    const trade=defense.attack1 && books.blue.normals['1'].startup===books.red.normals['1'].startup
    assert.equal(p.health,trade?100-books.blue.normals['1'].damage:100)
    assert.equal(q.health,trade?p.health:defense.attack1?100-books.red.normals['1'].damage:100)
    assert.equal(q.blockstun,defense.block?9:0)
  }
})
test('breakers require a combo, consume one edge and persist between rounds',()=>{
  const {g,p,q}=duel()
  step(g,{p2:{breaker:true}})
  assert.equal(q.breakers,3)
  for(let i=2;i>=0;i--) {
    step(g,{p2:{}})
    resolve(g,[{p,q,m:books.red.normals.D1}])
    step(g,{p2:{breaker:true}})
    assert.equal(q.breakers,i)
    assert.ok(!q.juggle && !q.stun && !q.combo && !p.counter)
    advance(g,30)
    assert.equal(q.breakers,i)
  }
  q.health=0
  step(g)
  advance(g,120)
  assert.equal(g.fighters[1].breakers,0)
})
test('Checkmate ends on the first hit or timeout and plays a normal victory',()=>{
  for(const attack of ['1','D1','B4','BF2',null]) {
    const {g,p,q}=duel()
    g.rounds[0]=1
    q.health=0
    step(g)
    assert.equal(g.phase,'checkmate')
    step(g,{p2:{jump:true,breaker:true,block:true}})
    assert.ok(q.dizzy && !q.blocking && q.grounded)
    if (attack) {
      const move=attack==='BF2'?books.red.specials[0]:books.red.normals[attack]
      enter(g,move)
      advance(g,move.startup-2)
      assert.equal(g.phase,'checkmate')
      step(g)
      if (attack==='BF2' && g.shots.length) step(g)
      assert.ok(q.vy<0 && q.force>0)
    } else {
      advance(g,418)
      assert.equal(g.phase,'checkmate')
      step(g)
    }
    assert.equal(g.phase,'defeat',attack)
    assert.ok(p.victory && q.defeat && !q.dizzy)
    assert.equal(g.fatal,null)
    advance(g,96)
    assert.equal(g.phase,'over')
    assert.deepEqual(g.rounds,[2,0])
  }
})

test('D1 can only connect twice in one chain even with intervening moves and team assists',()=>{
  const {g,p,q}=duel()
  const upper=books.red.normals.D1
  const jab=books.red.normals[1]
  for (const m of [upper,jab,upper,jab]) resolve(g,[{p,q,m}])
  assert.equal(q.combo.uppercuts,2)
  const before=structuredClone(q)
  const effects=g.effects.length
  g.stop=0
  g.sounds=[]
  const ally={...p,id:'ally',action:{move:upper,frame:upper.startup}}
  resolve(g,[{p:ally,q,m:upper}])
  assert.deepEqual(q,before)
  assert.equal(ally.action.contact,undefined)
  assert.equal(g.stop,0)
  assert.equal(g.effects.length,effects)
  assert.deepEqual(g.sounds,[])
  resolve(g,[{p,q,m:jab}])
  assert.equal(q.combo.hits,5)
  step(g,{p2:{breaker:true}})
  advance(g,30)
  resolve(g,[{p,q,m:upper}])
  assert.equal(q.combo.uppercuts,1)
  assert.equal(q.combo.hits,1)
})

test('third uppercut animates through a falling opponent and the next combo gets two again',()=>{
  const {g,p,q}=duel()
  let starts=0
  for (let i=0;i<180;i++) {
    step(g,{p1:[0,16,60].includes(i)?key('D1'):{}})
    if (p.action?.frame===1) starts++
    if (starts===3 && p.action) assert.equal(p.action.contact,undefined)
  }
  assert.equal(starts,3)
  assert.equal(q.health,82)
  assert.ok(!q.combo && q.grounded)
  step(g,{p1:key('D1')})
  advance(g,11)
  assert.equal(q.combo.uppercuts,1)
})

test('one difficulty roll for a CPU victory, even when a teammate is present',()=>{
  for (const [difficulty,expected] of [['easy',20],['medium',30],['hard',45]]) {
    let fatals=0
    for(let i=0;i<100;i++) {
      let rolls=0
      const ai=[{slot:'cpu',team:2,color:'orange'}]
      if (i%2) ai.push({slot:'partner',team:2,color:'purple'})
      const g=createMatch({difficulty,humans:[{slot:'p1',team:1,color:'red'}],ai},()=>{rolls++;return i/100})
      g.phase='fight'
      g.rounds[1]=1
      g.fighters[0].health=0
      g.fighters[0].x=i%3===0?881:19
      step(g)
      rolls=0
      assert.equal(g.phase,'checkmate')
      for(let t=0;t<400 && g.phase==='checkmate';t++) step(g)
      assert.equal(rolls,0,'must not re-roll during the approach')
      if (i>=95) {
        assert.equal(g.phase,'fight')
        assert.equal(g.fighters[0].health,1)
        assert.equal(g.secondChance,60)
        assert.equal(g.fighters.filter(p=>p.usedChance).length,1)
        continue
      }
      if (g.phase==='fatal') { fatals++; assert.equal(g.fatal.variant===2,i<expected/2) }
      else {
        assert.equal(g.phase,'defeat')
        assert.ok(g.sounds.includes('hit'))
      }
      assert.equal(g.phase,i<expected?'fatal':'defeat')
    }
    assert.equal(fatals,expected)
  }
})
test('clock produces identical frames at 24, 30, 60, 75 and 144 Hz',()=>{
  for (const fps of [24,30,60,75,144]) {
    const {g}=duel()
    const clock=fixedClock(()=>step(g))
    for(let i=0;i<fps*5;i++) clock(1000/fps)
    assert.equal(g.tick,300)
  }
})
test('seeded CPU matches make contact and complete on all maps and levels',()=>{
  for(const stage in stages) for(const difficulty of ['easy','medium','hard']) {
    let seed=13
    const g=createMatch({stage,humans:[],difficulty,ai:['red','blue'].map((color,i)=>({slot:'ai'+i,color,team:i+1}))},
      ()=>((seed=seed*16807%2147483647)/2147483647))
    for(let i=0;i<24000 && g.phase!=='over';i++) step(g)
    assert.ok(g.sounds.includes('hit'),stage+difficulty)
    assert.equal(g.phase,'over',stage+difficulty)
  }
})

test('exclusive accounts, regular access and guest slots have distinct selection pools',()=>{
  for (const user of ['Rainbow','Transparent','Monochrome']) {
    assert.equal(forcedColor(user),user.toLowerCase())
    assert.equal(fighterUnlocked(user,user.toLowerCase(),[],0),true)
    assert.equal(fighterUnlocked('Angel',user.toLowerCase(),[],100),false)
    assert.deepEqual(selectionColors(user),[user.toLowerCase()])
    assert.deepEqual(selectionColors(user,false),selectionColors())
  }
  for (const user of ['Angel','Server Owner','Sebas','Austin7','Jinxy']) {
    assert.deepEqual(selectionColors(user),roster.slice(0,11))
    assert.equal(forcedColor(user),undefined)
  }
  for (const user of ['Guest','Angel1','__proto__',undefined]) {
    assert.equal(selectionColors(user).length,11)
    assert.ok(!selectionColors(user).includes('rainbow'))
  }
})

test('poke and jab range and held directional strings',()=>{
  for (const color of roster) {
    const b=books[color]
    const poke='D2'
    for (const m of [...Object.values(b.normals),...b.specials,...b.strings.flatMap(r=>r.hits)]) {
      assert.ok(Number.isInteger(m.damage))
    }
    for (const cmd of [poke,'1']) {
      const {p,q,g}=duel(color,70)
      step(g,{p1:key(cmd)})
      advance(g,b.normals[cmd].startup-1)
      assert.equal(p.action.contact,'hit',color+cmd)
      assert.ok(Number.isInteger(q.health))
    }
  }
  const {g,p}=duel()
  for (const k of ['F3','F','F3','']) step(g,{p1:key(k)})
  advance(g,34)
  assert.equal(p.action.move.name,'Cartwheel')
  assert.equal(p.counter.hits,2)
})

test('Shared commands are intentional and each launcher allows an air catch',()=>{
  for (const color of roster) {
    const b=books[color]
    const seen=new Set(), prefixes=new Map()
    for (const r of b.strings) {
      assert.ok(!seen.has(r.command),color+' '+r.command)
      seen.add(r.command)
      let path=''
      for (const m of r.hits) {
        path+=' '+m.command
        if (prefixes.has(path)) assert.deepEqual(m,prefixes.get(path),color+path)
        prefixes.set(path,m)
      }
    }
    const pops=b.strings.filter(r=>r.hits.some(m=>m.launch))
    if (color==='red') assert.equal(pops.length,0)
    for (const r of [...pops,...Object.keys(b.normals).filter(k=>b.normals[k].launch).map(k=>({command:k,hits:[b.normals[k]]}))]) {
      const {g,p,q}=duel(color)
      const label=color+' '+r.command
      const inputs=r.hits.flatMap(m=>[key(m.command),{}])
      for (let i=0;i<90 && !q.juggle;i++) step(g,{p1:inputs[i] || {}})
      assert.equal(q.combo?.hits,r.hits.length,label)
      assert.equal(q.vy,-25,label)
      advance(g,g.stop+26)
      step(g,{p1:key('1'),p2:{block:true,jump:true}})
      advance(g,16)
      assert.equal(q.juggle,2,label)
      assert.equal(p.counter?.hits,r.hits.length+1,label)
      assert.ok(Number.isInteger(p.counter.damage))
    }
  }
})

test('boss normals scale but specials and projectiles keep base damage',()=>{
  for (const [color,rate,damage] of [
    ['transparent',120,[12,9,7]],['monochrome',150,[3,12,17]],['rainbow',200,[3,0,32]]
  ]) {
    const book=books[color]
    assert.deepEqual(book.specials.map(m=>m.damage),damage)
    for (const m of [...Object.values(book.normals),...book.strings.flatMap(r=>r.hits),book.grab]) {
      assert.equal(m.damage,Math.ceil(m.baseDamage*rate/100),color+' '+m.name)
    }
    const m=book.specials.find(m=>m.speed)
    const {g,p,q}=duel(color)
    p.status.weaken=60
    q.combo={owner:p.id,hits:1,damage:3,uppercuts:0}
    resolve(g,[{p,q,m,projectile:true}])
    assert.equal(100-q.health,Math.floor(m.damage*44/100))
    const d=duel(color)
    d.q.blocking=true
    resolve(d.g,[{p:d.p,q:d.q,m:book.normals.D1}])
    assert.equal(100-d.q.health,Math.ceil(2*rate/100))
  }
})

test('attacks of three or less never chip, larger hits deal whole nonlethal chip',()=>{
  for (const m of [books.red.normals.D2,books.red.normals[1],books.blue.specials[2],books.yellow.specials[0],books.red.normals.F1,books.red.normals.D1,books.red.specials[0]]) {
    const {p,q,g}=duel()
    q.blocking=true
    for (let i=1;i<=120;i++) {
      resolve(g,[{p,q,m}])
      assert.equal(q.health,Math.max(1,100-i*Math.floor(m.damage/4)))
    }
  }
  const {p,q,g}=duel()
  p.status.weaken=20
  resolve(g,[{p,q,m:{...books.red.normals[1],damage:21}}])
  assert.equal(q.health,90)
})

test('hold Black and Yellow for ten seconds and release once, including a mirror palette',()=>{
  for (const [color,index] of [['black',1],['yellow',0],['yellow',1]]) {
    const {g,p}=duel(color,700)
    const m=books[color].specials[index]
    p.hex='#ca8a04'
    enter(g,m)
    advance(g,600)
    assert.equal(p.action.move,m)
    assert.equal(g.shots.length,0)
    if (m.channel) assert.ok(active(p.action))
    if (m.chargeStep) {
      step(g,{p1:{attack1:true,moveRight:true,jump:true}})
      assert.ok(!p.grounded && p.walk>0)
      assert.ok(chargeDamage(p.action)>50)
    }
    step(g,{p1:{}})
    if (m.channel) assert.ok(!active(p.action))
    else {
      assert.equal(g.shots.length,1)
      const shot=g.shots[0]
      if (m.chargeStep) {
        assert.equal(shot.move.damage,chargeDamage(p.action))
        assert.equal(shot.radius,16)
      } else assert.equal(shot.color,'#facc15')
    }
    advance(g,50)
    assert.equal(p.action,null)
  }
})

test('Orange re-enters FB1 during cooldown, pulls once and locks for exactly two seconds',()=>{
  for (const distance of [60,750]) {
    const {g,p,q}=duel('orange',distance)
    const m=books.orange.specials[2]
    enter(g,m)
    step(g,{p1:{}})
    for(let i=0;i<90 && !p.tether;i++) step(g)
    assert.equal(p.tether,q.id)
    const cooldown=p.cooldowns[m.id]
    assert.ok(cooldown>0)
    step(g,{p1:[key('F'),key('B'),key('1'),{}]})
    for(let i=0;i<30 && p.tether;i++) step(g)
    assert.equal(q.stun,120)
    assert.ok(p.cooldowns[m.id]>0 && p.cooldowns[m.id]<cooldown)
    assert.equal(g.shots.length,0)
    step(g,{p2:{moveRight:true}})
    advance(g,119)
    assert.equal(q.stun,0)
    assert.ok(!q.pull && Math.abs(q.x-p.x)<48)
    assert.equal(q.walk,0)
    step(g)
    assert.equal(q.walk,5)
  }
})

test('full-screen travel hits from either wall and goes straight into recovery',()=>{
  for (const color of ['purple','brown']) for (const facing of [1,-1]) {
    const {g,p,q}=duel(color)
    p.facing=facing
    p.x=facing===1?19:881
    q.x=900-p.x
    const m=books[color].specials.find(m=>m.travel)
    enter(g,m)
    for (let i=0;i<120 && q.health===100;i++) step(g)
    assert.equal(q.health,100-m.damage,color)
    assert.equal(p.action.contact,'hit')
    advance(g,g.stop+m.recovery+1)
    assert.equal(p.action,null)
    assert.ok(q.juggle || q.status.freeze)
  }
})

test('camera fits highest jumps and launches above every stage while preserving landing physics',()=>{
  for (const stage in stages) for (const launch of [true,false]) {
    const {g,p,q}=duel('red',45,stage)
    const l=g.platforms[0]
    p.x=l.x+l.width/2-22
    q.x=p.x+44
    p.y=q.y=l.y
    step(g,launch?{p1:key('D1')}:{p2:{jump:true}})
    let peak=q.y
    for(let i=0;i<95;i++) {
      step(g)
      peak=Math.min(peak,q.y)
      const z=arenaZoom(snapshot(g).fighters)
      assert.ok(500+(q.y-101-500)*z>=81.99)
      assert.ok(z>0 && z<=1)
    }
    assert.ok(peak<l.y-170)
    assert.ok(q.grounded)
  }
})

test('Gray can walk through hammer swings, and Monochrome deals throw damage on landing',()=>{
  const {g,p}=duel('gray',520)
  enter(g,books.gray.specials[1])
  advance(g,16)
  const start=p.x
  step(g,{p1:{moveRight:true}})
  advance(g,10)
  assert.equal(p.x,start+55)
  assert.ok(active(p.action))

  for (const escape of [true,false]) {
    const {g,q}=duel('monochrome',185)
    const m=books.monochrome.specials[2]
    enter(g,m)
    advance(g,m.startup-1)
    assert.ok(q.thrown && !q.grounded)
    assert.equal(q.health,100)
    step(g,{p2:{breaker:escape}})
    advance(g,40)
    assert.equal(q.health,escape?100:83)
    assert.ok(q.grounded && !q.thrown)
  }
})

test('early, mid-flight and late D1 follow-ups connect under platforms across all stages',()=>{
  for (const stage in stages) for (const delay of [0,8,16,22,28,34]) {
    const {g,p,q}=duel('red',43,stage)
    p.x=410
    q.x=453
    step(g,{p1:key('D1')})
    step(g,{p1:{}})
    advance(g,10+delay)
    step(g,{p1:key('1')})
    for(let i=0;i<55 && q.juggle===1;i++) step(g)
    assert.equal(q.juggle,2,stage+' delay '+delay)
  }
})

test('an uppercut starts a 12-contact air chain, scales per hit and forces a landing',()=>{
  const {g,p,q}=duel()
  for(let i=0;i<185;i++) {
    step(g,{p1:i===0?key('D1'):i>11 && i%5===0?key('1'):{}})
  }
  assert.equal(p.counter.hits,12)
  assert.equal(p.counter.damage,23)
  assert.equal(q.health,77)
  assert.ok(q.down)
  const d=duel()
  for (const damage of [20,17,15,12,10,8,5,3,2,2]) {
    const hp=d.q.health
    resolve(d.g,[{p:d.p,q:d.q,m:{...books.red.normals[2],damage:20}}])
    assert.equal(hp-d.q.health,damage)
  }
})

test('Fatal Error needs proximity and 180 continuous block ticks, then resets a practice drill',()=>{
  const {g}=duel()
  g.config.practiceDummy=true
  practiceFatal(g)
  const [p,q]=g.fighters
  p.x=100
  step(g,{p1:{block:true}})
  advance(g,480)
  assert.equal(g.phase,'checkmate')
  p.x=q.x-44
  advance(g,179)
  assert.equal(p.fatalHold,179)
  step(g,{p1:[{},{block:true}]})
  assert.equal(p.fatalHold,1)
  advance(g,178)
  assert.equal(g.phase,'checkmate')
  step(g)
  assert.equal(g.phase,'fatal')
  assert.ok(g.sounds.includes('fatal_error'))
  advance(g,300)
  assert.equal(g.phase,'defeat')
  assert.ok(p.victory)
  advance(g,144)
  assert.equal(g.phase,'checkmate')
  assert.equal(g.fatal,null)
  newRound(g,true)
  assert.equal(g.phase,'fight')
  assert.ok(!g.drill && !g.fatal)
})

test('every finisher runs for both player slots, preserves results and serializes its timeline',()=>{
  for(const color of roster) for(const slot of [0,1]) for(const duck of [true,false]) {
    const {g}=duel()
    const actor=g.fighters[slot],other=g.fighters[1-slot]
    actor.color=color
    actor.secondFatal=true
    g.rounds[slot]=1
    other.health=0
    step(g)
    step(g,{[actor.id]:{block:true,duck}})
    advance(g,179)
    assert.equal(books[color].finishers.length,2)
    assert.equal(g.phase,'fatal')
    const copy=JSON.parse(JSON.stringify(snapshot(g)))
    assert.deepEqual(copy.fatal,{actor:actor.id,target:other.id,color,...(duck?{variant:2}:{})})
    assert.equal(copy.remaining,300)
    advance(g,299)
    assert.equal(g.phase,'fatal')
    advance(g,145)
    assert.equal(g.phase,'over')
    assert.ok(actor.victory && other.defeat)
    assert.equal(g.rounds[slot],2)
    assert.equal(g.winner,slot+1)
  }
})

test('all forward throws beat guard, carry forward and deal one landing hit',()=>{
  for (const color of roster) for (const facing of [-1,1]) {
    const {g,p,q}=duel(color)
    p.x=450
    q.x=p.x+43*facing
    step(g,{p1:{throw:true},p2:{block:true}})
    advance(g,15)
    assert.ok(q.thrown?.grip,color)
    assert.equal(q.health,100)
    advance(g,60)
    assert.equal(q.health,100-(color==='rainbow'?18:color==='monochrome'?14:color==='transparent'?11:9),color)
    assert.ok((q.x-p.x)*facing>185)
    assert.ok(q.down && !q.thrown)
  }
})

test('neutral duck evades high uppercuts and throws, crouch block loses to throws',()=>{
  for (const attack of [{throw:true},key('D1')]) {
    const {g,q}=duel()
    step(g,{p1:attack,p2:{duck:true}})
    advance(g,70)
    assert.equal(q.health,100)
  }
  const {g,q}=duel()
  step(g,{p1:{throw:true},p2:{duck:true,block:true}})
  advance(g,70)
  assert.equal(q.health,91)
})

test('grounded stun and freeze allow a throw and the counter includes landing damage',()=>{
  for (const move of [books.red.normals.D2,books.blue.specials[0]]) {
    const {g,p,q}=duel()
    resolve(g,[{p,q,m:move}])
    assert.ok(q.stun || q.status.freeze)
    step(g,{p1:{throw:true},p2:{duck:true}})
    advance(g,16)
    assert.ok(q.thrown?.grip)
    assert.equal(q.status.freeze || 0,0)
    advance(g,55)
    assert.equal(q.health,100-move.damage-9)
    assert.equal(p.counter.hits,2)
    assert.equal(p.counter.damage,move.damage+9)
  }
})

test('matched 50/50 endings require opposite guards after the same blocked opener',()=>{
  for (const color of roster) {
    const routes=books[color].strings
    const prefix=r=>r.command.split(' ').slice(0,-1).join(' ')
    const fork=h=>routes.find(r=>r.hits.at(-1).type==='Low' && prefix(r)===prefix(h))
    const high=routes.find(r=>r.hits.at(-1).type==='Overhead' && fork(r))
    if (!high) continue
    const low=fork(high)
    assert.deepEqual(high.hits.slice(0,-1),low.hits.slice(0,-1))
    for (const route of [high,low]) for (const duck of [true,false]) {
      const {g,p}=duel(color)
      const inputs=route.hits.flatMap(m=>[key(m.command),{}])
      for (let i=0;i<70;i++) {
        const end=p.action?.path.length===route.hits.length
        step(g,{p1:inputs[i] || {},p2:{block:true,duck:end?duck:true}})
        if (p.action?.path.length===route.hits.length && p.action.contact) break
      }
      assert.equal(p.action?.contact,(route===low)===duck?'block':'hit',color+' '+route.command)
    }
  }
})

test('breakers move apart over time and preserve height on activation',()=>{
  const {g,p,q}=duel()
  resolve(g,[{p,q,m:books.red.normals.D1}])
  advance(g,10)
  const {x,y}=q
  step(g,{p2:{breaker:true}})
  assert.ok(Math.abs(q.x-x)<16 && Math.abs(q.y-y)<3)
  advance(g,17)
  assert.ok(q.x-p.x>145)
})

test('charge walking is slower, and every character has a BF2 projectile',()=>{
  for (const color of roster) assert.ok(books[color].specials.some(m=>m.command==='BF2'))
  const {g,p}=duel('black',330)
  enter(g,books.black.specials.find(m=>m.id==='chargeball'))
  step(g,{p1:{moveRight:true,attack1:true}})
  assert.equal(p.walk,2)
})

test('Ground pound renders from online state and protects Transparent through recovery',t=>{
  const {g,p,q}=duel('transparent',400)
  const pound=books.transparent.specials.find(m=>m.id==='transparentpound')
  enter(g,pound)
  advance(g,pound.startup-1)
  assert.equal(q.health,91)
  assert.ok(q.status.freeze)
  const ctx=new Proxy({},{get:()=>()=>{}})
  for (const [name,value] of Object.entries({window:{devicePixelRatio:1},innerWidth:900,innerHeight:500})) {
    globalThis[name]=value
    t.after(()=>{delete globalThis[name]})
  }
  render({getContext:()=>ctx,style:{}},snapshot(g),g.platforms,{})
  advance(g,pound.total)
  assert.equal(p.action,null)
  assert.equal(q.health,91)
})

test('Ground pound resists hits, projectiles and throws until recovery ends',()=>{
  for (const [color,id] of [['transparent','transparentpound']]) {
    const {p,q,g}=duel(color,400)
    const move=books[color].specials.find(m=>m.id===id)
    enter(g,move)
    const hit={p:q,q:p,m:books.blue.normals['1']}
    q.action={move:books.blue.grab}
    for (const frame of [1,move.startup,move.total]) {
      p.action.frame=frame
      resolve(g,[hit,{...hit,projectile:true,m:books.blue.specials[0]},{...hit,m:books.blue.grab}])
      assert.equal(p.health,100)
      assert.equal(p.action.move,move)
    }
    q.action=null
    step(g)
    resolve(g,[hit])
    assert.equal(p.health,100-books.blue.normals['1'].damage)
  }
})

test('Pink main strings connect and scale from full health',()=>{
  for (const [i,damage] of [12,13,8,11,13,14,13,11].entries()) {
    const {g,q}=duel('pink')
    const route=books.pink.strings[i]
    const inputs=route.hits.flatMap(m=>[key(m.command),{}])
    for (let j=0;j<70;j++) step(g,{p1:inputs[j] || {}})
    assert.equal(100-q.health,damage,route.command)
  }
})

test('Second Chance counts releases, restores the score and is spent per slot',()=>{
  const {g,p,q}=duel()
  g.rounds=[1,1]
  q.health=0
  step(g)
  const tap=id=>{step(g,{[id]:{duck:true}});step(g,{[id]:{}})}
  step(g,{p1:{duck:true}})
  advance(g,125)
  step(g,{p1:{}})
  for (let i=0;i<4;i++) tap('p1')
  assert.equal(g.phase,'checkmate')
  const time=g.time
  step(g,{p1:{duck:true}})
  assert.equal(g.phase,'fight')
  assert.deepEqual(g.rounds,[1,1])
  assert.equal(q.health,1)
  assert.ok(!q.dizzy && p.usedChance)
  assert.equal(snapshot(g).secondChance,60)
  step(g,{p1:{}})
  advance(g,59)
  assert.equal(g.secondChance,0)
  assert.equal(g.time,time-60)
  q.health=0
  step(g)
  for (let i=0;i<5;i++) tap('p1')
  assert.equal(g.phase,'fatal')
  assert.equal(g.fatal.stage,'default')
  // In the reverse situation P2 can spend their own chance.
  g.rounds=[1,1]
  newRound(g)
  assert.ok(g.fighters[0].usedChance)
  advance(g,240)
  g.fighters[1].health=90
  g.fighters[0].health=10
  g.time=1
  step(g)
  for (let i=0;i<5;i++) tap('p2')
  assert.equal(g.time,599)
  assert.equal(g.phase,'fight')
  assert.equal(g.fighters[0].health,1)
})

test('Counter catches every melee height and throws but lets projectiles through',()=>{
  const red=books.red
  for (const m of [red.normals[1],red.normals.F1,red.normals[2],red.normals.F4,red.grab,red.specials[1],red.specials[0]]) {
    const {g,p,q}=duel('pink')
    const parry=books.pink.specials[1]
    p.action={move:parry,frame:parry.startup}
    q.action={move:m,frame:m.startup}
    const projectile=m.id==='fireball'
    resolve(g,[{p:q,q:p,m,projectile}])
    assert.equal(p.health,projectile?95:100,m.name)
    assert.equal(q.health,projectile?100:93,m.name)
  }
})

test('Pink can dial four neutral kicks and knock down with scaled damage',()=>{
  const {g,p,q}=duel('pink')
  for(let i=0;i<4;i++) {step(g,{p1:{attack4:true}});step(g,{p1:{}})}
  advance(g,44)
  assert.equal(p.counter.hits,4)
  assert.equal(q.health,87)
  assert.ok(q.down)
})

test('Breaking a pound freeze frees the defender without interrupting Transparent',()=>{
  const {g,p,q}=duel('transparent',400)
  const m=books.transparent.specials[1]
  enter(g,m)
  advance(g,m.startup-1)
  assert.ok(q.status.freeze)
  q.combo.hits=2 // Breakers require a multi-hit combo.
  step(g,{p2:{breaker:true}})
  assert.ok(!q.status.freeze)
  assert.equal(p.action.move,m)
  advance(g,m.total)
  assert.equal(p.action,null)
  assert.equal(g.phase,'fight')
})

test('the eight permanent accounts own every cosmetic, and purchases apply across colors',()=>{
  const accounts=['Austin7','Monochrome','Transparent','Angel','Server Owner','Rainbow','Jinxy','Sebas']
  for (const [slot,catalog] of Object.entries(items)) for(const [id,[,price]] of Object.entries(catalog)){
    const request={[slot]:id}
    for(const user of accounts) assert.deepEqual(allowedOutfit(user,[],request),request)
    assert.deepEqual(allowedOutfit('Player',[],request),{})
    if(id==='first' || id==='heart'){
      const solo='tournament:champion', team='tournament:team-champion'
      assert.deepEqual(allowedOutfit('Player',[id==='first'?solo:team],request),request)
      assert.deepEqual(allowedOutfit('Player',[id==='first'?team:solo,'cosmetic:'+id],request),{})
      continue
    }
    if(id==='champion'){
      for(const achievement of ['ladder:ultimate:hard','ladder:ultimate:win'])
        assert.deepEqual(allowedOutfit('Player',[achievement],request),request)
      assert.deepEqual(allowedOutfit('Player',['ladder:team','cosmetic:champion'],request),{})
      continue
    }
    if(id==='crown') continue
    assert.ok(price>0 && price<=4)
    assert.deepEqual(allowedOutfit('Player',['cosmetic:'+id],request),request)
  }
})

test('Crown entitlement, account-wide item ownership and unchanged combat geometry',()=>{
  const outfit={Hats:'crown',Shirts:'hoodie',Pants:'shorts',Shoes:'sneakers'}
  assert.deepEqual(allowedOutfit('Player',[],outfit),{})
  assert.deepEqual(allowedOutfit('Player',['cosmetic:crown'],outfit),{})
  assert.deepEqual(allowedOutfit('Player',['online:rainbow'],outfit),{Hats:'crown'})
  assert.deepEqual(allowedOutfit('Player',['cosmetic:hoodie'],outfit),{Shirts:'hoodie'})
  assert.deepEqual(allowedOutfit('Player',['cosmetic:hoodie'],{Hats:'hoodie'}),{})
  for (const color of selectionColors(null)) {
    const {p}=duel(color)
    const move=books[color].normals.F4
    p.action={move,frame:move.startup}
    assert.deepEqual(pose({...p,outfit},32),pose(p,32))
  }
})

test('Exclusive customization cannot mutate later fighter selections',()=>{
  const regular=selectionColors(null)
  assert.equal(regular.length,11)
  for(const name of ['Monochrome','Rainbow','Monochrome']) {
    const choices=selectionColors(null)
    choices.push(forcedColor(name))
    assert.equal(new Set(choices).size,12)
    assert.deepEqual(selectionColors(name,false),regular)
  }
})

test('Online pins are private to the assigned slot, including right-side P2',()=>{
  const pins=[{slot:'p1',team:1},{slot:'p2',team:2}]
  assert.deepEqual(visiblePins(pins,null),pins)
  assert.deepEqual(visiblePins(pins,{side:'right'}),[pins[1]])
  assert.deepEqual(visiblePins(pins,{side:'left'}),[pins[0]])
  assert.deepEqual(visiblePins(pins,{slot:'p2',side:'left'}),[pins[1]])
})

test('Pink can render a marked position and teleport back in local and online play',t=>{
  const {g,p,q}=duel('pink',400)
  const move=books.pink.specials.find(m=>m.id==='pinkteleport')
  const ctx=new Proxy({},{get:()=>()=>{}})
  const canvas={getContext:()=>ctx,style:{}}
  for (const [name,value] of Object.entries({window:{devicePixelRatio:1},innerWidth:900,innerHeight:500})) {
    globalThis[name]=value
    t.after(()=>{delete globalThis[name]})
  }
  const draw=()=>{
    render(canvas,g,g.platforms,{})
    render(canvas,JSON.parse(JSON.stringify(snapshot(g))),g.platforms,{})
  }
  enter(g,move)
  advance(g,move.startup-1)
  assert.equal(p.marker.x,100)
  draw()
  advance(g,181)
  p.x=320
  q.x=185
  draw()
  enter(g,move)
  advance(g,move.startup-1)
  assert.equal(p.marker,null)
  assert.equal(p.x,100)
  assert.equal(q.health,96)
  draw()
  advance(g,60)
  draw()
  assert.equal(p.action,null)
})

test('Hard wins are per color, special accounts have all variants, and changing stance resets the hold',()=>{
  for(const username of ['Austin7','Monochrome','Transparent','Angel','Server Owner','Rainbow','Jinxy','Sebas'])
    for(const color of roster) assert.ok(hasSecondFatal(username,[],color))
  for(const color of roster) {
    const keys=['ladder:'+color+':hard']
    assert.ok(hasSecondFatal('Player',keys,color))
    assert.ok(!hasSecondFatal('Player',keys,color==='red'?'blue':'red'))
  }
  const {g,p,q}=duel()
  g.rounds[0]=1
  q.health=0
  step(g)
  step(g,{p1:{block:true,duck:true}})
  advance(g,180)
  assert.equal(g.phase,'checkmate')
  assert.equal(p.fatalHold,0)
  p.secondFatal=true
  step(g,{p1:{block:true}})
  advance(g,29)
  step(g,{p1:{block:true,duck:true}})
  advance(g,178)
  assert.equal(p.fatalHold,179)
  step(g)
  assert.equal(g.fatal.variant,2)
})

test('Brown counts five distinct Hard clears and Pink only counts online wins',()=>{
  const four=['red','green','blue','pink'].map(c=>'ladder:'+c+':hard')
  const five=[...four,'ladder:white:hard']
  assert.equal(fighterUnlocked('Player','brown',[...four,four[0],'ladder:white:medium','online:rainbow'],50),false)
  assert.equal(fighterUnlocked('Player','brown',five,0),true)
  assert.equal(fighterUnlocked('Player','pink',five,49),false)
  assert.equal(fighterUnlocked('Player','pink',[],50),true)
  for (const color of ['brown','pink']) assert.ok(fighterUnlocked('Angel',color,[],0))
})

function fiveDucks(g,id,block=false) {
  for (let i=0;i<5;i++) step(g,{[id]:[{duck:true,block},{}]})
}

test('stage finish requires a fresh five taps after Mercy and a second KO, on either side',()=>{
  for (const stage in stages) for (const side of [0,1]) {
    const {g}=duel('red',45,stage)
    const p=g.fighters[side],q=g.fighters[1-side]
    g.rounds[side]=1
    g.time=3
    q.health=0
    step(g)
    fiveDucks(g,p.id,true)
    assert.equal(p.ducks.length,0)
    fiveDucks(g,p.id)
    assert.equal(g.phase,'fight')
    assert.equal(g.time,600)
    assert.equal(q.health,1)
    assert.equal(p.ducks.length,0)
    step(g,{[p.id]:{attack1:true}})
    advance(g,12)
    assert.equal(g.phase,'checkmate')
    assert.ok(p.stageReady)
    step(g,{[p.id]:[{duck:true},{}]})
    advance(g,121)
    assert.equal(p.ducks.length,0)
    fiveDucks(g,p.id)
    assert.equal(g.phase,'fatal')
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot(g))).fatal,{stage,actor:p.id,target:q.id,color:p.color})
    advance(g,444)
    assert.equal(g.phase,'over')
    assert.equal(g.winner,p.team)
    assert.equal(g.rounds[side],2)
  }
})

test('Mercy into stage finish works in the practice drill and loops back',()=>{
  const g=createMatch({stage:'bottom',practiceDummy:true,humans:[{slot:'p1',team:1,color:'yellow'}],
    ai:[{slot:'p2',team:2,color:'green',dummy:true}]})
  practiceFatal(g)
  fiveDucks(g,'p1')
  step(g,{p1:{attack1:true}})
  advance(g,18)
  fiveDucks(g,'p1')
  assert.equal(g.fatal?.stage,'bottom')
  advance(g,444)
  assert.ok(g.drill && g.phase==='checkmate' && !g.fighters[0].usedChance)
})

test('2v2 stage finish belongs to the player who gave Mercy, after both opponents fall',()=>{
  const humans=roster.slice(0,4).map((color,i)=>({color,slot:'f'+i,team:i<2?1:2}))
  const g=createMatch({stage:'sky',humans,ai:[]})
  g.phase='fight'
  g.rounds=[0,1]
  const [a,b,c,d]=g.fighters
  a.health=b.health=0
  step(g)
  fiveDucks(g,d.id)
  a.health=0
  step(g)
  assert.equal(g.phase,'fight')
  b.health=0
  step(g)
  assert.ok(!c.stageReady && d.stageReady)
  fiveDucks(g,d.id)
  assert.equal(g.fatal.stage,'sky')
  assert.equal(g.fatal.actor,d.id)
})

function finalTeam() {
  return createMatch({ladder:true,difficulty:'hard',humans:[{slot:'p1',team:1,color:'brown'},{slot:'p2',team:1,color:'red'}],
    ai:[{slot:'e1',team:2,color:'rainbow'},{slot:'e2',team:2,color:'ultimate'}]})
}

test('Ultimate stays out of selection and resolves every overlapping special and string at normal power',()=>{
  assert.ok(!roster.includes('ultimate'))
  assert.ok(!fighterUnlocked('Server Owner','ultimate',[],999))
  assert.throws(()=>duel('ultimate'),/AI-only/)
  const book=books.ultimate
  assert.deepEqual(book.specials,roster.slice(0,11).flatMap(c=>books[c].specials))
  for(const m of book.specials){
    const p=finalTeam().fighters[3]
    assert.equal(p.health,100)
    p.ai={special:m.id}
    let tick=0
    for(const symbol of m.command){
      sample(p,key(symbol,-1),tick++)
      sample(p,{},tick++)
    }
    assert.equal(nextAttack(p,tick).move,m)
  }
  for(const color of roster) for(const r of books[color].strings){
    const p=finalTeam().fighters[3]
    p.kit=color
    let tick=0
    for(const m of r.hits){
      sample(p,key(m.command,-1),tick++)
      sample(p,{},tick++)
      p.action=nextAttack(p,tick)
      assert.equal(p.action.move.name,m.name)
      assert.equal(p.action.move.damage,m.baseDamage ?? m.damage)
      p.action.frame=m.total
      p.action.contact='hit'
    }
  }
})

test('Mimic excludes only Ultimate and Ultimate reverts after losing its copied form',()=>{
  const g=finalTeam(), [,red,,ultimate]=g.fighters
  const mimic=books.brown.specials[2]
  for(const color of ['transparent','monochrome','rainbow','ultimate']){
    const brown=finalTeam().fighters[0]
    brown.username='Quartz'
    onSpecialHit(g,brown,{...red,color},mimic)
    assert.equal(brown.username,'Quartz')
    assert.equal(brown.color,color==='ultimate'?'brown':color)
    assert.equal(brown.originalColor || brown.color,'brown')
    resolve(g,[{p:red,q:brown,m:books.red.normals[2]}])
    assert.equal(brown.color,'brown')
  }
  onSpecialHit(g,ultimate,red,mimic)
  assert.equal(ultimate.color,'red')
  resolve(g,[{p:red,q:ultimate,m:books.red.normals[2]}])
  assert.equal(ultimate.color,'ultimate')
})

test('both Ultimate finishers render from serialized frames',()=>{
  const g=finalTeam()
  const ctx=new Proxy({globalAlpha:1},{get:(o,k)=>o[k] ?? ((...args)=>{
    assert.ok(!args.some(Number.isNaN),String(k))
    return {addColorStop(){}}
  })})
  g.phase='fatal'
  for(const variant of [1,2]){
    g.fatal={actor:'e2',target:'p1',color:'ultimate',variant}
    for(let t=1;t<=300;t++){
      g.remaining=t
      renderFatal(ctx,JSON.parse(JSON.stringify(snapshot(g))),null,(_,p)=>p.hex)
    }
  }
})

test('only two solo Fatal Errors unlock a single bonus match and both outcomes finish the run',()=>{
  for(const variant of [1,2]){
    const fatal={actor:'p1',target:'ai1',variant}
    const win={winner:1,fatal}
    assert.equal(ladderOutcome(8,false,win),'transparent')
    assert.equal(ladderOutcome(9,false,win,true),'bonus')
    assert.equal(ladderOutcome(9,false,win,false),'complete')
    assert.equal(ladderOutcome(9,true,win,true),'complete')
    assert.equal(ladderOutcome(9,false,{winner:1},true),'complete')
    assert.equal(ladderOutcome(9,false,{winner:1,fatal:{...fatal,stage:'sky'}},true),'complete')
    assert.equal(ladderOutcome(9,false,{winner:2},true),'retry')
    assert.equal(ladderOutcome(10,false,{winner:2},true),'complete')
    assert.equal(ladderOutcome(10,false,win,true),'ultimate')
  }
  assert.equal(ladderTime(3754999),'01:02:34')
})

test('RGB gradients vary smoothly along the fighter and loop after six seconds',()=>{
  const stops=t=>{
    const colors=[]
    rgbGradient({createLinearGradient:()=>({addColorStop:(_,color)=>colors.push(color)})},t,0,0,0,77)
    return colors
  }
  assert.ok(new Set(stops(0)).size>8)
  assert.notDeepEqual(stops(0),stops(120))
  assert.deepEqual(stops(0),stops(360))
})

test('team damage counts actual losses across rounds, summons, throws and ladder retries',()=>{
  const g=createMatch({humans:['red','green','blue','brown'].map((color,i)=>({
    slot:['p1','p2','e1','e2'][i],team:i<2?1:2,color
  })),ai:[]})
  const [a,b,c,d]=g.fighters
  c.health=3
  resolve(g,[{p:a,q:c,m:books.red.normals['D1']}])
  assert.equal(g.scores[0].damage,3-c.health)
  d.blocking=true
  resolve(g,[{p:b,q:d,m:books.green.normals['D1']}])
  assert.ok(d.health<100)
  assert.equal(g.scores[1].damage,100-d.health)
  const first=g.scores.map(row=>row.damage)
  newRound(g)
  g.phase='fight'
  const [p,q,r,s]=g.fighters
  p.health=4
  p.thrown={amount:10,owner:r.id}
  landThrow(g,p)
  q.status.poison=2
  q.poisoner='ally-e2'
  q.drain=1
  step(g)
  assert.deepEqual(g.scores.map(row=>row.damage),[first[0],first[1],4,1])
  assert.equal(snapshot(g).scores,undefined)
  g.phase='over'
  const scores=snapshot(g).scores
  const totals=ladderScores(ladderScores(undefined,scores),scores)
  assert.deepEqual(totals.map(row=>row.damage),scores.map(row=>row.damage*2))
  assert.equal(s.color,'brown')
  assert.equal(duel().g.scores,undefined)
})
