import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, step, newRound, snapshot, teamLadderOpponents } from '../server/combat/match.js'
import { books, roster } from '../server/combat/moves.js'
import { resolve } from '../server/combat/hits.js'
import { queueInput } from '../server/combat/input.js'
import { stages } from '../server/combat/arena.js'
import { fatalPlayback, gameDriver } from '../src/gameLogic.js'
import { nextLadderLevel, onlineConfig } from '../server/arena.js'
import { readActions, DEFAULT_P1, DEFAULT_P2, upgradeKeyboard, DEFAULT_P1_CONTROLLER, commandText, migrate, upgradeController } from '../src/bindings.js'

function setup(color='red',x=145) {
  const g=createMatch({stage:'default',humans:[{team:1,slot:'p1',color},{team:2,slot:'p2',color:'blue'}],ai:[]})
  g.phase='fight'
  const [p,q]=g.fighters
  p.x=100
  q.x=x
  return {p,q,g}
}
const run=(g,n)=>{ for(let i=0;i<n;i++) step(g) }
const strike=(p,m)=>{ p.action={frame:m.startup-1,move:m,path:[m.command],victims:[],hold:0} }

test('keyboard, both standard pad directions and custom bindings match the displayed commands',()=>{
  for(const dir of ['dpad','left-stick']) {
    const {g,p}=setup()
    const read=k=>readActions({['xbox:'+k]:true},{},DEFAULT_P1_CONTROLLER)
    for(const k of [dir+'-left',dir+'-right','x']) step(g,{p1:read(k)})
    assert.equal(p.action.move.id,'fireball')
    assert.deepEqual(read('lt'),{breaker:true})
    assert.deepEqual(read('rb'),{throw:true})
  }
  const saved=migrate({punch:'h',kick:'n',special1:'m',special2:'u'},DEFAULT_P1)
  assert.equal(commandText('BF2',saved,'keyboard',1),'Back \u203a Forward \u203a Low Punch')
  assert.equal(commandText('BF2',saved,'keyboard',-1),'Back \u203a Forward \u203a Low Punch')
  assert.equal(commandText('112'.split('').join(' '),DEFAULT_P1_CONTROLLER,'ps',1),'\u25b3 , \u25b3 , \u25a1')
  const {g,p}=setup()
  for (const k of ['a','d','n']) step(g,{p1:readActions({[k]:true},saved)})
  assert.equal(p.action.move.id,'fireball')
  assert.deepEqual(readActions({'[':true},DEFAULT_P1),{throw:true})
  assert.equal(commandText('T',DEFAULT_P1_CONTROLLER,'xbox'),'Forward Throw (RB)')
  assert.deepEqual(readActions({enter:true},DEFAULT_P1),{breaker:true})
  assert.deepEqual(readActions({z:true},{...saved,breaker:'z'}),{breaker:true})
})

test('reject stale motions and nonboolean remote fields, keep short taps',()=>{
  const {p,g}=setup()
  const queue=[]
  queueInput(queue,{health:80,attack1:'true',breaker:4,moveRight:true})
  queueInput(queue,{})
  assert.deepEqual(queue,[{moveRight:true},{}])
  step(g,{p1:queue})
  run(g,26)
  step(g,{p1:[{moveLeft:true},{},{attack1:true},{}]})
  assert.equal(p.action.move.command,'1')
  run(g,60)
  assert.equal(p.action,null)
})

test('real first-contact advantage, whiff recovery and a buffered punish',()=>{
  for (const k of ['1','F2','B4','F4','D1']) for (const block of [false,true]) {
    const {p,q,g}=setup()
    const m=books.red.normals[k]
    strike(p,m)
    step(g,{p2:{block,duck:block && m.type==='Low'}})
    assert.equal(p.action.contact,block?'block':'hit')
    if (!block && (m.knockdown || m.launch)) continue
    run(g,g.stop)
    let a=0,b=0
    for (let i=1;i<70;i++) {
      step(g,{p2:{moveRight:true}})
      if (!p.action && !a) a=i
      if (q.walk && !b) b=i
    }
    assert.equal(b-a,block?m.block:m.hit,k)
  }
  const {g,p,q}=setup('red',400)
  step(g,{p1:{duck:true,attack1:true}})
  run(g,21)
  assert.ok(p.action && !p.action.contact)
  q.x=145
  step(g,{p2:{attack1:true}})
  run(g,books.blue.normals['1'].startup)
  assert.ok(p.stun && !p.action)
})

