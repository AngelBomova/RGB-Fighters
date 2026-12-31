import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pose } from '../server/combat/pose.js'
import { think } from '../server/combat/ai.js'
import { createMatch, step, snapshot } from '../server/combat/match.js'
import { books, roster } from '../server/combat/moves.js'
import { guards } from '../server/combat/hits.js'

const VALID = ['High','Mid','Low','Overhead','Unblockable']

function duel(color, distance=40) {
  const g=createMatch({stage:'default',humans:[{slot:'p1',color,team:1},{slot:'p2',color:'blue',team:2}],ai:[]})
  g.phase='fight'
  const [p,q]=g.fighters
  p.x=100
  q.x=p.x+distance
  return {g,p,q}
}

function key(symbol, facing=1) {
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

const groundedNormals = color => Object.values(books[color].normals).filter(m => !m.command.startsWith('J'))

function runAttack(g,p,q,inputs,defense={},steps=160) {
  const landed=[]
  const seen=new Set()
  for (let i=0;i<steps;i++) {
    step(g,{p1:inputs[i]||{}, p2:defense})
    const a=p.action
    if (a?.contact && !seen.has(a)) {
      seen.add(a)
      landed.push({move:a.move, contact:a.contact, grounded:q.grounded, stun:q.stun, juggle:q.juggle, downKind:q.downKind})
    }
  }
  return landed
}

test('every normal, string and the throw has a valid attack height', () => {
  for (const color of roster) {
    const b = books[color]
    for (const m of [...Object.values(b.normals), b.grab, ...b.strings.flatMap(r => r.hits)]) {
      assert.ok(VALID.includes(m.type), `${color} ${m.command} ${m.name} has type ${m.type}`)
    }
  }
})

test('guards: standing block stops High, Mid and Overhead; crouch block stops High, Mid and Low', () => {
  const stand = {blocking:true, ducking:false}
  const crouch = {blocking:true, ducking:true}
  for (const type of ['High','Mid','Overhead']) assert.equal(guards(stand,type), true, type+' standing')
  for (const type of ['High','Mid','Low']) assert.equal(guards(crouch,type), true, type+' crouch')
  assert.equal(guards(stand,'Low'), false, 'Low vs standing block')
  assert.equal(guards(crouch,'Overhead'), false, 'Overhead vs crouch block')
  for (const p of [stand, crouch, {blocking:false, ducking:false}])
    assert.equal(guards(p,'Unblockable'), false, 'Unblockable always connects')
})

for (const color of roster) {
  test(color+' normals connect at the right height against standing and crouching blocks', () => {
    for (const m of groundedNormals(color)) {
      const standBlocked = m.type !== 'Low'
      const crouchBlocked = m.type !== 'Overhead'
      for (const [defense, blocked] of [[{block:true}, standBlocked],[{block:true,duck:true}, crouchBlocked]]) {
        const {g,p}=duel(color)
        const landed=runAttack(g,p,duel_q(g),[key(m.command)],defense,60)
        assert.ok(landed.length, `${color} ${m.command} ${m.name} never reached the opponent`)
        assert.equal(landed[0].contact==='block', blocked,
          `${color} ${m.command} ${m.name} ${m.type} vs ${JSON.stringify(defense)}`)
      }
    }
  })
}

function duel_q(g) { return g.fighters[1] }

for (const color of roster) {
  test(color+' unblocked normals stun, knock down or pop up as their data says', () => {
    for (const m of groundedNormals(color)) {
      const {g,p,q}=duel(color)
      const landed=runAttack(g,p,q,[key(m.command)],{},60)
      assert.ok(landed.length, `${color} ${m.command} ${m.name} never landed`)
      const hit=landed[0]
      assert.equal(hit.contact,'hit',`${color} ${m.command} ${m.name} should connect`)
      if (m.launch) {
        assert.equal(hit.grounded, false, `${color} ${m.command} ${m.name} should pop the opponent up`)
        assert.ok(hit.juggle>=1, `${color} ${m.command} ${m.name} juggle`)
      } else if (m.knockdown) {
        assert.equal(hit.downKind, m.knockdown, `${color} ${m.command} ${m.name} knockdown kind`)
      } else {
        assert.equal(hit.grounded, true, `${color} ${m.command} ${m.name} should not pop up`)
        assert.ok(hit.stun>0, `${color} ${m.command} ${m.name} should stun`)
      }
    }
  })
}

for (const color of roster) {
  test(color+' strings land every hit in order with the right stun, knockdown and pop-up', () => {
    for (const route of books[color].strings) {
      const {g,p,q}=duel(color,40)
      const inputs=route.hits.flatMap(m=>[key(m.command),{}])
      const landed=runAttack(g,p,q,inputs,{},160)
      assert.deepEqual(landed.map(h=>h.move.name), route.hits.map(m=>m.name), `${color} ${route.command}`)
      landed.forEach((h,i) => {
        const m=route.hits[i]
        assert.equal(h.contact,'hit',`${color} ${route.command} hit ${i+1}`)
        if (m.launch) assert.equal(h.grounded,false,`${color} ${route.command} hit ${i+1} ${m.name} should pop up`)
        else if (m.knockdown) assert.equal(h.downKind,m.knockdown,`${color} ${route.command} hit ${i+1} ${m.name} knockdown`)
        else assert.ok(h.stun>0,`${color} ${route.command} hit ${i+1} ${m.name} should stun`)
      })
    }
  })
}

for (const color of roster) {
  test(color+' throw connects against standing, crouch and no block', () => {
    assert.equal(books[color].grab.type, 'Unblockable', color+' throw type')
    for (const defense of [{block:true},{block:true,duck:true},{}]) {
      const {g,p,q}=duel(color,40)
      let thrown=false
      step(g,{p1:{throw:true},p2:defense})
      for (let i=0;i<60 && !thrown;i++) {
        step(g,{p2:defense})
        thrown=!!q.thrown || q.stun===21 || q.health<100
      }
      assert.ok(thrown, `${color} throw vs ${JSON.stringify(defense)}`)
    }
  })
}

test('all normal and route poses match the network snapshot on both sides throughout the swing',()=>{
  for (const color of roster) {
    const {g,p}=duel(color)
    const book=books[color]
    for (const move of [...Object.values(book.normals),...book.strings.flatMap(r=>r.hits.slice(1))]) {
      p.grounded=!move.command.startsWith('J')
      for (const facing of [-1,1]) {
        p.facing=facing
        p.action={move,path:[move.command],frame:1,hold:0,victims:[]}
        const remote=JSON.parse(JSON.stringify(snapshot(g))).fighters[0]
        for (let frame=1;frame<=move.total;frame++) {
          p.action.frame=remote.action.frame=frame
          const local=pose(p,frame)
          assert.deepEqual(pose(remote,frame),local)
          assert.ok([...local.arms,...local.legs,local.spine].flat(2).every(Number.isFinite))
          const active=frame>=move.startup && frame<move.startup+move.active
          assert.equal(!!local.strike,active)
          if (active) assert.ok([...local.arms,...local.legs].includes(local.strike))
        }
      }
    }
  }
})

test('hard CPU waits for visible recovery and uses a punish route against freeze',()=>{
  for (const color of roster.filter(c=>c!=='red')) {
    const {g,p,q}=duel(color)
    p.level='hard'
    g.random=()=>.5
    q.status.freeze=90
    for (let i=0;i<6;i++) assert.deepEqual(think(g,p),{})
    const first=think(g,p)
    const route=books[color].strings.find(r=>r.command===p.ai.route)
    assert.ok(route,color)
    assert.deepEqual(first,key(route.hits[0].command),color)
    assert.ok(!route.hits.some(m=>m.gap))
  }
})

test('each new string ender delivers its listed advantage on contact',()=>{
  for (const color of roster) for (const route of books[color].strings.filter(r=>r.role)) {
    const m=route.hits.at(-1)
    for (const block of [true,false]) {
      const {g,p,q}=duel(color)
      const inputs=route.hits.flatMap(h=>[key(h.command),{}])
      for (let i=0;i<95;i++) {
        const next=route.hits[p.action?.path.length-1] || route.hits[0]
        step(g,{p1:inputs[i] || {},p2:{block,duck:block && next.type==='Low'}})
        if (p.action?.move===m && p.action.contact) break
      }
      const label=color+' '+route.command
      assert.equal(p.action?.contact,block?'block':'hit',label)
      let free
      for (let i=0;i<120;i++) {
        if (free===undefined && !p.action) free=g.clock
        if (!q.blockstun && !q.stun && !q.down && !q.juggle) {
          const remaining=p.action?m.total-p.action.frame:0
          assert.equal(free===undefined?-remaining:g.clock-free+1,block?m.block:m.hit,label)
          break
        }
        step(g)
        assert.ok(i<119,label)
      }
    }
  }
})
