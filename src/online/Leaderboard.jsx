import React, { useEffect, useState } from 'react';
import api from '../api';

const boards=[
  ['wins','Top by Wins','Wins',user=>user.wins],
  ['wlr','Top by WLR','WLR',user=>Number(user.wlr).toFixed(2)],
  ['current','Current Winstreak','Streak',user=>user.current_streak],
  ['highest','Highest Winstreak','Best',user=>user.highest_streak],
]

export default function Leaderboard({initial='1v1'}) {
  const [mode,setMode]=useState(initial)
  const [result,setResult]=useState(null)
  useEffect(()=>{
    let mounted=true
    api.getLeaderboard(mode).then(data=>{
      if(mounted) setResult({mode,data})
    }).catch(()=>{if(mounted) setResult({mode,error:true})})
    return ()=>{mounted=false}
  },[mode])
  return (
    <div className="p-6 bg-white text-gray-900 rounded-2xl border max-w-5xl mx-auto">
      <h3 className="text-2xl mb-4 text-center">Leaderboards</h3>
      <div className="flex justify-center gap-2 mb-5">
        {['1v1','2v2'].map(key=><button key={key} aria-pressed={mode===key} onClick={()=>setMode(key)}
          className={'rounded-xl px-5 py-2 '+(mode===key?'bg-gray-900 text-white':'bg-gray-100')}>{key} Online</button>)}
      </div>
      {result?.mode!==mode ? <p role="status">Loading standings...</p> :
        result.error ? <p role="alert">Could not load standings.</p> :
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {boards.map(([key,title,valueHeader,valueFor])=><LeaderboardTable key={key}
            title={title} rows={result.data[key]} valueHeader={valueHeader} valueFor={valueFor}/>)}
        </div>}
    </div>
  )
}

function LeaderboardTable({ title, rows, valueHeader, valueFor }) {
  return (
    <div>
      <h4 className="font-medium mb-2 text-center">{title}</h4>
      <div className="overflow-hidden rounded-xl border border-gray-200">
      <table className="w-full table-fixed text-sm border-collapse">
        <colgroup>
          <col className="w-10" />
          <col />
          <col className="w-16" />
          <col className="w-24" />
        </colgroup>
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50 text-gray-500">
            <th className="py-2 px-2 text-left border-r border-gray-200">#</th>
            <th className="py-2 px-2 text-left border-r border-gray-200">Name</th>
            <th className="py-2 px-2 text-right border-r border-gray-200">{valueHeader}</th>
            <th className="py-2 px-2 text-right">Record</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200">
          {!rows.length && <tr><td colSpan={4} className="p-4 text-gray-500">No matches yet</td></tr>}
          {rows.map((user, index) => (
            <tr key={user.id || user.username}>
              <td className="py-2 px-2 border-r border-gray-100 text-gray-600">{index + 1}</td>
              <td className="py-2 px-2 border-r border-gray-100 truncate" title={user.username}>{user.username}</td>
              <td className="py-2 px-2 border-r border-gray-100 text-right whitespace-nowrap">{valueFor(user)}</td>
              <td className="py-2 px-2 text-right whitespace-nowrap">{Number(user.wins) || 0}W - {Number(user.losses) || 0}L</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
