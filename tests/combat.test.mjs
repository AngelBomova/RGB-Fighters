import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, step, fixedClock, snapshot } from '../server/combat/match.js'
import { books, roster, active } from '../server/combat/moves.js'
import { stages } from '../server/combat/arena.js'
import { guards, resolve } from '../server/combat/hits.js'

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
  const input={}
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
      step(g,{p1:{}})
      advance(g,m.startup-3)
      assert.equal(q.health,100)
      assert.ok(!p.cooldowns[m.id])
      step(g)
      assert.ok(active(p.action))
      assert.ok(p.cooldowns[m.id],m.id)
      const snap=JSON.parse(JSON.stringify(snapshot(g)))
      assert.equal(snap.fighters[0].action.move.id,m.id)
      advance(g,m.total+130)
      assert.ok(!p.action)
      assert.ok(Number.isFinite(q.health))
    }
  })
  test(color+' dialed strings reach every hit',()=>{
    for (const route of book.strings) {
      const {g,p,q}=duel(color,40)
      const seen=[]
      const inputs=route.hits.flatMap(m=>[key(m.command),{}])
      for (let i=0;i<110;i++) {
        step(g,{p1:inputs[i] || {}})
        if (p.action?.frame===1 && !g.stop) seen.push(p.action.move)
      }
      assert.deepEqual(seen.map(m=>m.name),route.hits.map(m=>m.name),route.command)
      assert.ok(q.health<100,route.command)
    }
  })
}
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
    assert.equal(p.health,defense.attack1?97:100)
    assert.equal(q.health,p.health)
    assert.equal(q.blockstun,defense.block?9:0)
  }
})
test('breakers require a combo, consume one edge and persist between rounds',()=>{
  const {g,p,q}=duel()
  step(g,{p2:{breaker:true}})
  assert.equal(q.breakers,3)
  for(let i=2;i>=0;i--) {
    step(g,{p2:{}})
    resolve(g,[{p,q,m:books.red.normals.D2}])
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
test('checkmate is 420 ticks or one hit, with only one result',()=>{
  for(const hit of [true,false]) {
    const {g,q}=duel()
    g.rounds[0]=1
    q.health=0
    step(g)
    assert.equal(g.phase,'checkmate')
    step(g,{p1:hit?key('1'):{},p2:{jump:true,breaker:true,block:true}})
    advance(g,hit?5:418)
    assert.equal(g.phase,'checkmate')
    assert.ok(q.dizzy && !q.blocking && q.grounded)
    step(g)
    assert.equal(g.phase,'defeat')
    advance(g,500)
    assert.equal(g.phase,'over')
    assert.deepEqual(g.rounds,[2,0])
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