test('late confirmation cancels jab into dash and an air follow-up scales',()=>{
  const {g,p,q}=setup()
  step(g,{p1:{attack1:true}})
  run(g,6)
  assert.equal(p.action.contact,'hit')
  for (const k of ['moveLeft','moveRight','attack4']) step(g,{p1:{[k]:true}})
  run(g,12)
  assert.equal(p.action.move.id,'dash')
  assert.equal(q.juggle,1)
  assert.equal(q.combo.hits,2)
  assert.equal(q.health,94)
  run(g,20)
  step(g,{p1:{duck:true,attack1:true},p2:{block:true,jump:true,attack1:true}})
  run(g,26)
  assert.equal(q.juggle,2)
  assert.equal(p.counter.hits,3)
  assert.equal(q.health,87)
  assert.ok(!q.action && !q.blocking)
  run(g,130)
  assert.ok(q.grounded && !q.down && !q.combo && !p.counter)
})
test('a string gap allows defense, true links do not',()=>{
  for(const gap of [true,false]) {
    const {g,p,q}=setup()
    const inputs=gap?[{moveLeft:true,attack1:true},{},{attack2:true},{},{attack3:true}]:
      [{attack1:true},{},{attack1:true},{},{attack2:true}]
    for(let i=0;i<65;i++) step(g,{p1:inputs[i] || {},p2:{block:i>=10}})
    if (gap) assert.equal(q.health,89)
    else assert.equal(p.counter.hits,3)
  }
})

test('hard combo limit, wake protection and grounded escape',()=>{
  const {g,p,q}=setup()
  q.health=500
  for(let i=0;i<18;i++) resolve(g,[{p,q,m:books.red.normals[1]}])
  assert.equal(p.counter.hits,16)
  assert.ok(q.down)
  const hp=q.health
  run(g,g.stop+44)
  resolve(g,[{p,q,m:books.red.normals.B4}])
  assert.equal(q.health,hp)
  step(g,{p2:{jump:true}})
  assert.ok(!q.grounded)
  run(g,90)
  assert.ok(q.grounded)
})

test('held buttons cannot repeat jumps, breakers, attacks or stale fireballs',()=>{
  const {g,p,q}=setup('red',270)
  step(g,{p1:{jump:true},p2:{breaker:true}})
  run(g,100)
  assert.ok(p.grounded)
  for(const k of ['moveLeft','moveRight','attack2']) step(g,{p1:{[k]:true}})
  run(g,13)
  assert.equal(g.shots.length,1)
  run(g,200)
  assert.equal(q.health,95)
  assert.equal(g.shots.length,0)
  resolve(g,[{p,q,m:books.red.normals.D1}])
  step(g)
  assert.equal(q.breakers,3)
  step(g,{p2:{}})
  step(g,{p2:{breaker:true}})
  assert.equal(q.breakers,2)
  run(g,40)
  resolve(g,[{p,q,m:books.red.normals.D1}])
  step(g)
  assert.equal(q.breakers,2)
})

