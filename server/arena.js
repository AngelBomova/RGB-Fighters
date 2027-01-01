import { createMatch, fixedClock, snapshot, step } from './combat/match.js'
import { queueInput, createBuffer } from './combat/input.js'

// The inviter is always p1, regardless of who readied up first.
export function nextLadderLevel(match,socketId) {
  if (match?.format!=='ladder2v2' || match.p1.socketId!==socketId ||
      match.resultRecorded || match.arena?.game.phase!=='over') return null
  if (match.arena.game.winner===2) return match.level
  return match.arena.game.winner===1 && match.level<9 ? match.level+1 : null
}

export function onlineConfig(match) {
  const team=match.mode==='2v2'
  const humans=[], ai=[]
  const players=team ? match.players : [match.p1,match.p2]
  for (const [index,player] of players.entries()) {
    const slot=player.slot || ['p1','p2','e1','e2'][index]
    const entry={slot,...match[slot+'Loadout'],username:player.username,color:match[slot+'Char'],
      team:team?player.team:slot==='p1'?1:2,aiDifficulty:match.botDifficulty || 'medium'}
    ;(player.bot?ai:humans).push(entry)
  }
  return {humans,ai,stage:match.stage,ladder:match.format==='ladder2v2'}
}

// No client clock, hit report, snapshot, score or slot is trusted.
export function startArena(match,broadcast,complete) {
  const g=createMatch(onlineConfig(match))
  if (match.p2.truth || match.p2.adaptive) g.scouting = {prior:match.p2.habits, observed:match.p2.observed}
  const queues={p1:[],p2:[],e1:[],e2:[]}
  let last=performance.now()
  let lastFatalTick=-1
  let sentPhase=''
  const advance=fixedClock(()=>{
    if (g.phase==='over') return
    step(g,{p1:queues.p1.shift(),p2:queues.p2.shift(),e1:queues.e1.shift(),e2:queues.e2.shift()})
  })
  const timer=setInterval(()=>{
    const now=performance.now()
    advance(now-last)
    last=now
    if (g.tick===match.lastTick) return
    match.lastTick=g.tick
    // Both screens use the same reliable timeline, including the opening pose.
    if (g.phase==='fatal') {
      if (sentPhase==='fatal' && g.tick-lastFatalTick<6) return
      lastFatalTick=g.tick
    }
    const state=snapshot(g)
    broadcast(state,state.phase==='fatal' || state.phase!==sentPhase || state.sounds.length>0 || g.tick%30===0)
    sentPhase=state.phase
    if (g.phase==='over') {
      clearInterval(timer)
      complete(g)
    }
  },1000/60)
  return {
    game:g,
    stop:()=>clearInterval(timer),
    takeover(slot,username) {
      const index=g.config.humans.findIndex(entry=>entry.slot===slot)
      if(index<0) return
      const [entry]=g.config.humans.splice(index,1)
      entry.username=username
      g.config.ai.push(entry)
      const fighter=g.fighters.find(f=>f.id===slot)
      queues[slot].length=0
      Object.assign(fighter,{human:false,username,buffer:createBuffer(),ai:null})
    },
    input(socketId,raw,guest=false) {
      if (match.mode==='2v2') {
        const player=match.players.find(p=>p.socketId===socketId && !!p.guest===guest && !p.bot)
        if (player) queueInput(queues[player.slot],raw)
        return
      }
      const slot=match.p1.socketId===socketId?'p1':match.p2.socketId===socketId?'p2':null
      if (slot) queueInput(queues[slot],raw)
    },
  }
}
