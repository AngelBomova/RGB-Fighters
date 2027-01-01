import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import {ownerFixture} from './ownerFixture.mjs'
import {io} from 'socket.io-client'
import { setTimeout as delay } from 'node:timers/promises'

test('two authenticated clients, delayed input, Checkmate, ELO and forfeit', {timeout:210000}, async t=>{
  const ownerPassword=randomUUID()
  const {file,cleanup}=await ownerFixture(ownerPassword)
  const port=32000+Math.floor(Math.random()*10000)
  const base='http://127.0.0.1:'+port
  const server=spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{...process.env,PORT:port,
    NODE_ENV:'test',USE_SQLITE:'1',SQLITE_DB_FILE:file,JWT_SECRET:randomUUID()}})
  const sockets=[]
  t.after(async()=>{
    for(const socket of sockets) socket.disconnect()
    if (server.exitCode===null && !server.signalCode) {
      const closed=once(server,'close')
      server.kill()
      await closed
    }
    await cleanup()
  })
  let log=''
  server.stdout.on('data',d=>log+=d)
  server.stderr.on('data',d=>log+=d)
  for(let i=0;i<100 && !log.includes('running on port') && server.exitCode===null;i++) await delay(100)
  assert.match(log,/running on port/)
  assert.doesNotMatch(log,/Falling back to in-memory DB/)
  const post=async (path,data)=>fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  const accounts=[]
  let fighter='red'
  for(const username of ['Quartz','Cobalt']) {
    const data=await (await post('auth/register',{username,password:randomUUID()})).json()
    assert.ok(data.token,JSON.stringify(data))
    const locked=await fetch(base+'/api/achievements/outfit',{method:'POST',
      headers:{Authorization:'Bearer '+data.token,'Content-Type':'application/json'},
      body:JSON.stringify({color:'red',outfit:{Hats:'crown',Shoes:'sneakers'}})})
    assert.equal(locked.status,403)
    accounts.push(data)
    const s=io(base,{auth:{token:data.token},transports:['websocket']})
    sockets.push(s)
    await once(s,'connect')
    s.on('char:selectStart',({matchId})=>{
      s.emit('char:selected',{matchId,character:'rainbow'})
      s.emit('char:selected',{matchId,character:fighter})
      s.emit('map:selected',{matchId,stage:'default'})
    })
  }
  for (const latency of [0,85]) {
    fighter=latency?'green':'red'
    const [a,b]=sockets
    const results=sockets.map(s=>once(s,'match:result'))
    const starts=sockets.map(s=>once(s,'match:start'))
    const streams=[new Map(),new Map()]
    let resultCount=0,cinematic=false,used=false
    for(const [i,s] of sockets.entries()) {
      s.on('match:result',()=>resultCount++)
      s.on('state:sync',({matchId,state})=>{
        streams[i].set(state.tick,JSON.stringify(state))
        if (i!==0) return
        const [p,q]=state.fighters
        const send=(client,inputs)=>setTimeout(()=>client.emit('input:send',{matchId,inputs}),latency)
        if (state.phase==='checkmate') {
          const close=Math.abs(q.x-p.x)<=60
          send(a,close?{block:true}:{moveRight:q.x>p.x,moveLeft:q.x<p.x})
          if (!cinematic) {
            cinematic=true
            b.emit('match:end',{matchId,p2Rounds:2})
          }
          return
        } else if (state.phase!=='fight') return
        if (q.juggle && !used) { send(b,{breaker:true});used=true }
        if (state.tick%3===0) {
          // Stop mashing during a potential KO. A delayed attack sent here
          // can arrive in Checkmate and end it before the block hold begins.
          if (q.health<=12 && p.action?.move.command==='D1' && !p.action.contact) {
            send(a,{})
            return
          }
          const far=Math.abs(p.x-q.x)>48
          send(a,far?{moveRight:q.x>p.x,moveLeft:q.x<p.x}:state.tick%2?{duck:true,attack1:true}:{})
        }
      })
    }
    a.emit('queue:join',{})
    await delay(40)
    b.emit('queue:join',{})
    const [[{matchId,p1Char,p2Char}]]=await Promise.all(starts)
    assert.equal(p1Char,fighter)
    assert.equal(p2Char,fighter)
    const fake={matchId,token:accounts[1].token,p2Rounds:2,state:{health:1000,gameOver:true,matchWinnerText:'Team 2'}}
    b.emit('state:sync',fake)
    b.emit('match:end',fake)
    b.emit('input:send',{matchId,inputs:{health:999,breakers:50,attack1:'true'}})
    for (const path of ['match/end','match/state/'+matchId]) assert.equal((await post(path,fake)).status,404)
    const [[r1],[r2]]=await Promise.all(results)
    assert.ok(cinematic)
    const scenes=streams.map(stream=>[...stream.values()].filter(s=>JSON.parse(s).phase==='fatal'))
    assert.ok(scenes[0].length>20)
    assert.deepEqual(scenes[0],scenes[1])
    assert.equal(JSON.parse(scenes[0][0]).fighters[1].health,0)
    assert.equal(r1.winner,true)
    assert.equal(r2.winner,false)
    assert.equal(r1.newElo,latency?1040:1020)
    assert.equal(r2.newElo,latency?960:980)
    assert.equal(r1.wins,latency?2:1)
    assert.equal(resultCount,2)
    assert.ok([...streams[0].values()].some(v=>JSON.parse(v).fighters[1].breakers===2))
    let compared=0
    for(const [tick,data] of streams[0]) if (streams[1].has(tick)) {
      assert.equal(streams[1].get(tick),data)
      compared++
    }
    assert.ok(compared>200)
    t.diagnostic(latency+' ms input delay, '+compared+' identical common snapshots')
    for(const s of sockets) { s.off('state:sync'); s.off('match:result') }
  }
  const start=once(sockets[0],'match:start')
  const result=once(sockets[0],'match:result')
  sockets[0].emit('queue:join',{})
  await delay(40)
  sockets[1].emit('queue:join',{})
  await start
  sockets[1].disconnect()
  const [r]=await result
  assert.equal(r.wins,3)
  assert.equal(r.newElo,1060)

  // Deliberately send another color for each restricted account. Verify the
  // authoritative assignments, including boss and achievement-locked picks.
  for (const pair of [
    [['Rainbow','red','rainbow'],['Angel','brown','brown']],
    [['Monochrome','orange','monochrome'],['Server Owner','pink','pink']],
    [['Transparent','blue','transparent'],['Sebas','pink','pink']],
    [['Austin7','brown','brown'],['Jinxy','pink','pink']],
  ]) {
    const clients=[]
    for (const [username,character] of pair) {
      const data=await (['Server Owner','Rainbow','Transparent','Monochrome'].includes(username)
        ? await post('auth/login',{username,password:ownerPassword})
        : await post('auth/register',{username,password:randomUUID()})).json()
      assert.ok(data.token,username)
      const headers={Authorization:'Bearer '+data.token,'Content-Type':'application/json'}
      const outfit={Hats:'crown',Shirts:'hoodie',Pants:'shorts',Shoes:'sneakers'}
      const color=pair.find(entry=>entry[0]===username)[2]
      const saved=await fetch(base+'/api/achievements/outfit',{method:'POST',headers,body:JSON.stringify({color,outfit})})
      assert.equal(saved.status,200)
      const inventory=await (await fetch(base+'/api/achievements',{headers})).json()
      assert.deepEqual(inventory.outfits[color],outfit)
      if (['Transparent','Monochrome','Rainbow'].includes(username)) {
        const response=await fetch(base+'/api/achievements',{headers:{Authorization:'Bearer '+data.token}})
        const {achievements}=await response.json()
        assert.equal(achievements.length,10)
        assert.ok(achievements.includes('online:rainbow'))
      }
      const s=io(base,{auth:{token:data.token},transports:['websocket']})
      sockets.push(s)
      clients.push(s)
      await once(s,'connect')
      s.on('char:selectStart',({matchId})=>{
        if (username==='Angel') {
          s.once('match:error',()=>s.emit('char:selected',{matchId,character}))
          s.emit('char:selected',{matchId,character:'transparent'})
        } else s.emit('char:selected',{matchId,character})
        s.emit('map:selected',{matchId,stage:'recursion'})
      })
    }
    const states=clients.map(s=>once(s,'state:sync',{signal:AbortSignal.timeout(8000)}))
    const starts=clients.map(s=>once(s,'match:start',{signal:AbortSignal.timeout(8000)}))
    clients[0].emit('queue:join',{})
    await delay(40)
    clients[1].emit('queue:join',{})
    for (const [match] of await Promise.all(starts)) {
      for (const [name,,expected] of pair) {
        const slot=match.p1Username===name?'p1':'p2'
        assert.equal(match[slot+'Username'],name)
        assert.equal(match[slot+'Char'],expected,name)
      }
    }
    for (const [{state}] of await Promise.all(states))
      for (const f of state.fighters) { assert.equal(f.outfit.Hats,'crown'); assert.equal(f.secondFatal,true) }
    for (const s of clients) s.disconnect()
  }
})
