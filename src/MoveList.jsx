import { useEffect, useRef, useState } from 'react'
import { books, stageFinishers } from '../server/combat/moves.js'
import { commandText, label } from './bindings.js'

const tabs=['Normals','Strings','Special Moves','Finishing Moves']
const signed=n=>n>0?'+'+n:n

function findMixup(strings) {
  const opener=route=>route.command.split(' ').slice(0,-1).join(' ')
  for (const high of strings) {
    if (high.hits.at(-1).type!=='Overhead') continue
    const low=strings.find(route=>route.hits.at(-1).type==='Low' && opener(route)===opener(high))
    if (low) return [high,low]
  }
  return []
}

function advantage(m,block) {
  if (m.type==='Self' || m.type==='Counter' || (block && m.type==='Unblockable')) return '—'
  if (!block && m.knockdown) return signed(m.hit)+' KD'
  if (!block && m.launch) return signed(m.hit)+' Air'
  if (!block && m.freeze) return signed(m.hit)+' Freeze'
  return signed(block?m.block:m.hit)
}

export default function MoveList({stage='default',players,device,bindings,pins,setPins,training,onTrain,selectedSlot,onSelect}) {
  const index=Math.max(0,players.findIndex(f=>f.id===selectedSlot))
  const [tab,setTab]=useState(0)
  const panel=useRef(null)
  const p=players[index] || players[0]
  const count=pins.filter(pin=>pin.slot===p.id).length
  const book=books[p.color]
  const binds=bindings[index]
  const commands=cmd=>commandText(cmd,binds,index===1?'keyboard':device)
  const rows=[[...Object.values(book.normals),book.grab],book.strings,book.specials,book.finishers][tab]

  const [overhead,low]=tab===1 ? findMixup(book.strings) : []

  useEffect(()=>{
    let frame,prev={},next=0
    function navigate(key) {
      if (key==='ArrowLeft' || key==='ArrowRight') {
        setTab(t=>(t+(key==='ArrowRight'?1:3))%4)
        panel.current.scrollTop=0
      } else if (key==='ArrowUp' || key==='ArrowDown' || key==='Pin') {
        const buttons=[...panel.current.querySelectorAll('button')]
        const i=buttons.indexOf(document.activeElement)
        if (key==='Pin') buttons[Math.max(0,i)]?.click()
        else buttons[Math.max(0,Math.min(buttons.length-1,i+(key==='ArrowUp'?-1:1)))]?.focus()
      }
      else if (key==='PageDown' || key==='PageUp') onSelect(players[(index+1)%players.length].id)
      else return false
      return true
    }
    const keyDown=e=>{
      if (e.target.tagName!=='SELECT' && navigate(e.key)) e.preventDefault()
    }
    const poll=now=>{
      const pad=Array.from(navigator.getGamepads?.() || []).find(Boolean)
      if (pad) {
        const held=i=>pad.buttons[i]?.pressed
        const state={ArrowLeft:held(14)||pad.axes[0]<-.5,ArrowRight:held(15)||pad.axes[0]>.5,
          ArrowUp:held(12)||pad.axes[1]<-.5,ArrowDown:held(13)||pad.axes[1]>.5,PageDown:held(5),Pin:held(0)}
        for (const k of Object.keys(state)) if (state[k] && (!prev[k] || (k!=='Pin' && now>next))) {
          navigate(k)
          next=now+(prev[k]?120:330)
        }
        prev=state
      }
      frame=requestAnimationFrame(poll)
    }
    frame=requestAnimationFrame(poll)
    window.addEventListener('keydown',keyDown)
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('keydown',keyDown)}
  },[players,index,onSelect])

  function pinButton(item) {
    const id=[p.id,p.color,item.command].join('/')+(p.color==='ultimate'?'/'+item.name:'')
    const pinned=pins.some(pin=>pin.id===id)
    const toggle=()=>setPins(current=>current.some(pin=>pin.id===id)
      ? current.filter(pin=>pin.id!==id)
      : current.filter(pin=>pin.slot===p.id).length>=5?current:[...current,{id,slot:p.id,team:p.team,color:p.color,name:item.name,command:item.command}])
    return <button aria-pressed={pinned} aria-disabled={!pinned && count>=5} onClick={toggle}
      className={'rounded px-2 py-1 font-semibold '+(pinned?'bg-blue-700 text-white':count>=5?'text-gray-400':'bg-blue-100 text-blue-900')}>
      {pinned?'Unpin':'Pin to screen'}
    </button>
  }

  return <section className="mt-5 text-gray-900">
    <div className="flex flex-wrap items-center gap-2 mb-3">
      {players.map((f,i)=><button key={f.id} aria-pressed={i===index} onClick={()=>onSelect(f.id)} className={'capitalize px-3 py-1 rounded-lg font-semibold '+(i===index?'bg-blue-100':'bg-gray-100')}>{players.length>1 && f.id.toUpperCase()+' '}{(f.originalColor || f.color)==='ultimate'?'The Ultimate RGB Fighter':f.originalColor || f.color}</button>)}
      <span className="text-xs">{count}/5 pinned {device!=='keyboard' && (device==='ps'?' (Cross to toggle)':' (A to toggle)')}</span>
      <span className="ml-auto text-xs">Combo Breaker <kbd className="bg-blue-100 rounded px-2 py-1">{label(binds.breaker,device)}</kbd></span>
    </div>
    <div className="flex gap-1 flex-wrap mb-2">
      {tabs.map((t,i)=><button key={t} onClick={()=>{setTab(i);panel.current.scrollTop=0}} className={'px-3 py-2 rounded-lg text-sm '+(tab===i?'bg-slate-900 text-white':'bg-gray-100')}>{t}</button>)}
    </div>
    {tab===0 && <p className="text-xs mb-2">Forward throw catches standing block, crouch block and grounded stun. Duck without blocking to evade it.</p>}
    {low && <p className="text-sm mb-2 text-blue-900">
      <b>{overhead.hits.at(-1).startup===low.hits.at(-1).startup?'50/50':'Mix-up'}</b> &middot; {commands(overhead.command)} overhead &middot; {commands(low.command)} low
    </p>}
    <div className="overflow-auto rounded-xl border" style={{maxHeight:training ? 'clamp(125px, calc(90vh - 400px), 39vh)' : '39vh'}} ref={panel}>
      {tab===3 && <div className="p-6 bg-slate-950 text-white">
        <p className="text-xs font-bold tracking-widest text-red-400">FATAL ERROR I</p>
        <h3 className="text-2xl font-bold my-2">{rows[0].name}</h3>
        <p>During Checkmate, stand next to the dizzy opponent and hold Block
          <kbd className="mx-2 px-2 py-1 rounded bg-white text-slate-900">{label(binds.block,device)}</kbd>
          for {rows[0].hold/60} seconds.</p>
        <p className="text-xs font-bold tracking-widest mt-6 text-red-400">FATAL ERROR II {p.secondFatal?'':'/ LOCKED'}</p>
        <h3 className="text-2xl font-bold my-2">{rows[1].name}</h3>
        {!p.secondFatal && <p className="text-amber-300">Win the Hard ladder with {p.color} while signed in to unlock.</p>}
        <p>During Checkmate, stand close and hold Duck + Block
          <kbd className="mx-2 px-2 py-1 rounded bg-white text-slate-900">{label(binds.duck,device)} + {label(binds.block,device)}</kbd>
          for {rows[1].hold/60} seconds.</p>
        <h3 className="text-2xl font-bold mt-6 mb-2 text-sky-300">Second Chance</h3>
        <p>During Checkmate, tap Duck <kbd>{label(binds.duck,device)}</kbd> five times in two seconds.
          Each opposing fighter returns with 1 HP and at least 10 seconds on the clock. Once per player per match.</p>
        <p className="text-xs font-bold tracking-widest mt-6 text-amber-300">STAGE FINISHER</p>
        <h3 className="text-2xl font-bold my-2">{stageFinishers[stage]}</h3>
        <p>Grant Mercy (Second Chance), then knock out the revived team. At the next Checkmate,
          the player who gave Mercy must tap Duck five more times in two seconds without blocking.
          Works at any distance.</p>
        {training && <p className="mt-3 text-sm">Close this list and select Fatal Error Practice to rehearse.</p>}
      </div>}
      {tab!==3 && <table className="w-full text-xs text-left whitespace-nowrap tabular-nums">
        <thead className="sticky top-0 bg-slate-100"><tr>{['Pin','Move','Command','Damage','Type','Startup','Active','Recovery','Hit','Block'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>
          {tab===0 && <tr>
            <td className="p-1">{pinButton({name:'Combo Breaker',command:'breaker'})}</td>
            <td className="p-2 font-medium">Combo Breaker</td>
            <td className="px-2 text-blue-800">{commands('breaker')}</td>
            <td colSpan={7}>Escape a juggle or a combo of two or more hits</td>
          </tr>}
          {rows.flatMap((item,i)=>(item.hits || [item]).map((m,j)=>
          <tr key={i+'-'+j} className={(i%2?'bg-slate-50 ':'')+(j?'':'border-t')}>
            <td className="p-1">{!j && pinButton(item)}</td>
            <td className="py-2 px-2 font-medium" title={m.technique && m.cancel ? 'Special cancel on contact through frame '+m.total : undefined}>
              {!j && item.role && <div className="text-xs text-blue-800">{item.name}{item.hits.at(-1).launch?' (Starter)':item.role==='extend'?' (Extender)':''}</div>}
              {item.hits?(j+1)+'. ':''}{m.name}{m.cancel?' *':''}</td>
            <td className="px-2 text-blue-800 font-medium">{j?'':commands(item.command)}</td>
            <td className="px-2">{item.hits?item.damage[j]:m.pellets?m.pellets+' x '+m.damage:m.chargeStep?m.damage+'+':m.ticks?m.ticks+' x '+m.drain:m.damage}</td>
            <td className="px-2">{m.id==='throw'?'High / Unblockable':m.id==='pinkplus'?'Mixed':m.type}</td>
            <td className="px-2">{m.startup}{m.hold?'+':''}{m.gap?' (+'+m.gap+')':''}</td>
            <td className="px-2">{m.channel?'Hold':m.travel?'Up to '+m.active:m.active}</td><td className="px-2">{m.recovery}</td>
            <td className="px-2">{advantage(m,false)}</td><td className="px-2">{advantage(m,true)}</td>
          </tr>))}</tbody>
      </table>}
    </div>
    {tab!==3 && <p className="text-xs mt-2 text-slate-500">{tab===2?'Per hit · Active includes cast only for projectiles · Travel adds advantage · + Hold':tab===1?'Scaled damage per hit on level ground. * Special cancel · (+) Extra gap before hit · KD Knockdown':'* Special cancel · KD Knockdown · First contact on level ground'}</p>}
    {tab===2 && <p className="text-xs mt-2 text-gray-700">{{
      black:'Hold the last button to charge. Release to fire the damage shown above your fighter.',
      yellow:'Hold the last button to delay Lightning tether or maintain Reflect. Release to end the hold.',
      orange:'Repeat the harpoon command while tethered to pull and stun for 2 seconds, even during cooldown.',
      green:'Hold Low Punch to regain 1 HP after 1 second, then 1 HP every half second. Release to stop.',
    }[p.color]}</p>}
    {training && <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
      <h3 className="mb-2 font-semibold">Practice settings</h3>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <label>Dummy <select className="p-1 border rounded" value={training.guard} onChange={e=>onTrain({guard:e.target.value})}>
        {Object.entries({off:'Idle',duck:'Crouch',stand:'Stand block',low:'Low block',auto:'Auto block'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>
      {['boxes','frames'].map(k=><label key={k}><input type="checkbox" checked={training[k]} onChange={e=>onTrain({[k]:e.target.checked})}/> {k==='boxes'?'Hitboxes':'Frame data'}</label>)}
      <label><input type="checkbox" checked={training.history} onChange={e=>onTrain({history:e.target.checked})}/> Input history</label>
      <label>Speed <select className="p-1 border rounded" value={training.speed} onChange={e=>onTrain({speed:Number(e.target.value)})}>
        <option value="1">100%</option><option value="0.75">75%</option><option value="0.5">50%</option>
      </select></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200 pt-3">
        <label>Reset position <select className="p-1 border rounded" value={training.position} onChange={e=>onTrain({position:e.target.value})}>
          <option value="standard">Standard</option><option value="close">Close range</option><option value="corner">Corner</option>
        </select></label>
        <label><input type="checkbox" checked={training.reverse} onChange={e=>onTrain({reverse:e.target.checked})}/> Start on right</label>
        <label><input type="checkbox" checked={training.autoReset} onChange={e=>onTrain({autoReset:e.target.checked})}/> Auto-reset after KO</label>
      </div>
      <p className="mt-2 text-xs text-slate-600">Use Refresh to apply the starting position.{training.history && ' Newest input appears first. Gap shows frames since the previous press.'}</p>
    </div>}
  </section>
}
