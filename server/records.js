// Only public matchmaking calls this helper. Commit records and awards together.
export function resultStatements(id, won, team=false, eloChange=0) {
  const prefix=team ? 'team_' : ''
  const current=prefix+'current_streak'
  const highest=prefix+'highest_streak'
  const counter=prefix+(won?'wins':'losses')
  const streak=won ? `${highest}=GREATEST(${highest},${current}+1), ${current}=${current}+1` : `${current}=0`
  const updates=[[`UPDATE users SET ${counter}=${counter}+1, ${streak}${eloChange?', elo=GREATEST(0,elo+$2)':''} WHERE id=$1`,
    eloChange?[id,eloChange]:[id]]]
  if (won) {
    const award=(key,minimum)=>updates.push([
      `INSERT INTO achievements (user_id,achievement_key)
       SELECT id,$2 FROM users WHERE id=$1 AND ${current}>=$3
       ON CONFLICT (user_id,achievement_key) DO NOTHING`, [id,key,minimum]])
    award('online:streak5',5)
    if (team) award('online:team-win',1)
  }
  return updates
}