test('projectile lockouts, nonlethal chip, reflection, parry and temporary statuses',()=>{
  const {p,q,g}=setup('blue',180)
  strike(p,books.blue.specials[0])
  run(g,12)
  assert.ok(q.status.freeze)
  step(g,{p2:{attack1:true,block:true,jump:true}})
  assert.ok(!q.action && !q.blocking && q.grounded)
  run(g,190)
  assert.ok(!q.status.freeze && p.cooldowns.iceball)
  for (const k of ['moveLeft','moveRight','attack2']) step(g,{p1:{[k]:true}})
  assert.equal(p.action,null)
  strike(p,books.red.specials[0])
  strike(q,books.yellow.specials[1])
  step(g,{p2:{attack2:true}})
  run(g,25)
  assert.equal(p.health,95)
  q.action=null
  q.health=1
  q.blocking=true
  resolve(g,[{p,q,m:books.red.specials[0],projectile:true}])
  assert.equal(q.health,1)
  run(g,g.stop+10)
  q.x=p.x+40
  strike(q,books.pink.specials[1])
  strike(p,books.red.normals[1])
  run(g,g.stop+1)
  assert.equal(p.juggle,1)
})

test('practice refresh, auto guard, timer win, simultaneous KO, online bot and team layouts',()=>{
  const {p,q,g}=setup()
  g.config.practiceDummy=true
  g.training.guard='auto'
  q.human=false
  q.dummy=true
  strike(p,books.red.normals.B4)
  step(g)
  assert.ok(q.blockstun)
  q.health=0
  run(g,60)
  assert.equal(g.phase,'fight')
  newRound(g,true)
  assert.equal(g.fighters[1].health,100)
  g.config.practiceDummy=false
  g.time=1
  g.fighters[1].health=50
  step(g)
  assert.equal(g.rounds[0],1)
  run(g,360)
  for(const f of g.fighters) f.health=0
  step(g)
  assert.deepEqual(g.rounds,[1,0])
  for (const team of [false,true]) {
    const players=[{team:1},{team:1,bot:!team},{team:2,bot:true},{team:2,bot:true}]
    const cfg=onlineConfig({stage:'sky',mode:team?'2v2':'1v1',players,p1:players[0],p2:players[1],
      p1Char:'blue',p2Char:'red',e1Char:'pink',e2Char:'gray'})
    const match=createMatch(cfg)
    run(match,380)
    assert.equal(match.fighters.filter(f=>f.human).length,team?2:1)
    assert.equal(match.fighters.length,team?4:2)
    assert.ok(!JSON.stringify(snapshot(match)).includes('"buffer"'))
  }
})

test('only the inviter can advance or retry a finished team ladder battle',()=>{
  const game={phase:'fight',winner:1}
  const match={format:'ladder2v2',level:0,p1:{socketId:'host'},p2:{socketId:'guest'},arena:{game}}
  assert.equal(nextLadderLevel(match,'host'),null)
  game.phase='over'
  assert.equal(nextLadderLevel(match,'guest'),null)
  assert.equal(nextLadderLevel(undefined,'host'),null)
  assert.equal(nextLadderLevel({...match,format:'private2v2'},'host'),null)
  assert.equal(nextLadderLevel({...match,resultRecorded:true},'host'),null)
  for(let level=0;level<10;level++){
    match.level=level
    game.winner=2
    assert.equal(nextLadderLevel(match,'host'),level)
    game.winner=1
    assert.equal(nextLadderLevel(match,'host'),level===9?null:level+1)
  }
})

test('team ladders end with both sub-bosses, then Rainbow and the Ultimate RGB Fighter across rounds',()=>{
  for(const order of [roster.slice(0,8).reverse(),roster.slice(0,11)]) {
    for(let level=0;level<8;level++) {
      assert.deepEqual(teamLadderOpponents(level,order),[order[level],order[(level+4)%order.length]])
    }
    for(const [level,expected] of [[8,['transparent','monochrome']],[9,['rainbow','ultimate']]]) {
      const enemies=teamLadderOpponents(level,order)
      assert.deepEqual(enemies,expected)
      const players=[{slot:'p1',team:1},{slot:'p2',team:1},
        ...enemies.map((_,i)=>({slot:'e'+(i+1),team:2,bot:true}))]
      const cfg=onlineConfig({mode:'2v2',format:'ladder2v2',players,p1Char:'red',p2Char:'blue',
        e1Char:enemies[0],e2Char:enemies[1],botDifficulty:'hard'})
      const g=createMatch(cfg)
      for(let round=0;round<2;round++){
        run(g,255)
        assert.equal(g.phase,'fight')
        assert.deepEqual(g.fighters.map(f=>f.color),['red','blue',...expected])
        for(const f of g.fighters) if(f.team===2) f.health=0
        step(g)
        if(!round) run(g,120)
      }
      assert.equal(g.phase,'checkmate')
      assert.equal(g.winner,1)
    }
  }
})

