// One scoreboard per match. Use the original seats even after a morph or AI takeover.
export function teamScores(config) {
  const players=[...config.humans,...config.ai]
  if(players.length!==4) return
  return players.sort((a,b)=>a.team-b.team).map(({slot,team,color,username})=>({
    slot,team,color,username,damage:0
  }))
}

export function credit(g,source,amount) {
  if(!g.scores || !(amount>0)) return
  // A summon can disappear before its poison or throw lands.
  const slot=source?.replace(/^ally-/,'')
  const row=g.scores.find(p=>p.slot===slot)
  if(row) row.damage+=amount
}

export function ladderScores(previous=[],match) {
  const totals=previous.map(row=>({...row}))
  for(const row of match){
    // Players keep their seats. Opposing fighters rotate between battles.
    const existing=totals.find(p=>p.team===row.team &&
      (row.team===1?p.slot===row.slot:p.color===row.color))
    if(existing) existing.damage+=row.damage
    else totals.push({...row})
  }
  return totals
}
