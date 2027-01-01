import { invitations, inviteType } from './teamModes'
import { useState } from 'react'
import { selectScreenColors } from '../../server/combat/access.js'

const formats={single:'Single Player',offline:'Offline',ladder:'Ladder',online:'Online',versus:'Private'}
const colors={red:'#dc2626',blue:'#2563eb',green:'#16a34a',black:'#111827',white:'#fff',purple:'#9333ea',
  yellow:'#eab308',orange:'#ea580c',gray:'#64748b',brown:'#92400e',pink:'#ec4899',rainbow:'#06b6d4',monochrome:'#334155',transparent:'#cbd5e1'}

function Pick({title,value,onChange,options}) {
  return <label className="block min-w-0 text-sm font-semibold text-slate-600">{title}
    <div className="mt-2 flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3 py-2">
      {colors[value] && <span className="w-4 h-4 rounded-full border border-slate-300 shrink-0" style={{backgroundColor:colors[value]}}/>}
      <select value={value} onChange={e=>{if(Object.hasOwn(options,e.target.value)) onChange(e.target.value)}} className="w-full bg-transparent capitalize text-base text-slate-900 py-1">
        {Object.entries(options).map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select>
    </div>
  </label>
}
const list=names=>Object.fromEntries(names.map(c=>[c,c[0].toUpperCase()+c.slice(1)]))
export default function Teams({initial,invite,onGroup,username,teamRecord,canUse,stages,onInvite,onPlay,onExit,onLogin}) {
  const [format,setFormat]=useState(initial)
  const [kind,setKind]=useState(initial==='single'?'cpu':initial==='offline'?'rival':'local')
  const ownChoices=selectScreenColors(username).filter(canUse)
  const choices=selectScreenColors(username,false).filter(canUse)
  const [picks,setSetup]=useState({color:ownChoices[0],partner:'blue',
    first:'green',second:'yellow',difficulty:'medium',stage:'default'})
  // Keep the submitted colors in sync with the selectors if access changes.
  const setup={...picks}
  if (!ownChoices.includes(setup.color)) setup.color=ownChoices[0]
  for (const key of ['partner','first','second']) {
    if (!choices.includes(setup[key])) setup[key]=choices[0]
  }
  const privateRival=format==='versus'
  const shared=invite && !privateRival
  const ladder=format==='ladder'
  const remote=!!invite || format==='online' || privateRival
  const host=!invite || invite.host
  const needInvite=!invite && (format==='online' || kind==='friend' || privateRival)
  const field=(name,title,options=list(choices))=><Pick title={title} options={options} value={setup[name]}
    onChange={value=>setSetup({...setup,[name]:value})}/>
  const rivals=format==='offline' && kind==='rival'
  const needsLogin=!username && (remote || needInvite)
  return <section className="bg-white rounded-3xl shadow-xl text-slate-900 p-7 w-full max-w-3xl">
    <header className="flex items-center justify-between mb-5 gap-4">
      <h1 className="text-4xl font-light">2v2 {invite ? invitations[invite.invite_type] : 'Team Battle'}</h1>
      <button className="bg-gray-100 rounded-xl px-4 py-2" onClick={onExit}>{invite?'Friends List':'Return Home'}</button>
    </header>
    {!invite && <div className="flex flex-wrap gap-2 mb-5">{Object.entries(formats).map(([key,name])=>
      <button key={key} aria-pressed={format===key} className={'rounded-xl px-4 py-2 text-sm '+(format===key?'bg-gray-900 text-white':'bg-gray-100')}
        onClick={()=>{setFormat(key);setKind(key==='single'?'cpu':key==='offline'?'rival':'local')}}>{name}</button>)}<button className="rounded-xl px-4 py-2 text-sm bg-gray-100" onClick={()=>onGroup('duo')}>2v2 Tournament</button>
      <button className="rounded-xl px-4 py-2 text-sm bg-gray-100" onClick={()=>onGroup('squad')}>Invite 3 friends</button></div>}
    {invite && <p className="mb-4 text-blue-800">{privateRival?'Against':'Teaming up with'} <strong>{invite.username}</strong>. Both players must ready up before the invitation expires.</p>}
    {format==='online' && username && <p className="mb-4 text-slate-700">
      Your 2v2 record <strong>{teamRecord?.wins || 0}W - {teamRecord?.losses || 0}L</strong>
    </p>}
    {!shared && format!=='online' && <Pick title={rivals?'Play style':'Player 2'} value={kind} onChange={setKind} options={{
      ...(format==='offline'?{rival:'Local rivals with AI partners'}:{}),
      local:'Local teammate on P2 keyboard',cpu:remote?'Pick a teammate':'Pick an AI teammate',...(!privateRival?{friend:'Invite a friend'}:{})
    }}/>}
    {needInvite ? <p className="my-5 text-gray-600">{privateRival?'Challenge a friend. Each of you brings a teammate.':'Invite one friend to join your team. Each player picks their own fighter after acceptance.'}</p> :
    <div className="grid grid-cols-2 gap-4 my-5 rounded-2xl bg-slate-50 p-5">
      {field('color','Your fighter',list(ownChoices))}
      {!shared && field('partner',kind==='local'?'Player 2 fighter':remote?'Your teammate':'Your AI teammate')}
      {!ladder && !remote && <>{field('first',rivals?'Player 2 fighter':'Opponent 1')}{field('second',rivals?'P2 AI teammate':'Opponent 2')}</>}
      {format==='single' && invite && host && <>{field('first','Opponent 1')}{field('second','Opponent 2')}</>}
      {host && !privateRival && format!=='online' && field('difficulty','Difficulty',list(['easy','medium','hard']))}
      {!ladder && (host || format==='online' || privateRival) && field('stage',remote?'Stage vote':'Stage',Object.fromEntries(stages.map(s=>[s.key,s.name])))}
    </div>}
    <div className="mt-5 flex flex-wrap items-center gap-4 justify-between">
      <p className="text-sm text-slate-600 max-w-sm">{ladder?'Complete all 10 battles together to earn the Team Ladder achievement.':format==='online'?'Public matches count toward your 2v2 record.':privateRival || shared?'Private matches leave your online record unchanged.':rivals?'P1 and P2 lead opposing teams.':'Fight together against two CPU opponents.'}</p>
      <button className="rounded-xl bg-blue-700 text-white font-semibold px-6 py-3" onClick={()=>{
        if(needsLogin) return onLogin()
        if(needInvite) return onInvite(inviteType[format])
        onPlay({...setup,format,cpu:kind==='cpu',rivals,remote})
      }}>{needsLogin?'Sign in':needInvite?'Choose friend':invite?'Ready up':'Start 2v2'}</button>
    </div>
  </section>
}