test('Rainbow starts alone and calls a temporary ally at range',()=>{
  const g=createMatch({ladder:true,difficulty:'hard',humans:[
    {team:1,slot:'p1',color:'red'},{team:1,slot:'p2',color:'blue'}],
    ai:[{team:2,slot:'e1',color:'rainbow'}]},()=>.4)
  assert.equal(g.fighters.length,3)
  run(g,310)
  const allies=g.fighters.filter(f=>f.owner==='e1')
  assert.equal(allies.length,1)
  assert.equal(allies[0].health,15)
  assert.ok(g.fighters[2].cooldowns.summon>0)
})

test('Mercy revives both opponents and leaves a defeated teammate down',()=>{
  const humans=roster.slice(0,4).map((color,i)=>({color,slot:'f'+i,team:i<2?1:2}))
  const g=createMatch({humans,ai:[]})
  g.phase='fight'
  g.rounds=[0,1]
  for(const f of g.fighters.slice(0,3)) f.health=0
  step(g)
  for(let i=0;i<5;i++) step(g,{f3:[{duck:true},{}]})
  assert.equal(g.phase,'fight')
  assert.deepEqual(g.fighters.map(f=>f.health),[1,1,0,100])
  assert.ok(g.fighters.slice(0,2).every(f=>!f.dizzy && !f.defeat))
  step(g,{f0:{duck:true},f1:{duck:true}})
  assert.ok(g.fighters.slice(0,2).every(f=>f.ducking))
})

test('each CPU difficulty has one 5 percent Mercy chance per Checkmate',()=>{
  for(const difficulty of ['easy','medium','hard','expert']) {
    let count=0
    for(let roll=0;roll<100;roll++){
      const g=createMatch({difficulty,humans:[{team:1,slot:'p1',color:'red'},{team:1,slot:'p2',color:'blue'}],
        ai:[{team:2,slot:'e1',color:'green'},{team:2,slot:'e2',color:'white'}]},()=>(roll+.5)/100)
      g.phase='fight'
      g.rounds=[0,1]
      g.fighters[0].health=g.fighters[1].health=0
      step(g)
      if(!g.fighters.some(f=>f.ai?.mercy)) continue
      count++
      run(g,75)
      assert.equal(g.phase,'fight')
      assert.deepEqual(g.fighters.slice(0,2).map(f=>f.health),[1,1])
      assert.equal(g.fighters.filter(f=>f.usedChance).length,1)
    }
    assert.equal(count,5)
  }
})

test('every platform catches a falling fighter and permits dropping to a lower level',()=>{
  for(const stage in stages) {
    const cfg={stage,humans:[{slot:'p1',team:1,color:'red'},{slot:'p2',team:2,color:'blue'}],ai:[]}
    const g=createMatch(cfg)
    g.phase='fight'
    const [p,q]=g.fighters
    for(const l of g.platforms) {
      p.x=l.x+l.width/2
      q.x=19
      p.y=l.y-4
      p.grounded=false
      p.vy=8
      step(g,{p1:{}})
      assert.equal(p.y,l.y)
      assert.ok(p.grounded)
      if (p.y<g.ground) {
        for(let i=0;i<3;i++) {
          step(g,{p1:{duck:true}})
          if(i<2) { assert.equal(p.y,l.y); step(g,{p1:{}}) }
        }
        assert.ok(p.y>l.y)
      }
    }
  }
})

