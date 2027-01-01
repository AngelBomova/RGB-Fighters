import {useEffect,useState} from 'react'
import {panelUsers} from '../server/combat/access.js'
import {ownerRequest} from './api'

const button='rounded-xl px-4 py-2 text-sm font-medium bg-slate-100 hover:bg-slate-200 disabled:opacity-40'
const primary='rounded-xl px-4 py-2 text-sm font-medium bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-40'
const field='w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white text-slate-900'
const date=ms=>new Date(Number(ms)).toLocaleString()

export default function OwnerPanel({token,onExit,username}) {
  const [setup,setSetup]=useState(null)
  const [session,setSession]=useState(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [tab,setTab]=useState('Logs')
  const [query,setQuery]=useState('')
  const [offset,setOffset]=useState(0)
  const [revision,refresh]=useState(0)
  const [data,setData]=useState(null)
  const [pending,setPending]=useState(null)

  useEffect(()=>{
    let active=true
    ownerRequest(token,null,'status').then(r=>{if(active)setSetup(r.setup)})
      .catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[token])

  function clear() {
    setSession(null)
    setPending(null)
    setData(null)
    setQuery('')
    setOffset(0)
    setError('')
  }

  useEffect(()=>{
    if (!session) return
    const timer=setTimeout(clear,Math.max(0,session.expires-Date.now()))
    return ()=>clearTimeout(timer)
  },[session])

  useEffect(()=>{
    if (!session) return
    let active=true
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({tab,q:query,offset})
      ownerRequest(token,session.key,'view?'+params).then(result=>{
        if (active) { setData(result); setError('') }
      }).catch(e=>{
        if (!active) return
        if ([401,403].includes(e.status)) clear()
        setError(e.message)
      })
    },180)
    return ()=>{active=false;clearTimeout(timer)}
  },[token,session,tab,query,offset,revision])

  function lock(exit) {
    if(session) ownerRequest(token,session.key,'lock',{}).catch(()=>{})
    clear()
    if(exit) onExit()
  }

  async function submit(e) {
    e.preventDefault()
    const form=e.currentTarget
    const fields=Object.fromEntries(new FormData(form))
    if (!session && setup && fields.password!==fields.confirm) return setError('Passwords do not match.')
    setBusy(true)
    setError('')
    try {
      if (!session) {
        const result=await ownerRequest(token,null,'unlock',{current:fields.current,password:fields.password})
        form.reset()
        setSetup(false)
        setSession(result)
      } else {
        await ownerRequest(token,session.key,'moderate',{
          action:pending.action,id:pending.id,reason:fields.reason,hours:Number(fields.hours)
        })
        setPending(null)
        setData(null)
        setOffset(0)
        refresh(n=>n+1)
      }
    } catch(err) {
      if (session && [401,403].includes(err.status)) clear()
      setError(err.message)
    } finally { setBusy(false) }
  }

  return <section className={'w-full bg-white rounded-3xl shadow-xl text-left text-slate-900 p-6 sm:p-8 overflow-auto max-h-[88vh] '+(session?'max-w-5xl':'max-w-md')}>
    <div className="flex items-center justify-between gap-2 mb-5">
      <div><div className="text-xs uppercase tracking-widest text-blue-700">{username}</div>
        <h1 className="text-2xl font-semibold">Owner Panel</h1></div>
      <div className="flex gap-2">
        {session && <button className={button} onClick={()=>lock(false)}>Lock</button>}
        <button className={button} onClick={()=>lock(true)}>Home</button>
      </div>
    </div>
    {error && <p role="alert" className="mb-4 text-red-700 text-sm">{error}</p>}
    {!session && setup!==null && <form onSubmit={submit} className="space-y-4 text-sm">
      <input hidden readOnly autoComplete="username" value={username}/>
      {setup && <label className="block">Account password
        <input className={field} type="password" required name="current" autoComplete="current-password"/></label>}
      <label className="block">{setup?'Create a separate panel password (12+ characters)':'Panel password'}
        <input className={field} required type="password" name="password" minLength={12} autoComplete={setup?'new-password':'current-password'}/></label>
      {setup && <label className="block">Confirm panel password
        <input className={field} required type="password" name="confirm" autoComplete="new-password"/></label>}
      <button disabled={busy} className={primary}>{setup?'Set password and unlock':'Unlock panel'}</button>
    </form>}
    {session && <>
      {data && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        {Object.entries(data.stats).map(([name,value])=><div key={name} className="rounded-xl bg-slate-50 p-3">
          <div className="text-xs text-slate-500 capitalize">{name}</div><div className="text-2xl font-medium">{value}</div>
        </div>)}
      </div>}
      {pending ? <form onSubmit={submit} className="space-y-4 text-sm max-w-md">
        <h2 className="font-semibold text-xl">{pending.action} {pending.username}?</h2>
        {pending.action==='Ban' && <label className="block">Duration<select name="hours" className={field}>
          {[[1,'1 hour'],[24,'1 day'],[168,'7 days'],[720,'30 days'],[-1,'Permanent']].map(([n,label])=>
            <option key={n} value={n}>{label}</option>)}</select></label>}
        {pending.action!=='Unban' && <p>This signs the player out. Leaving an active match can count as a forfeit.</p>}
        <label className="block">Reason for the log<textarea className={field} name="reason" required maxLength={180}/></label>
        <div className="flex gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setPending(null)}>Cancel</button>
          <button className="rounded-xl bg-red-600 px-4 py-2 text-white" disabled={busy}>Confirm {pending.action}</button></div>
      </form> : <>
        <div className="flex gap-2 flex-wrap items-center mb-4">
          {['Logs','Players','Bans'].map(t=><button key={t} className={t===tab?primary:button} onClick={()=>{
            if(tab!==t){setTab(t);setQuery('');setOffset(0);setData(null)}
          }}>{t}</button>)}
          <div className="flex-1 min-w-40"><input type="search" aria-label="Search" className={field}
            placeholder={tab==='Logs'?'Search players, events or reasons':'Search usernames'}
            value={query} onChange={e=>{setQuery(e.target.value);setOffset(0)}}/></div>
          <button className={button} onClick={()=>refresh(n=>n+1)}>Refresh</button>
        </div>
        <div className="divide-y divide-slate-100 max-h-[44vh] overflow-auto text-sm">
          {data?.rows.map(row=>tab==='Logs'?
            <div key={row.id} className="py-3 grid sm:grid-cols-[11rem_9rem_1fr] gap-2 items-start">
              <time className="text-slate-500 text-xs">{date(row.time_ms)}</time>
              <strong>{row.event}</strong><div className="break-words">{row.username}
                <div className="text-slate-500">{row.detail}</div></div>
            </div>:
            <div key={row.id} className="py-3 flex justify-between gap-3 items-center flex-wrap">
              <div><strong>{row.username}</strong>{row.online && <span className="text-green-700 ml-2">Online</span>}
                <div className="text-xs text-slate-500">1v1 {row.wins}W {row.losses}L / 2v2 {row.team_wins}W {row.team_losses}L</div>
                {row.banned && <div className="text-red-700 break-all">{Number(row.banned_until)===-1?'Permanent':'Until '+date(row.banned_until)} &middot; {row.reason}</div>}
              </div>
              {!panelUsers.includes(row.username) && <div className="flex gap-2">
                {(row.banned?['Unban']:['Kick','Ban']).map(action=><button className={button} key={action}
                  onClick={()=>setPending({...row,action})}>{action}</button>)}
              </div>}
            </div>)}
          {data?.rows.length===0 && <p className="py-6 text-slate-500">No results</p>}
        </div>
        <footer className="flex justify-between items-center mt-4 text-sm">
          <button className={button} disabled={!offset} onClick={()=>setOffset(offset-25)}>Previous</button>
          Page {1+offset/25}
          <button className={button} disabled={!data?.more} onClick={()=>setOffset(offset+25)}>Next</button>
        </footer>
      </>}
    </>}
  </section>
}
