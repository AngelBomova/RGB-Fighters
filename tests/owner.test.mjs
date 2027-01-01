import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {ownerFixture} from './ownerFixture.mjs'
import {io} from 'socket.io-client'

test('owner credential, audit trail, ban enforcement and session revocation',{timeout:30000},async t=>{
  const ownerPassword=randomUUID()
  const {file,cleanup}=await ownerFixture(ownerPassword)
  const port=43000+Math.floor(Math.random()*5000)
  const base='http://127.0.0.1:'+port
  const child=spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{
    ...process.env,PORT:port,USE_SQLITE:'1',SQLITE_DB_FILE:file,NODE_ENV:'test',JWT_SECRET:randomUUID()
  }})
  const sockets=[]
  t.after(async()=>{
    for(const socket of sockets) socket.disconnect()
    if (child.exitCode===null && !child.signalCode) {
      const closed=once(child,'close')
      child.kill()
      await closed
    }
    await cleanup()
  })
  let log=''
  child.stdout.on('data',chunk=>log+=chunk)
  child.stderr.on('data',chunk=>log+=chunk)
  for(let i=0;i<80 && !log.includes('running on port');i++) await wait(100)
  assert.match(log,/running on port/)
  const call=async(path,token,body,key)=>{
    const headers={'Content-Type':'application/json'}
    if(token) headers.Authorization='Bearer '+token
    if(key) headers['X-Owner-Session']=key
    return fetch(base+'/api/'+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined})
  }
  const password=randomUUID(), panel=randomUUID()
  const register=async username=>(await call('auth/register',null,{username,password})).json()
  assert.equal((await call('auth/register',null,{username:'server owner',password})).status,400)
  for(const username of ['Rainbow','Transparent','Monochrome']){
    assert.equal((await call('auth/register',null,{username,password})).status,400)
    const account=await (await call('auth/login',null,{username,password:ownerPassword})).json()
    assert.equal((await call('owner/status',account.token)).status,200)
    assert.equal((await call('owner/view',account.token)).status,403)
  }
  const {token,user}=await (await call('auth/login',null,{username:'Server Owner',password:ownerPassword})).json()
  const other=await register('Cobalt')
  assert.ok(token && other.token,log)
  assert.equal((await call('owner/status')).status,401)
  assert.equal((await call('owner/status',other.token)).status,403)
  assert.equal((await call('owner/view',token)).status,403)
  assert.equal((await call('owner/unlock',token,{current:'bad',password:panel})).status,403)
  const {key}=await (await call('owner/unlock',token,{current:ownerPassword,password:panel})).json()
  assert.ok(key,log)
  assert.equal((await call('owner/view',other.token,null,key)).status,403)
  const moderate=(action,id=other.user.id)=>call('owner/moderate',token,{id,action,hours:24,reason:'Testing'},key)
  assert.equal((await moderate('Ban',user.id)).status,403)
  const connect=path=>{
    const socket=io(base+path,{auth:{token:other.token},transports:['websocket'],forceNew:true,reconnection:false})
    sockets.push(socket)
    return socket
  }
  const clients=['','/friends'].map(connect)
  await Promise.all(clients.map(socket=>once(socket,'connect')))
  const left=Promise.all(clients.map(socket=>once(socket,'disconnect')))
  assert.equal((await moderate('Ban')).status,200,log)
  await left
  for (const path of ['','/friends']) await once(connect(path),'connect_error')
  const login=()=>call('auth/login',null,{username:'Cobalt',password})
  assert.equal((await login()).status,403)
  assert.equal((await call('auth/me',other.token)).status,401)
  const view=async query=>(await call('owner/view?'+query,token,null,key)).json()
  assert.equal((await view('tab=Players&q=Truth')).rows.length,0)
  const bans=await view('tab=Bans&q=cobal')
  assert.equal(bans.rows[0].reason,'Testing')
  assert.equal(bans.rows[0].banned,true)
  assert.equal((await moderate('Unban')).status,200)
  assert.equal((await call('auth/me',other.token)).status,401)
  const fresh=await (await login()).json()
  assert.equal((await call('auth/me',fresh.token)).status,200)
  assert.equal((await moderate('Kick')).status,200)
  assert.equal((await call('auth/me',fresh.token)).status,401)
  const logs=await view('tab=Logs&q=cobalt')
  for (const event of ['Ban','Unban','Kick','Login','Registration'])
    assert.ok(logs.rows.some(row=>row.event===event),event)
  for (const secret of [panel,password,token,key]) assert.ok(!JSON.stringify(logs).includes(secret))
  await call('owner/lock',token,{},key)
  assert.equal((await call('owner/view',token,null,key)).status,403)
  assert.equal((await call('owner/unlock',token,{password})).status,403)
  assert.equal((await call('owner/unlock',token,{password:panel})).status,200)
})