test('special effects, launchers, summons, transformations and hold/recast variants',()=>{
  for(const color of roster) for(const m of books[color].specials) {
    const {g,p,q}=setup(color,160)
    if (m.id==='heal') p.health=70
    if (m.id==='fireanti') {q.y-=90;q.grounded=false}
    if (m.id==='transparentrise') q.x=140
    if (m.id==='downshot') {p.y-=100;p.grounded=false;q.x=135}
    strike(p,m)
    if (m.id==='heal') step(g,{p1:{attack2:true}})
    if (m.id==='chargeball') step(g,{p1:{attack1:true}})
    if (m.id==='chargeball') {run(g,60);step(g,{p1:{}})}
    run(g,95)
    switch(m.id) {
      case 'heal': assert.ok(p.health>70); break
      case 'armor': case 'boost': case 'haste': assert.ok(p.status[m.id]);break
      case 'parry': case 'reflect': break // tested against incoming attacks above
      case 'summon': assert.ok(g.fighters.find(f=>f.owner===p.id));break
      case 'browncolorball': assert.equal(p.color,'blue');break
      case 'chargeball': assert.ok(q.health<92);break
      case 'orangeharpoon':
        assert.equal(p.tether,q.id)
        q.x=300
        strike(p,m);run(g,30)
        assert.ok(q.x<160)
        break
      case 'pinkteleport':
        assert.ok(p.marker)
        p.x=480
        run(g,100)
        strike(p,m);step(g)
        assert.equal(p.x,100)
        assert.ok(q.juggle)
        break
      default: assert.ok(q.health<100,m.id)
    }
  }
})
test('corner pressure gives the defender a gap and pushes the attacker back',()=>{
  const {g,p,q}=setup('red',881)
  p.x=839
  const start=p.x
  let blocks=0,gaps=0
  for (let i=0;i<360;i++) {
    const before=q.blockstun
    step(g,{p1:i%2?{}:{moveLeft:true,attack1:true},p2:{block:true}})
    if (q.blockstun>before) blocks++
    if (blocks && !q.blockstun) gaps++
  }
  assert.ok(blocks>0 && gaps>0)
  assert.ok(p.x<start)
  assert.equal(q.health,100-blocks)
})

test('twelfth airborne contact forces a landing and a single wake-up',()=>{
  const {g,p,q}=setup()
  for (let i=0;i<12;i++) {
    resolve(g,[{p,q,m:i<2?books.red.normals.D1:books.red.normals[1]}])
    run(g,g.stop+2)
  }
  assert.ok(q.protect && q.vy>0)
  run(g,30)
  assert.ok(q.down)
  run(g,65)
  assert.ok(!q.stun && !q.down && !q.juggle && !q.combo)
})

test('cross-up reverses F and B, and blockstun rejects immediate retaliation',()=>{
  const {g,p,q}=setup()
  p.x=200
  step(g,{p1:{moveLeft:true,attack2:true},p2:{block:true}})
  assert.equal(p.action.move.command,'F2')
  run(g,12)
  assert.ok(q.blockstun)
  step(g,{p2:{attack1:true}})
  run(g,5)
  assert.ok(!q.action && q.blockstun)
})

test('the airborne halo connects above Red and misses a grounded target',()=>{
  for (const air of [true,false]) {
    const {g,p,q}=setup()
    if (air) { q.grounded=false; q.y-=92 }
    strike(p,books.red.specials[2])
    step(g)
    assert.equal(q.juggle,Number(air))
    assert.equal(q.health,air?96:100)
  }
})

