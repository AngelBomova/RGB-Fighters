import DamageBoard from '../DamageBoard'
import {useEffect,useState} from 'react'
import {selectScreenColors} from '../../server/combat/access.js'

const button='rounded-xl px-5 py-3 bg-gray-900 text-white disabled:opacity-40'
const light='rounded-xl px-5 py-3 bg-slate-100 text-slate-800'
const title={duo:'2v2 Tournament',squad:'Private 2v2',friends:'Friends Tournament',public:'Tournament Online'}

function Countdown({expires}){
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),500)
    return ()=>clearInterval(timer)
  },[])
  return <span className="tabular-nums">{Math.max(0,Math.ceil((expires-now)/1000))}s</span>
}

export function GroupInvites({items,onOpen,decline}){
  return items.map(item=><div key={item.id} className="flex gap-1"><button className={light} onClick={()=>onOpen({kind:item.kind,invite:item.id,host:item.host})}>
    {item.host} &middot; {title[item.kind]} {item.kind==='squad' && item.side} &middot; <Countdown expires={item.expires}/>
  </button><button className={light} onClick={()=>decline(item.id)}>Decline</button></div>)
}

export default function Events({setup,state,username,canUse,join,exit,busy,error}){
  const {kind,invite,friends=[],host}=setup
  const choices=selectScreenColors(username).filter(canUse)
  const [color,pick]=useState(choices[0])
  const [ids,select]=useState([])
  const seats=kind==='duo'?['Teammate']:kind==='squad'?['Teammate','Opponent 1','Opponent 2']:Array.from({length:7},(_,i)=>'Friend '+(i+1))
  const inviting=kind!=='public' && !invite
  const rounds=state?.rounds || []
  const capacity={duo:state?.searching?16:2,squad:4,friends:8,public:8}[kind]
  return <section className="w-full max-w-5xl max-h-[88vh] overflow-auto bg-white rounded-3xl p-7 text-gray-900">
    <header className="flex items-center justify-between gap-4 mb-6">
      <h1 className="text-3xl font-light">{title[kind]}</h1>
      <button className={light} onClick={exit}>{busy && !state?.champion && !state?.eliminated?'Leave':'Return Home'}</button>
    </header>
    {error && <p role="alert" className="mb-4 text-red-700">{error}</p>}
    {!state ? <>
      <p className="mb-4 text-slate-600">{host?host+' invited you.':kind==='duo'?'Invite one friend. Eight teams compete in single elimination. AI fills open spots after 60 seconds.':kind==='public'?'Eight players. Single elimination. AI fills open spots after 60 seconds.':kind==='friends'?'Invite seven friends. Everyone must accept within 60 seconds.':'Invite one teammate and two opponents. Everyone chooses their own fighter.'}</p>
      <div className="grid sm:grid-cols-2 gap-4 mb-6">
        <label>Your fighter<select className="mt-1 w-full border rounded-xl p-3 capitalize" value={color} onChange={e=>pick(e.target.value)}>
          {choices.map(c=><option key={c}>{c}</option>)}
        </select></label>
        {inviting && seats.map((name,i)=><label key={name}>{name}
          <select className="mt-1 w-full border rounded-xl p-3" value={ids[i]||''} onChange={e=>{const next=[...ids];next[i]=Number(e.target.value);select(next)}}>
            <option value="">Select friend</option>
            {friends.map(f=><option key={f.id} value={f.id} disabled={ids.includes(f.id) && ids[i]!==f.id}>{f.username}</option>)}
          </select>
        </label>)}
      </div>
      <button className={button} disabled={busy || !color || inviting && ids.filter(Boolean).length!==seats.length}
        onClick={()=>join({kind,invite,color,ids})}>{busy?'Joining...':invite?'Accept invitation':inviting?'Send invitations':'Join queue'}</button>
    </> : !rounds.length ? <>
      <p>{state.searching?'Searching for teams':kind==='duo'?'Waiting for teammate':'Ready'} &middot; {state.players.length} / {capacity} &middot; <Countdown expires={state.expires}/></p>
      <div className="grid sm:grid-cols-2 gap-3 mt-4">{state.players.map((p,i)=><div key={i} className="bg-slate-50 rounded-xl p-4">{p.name} &middot; <span className="capitalize">{p.color}</span></div>)}</div>
    </> : <>
      <p className="text-center text-xl mb-6">{state.champion?'Champion: '+state.champion:state.eliminated?'Eliminated': 'Waiting for the next match'}</p>
      <DamageBoard scores={state.scores}/>
      <div className="grid md:grid-cols-3 gap-6">{['Quarterfinals','Semifinals','Final'].map((name,i)=>
        <div key={name} className="flex flex-col gap-3"><h2 className="font-semibold">{name}</h2>
          {Array.from({length:4>>i},(_,j)=>{
            const pair=rounds[i]?.[j]
            return <div key={j} className="flex flex-1 flex-col justify-center"><div className="rounded-xl border divide-y overflow-hidden">
              {(pair?.names || ['TBD','TBD']).map((n,k)=><div key={k} className={'px-4 py-2 break-words text-sm '+(pair?.winner===n?'bg-green-100 text-green-900 font-semibold':n.split(' + ').includes(username)?'bg-blue-50':'bg-slate-50')}>{n}</div>)}
            </div></div>
          })}
        </div>)}</div>
    </>}
  </section>
}
