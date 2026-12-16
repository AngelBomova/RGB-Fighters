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
  if (!/^\/(assets\/[\w.-]+|index.html)$/.test(path)) { res.writeHead(404).end();return }
  try {
    const type={js:'text/javascript',css:'text/css',html:'text/html',png:'image/png',wav:'audio/wav'}
    res.setHeader('Content-Type',type[path.split('.').pop()])
    if (path==='/index.html') {
      // Keep fixture profiles local even if the built API uses another origin.
      const profile=`<script>
        if (localStorage.getItem('rgb_token')?.startsWith('fixture-')) {
          const originalFetch=window.fetch
          window.fetch=(url,options)=>{
            const path=new URL(url,location.href).pathname
            if (!path.startsWith('/api/')) return originalFetch(url,options)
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
  await click('Practice')
  await click('Red')
  await click('Blue')
  await click('Default Stage')
  await wait(4500)
  await press('d',true)
  await wait(1550)
  await press('d',false)
  await capture('arena')
  await click('Move List')
  assert.equal(await run('document.querySelectorAll("tbody tr").length'),20)
  await click('Strings')
  assert.ok(await run('document.body.innerText.includes("Cartwheel")'))
  await capture('moves')
  await click('Special Moves')
  assert.equal(await run('document.querySelectorAll("tbody tr").length'),3)
  await click('Finishing Moves')
  assert.equal(await run('document.querySelectorAll("tbody tr").length'),0)
  await click('Close')
  await click('Refresh')
  await wait(100)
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
  await tap(9)
  await click('Exit')

  for (const name of ['Practice','Black','Yellow','Recursion']) await click(name)
  await click('Refresh')
  await run("window.labels=[];const ctx=document.querySelector('canvas').getContext('2d');const paint=ctx.fillText.bind(ctx);ctx.fillText=(...a)=>{labels.push(String(a[0]));paint(...a)}")
  for (const k of ['s','a']) {
    await press(k,true)
    await wait(45)
    await press(k,false)
  }
  await press('i',true)
  await wait(2900)
  assert.ok(await run("labels.some(s=>Number(s)>18)"),'Live charge count should pass the old cap')
  await capture('charge')
  await press('i',false)
  await wait(1200)
  assert.ok(await run("labels.some(s=>s.endsWith(' HP') && parseInt(s)<82)"),'Release should damage the dummy')
  await capture('damage')
  await click('Exit')
  for (const route of [
    ['Single Player','Red','Green','Easy','Recursion'],
    ['1v1 Offline','White','Gray','Fly High City'],
    ['Multi Player','Orange','Black','Blue','Red','Medium','Hourglass'],
    ['Ladder','Yellow','Hard'],
  ]) {
    for (const name of route) await click(name)
    await wait(400)
    assert.ok(await run('document.querySelector("canvas")?.width>500'),route.join('/'))
    await click('Move List')
    assert.equal(await run('document.querySelectorAll("tbody tr").length'),20)
    await click('Close')
    await click('Settings')
    assert.equal(await run('document.querySelectorAll("tbody tr").length'),0)
    assert.ok(await run('document.body.innerText.includes("Keyboard + Audio")'))
    await click('Return to Home')
  }
  for (const username of ['Rainbow','Angel']) {
    await run("localStorage.setItem('rgb_token','fixture-"+username+"')")
    await call('Page.reload')
    await wait(1400)
    assert.equal(await run("localStorage.getItem('rgb_token')"),'fixture-'+username)
    if (await run('!document.querySelector("button")')) await run('document.getElementById("tailwind-script")?.onload?.()')
    await click('Practice')
    const cards=await run("[...document.querySelectorAll('button:not(:disabled) h2')].map(el=>el.textContent)")
    if (username==='Rainbow') assert.deepEqual(cards,['rainbow'])
    else assert.equal(cards.length,14)
    await click('Rainbow')
    await click('Blue')
    await click('Default Stage')
    await click('Move List')
    assert.ok(await run("document.querySelector('[role=dialog]').textContent.toLowerCase().includes('rainbow')"))
    await click('Close')
    await click('Exit')
  }
  assert.deepEqual(errors,[])
  console.log('Passed. Screenshots in',root)
  await call('Browser.close')
} finally {
  ws?.close()
  browser.kill()
  server.close()
}