test('controller defaults migrate once and leave custom controls intact',()=>{
  const pad=DEFAULT_P1_CONTROLLER
  assert.deepEqual([pad.attack1,pad.attack2,pad.attack3,pad.attack4],['xbox:y','xbox:x','xbox:a','xbox:b'])
  assert.equal(commandText('1',pad,'xbox'),'High Punch (Y)')
  assert.equal(commandText('2',pad,'xbox'),'Low Punch (X)')
  const old={...pad,attack1:'xbox:x',attack2:'xbox:y',attack3:'xbox:a',attack4:'xbox:b'}
  assert.deepEqual(upgradeController({...pad,attack3:'xbox:b',attack4:'xbox:a'},3),pad)
  assert.deepEqual(upgradeController({...pad,attack1:'xbox:b',attack2:'xbox:y',attack3:'xbox:x',attack4:'xbox:a'},3),pad)
  assert.deepEqual(upgradeController({...pad,attack2:'xbox:b',attack3:'xbox:x',attack4:'xbox:a'},4),pad)
  const customPad={...pad,attack3:'xbox:b',attack4:'xbox:a',block:'xbox:lb'}
  assert.deepEqual(upgradeController(customPad,3),customPad)
  assert.deepEqual(upgradeController(old),pad)
  const custom={...old,block:'xbox:lb'}
  assert.deepEqual(upgradeController(custom),custom)
  assert.equal(books.red.specials.find(m=>m.id==='fireanti').command,'DB1')
})

test('Orange fires four pellets with five damage per hit and strong pushback',()=>{
  for (const [index,startup,damage] of [[0,10,20],[1,8,5]]) {
    const {g,p,q}=setup('orange',140)
    const m=books.orange.specials[index]
    assert.equal(m.startup,startup)
    strike(p,m)
    run(g,8)
    assert.equal(g.shots.length+(damage/5),4)
    run(g,32)
    assert.equal(100-q.health,damage)
    assert.ok(q.x-140>140)
  }
})

test('Gale outpushes a full shotgun hit and Stone peak reaches the wider edge',()=>{
  function distance(color) {
    const {p,q,g}=setup(color,140)
    strike(p,books[color].specials[0])
    run(g,45)
    assert.ok(q.health<100)
    return q.x-140
  }
  assert.ok(distance('gray')>distance('orange'))
  const {p,q,g}=setup('gray',203)
  strike(p,books.gray.specials[2])
  step(g)
  assert.equal(q.health,94)
})

test('Three neutral taps require an upper platform, releases and a short window',()=>{
  for(const mode of ['base','held','block','moveRight','attack1','slow','interrupted']) {
    const {p,g}=setup('red',760)
    p.x=320
    const y=p.y=mode==='base'?g.ground:g.platforms[0].y
    for(let i=0;i<3;i++) {
      const keys={duck:true}
      if(['block','moveRight','attack1'].includes(mode)) keys[mode]=true
      step(g,{p1:keys})
      if(mode!=='held') step(g,{p1:mode==='interrupted'?{block:true}:{}})
      if(mode==='slow') run(g,22)
    }
    assert.equal(p.y,y,mode)
  }
})

test('Gray can be interrupted at every stage of Orbit hammer',()=>{
  const move=books.gray.specials.find(m=>m.id==='grayhammer')
  for(const frame of [1,move.startup,move.total]) {
    const {p,q,g}=setup('gray')
    strike(p,move)
    p.action.frame=frame
    resolve(g,[{p:q,q:p,m:books.blue.normals[1]}])
    assert.equal(p.health,100-books.blue.normals[1].damage)
    assert.equal(p.action,null)
  }
})

test('Remote Fatal Error advances through gaps without mutating or rewinding snapshots',()=>{
  const play=fatalPlayback()
  const first={phase:'fatal',remaining:300,fatal:{actor:'p2',target:'p1',variant:2}}
  assert.equal(play(first,0).remaining,300)
  assert.equal(play(first,200).remaining,288)
  assert.equal(play({...first,remaining:294},201).remaining,288)
  assert.equal(play({...first,remaining:282},202).remaining,282)
  assert.equal(first.remaining,300)
  play({phase:'over'},203)
  assert.equal(play(first,204).remaining,300)
})

