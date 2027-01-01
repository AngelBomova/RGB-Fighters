export function ladderOutcome(index,team,state,finishedTransparent) {
  if (index===10 && !team) return state.winner===1?'ultimate':'complete'
  if (state.winner!==1) return 'retry'
  const fatal=!team && state.fatal?.actor==='p1' && state.fatal.target==='ai1' && !state.fatal.stage
  if (index===8 && fatal) return 'transparent'
  if (index===9) return fatal && finishedTransparent?'bonus':'complete'
  return 'next'
}

export function ladderTime(ms) {
  const seconds=Math.floor(ms/1000)
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
    .map(v=>String(v).padStart(2,'0')).join(':')
}
