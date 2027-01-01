import { useEffect, useRef, useState } from 'react'
import { createMatch } from '../server/combat/match.js'
import { selectionColors, forcedColor } from '../server/combat/access.js'
import { items, owns } from '../server/combat/cosmetics.js'
import { drawPreview } from './render'
import { saveOutfit, shopRequest } from './api'

function Preview({color,outfit,large}) {
  const ref=useRef(null)
  useEffect(()=>{
    const [p]=createMatch({humans:[{slot:'p1',team:1,color,outfit}],ai:[]}).fighters
    let frame
    function draw(now) {
      drawPreview(ref.current,p,now*.06)
      if (large || outfit?.Hats==='crown' || outfit?.Pants==='champion') frame=requestAnimationFrame(draw)
    }
    draw(0)
    return ()=>cancelAnimationFrame(frame)
  },[color,outfit,large])
  return <canvas ref={ref} width="512" height="560" className="mx-auto max-w-full" style={{width:large?290:112}}/>
}

export default function Customize({username,token,shopEnabled,achievements,outfits,onSave,onExit}) {
  const [color,choose]=useState(null)
  const [slot,change]=useState('Hats')
  const [draft,update]=useState({})
  const [message,report]=useState('')
  const [busy,saving]=useState(false)
  const special=forcedColor(username)
  const colors=selectionColors(null).concat(special || [])
  const unlocked=id=>owns(username,achievements,id)
  const locked=Object.values(draft).filter(id=>!unlocked(id))
  function tryOn(id) {
    const next={...draft}
    if (id) next[slot]=id
    else delete next[slot]
    update(next)
    report('')
  }
  async function buy(id) {
    saving(true)
    try {
      const {url}=await shopRequest(token,'checkout',{id})
      window.location.assign(url)
    } catch (e) {
      report(e.error || 'Checkout unavailable.')
      saving(false)
    }
  }
  async function confirm() {
    saving(true)
    try {
      const result=await saveOutfit(token,color,draft)
      onSave(color,result.outfit)
      report('Outfit saved.')
    } catch (e) { report(e.error || 'Unable to save. Please try again.') }
    finally { saving(false) }
  }
  const button='rounded-xl px-4 py-3 text-sm font-semibold transition '
  const choice=selected=>button+(selected?'bg-slate-900 text-white':'bg-slate-100 hover:bg-slate-200')
  return <section className="w-full max-w-4xl bg-white rounded-3xl p-6 sm:p-9 text-slate-900 shadow-xl overflow-auto" style={{maxHeight:'90vh'}}>
    <div className="flex justify-between items-center gap-4 mb-5">
      <h1 className="text-3xl font-light capitalize">{color || 'Customize'}</h1>
      <button className={choice(false)} onClick={color?()=>choose(null):onExit}>{color?'All fighters':'Return Home'}</button>
    </div>
    {!color ? <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {colors.map(c=><button key={c} className="capitalize border rounded-2xl pb-4 shadow-sm hover:border-blue-400 hover:bg-blue-50" onClick={()=>{
        choose(c);change('Hats');update(outfits[c] || {});report('')
      }}><Preview color={c} outfit={outfits[c]}/>{c}</button>)}
    </div> : <div className="grid md:grid-cols-2 gap-6">
      <div className="rounded-2xl bg-gradient-to-b from-slate-50 to-slate-200 flex flex-col justify-center items-center p-5">
        <Preview color={color} outfit={draft} large/>
        <button disabled={busy} className={button+'bg-white shadow-sm mt-4'} onClick={()=>{update({});report('')}}>Default skin</button>
      </div>
      <fieldset disabled={busy} className="min-w-0">
        <div className="flex flex-wrap gap-1 mb-4">{Object.keys(items).map(s=>
          <button key={s} className={choice(slot===s)} onClick={()=>change(s)}>{s}</button>)}</div>
        {[['',['Nothing']],...Object.entries(items[slot])].map(([id,[name,price]])=>{
          const active=(draft[slot] || '')===id
          return <button key={id} aria-pressed={active} className={button+'flex justify-between w-full mb-2 border '+(active?'border-blue-500 bg-blue-50 text-blue-900':'hover:bg-slate-50')}
            onClick={()=>tryOn(id)}>{name}<span>{unlocked(id)?active?'Selected':id?'Owned':'':price?'$'+price+' / Try on':'Challenge'}</span></button>
        })}
        <p className="text-sm text-slate-600 mt-5">Each purchase unlocks all fighter colors. Try on any style for free.</p>
        {locked.includes('first') && <p className="text-sm mt-3">Win a 1v1 tournament to unlock the 1v1 Champion Hat.</p>}
        {locked.includes('heart') && <p className="text-sm mt-3">Win a 2v2 tournament to unlock the 2v2 Heart Shirt.</p>}
        {locked.includes('champion') && <p className="text-sm mt-3">Beat The Ultimate RGB Fighter in the 1v1 Ladder to unlock Champion Boxing Shorts.</p>}
        {locked.includes('crown') && <p className="text-sm mt-3">Beat Rainbow online to unlock the Rainbow Crown.</p>}
        {shopEnabled && Object.entries(draft).map(([category,id])=>{
          const [name,price]=items[category][id]
          return price && !unlocked(id) ? <button key={id} className={button+'mt-2 w-full bg-slate-900 text-white'}
            onClick={()=>buy(id)}>Buy {name} &middot; ${price}</button> : null
        })}
        {!shopEnabled && Object.entries(draft).some(([category,id])=>locked.includes(id) && items[category][id][1]) && <p className="text-sm mt-3">Checkout coming soon. Remove unowned items to save.</p>}
        {!username && <p className="text-sm mt-3">Sign in to save outfits.</p>}
        <button disabled={!username || !!locked.length || busy} className={button+'mt-5 w-full bg-blue-600 text-white disabled:opacity-40'} onClick={confirm}>
          {busy?'Saving...':'Confirm outfit'}</button>
        <p role="status" className="mt-2 text-sm">{message}</p>
      </fieldset>
    </div>}
  </section>
}