test('old keyboard defaults upgrade once and custom keys survive',()=>{
  const old1={...DEFAULT_P1,attack1:'i',attack2:'o',attack3:'k',attack4:'l'}
  const old2={...DEFAULT_P2,block:'0',attack1:'1',attack2:'2',attack3:'3',attack4:'4'}
  assert.deepEqual(upgradeKeyboard(old1,DEFAULT_P1),DEFAULT_P1)
  assert.deepEqual(upgradeKeyboard(old2,DEFAULT_P2),DEFAULT_P2)
  const custom={...old1,attack1:'j'}
  assert.deepEqual(upgradeKeyboard(custom,DEFAULT_P1),custom)
  assert.equal(DEFAULT_P2.block,'6')
})

test('every fighter shares the same attack inputs on both keyboards and controller',()=>{
  for(const [binds,keys] of [[DEFAULT_P1,'oilk'],[DEFAULT_P2,'7890'],[DEFAULT_P1_CONTROLLER,'yxab']]) {
    for(const color of roster) for(const dir of ['','D','F','B','J']) for(const [i,key] of [...keys].entries()) {
      const g=createMatch({humans:[{team:1,slot:'p1',color},{team:2,slot:'p2',color}],ai:[]})
      g.phase='fight'
      const right=binds===DEFAULT_P2
      const p=g.fighters[right?1:0]
      const pad=binds===DEFAULT_P1_CONTROLLER
      const pressed={[pad?'xbox:'+key:key]:true}
      if(dir==='J') { p.grounded=false; p.y-=70 }
      else if(dir==='D') pressed[pad?'xbox:dpad-down':right?'arrowdown':'s']=true
      else if(dir) pressed[binds[(dir==='F')!==right?'moveRight':'moveLeft']]=true
      step(g,{[p.id]:pad?readActions(pressed,DEFAULT_P1,binds):readActions(pressed,binds)})
      const command=dir+(i+1)
      assert.equal(p.action?.move,books[color].normals[command],color+' '+command+' '+key)
      const move=p.action.move
      const kick=['kick','highKick','lowKick','axe','wheel','cartwheel','sweep','knee'].includes(move.pose)
      assert.equal(kick,i>=2,color+' '+command+' '+move.pose)
      if(!dir) assert.equal(move.type,color==='red' || (color==='pink' && i===3)?(i%2?'Low':'High'):['High','Mid','Low','Mid'][i],color+' '+command)
      if(command==='D1') {
        assert.equal(move.pose,'upper',color)
        assert.equal(move.damage,({transparent:12,monochrome:15,rainbow:20})[color] ?? 10,color)
        assert.equal(move.launch,25,color)
      }
      if(command==='D2') {
        assert.equal(move.pose,'cross',color)
        assert.ok(color==='red'?move.startup===6:move.startup>=7 && move.startup<=10,color)
        assert.ok(!move.launch)
      }
    }
  }
})

function practiceDriver(practiceDummy=true) {
  const game=createMatch({practiceDummy,stage:'sky',
    humans:[{slot:'p1',team:1,color:'red'}],
    ai:[{slot:'dummy',team:2,color:'blue',dummy:true}]})
  const settings={position:'corner',reverse:true,autoReset:true,history:true,speed:.5}
  const refs={trainingRef:{current:settings},pausedRef:{current:false},keysPressed:{current:{}},
    p1BindsRef:{current:DEFAULT_P1},p2BindsRef:{current:DEFAULT_P2},
    p1ControllerBindsRef:{current:DEFAULT_P1_CONTROLLER},deviceRef:{current:'keyboard'}}
  const driver=gameDriver(game,null,refs,()=>{})
  const input=keys=>{refs.keysPressed.current=keys;driver.capture()}
  return {game,settings,input,...driver}
}

