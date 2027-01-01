const fighterName=color=>color==='ultimate'?'The Ultimate RGB Fighter':color[0].toUpperCase()+color.slice(1)

function Name({row}) {
  const name=row.username || ({p1:'P1',p2:'P2',ai1:'CPU 1',ai2:'CPU 2',ally:'CPU'})[row.slot]
  return <span className="break-words">{name && <b>{name} &middot; </b>}{fighterName(row.color)}</span>
}

export default function DamageBoard({scores,totals}) {
  if(!scores) return null
  return <section aria-label="Damage dealt" className="text-sm text-slate-900 text-left my-4 min-w-0">
    <h3 className="font-semibold mb-2 text-center">Damage dealt</h3>
    <div className="grid sm:grid-cols-2 gap-2">
      {[1,2].map(team=><div key={team} className="rounded-xl bg-slate-50 p-3 border border-slate-200 min-w-0">
        <div className="flex gap-3 text-xs text-slate-600 mb-1">
          <strong className="flex-1">Team {team}</strong>Match
          {totals && team===1 && <span>Ladder</span>}
        </div>
        {scores.filter(p=>p.team===team).map(row=>
          <div key={row.slot} className="flex items-center gap-2 tabular-nums py-1">
            <div className="flex-1 min-w-0"><Name row={row}/></div>
            <strong className="w-9 text-right">{row.damage}</strong>
            {totals && team===1 && <strong className="w-11 text-right text-blue-700">{totals.find(p=>p.slot===row.slot)?.damage}</strong>}
          </div>)}
      </div>)}
    </div>
    {totals && <details className="mt-2">
      <summary className="cursor-pointer text-center text-slate-700">Opponent ladder totals</summary>
      <div className="grid grid-cols-2 gap-x-5 mt-2">
        {totals.filter(p=>p.team===2).map(row=><div key={row.color} className="flex justify-between gap-2 tabular-nums">
          {fighterName(row.color)} <strong>{row.damage}</strong>
        </div>)}
      </div>
    </details>}
  </section>
}
