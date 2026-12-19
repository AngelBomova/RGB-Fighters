import { fixedClock, step } from '../server/combat/match.js'
import { queueInput } from '../server/combat/input.js'
import { readActions } from './bindings.js'

// Animate between authoritative keyframes without advancing combat or rewinding
// the scene when several packets arrive together.
export function fatalPlayback() {
  let packet,received,remaining
  return (state,now)=>{
    if (state.phase!=='fatal') { packet=null; remaining=undefined; return state }
    if (packet!==state) { packet=state; received=now }
    const elapsed=Math.floor((now-received)*60/1000)
    remaining=Math.max(1,Math.min(remaining ?? state.remaining,state.remaining-elapsed))
    return {...state,remaining}
  }
}

// Offline inputs feed the same 60 Hz match as the server. An online browser
// only sends action changes and never advances a second copy of that match.
export function gameDriver(game,match,refs,playSfx) {
  const {pausedRef,keysPressed,p1BindsRef,p2BindsRef,p1ControllerBindsRef,socketRef,trainingRef}=refs
  const pending={p1:[],p2:[]}
  let sent=''
  const capture=()=>{
    const pressed=pausedRef.current?{}:keysPressed.current
    const p1=readActions(pressed,p1BindsRef.current,p1ControllerBindsRef.current)
    if (match) {
      const data=JSON.stringify(p1)
      if (sent!==data) {
        socketRef.current?.emit('input:send',{matchId:match.matchId,inputs:p1})
        sent=data
      }
    } else {
      queueInput(pending.p1,p1)
      queueInput(pending.p2,readActions(pressed,p2BindsRef.current))
    }
  }
  const advance=fixedClock(()=>{
    game.training=trainingRef.current
    step(game,{p1:pending.p1.splice(0),p2:pending.p2.splice(0)})
    game.sounds.splice(0).forEach(playSfx)
  })
  return {capture,advance}
}