test('Practice reset positions, timing and KO recovery work without changing the finisher drill',()=>{
  const {game,settings,input,advance,refresh}=practiceDriver()
  assert.deepEqual(game.fighters.map(p=>[p.x,p.facing]),[[76,-1],[24,1]])
  advance(4000)
  assert.equal(game.phase,'fight')
  advance(1000)
  assert.equal(game.tick,270)
  game.fighters[1].health=0
  advance(1000)
  assert.equal(game.fighters[1].health,0)
  settings.position='close'
  settings.reverse=false
  advance(2100)
  assert.deepEqual(game.fighters.map(p=>[p.x,p.health]),[[424,100],[476,100]])
  assert.equal(game.shots.length,0)
  input({o:true})
  refresh(true)
  const before=game.tick
  advance(1000)
  assert.equal(game.phase,'checkmate')
  assert.equal(game.tick-before,60)
  assert.equal(game.remaining,420)
  assert.equal(game.drill,true)
  refresh()
  settings.autoReset=false
  game.fighters[1].health=0
  advance(4000)
  assert.equal(game.fighters[1].health,0)
})

test('Practice log captures short taps and frame gaps, ignores holds and clears on refresh',()=>{
  const {game,input,advance,refresh}=practiceDriver()
  refresh()
  input({s:true})
  advance(200)
  input({s:true})
  input({s:true,o:true})
  input({})
  advance(50)
  assert.equal(game.inputLog.length,2)
  assert.equal(game.inputLog[0].gap,6)
  assert.ok(game.inputLog[0].text.endsWith('+ O'))
  assert.equal(game.fighters[0].action.move.pose,'upper')
  for(let i=0;i<10;i++) {input({i:true});input({});advance(50)}
  assert.equal(game.inputLog.length,6)
  refresh()
  assert.deepEqual(game.inputLog,[])
})

test('Practice settings do not affect a regular match',()=>{
  const {game,advance,refresh,input}=practiceDriver(false)
  game.phase='fight'
  input({i:true})
  advance(1000)
  refresh()
  assert.equal(game.tick,60)
  assert.equal(game.inputLog,undefined)
  assert.equal(game.fighters[0].x,170)
})

test('online local teammate uses P2 keys without changing the primary slot',()=>{
  const sent=[]
  const refs={pausedRef:{current:false},keysPressed:{current:{o:true,arrowdown:true,'8':true}},
    p1BindsRef:{current:DEFAULT_P1},p2BindsRef:{current:DEFAULT_P2},
    p1ControllerBindsRef:{current:DEFAULT_P1_CONTROLLER},
    socketRef:{current:{emit:(event,data)=>sent.push({event,...data})}}}
  const match={matchId:'teams',slot:'e1',guestSlot:'e2'}
  const {capture}=gameDriver(null,match,refs,()=>{})
  capture()
  capture()
  assert.equal(sent.length,1)
  assert.deepEqual(sent[0].inputs,{attack1:true})
  assert.deepEqual(sent[0].guest,{duck:true,attack2:true})
  refs.keysPressed.current={o:true}
  capture()
  assert.deepEqual(sent[1].guest,{})
})

test('special instructions use attack names across all devices',()=>{
  for(const book of Object.values(books)) for(const {command} of book.specials) {
    const name=['High Punch','Low Punch','High Kick','Low Kick'][Number(command.at(-1))-1]
    for(const device of ['keyboard','xbox','ps']) {
      assert.ok(commandText(command,device==='keyboard'?DEFAULT_P1:DEFAULT_P1_CONTROLLER,device).endsWith(name))
    }
  }
})

test('Regenerate heals at frame 60 and every 30 held frames until release or full HP',()=>{
  for(const [health,release] of [[80,59],[80,95],[98,150]]) {
    const {g,p}=setup('green',500)
    p.health=health
    step(g,{p1:{duck:true}})
    step(g,{p1:{}})
    for(let frame=1;frame<=160;frame++){
      step(g,{p1:frame<=release?{duck:true,attack2:true}:{}})
      const gained=Math.max(0,1+Math.floor((Math.min(frame,release)-60)/30))
      assert.equal(p.health,Math.min(100,health+gained),'frame '+frame)
    }
  }
})
