import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {io} from 'socket.io-client'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'

test('four friend seats, private and public tournaments, expiry and AI fill',{timeout:45000},async t=>{
  const port=49000+Math.floor(Math.random()*4000)
  const base='http://127.0.0.1:'+port
  const server=spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{...process.env,PORT:port,
    NODE_ENV:'test',FAST_EVENTS:'1',USE_SQLITE:'1',SQLITE_DB_FILE:':memory:',JWT_SECRET:randomUUID()}})
  const sockets=[]
  t.after(()=>{for(const s of sockets)s.disconnect();server.kill()})
  let log=''
  server.stdout.on('data',d=>log+=d)
  server.stderr.on('data',d=>log+=d)
  const until=async predicate=>{
    for(let i=0;i<250;i++){
      const value=predicate()
      if(value) return value
      await delay(25)
    }
    assert.fail(log.slice(-800))
  }
  await until(()=>log.includes('running on port'))
  async function api(path,user,data){
    const r=await fetch(base+'/api/'+path,{headers:{Authorization:'Bearer '+user?.token,'Content-Type':'application/json'},
      method:data?'POST':'GET',body:JSON.stringify(data)})
    assert.ok(r.ok,await (r.ok?Promise.resolve(''):r.text()))
    return r.json()
  }
  const players=await Promise.all(Array.from({length:8},(_,i)=>api('auth/register',null,{username:'Seat'+i,password:randomUUID()})))
  async function checkReward(player,outfit){
    const saved=await api('achievements/outfit',player,{color:'blue',outfit})
    assert.deepEqual(saved.outfit,outfit)
    assert.deepEqual((await api('achievements',player)).outfits.blue,outfit)
  }
  const host=players[0]
  for(const p of players.slice(1)){
    await api('friends/request',host,{username:p.user.username})
    const requestId=(await api('friends',p)).incoming[0].id
    await api('friends/respond',p,{requestId,action:'accept'})
  }
  async function connect(p,ns=''){
    const s=io(base+ns,{auth:{token:p.token},forceNew:true,transports:['websocket']})
    sockets.push(s)
    await once(s,'connect')
    return s
  }
  const inbox=await connect(players[1],'/friends')
  let invite
  inbox.on('events:invites',list=>invite=list[0])
  const clients=await Promise.all(players.map(p=>connect(p)))
  const colors=['red','green','blue','black','white','purple','yellow','orange']
  const ids=players.slice(1).map(p=>p.user.id)
  function hostRoom(kind){
    invite=null
    clients[0].emit('events:join',{kind,ids:kind==='squad'?ids.slice(0,3):ids,color:'red'})
    return until(()=>invite)
  }
  function accept(i,id){ clients[i].emit('events:join',{invite:id,color:colors[i]}) }
  const declined=once(clients[0],'match:error')
  const first=await hostRoom('squad')
  inbox.emit('events:decline',first.id)
  assert.match((await declined)[0].error,/declined/)
  const invalid=once(clients[1],'match:error')
  accept(1,first.id)
  assert.match((await invalid)[0].error,/expired/)
  const team=await hostRoom('squad')
  const starts=clients.slice(0,4).map(s=>once(s,'match:start'))
  for(const i of [3,1,2]) accept(i,team.id)
  const teams=await Promise.all(starts)
  assert.deepEqual(teams.map(([m])=>m.slot),['p1','p2','e1','e2'])
  assert.deepEqual(['p1','p2','e1','e2'].map(k=>teams[0][0][k+'Char']),colors.slice(0,4))
  const result=once(clients[0],'match:result')
  clients[3].emit('match:leave')
  assert.equal((await result)[0].scores.length,4)
  const expired=once(clients[0],'match:error')
  await hostRoom('friends')
  assert.match((await expired)[0].error,/expired/)
  let count=0,champion,bracket
  clients.forEach(s=>{
    s.on('match:start',m=>{count++;if(m.slot==='p2') s.emit('match:leave')})
    s.on('events:state',r=>{if(r.champion) champion=r.champion; bracket=r})
  })
  for(const kind of ['friends','public']){
    count=0;champion=null
    if(kind==='friends'){
      const room=await hostRoom(kind)
      for(let i=1;i<8;i++) accept(i,room.id)
    }else clients.forEach((s,i)=>s.emit('events:join',{kind,color:colors[i]}))
    await until(()=>champion)
    assert.equal(count,14)
    assert.deepEqual(bracket.rounds.map(r=>r.length),[4,2,1])
    const winner=players.find(p=>p.user.username===champion)
    const stats=await api('achievements',winner)
    assert.ok(stats.achievements.includes('tournament:champion'))
    await checkReward(winner,{Hats:'first'})
  }
  let total=0
  for(const p of players){
    total+=(await api('achievements',p)).tournamentWins
    const profile=await api('auth/me',p)
    assert.equal(profile.wins,0)
    assert.equal(profile.losses,0)
    assert.equal(profile.elo,1000)
  }
  assert.equal(total,2)
  bracket=null
  clients[0].once('match:start',m=>{if(m.slot==='p1') clients[0].emit('match:leave')})
  clients[0].emit('events:join',{kind:'public',color:'red'})
  await until(()=>bracket?.rounds.length)
  assert.equal(bracket.players.length,8)
  assert.equal(new Set(bracket.players.map(p=>p.name)).size,8)
  await until(()=>champion && bracket.champion)
  assert.equal(bracket.rounds.length,3)

  for(const s of clients) s.off('match:start').off('events:state')
  for(let i=8;i<16;i++){
    const account=await api('auth/register',null,{username:'Seat'+i,password:randomUUID()})
    players.push(account)
    clients.push(await connect(account))
  }
  const mail=[inbox]
  for(let i=2;i<16;i+=2){
    await api('friends/request',players[i],{username:players[i+1].user.username})
    const requestId=(await api('friends',players[i+1])).incoming[0].id
    await api('friends/respond',players[i+1],{requestId,action:'accept'})
    mail.push(await connect(players[i+1],'/friends'))
  }
  async function duo(i){
    const invitations=mail[i/2]
    let item
    const received=list=>{item=list.find(invite=>invite.kind==='duo')}
    invitations.on('events:invites',received)
    clients[i].emit('events:join',{kind:'duo',ids:[players[i+1].user.id],color:'red'})
    await until(()=>item)
    invitations.off('events:invites',received)
    clients[i+1].emit('events:join',{invite:item.id,color:'blue'})
  }
  count=0
  bracket=null
  clients.forEach(s=>{
    s.on('events:state',r=>{if(r.kind==='duo') bracket=r})
    s.on('match:start',m=>{
      count++
      assert.equal(m.mode,'online2v2')
      if(m.slot.startsWith('e')) s.emit('match:leave')
    })
  })
  const missingPartner=once(clients[0],'match:error')
  clients[0].emit('events:join',{kind:'duo',color:'red'})
  assert.match((await missingPartner)[0].error,/friends/)
  await Promise.all(mail.map((_,i)=>duo(i*2)))
  await until(()=>bracket?.champion)
  assert.equal(count,28)
  assert.equal(bracket.scores.length,4)
  assert.deepEqual(bracket.rounds.map(round=>round.length),[4,2,1])
  const winners=bracket.champion.split(' + ')
  assert.equal(winners.length,2)
  for(const p of players){
    const stats=await api('achievements',p)
    const won=winners.includes(p.user.username)
    if(won) await checkReward(p,{Shirts:'heart'})
    assert.equal(stats.teamTournamentWins,Number(won))
    assert.equal(stats.achievements.includes('tournament:team-champion'),won)
  }
  assert.deepEqual(await api('leaderboard/top-wins?mode=2v2',host),[])

  for(const s of clients) s.off('match:start')
  bracket=null
  const ready=once(clients[0],'match:start')
  await duo(0)
  await until(()=>bracket?.searching && bracket.players.length===2)
  const [match]=await ready
  assert.equal(bracket.players.length,16)
  let state
  clients[1].on('state:sync',data=>state=data.state)
  const fighter=()=>state?.fighters.find(f=>f.id===match.slot)
  await until(()=>fighter()?.human)
  const hp=fighter().health
  clients[0].disconnect()
  await until(()=>fighter()?.human===false)
  assert.equal(fighter().color,'red')
  assert.equal(fighter().health,hp)
  assert.equal(state.fighters.filter(f=>f.human).length,1)
  clients[1].disconnect()
  await delay(150)
  assert.deepEqual(await api('leaderboard/top-wins?mode=2v2',host),[])
  await api('achievements/ladder',host,{color:'red',difficulty:'easy',ultimate:true})
  const outfit={Pants:'champion'}
  assert.deepEqual((await api('achievements/outfit',host,{color:'red',outfit})).outfit,outfit)
  assert.ok(!(await api('achievements',host)).achievements.includes('ladder:ultimate:hard'))
})
