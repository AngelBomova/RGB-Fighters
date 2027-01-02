// Optional local UI smoke test for the production bundle, using Edge or Chromium.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

const root=mkdtempSync(join(tmpdir(),'rgb-ui-'))
const server=createServer((req,res)=>{
  const path=req.url==='/'?'/index.html':req.url
  if (/^\/(server\/combat\/[a-z]+|src\/(render|projectiles|fatal|practice|bindings))\.js$/.test(path)) {
    res.setHeader('Content-Type','text/javascript')
    res.end(readFileSync('.'+path))
    return
  }
  if (!/^\/(assets\/[\w.-]+|index.html)$/.test(path)) { res.writeHead(404).end();return }
  try {
    const type={js:'text/javascript',css:'text/css',html:'text/html',png:'image/png',wav:'audio/wav'}
    res.setHeader('Content-Type',type[path.split('.').pop()])
    if (path==='/index.html') {
      // Keep fixture profiles local even if the built API uses another origin.
      const profile=`<script>
        // Ignore physical pads until the controller test installs its own.
        Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]})
        const original=window.fetch
        window.fetch=(url,options)=>new URL(url,location.href).pathname==='/api/leaderboard'
          ?Promise.resolve(Response.json({wins:[],wlr:[],current:[],highest:[]})):original(url,options)
        if (localStorage.getItem('rgb_token')?.startsWith('fixture-')) {
          const originalFetch=window.fetch
          let teamInvite
          window.fetch=(url,options)=>{
            const path=new URL(url,location.href).pathname
            if (!path.startsWith('/api/')) return originalFetch(url,options)
            if (path==='/api/friends/invite') {
              teamInvite={id:42,from_user_id:1,to_user_id:2,username:'Quartz',seconds_left:60,invite_type:JSON.parse(options.body).inviteType}
              return Promise.resolve(Response.json({inviteId:42}))
            }
            if (path==='/api/friends') return Promise.resolve(Response.json({
              friends:[{id:2,username:'Quartz',wins:0,losses:0}],limit:15,incoming:[],outgoing:[],
              private1v1Requests:[],teamRequests:[],sentInvites:[],acceptedInvites:teamInvite?[teamInvite]:[]
            }))
            const username=localStorage.getItem('rgb_token').slice(8)
            return Promise.resolve(Response.json(path==='/api/auth/me'?{id:1,username,wins:0,losses:0}:{}))
          }
        }
      </script>`
      res.end(readFileSync('dist'+path,'utf8').replace('<head>','<head>'+profile))
    } else res.end(readFileSync('dist'+path))
  } catch { res.writeHead(404).end() }
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const browser=spawn(process.env.BROWSER_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',[
  '--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',
  '--user-data-dir='+root,'--window-size=1280,800','about:blank'],{windowsHide:true})
let log='',ws
browser.stderr.on('data',d=>log+=d)
try {
  for(let i=0;i<80 && !log.includes('DevTools listening') && browser.exitCode===null;i++) await wait(100)
  const host=log.match(/ws:\/\/([^/]+)/)?.[1]
  assert.ok(host,log)
  const page=(await (await fetch('http://'+host+'/json/list')).json()).find(t=>t.type==='page')
  ws=new WebSocket(page.webSocketDebuggerUrl)
  await once(ws,'open')
  const callbacks=new Map(),errors=[]
  let id=0
  ws.onmessage=({data})=>{
    const m=JSON.parse(data)
    if (m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description)
    if (m.id) callbacks.get(m.id)(m.result)
  }
  const call=(method,params={})=>new Promise(r=>{callbacks.set(++id,r);ws.send(JSON.stringify({id,method,params}))})
  const run=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value
  const click=async label=>{
    const match=JSON.stringify(label.toLowerCase())
    for(let i=0;i<35;i++) {
      const ok=await run("(()=>{const b=[...document.querySelectorAll('button')].find(el=>el.textContent.toLowerCase().includes("+match+"));if(!b)return false;b.click();return true})()")
      if (ok) { await wait(140);return }
      await wait(100)
    }
    throw Error(label+' missing '+await run('document.body.innerText.slice(0,500)')+errors)
  }
  const capture=async name=>writeFileSync(join(root,name+'.png'),Buffer.from((await call('Page.captureScreenshot')).data,'base64'))
  const press=(key,down)=>run('window.dispatchEvent(new KeyboardEvent("'+(down?'keydown':'keyup')+'",{key:'+JSON.stringify(key)+'}))')
  await call('Runtime.enable')
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port})
  await wait(1800)
  if (await run('!document.querySelector("button")')) {
    console.log('Simulating Tailwind load event for offline smoke test')
    await run('document.getElementById("tailwind-script")?.onload?.()')
  }
  await click('Leaderboard')
  await click('2v2 Online')
  assert.ok(await run("document.body.innerText.includes('Highest Winstreak') && document.body.innerText.includes('Current Winstreak')"))
  assert.ok(await run("document.body.innerText.includes('Top by Wins') && document.body.innerText.includes('Top by WLR')"))
  await click('Return Home')
  await click('Customize')
  assert.equal(await run('document.querySelectorAll("section canvas").length'),11)
  await click('Red')
  await click('Santa Hat')
  await click('Shirts')
  await click('Hoodie')
  await click('Pants')
  await click('Shorts')
  await click('Shoes')
  await click('Sneakers')
  assert.ok(await run("document.body.innerText.includes('Checkout coming soon')"))
  await capture('outfit')
  for(const [name,hat,shirt,pants,shoes] of [
    ['samurai','Samurai Helmet','Reactor Armor','Neon Joggers','Winged Shoes'],
    ['varsity','Top Hat','Varsity Jacket','Cargo Pants','Combat Boots']
  ]){
    for(const label of ['Hats',hat,'Shirts',shirt,'Pants',pants,'Shoes',shoes]) await click(label)
    await capture(name)
  }
  await click('Hats')
  await click('Rainbow Crown')
  await capture('crown')
  await click('Default skin')
  await click('All fighters')
  await click('Return Home')
  assert.ok(!await run("document.body.innerText.includes('Multi Player')"))
  for(const [mode,style] of [['Single Player','cpu'],['Offline','rival'],['Ladder','local']]) {
    await click('2v2')
    await click(mode)
    assert.equal(await run("document.querySelector('section select').value"),style)
    assert.deepEqual(await run("Array.from(document.querySelectorAll('section select option')).map(o=>o.value).filter(c=>['pink','brown','rainbow','transparent','monochrome'].includes(c))"),[])
    await capture('team-'+style)
    await click('Start 2v2')
    await wait(450)
    assert.ok(await run('document.querySelector("canvas")?.width>500'))
    await click('Move List')
    assert.ok(!await run("document.body.innerText.includes('Practice settings')"))
    await click('Close')
    await click('Exit')
    if(mode==='Ladder') await click('Return Home')
  }
  await click('Practice')
  assert.ok(!await run("document.body.innerText.includes('Switch to 2v2')"))
  await click('Red')
  await click('Blue')
  await click('Default Stage')
  await wait(4500)
  await press('d',true)
  await wait(1550)
  await press('d',false)
  await capture('arena')
  await click('Move List')
  await capture('practice-normals')
  assert.equal(await run('document.querySelectorAll("tbody tr").length'),22)
  await click('Strings')
  assert.ok(await run('document.body.innerText.includes("Cartwheel")'))
  assert.ok(await run("document.body.innerText.includes('50/50')"))
  await capture('moves')
  await click('Special Moves')
  assert.equal(await run('document.querySelectorAll("tbody tr").length'),3)
  await click('Pin to screen')
  assert.ok(await run("document.querySelector('aside').innerText.endsWith('Back \u203a Forward \u203a Low Punch')"))
  await click('Strings')
  for(let i=0;i<5;i++) await click('Pin to screen')
  assert.equal(await run("document.querySelector('aside').children.length"),5)
  await click('Unpin')
  assert.equal(await run("document.querySelector('aside').children.length"),4)
  await click('Finishing Moves')
  assert.ok(await run('document.body.innerText.includes("Split Second")'))
  assert.equal(await run('document.querySelectorAll("tbody tr").length'),0)
  await click('Close')
  await capture('pins')
  assert.ok(await run("parseFloat(getComputedStyle(document.querySelector('aside')).fontSize)>12"))
  await click('Fatal Error Practice')
  await run("window.checkLabels=[];const hud=document.querySelector('canvas').getContext('2d');const drawLabel=hud.fillText.bind(hud);hud.fillText=(...a)=>{checkLabels.push(a[0]);drawLabel(...a)}")
  await wait(200)
  await capture('checkmate')
  assert.ok(await run("checkLabels.includes('CHECKMATE') && checkLabels.includes('0 HP') && !checkLabels.some(s=>/FATAL ERROR|HOLD BLOCK|MOVE CLOSER/.test(s))"))
  await press('o',true)
  await press('o',false)
  await wait(450)
  assert.ok(await run("!checkLabels.slice(-4).includes('CHECKMATE')"))
  await wait(1450)
  assert.ok(await run("checkLabels.slice(-6).includes('CHECKMATE')"),'Drill did not reset after a regular hit')
  await press('p',true)
  await wait(3250)
  await press('p',false)
  assert.ok(await run("!document.body.innerText.includes('Move List')"),'Fatal Error did not begin')
  await wait(1900)
  await capture('fatal')
  await wait(3530)
  await capture('victory')
  await wait(2100)
  assert.ok(await run("document.body.innerText.includes('Move List')"),'Drill did not reset')
  await click('End Fatal Error Practice')
  assert.ok(await run("document.querySelector('aside').children.length===4"))
  await click('Refresh')
  await wait(100)
  await click('Move List')
  const choose=async (name,value)=>run(`(()=>{
    const el=[...document.querySelectorAll('label')].find(l=>l.textContent.includes('${name}'))
    const select=el.querySelector('select')
    if(!select) return el.querySelector('input').click()
    select.value='${value}'
    select.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await choose('Input history')
  await choose('Speed','0.5')
  await choose('Reset position','corner')
  await choose('Start on right')
  await choose('Auto-reset')
  await capture('practice-settings')
  await click('Close')
  await click('Refresh')
  await run('checkLabels.length=0')
  await press('s',true)
  await press('o',true)
  await wait(180)
  await press('o',false)
  await press('s',false)
  assert.ok(await run("checkLabels.includes('INPUTS   50%') && checkLabels.some(s=>String(s).endsWith('+ O'))"))
  await capture('practice-inputs')
  await click('Move List')
  await choose('Input history')
  await choose('Speed','1')
  await choose('Reset position','standard')
  await choose('Start on right')
  await choose('Auto-reset')
  await click('Close')
  await click('Refresh')
  // Simulate the browser's standard Gamepad API, including Menu and D-pad edges.
  await run("window.pad={id:'DualSense',buttons:[],axes:[0,0,0,0]};Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]})")
  const tap=async index=>{
    await run('pad.buttons['+index+']={pressed:true}')
    await wait(130)
    await run('pad.buttons['+index+']={pressed:false}')
    await wait(130)
  }
  await tap(9)
  assert.ok(await run("document.body.innerText.includes('L2')"))
  await tap(15)
  assert.ok(await run("document.body.innerText.includes('Cartwheel')"))
  await run("pad.id='Xbox'")
  await tap(1)
  assert.ok(await run("!document.querySelector('[role=dialog]')"))
  await click('Settings')
  await tap(1)
  assert.ok(await run("!document.body.innerText.includes('Keyboard + Audio')"))
  await click('Exit')

  for (const name of ['Practice','Black','Yellow','Recursion']) await click(name)
  await click('Refresh')
  assert.ok(await run("!document.querySelector('aside')"))
  await run("window.labels=[];const ctx=document.querySelector('canvas').getContext('2d');const paint=ctx.fillText.bind(ctx);ctx.fillText=(...a)=>{labels.push(String(a[0]));paint(...a)}")
  for (const k of ['s','a']) {
    await press(k,true)
    await wait(45)
    await press(k,false)
  }
  await press('o',true)
  await wait(2900)
  assert.ok(await run("labels.some(s=>Number(s)>18)"),'Live charge count should pass the old cap')
  await capture('charge')
  await press('o',false)
  await wait(1200)
  assert.ok(await run("labels.some(s=>s.endsWith(' HP') && parseInt(s)<82)"),'Release should damage the dummy')
  await capture('damage')
  await click('Exit')
  for (const route of [
    ['Single Player','Red','Green','Easy','Recursion'],
    ['1v1 Offline','White','Yellow','Fly High City'],
    ['2v2','Offline','Start 2v2'],
    ['Ladder','Yellow','Hard'],
  ]) {
    if(route[0]!=='2v2') await click('1v1')
    for (const name of route) await click(name)
    await wait(400)
    assert.ok(await run('document.querySelector("canvas")?.width>500'),route.join('/'))
    await click('Move List')
    assert.equal(await run('document.querySelectorAll("tbody tr").length'),22)
    if (route[0]==='1v1 Offline') {
      await click('Pin to screen')
      await click('Yellow')
      await click('Special Moves')
      for(let i=0;i<3;i++) await click('Pin to screen')
      await click('Close')
      await click('Move List')
      assert.ok(await run("document.querySelector('section button[aria-pressed=true]').textContent.includes('yellow')"))
      await capture('two-player-pins')
      const pins=await run("Array.from(document.querySelectorAll('aside'),el=>[el.innerText.toLowerCase(),el.style.left,el.style.right])")
      assert.equal(pins.length,2)
      assert.ok(pins[0][0].includes('white') && pins[0][1] && !pins[0][2])
      assert.ok(pins[1][0].split('yellow').length===4 && !pins[1][0].includes('white') && pins[1][2] && !pins[1][1])
    }
    await click('Close')
    await click('Settings')
    assert.equal(await run('document.querySelectorAll("tbody tr").length'),0)
    assert.ok(await run('document.body.innerText.includes("Keyboard + Audio")'))
    await click('Return to Home')
  }
  for (const username of ['Monochrome','Rainbow','Angel']) {
    await run("localStorage.setItem('rgb_token','fixture-"+username+"')")
    await call('Page.reload')
    await wait(1400)
    assert.equal(await run("localStorage.getItem('rgb_token')"),'fixture-'+username)
    if (await run('!document.querySelector("button")')) await run('document.getElementById("tailwind-script")?.onload?.()')
    assert.equal(await run("document.body.innerText.includes('Owner Panel')"),username!=='Angel')
    if (username==='Monochrome') {
      await click('Customize')
      for(let i=0;i<3;i++) {
        await click('Monochrome')
        await click('Santa Hat')
        await click('All fighters')
        assert.equal(await run('document.querySelectorAll("section canvas").length'),12)
      }
      await click('Return Home')
      await click('Practice')
      await click('Monochrome')
      assert.equal(await run('document.querySelectorAll("button h2").length'),11)
      continue
    }
    if (username==='Angel') {
      await click('1v1')
      await click('Tournament Online')
      assert.equal(await run("document.querySelectorAll('section select').length"),1)
      await capture('public-tournament')
      await click('Return Home')
      await click('2v2')
      await click('2v2 Tournament')
      assert.equal(await run("document.querySelectorAll('section select').length"),2)
      await capture('team-tournament')
      await click('Return Home')
      await click('2v2')
      await click('Invite 3 friends')
      assert.equal(await run("document.querySelectorAll('section select').length"),4)
      await capture('private-squad')
      await click('Return Home')
      await click('Friends')
      await wait(1100)
      await click('Friends Tournament')
      assert.equal(await run("document.querySelectorAll('section select').length"),8)
      await capture('friends-tournament')
      await click('Return Home')
      await click('Achievements')
      assert.ok(await run("document.body.innerText.includes('Total tournament wins 0')"))
      assert.ok(await run("['Total 2v2 tournament wins 0','Five in a Row','Team Victory','2v2 Online','Highest Winstreak'].every(s=>document.body.innerText.includes(s))"))
      assert.ok(await run("document.body.innerText.includes('Team Ladder')"))
      await click('Return Home')
      await click('2v2')
      await click('Online')
      assert.ok(await run("document.body.innerText.includes('Choose friend') && !document.querySelector('section select')"))
      await click('Ladder')
      assert.equal(await run("document.querySelectorAll('section option[value=pink]').length"),2)
      assert.equal(await run("document.querySelectorAll('section option[value=brown]').length"),2)
      await run("(()=>{const s=document.querySelector('section select');s.value='friend';s.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await click('Choose friend')
      await click('Invite to 2v2')
      for(let i=0;i<30 && !await run("document.body.innerText.includes('Ready up')");i++) await wait(100)
      assert.equal(await run("document.querySelector('h1').textContent"),'2v2 Team Ladder')
      assert.ok(await run("document.body.innerText.includes('Teaming up with Quartz')"))
      await click('Friends List')
      await click('Return Home')
      await click('Customize')
      await click('Pink')
      await click('Rainbow Crown')
      await click('Pants')
      await click('Champion Boxing Shorts')
      await capture('champion-shorts')
      for(const [slot,names] of Object.entries({
        Pants:['Cuffed Jeans','Track Pants','Samurai Greaves','Flame Shorts'],
        Shoes:['Pool Slides','Roller Skates','Jet Boots','Spiked Cleats'],
        Shirts:['Sailor Tee','Lightning Jersey','Training Tank','Royal Mail','2v2 Heart Shirt'],
        Hats:['Pom Beanie','Outlaw Hat','Solar Halo','Dragon Horns','1v1 Champion Hat']
      })){
        await click(slot)
        for(const name of names) await click(name)
      }
      await capture('tournament-outfit')
      assert.ok(await run("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Confirm outfit') && !b.disabled)"))
      await click('All fighters')
      await click('Return Home')
    }
    await click('Practice')
    const cards=await run("[...document.querySelectorAll('button:not(:disabled) h2')].map(el=>el.textContent)")
    if (username==='Rainbow') assert.deepEqual(cards,['rainbow'])
    else {
      assert.equal(cards.length,11)
      assert.ok(!cards.some(c=>['rainbow','monochrome','transparent'].includes(c)))
    }
    const pick=username==='Rainbow'?'Rainbow':'Pink'
    await click(pick)
    await click('Blue')
    await click('Default Stage')
    await click('Move List')
    assert.ok(await run("document.querySelector('[role=dialog]').textContent.toLowerCase().includes('"+pick.toLowerCase()+"')"))
    await click('Close')
    await click('Exit')
  }
  // Render from shared match snapshots at several beats for every color.
  const gallery=await call('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{
    const {createMatch,practiceFatal,step,snapshot}=await import('/server/combat/match.js')
    const {roster,books}=await import('/server/combat/moves.js')
    const {render,drawChampion}=await import('/src/render.js')
    const champion=document.createElement('canvas')
    champion.width=512
    champion.height=480
    const canvas=document.createElement('canvas')
    const sheet=document.createElement('canvas')
    sheet.width=1200; sheet.height=28*135
    const ctx=sheet.getContext('2d')
    for(const duck of [false,true]) for(const [row,color] of roster.entries()){
      const game=createMatch({practiceDummy:true,humans:[{slot:'p1',team:1,color,secondFatal:true}],ai:[{slot:'dummy',team:2,color:color==='blue'?'red':color==='brown'?'brown':'blue',dummy:true}]})
      if(!duck) {
        const state=snapshot(game), actor=state.fighters[0], book=books[color]
        state.phase='fight'
        for(const move of [...Object.values(book.normals),...book.strings.flatMap(r=>r.hits.slice(1))]){
          actor.grounded=!move.command.startsWith('J')
          for(const frame of [Math.ceil(move.startup/2),move.startup,move.total-3]){
            actor.action={move,frame,path:[move.command],victims:[],hold:0}
            render(canvas,state,game.platforms,{},null)
          }
        }
      }
      drawChampion(champion,game.fighters[0],0)
      const start=champion.toDataURL()
      drawChampion(champion,game.fighters[0],15)
      if(start===champion.toDataURL()) throw Error('Static champion '+color)
      practiceFatal(game)
      for(let i=0;i<180;i++)step(game,{p1:{block:true,duck}})
      if(!game.fatal || (game.fatal.variant===2)!==duck) throw Error('Missing finisher '+color)
      let col=0
      for(let i=0;i<352;i++) {
        if(i%12===0 || [88,128,180,218,346].includes(i)) render(canvas,snapshot(game),game.platforms,{},null)
        if([88,128,180,218,346].includes(i))ctx.drawImage(canvas,240*col++,135*(row+(duck?14:0)),240,135)
        step(game)
      }
    }
    const rosterSheet=sheet.toDataURL()
    sheet.height=7*135
    for(const [row,stage] of ['default','recursion','sky','hourglass','bottom','glitch','lair'].entries()) {
      const game=createMatch({stage,practiceDummy:true,humans:[{slot:'p1',team:1,color:'rainbow'}],
        ai:[{slot:'p2',team:2,color:'red',dummy:true}]})
      practiceFatal(game)
      const taps=()=>{for(let i=0;i<5;i++) step(game,{p1:[{duck:true},{}]})}
      taps()
      step(game,{p1:{attack1:true}})
      for(let i=0;i<15;i++) step(game)
      taps()
      if(game.fatal?.stage!==stage) throw Error('Missing stage finish '+stage)
      let col=0
      for(let i=0;i<350;i++) {
        if([60,128,160,188,231].includes(i)) {
          render(canvas,JSON.parse(JSON.stringify(snapshot(game))),game.platforms,{},null)
          ctx.drawImage(canvas,240*col++,135*row,240,135)
        }
        step(game)
      }
      render(canvas,snapshot(game),game.platforms,{},null)
    }
    window.testSheets=[rosterSheet,sheet.toDataURL()].map(url=>url.split(',')[1])
    return window.testSheets.map(data=>data.length)
  })()`})
  assert.ok(gallery.result.value,gallery.exceptionDetails?.exception?.description)
  // Keep each DevTools reply small even on high-DPI screens.
  for(const [index,name] of ['gallery.png','stages.png'].entries()) {
    let data=''
    for(let i=0;i<gallery.result.value[index];i+=256000)
      data+=await run('window.testSheets['+index+'].slice('+i+','+(i+256000)+')')
    writeFileSync(join(root,name),Buffer.from(data,'base64'))
  }
  assert.deepEqual(errors,[])
  console.log('Passed. Screenshots in',root)
  await call('Browser.close')
} finally {
  ws?.close()
  browser.kill()
  server.close()
}
