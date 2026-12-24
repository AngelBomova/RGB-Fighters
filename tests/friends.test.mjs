import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { io } from 'socket.io-client'
import { setTimeout as delay } from 'node:timers/promises'

test('friends, private matches, public teams and simultaneous accepts', {timeout:90000}, async t => {
  const port = 43000+Math.floor(Math.random()*5000)
  const base = 'http://127.0.0.1:'+port
  const server = spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{...process.env,
    PORT:port,NODE_ENV:'test',USE_SQLITE:'1',SQLITE_DB_FILE:':memory:',JWT_SECRET:randomUUID()}})
  const sockets = []
  t.after(()=>{ for (const socket of sockets) socket.disconnect(); server.kill() })
  let log = ''
  server.stdout.on('data',chunk=>log+=chunk)
  server.stderr.on('data',chunk=>log+=chunk)
  for(let i=0;i<100 && !log.includes('running on port') && server.exitCode===null;i++) await delay(100)
  assert.match(log,/running on port/)
  assert.doesNotMatch(log,/Falling back to in-memory DB/)

  async function api(user,path='',data,status=200) {
    const res = await fetch(base+'/api/'+(user?'friends'+path:path),{
      method:data?'POST':'GET', headers:{'Content-Type':'application/json',Authorization:'Bearer '+user?.token},
      body:JSON.stringify(data)
    })
    const json = await res.json()
    assert.equal(res.status,status,String(json.error)+' '+log.slice(-500))
    return json
  }
  async function connect(user,namespace='') {
    const s = io(base+namespace,{auth:{token:user.token},transports:['websocket'],forceNew:true})
    sockets.push(s)
    await once(s,'connect')
    return s
  }
  const health=await api(null,'health')
  assert.deepEqual(health.inviteTypes.sort(),['ladder2v2','online2v2','private1v1','private2v2','versus2v2'])
  const register = username => api(null,'auth/register',{username,password:randomUUID()})
  const [a,b,c] = await Promise.all(['Quartz','Cobalt','Silver'].map(register))
  const headers={'Content-Type':'application/json',Authorization:'Bearer '+c.token}
  const clear=await fetch(base+'/api/achievements/ladder',{method:'POST',headers,
    body:JSON.stringify({color:'blue',difficulty:'easy',team:true})})
  assert.equal(clear.status,200)
  const inventory=await (await fetch(base+'/api/achievements',{headers})).json()
  assert.deepEqual(inventory.achievements,['ladder:team'])
  const inbox = await connect(b,'/friends')
  const changed = once(inbox,'friends:changed')
  await api(a,'/request',{username:'Quartz'},400)
  await api(a,'/request',{username:'cobalt'})
  await changed
  assert.equal((await api(b,'/summary')).requests,true)
  await api(b,'/request',{username:'Quartz'},409)
  const requestId = (await api(b)).incoming[0].id
  await api(c,'/respond',{requestId,action:'accept'},404)
  await api(b,'/respond',{requestId,action:'decline'})
  await api(a,'/request',{username:'Cobalt'})
  await api(b,'/respond',{requestId:(await api(b)).incoming[0].id,action:'accept'})
  const friendId = (await api(a)).friends[0].id
  assert.equal((await api(b)).friends[0].username,'Quartz')
  await api(c,'/invite',{friendId},403)
  const cancelled = await api(a,'/invite',{friendId})
  await api(a,'/invite/respond',{inviteId:cancelled.inviteId,action:'cancel'})
  await api(b,'/invite/respond',{inviteId:cancelled.inviteId,action:'accept'},404)
  const declined = await api(a,'/invite',{friendId})
  await api(b,'/invite/respond',{inviteId:declined.inviteId,action:'decline'})
  assert.equal((await api(a)).sentInvites.length,0)
  const {inviteId} = await api(a,'/invite',{friendId})
  assert.equal((await api(b,'/summary')).invites,true)
  assert.equal((await api(b)).private1v1Requests[0].id,inviteId)
  await api(a,'/invite/respond',{inviteId,action:'accept'},404)
  await api(b,'/invite/respond',{inviteId,action:'accept'})
  assert.equal((await api(a)).acceptedInvites[0].id,inviteId)
  const [left,right,stranger] = await Promise.all([a,b,c].map(user=>connect(user)))
  const join = (socket,id) => socket.emit('private:join',{inviteId:id})
  const denied = once(stranger,'match:error')
  join(stranger,inviteId)
  await denied
  const waiting = once(right,'private:waiting')
  join(right,inviteId)
  await waiting
  const starts = [left,right].map(socket=>{
    socket.once('char:selectStart',({matchId})=>{
      socket.emit('char:selected',{matchId,character:'red'})
      socket.emit('map:selected',{matchId,stage:'default'})
    })
    return once(socket,'match:start')
  })
  join(left,inviteId)
  const [[p1],[p2]] = await Promise.all(starts)
  assert.equal(p1.matchId,p2.matchId)
  assert.equal(p1.p1Username,'Quartz')
  assert.equal(p2.p2Username,'Cobalt')
  const ended = once(left,'match:result')
  right.emit('match:leave')
  assert.equal((await ended)[0].eloChange,0)
  assert.equal((await api(b)).friends[0].wins,0)
  assert.equal((await api(a)).friends[0].losses,0)
  const replay = once(left,'match:error')
  join(left,inviteId)
  await replay
  // Reuse authenticated clients to exercise team membership and input routing.
  const setup={color:'red',partner:'blue',stage:'sky',difficulty:'hard',first:'orange',second:'white'}
  // No solo, guest or AI teammate may enter the public queue.
  for(const options of [setup,{...setup,cpu:true}]) {
    const denied=once(left,'match:error')
    left.emit('team:join',options)
    assert.match((await denied)[0].error,/friend/)
  }
  async function accepted(sender,receiver,target,inviteType) {
    const {inviteId}=await api(sender,'/invite',{friendId:target,inviteType})
    assert.ok((await api(receiver,'/summary')).invites)
    assert.equal((await api(receiver)).teamRequests[0].invite_type,inviteType)
    await api(receiver,'/invite/respond',{inviteId,action:'accept'})
    const accepted=(await api(sender)).acceptedInvites[0]
    assert.equal(accepted.id,inviteId)
    assert.equal(accepted.invite_type,inviteType)
    assert.equal(accepted.from_user_id,sender.user.id)
    return inviteId
  }
  async function pair(s1,s2,id) {
    const waiting=once(s1,'private:waiting')
    s1.emit('private:join',{inviteId:id,team:setup})
    await waiting
    s2.emit('private:join',{inviteId:id,team:{...setup,color:'green'}})
  }
  for(const format of ['private2v2','versus2v2','ladder2v2']) {
    const id=await accepted(a,b,friendId,format)
    const invalid={
      private2v2:[{first:'pink'},{second:'brown'},{second:'monochrome'}],
      versus2v2:[{partner:'brown'},{partner:'pink',cpu:true}],
      ladder2v2:[{color:'transparent'},{color:'pink'}]
    }
    for(const pick of invalid[format]) {
      const denied=once(left,'match:error')
      left.emit('private:join',{inviteId:id,team:{...setup,...pick}})
      assert.match((await denied)[0].error,/unlocked/)
    }
    // The same invitation must still work after fixing the pick.
    const starts=[left,right].map(s=>once(s,'match:start'))
    await pair(left,right,id)
    const [[one],[two]]=await Promise.all(starts)
    assert.equal(one.matchId,two.matchId)
    assert.equal(one.level,format==='ladder2v2'?1:null)
    assert.equal(two.slot,format==='versus2v2'?'e1':'p2')
    assert.equal(one.e1Char,format==='ladder2v2'?'red':format==='versus2v2'?'green':'orange')
    const [{state}]=await once(right,'state:sync')
    assert.equal(state.fighters.length,4)
    assert.equal(state.fighters.filter(p=>p.human).length,format==='versus2v2'?4:2)
    if(format==='versus2v2') {
      assert.equal(two.guestSlot,'e2')
      let next=state
      while(next.phase!=='fight') next=(await once(right,'state:sync'))[0].state
      right.emit('input:send',{matchId:two.matchId,inputs:{moveLeft:true},guest:{duck:true}})
      for(let i=0;i<30 && !next.fighters[3].ducking;i++) next=(await once(right,'state:sync'))[0].state
      assert.equal(next.fighters[3].id,'e2')
      assert.ok(next.fighters[3].ducking)
      assert.ok(next.fighters[2].x<670)
      assert.ok(!next.fighters[1].ducking)
    }
    const done=once(left,'match:result')
    right.emit('match:leave')
    await done
    assert.equal((await api(a)).friends[0].losses,0)
  }
  const d=await register('Titan')
  await api(c,'/request',{username:'Titan'})
  await api(d,'/respond',{requestId:(await api(d)).incoming[0].id,action:'accept'})
  const fourth=await connect(d)
  const clients=[left,right,stranger,fourth]
  const rank=name=>api(null,'leaderboard/rank/'+name)
  const awards=async user=>(await (await fetch(base+'/api/achievements',{
    headers:{Authorization:'Bearer '+user.token}})).json()).achievements
  for(let n=1;n<=5;n++){
    const queued=once(left,'team:queued')
    const online=clients.map(s=>once(s,'match:start'))
    await pair(left,right,await accepted(a,b,friendId,'online2v2'))
    await queued
    await pair(stranger,fourth,await accepted(c,d,d.user.id,'online2v2'))
    const players=(await Promise.all(online)).map(([p])=>p)
    assert.deepEqual(players.map(p=>p.slot),['p1','p2','e1','e2'])
    assert.equal(new Set(players.map(p=>p.matchId)).size,1)
    const results2=clients.map(s=>once(s,'match:result'))
    fourth.emit('match:leave')
    assert.deepEqual((await Promise.all(results2)).map(([r])=>r.winner),[true,true,false,false])
    const record=await rank('Quartz')
    assert.equal(record.wins,0)
    assert.equal(record.team.wins,n)
    assert.equal(record.team.current_streak,n)
    assert.equal(record.team.highest_streak,n)
    assert.equal((await awards(a)).includes('online:streak5'),n===5)
  }
  assert.ok((await awards(b)).includes('online:team-win'))
  assert.ok((await awards(b)).includes('online:streak5'))
  assert.ok(!(await awards(c)).includes('online:team-win'))
  assert.equal((await rank('Titan')).team.losses,5)
  assert.equal((await rank('Titan')).losses,0)
  const board=await api(null,'leaderboard?mode=2v2')
  for(const metric of ['wins','wlr','current','highest']) {
    assert.equal(board[metric][0].username,'Cobalt')
    assert.equal(board[metric][0].wins,5)
  }
  const cancel=once(left,'queue:cancelled')
  await pair(left,right,await accepted(a,b,friendId,'online2v2'))
  await once(left,'team:queued')
  left.emit('queue:cancel')
  await cancel
  await api(c,'/unfriend',{friendId:d.user.id})
  const fallback=once(left,'match:start')
  await pair(left,right,await accepted(a,b,friendId,'online2v2'))
  const [fallbackMatch]=await fallback
  assert.notEqual(fallbackMatch.e1Username,fallbackMatch.e2Username)
  assert.ok(!/CPU/.test(fallbackMatch.e1Username+fallbackMatch.e2Username))
  const fallbackEnd=once(left,'match:result')
  left.emit('match:leave')
  await fallbackEnd
  const final=await rank('Quartz')
  assert.equal(final.team.current_streak,0)
  assert.equal(final.team.highest_streak,5)
  assert.equal(final.team.losses,1)
  assert.equal(final.losses,0)
  assert.equal(final.highest_streak,0)
  assert.ok((await awards(a)).includes('online:streak5'))
  const next = await api(a,'/invite',{friendId})
  assert.notEqual(next.inviteId,inviteId)
  await api(b,'/invite/respond',{inviteId:next.inviteId,action:'accept'})
  const waitingAgain = once(left,'private:waiting')
  join(left,next.inviteId)
  await waitingAgain
  const closed = once(left,'match:error')
  await api(a,'/unfriend',{friendId})
  await closed
  assert.equal((await api(b)).friends.length,0)
  assert.equal((await api(a)).acceptedInvites.length,0)
  await api(a,'/invite',{friendId},403)

  const others = await Promise.all(Array.from({length:20},(_,i)=>register('Fighter'+i)))
  const results = await Promise.all(others.map(user=>fetch(base+'/api/friends/request',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+user.token},
    body:JSON.stringify({username:'Quartz'})
  })))
  assert.equal(results.filter(r=>r.ok).length,15)
  assert.equal(results.filter(r=>r.status===409).length,5)
  const {incoming} = await api(a)
  assert.equal(incoming.length,15)
  await api(a,'/request',{username:'Cobalt'},409)
  await api(a,'/respond',{requestId:incoming[0].id,action:'decline'})
  await api(a,'/request',{username:'Cobalt'})
  await api(c,'/request',{username:'Quartz'},409)
  await Promise.all(incoming.slice(1).map(({id})=>api(a,'/respond',{requestId:id,action:'accept'})))
  const reserved = await api(a)
  assert.equal(reserved.friends.length,14)
  assert.equal(reserved.outgoing.length,1)
  await api(c,'/request',{username:'Quartz'},409)
  await api(a,'/request',{username:'Silver'},409)
  await api(a,'/respond',{requestId:reserved.outgoing[0].id,action:'cancel'})
  await api(c,'/request',{username:'Quartz'})
  await api(a,'/respond',{requestId:(await api(a)).incoming[0].id,action:'accept'})
  const full = await api(a)
  assert.equal(full.friends.length,15)
  assert.equal(full.incoming.length,0)
  assert.equal((await Promise.all([...others,c].map(u=>api(u)))).flatMap(r=>r.friends).length,15)
  await api(b,'/request',{username:'Quartz'},409)
  await api(a,'/request',{username:'Cobalt'},409)
  await api(a,'/unfriend',{friendId:full.friends[0].id})
  await api(b,'/request',{username:'Quartz'})
  await api(a,'/respond',{requestId:(await api(a)).incoming[0].id,action:'accept'})
  assert.equal((await api(a)).friends.length,15)
})
