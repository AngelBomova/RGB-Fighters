import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { io } from 'socket.io-client'
import { setTimeout as delay } from 'node:timers/promises'

test('friends, private matchmaking and simultaneous accepts', {timeout:45000}, async t => {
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
  const register = username => api(null,'auth/register',{username,password:randomUUID()})
  const [a,b,c] = await Promise.all(['Quartz','Cobalt','Silver'].map(register))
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
