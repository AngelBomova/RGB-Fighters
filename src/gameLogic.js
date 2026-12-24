import { checkPracticeKO, positionPractice, recordInputs, resetPractice } from './practice.js'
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
  const practice=!match && game.config.practiceDummy
  if (practice) positionPractice(game,trainingRef.current)
  const pending={p1:[],p2:[]}
  let sent=''
  const capture=()=>{
    const pressed=pausedRef.current?{}:keysPressed.current
    const p1=readActions(pressed,p1BindsRef.current,p1ControllerBindsRef.current)
    if (match) {
      const guest=match.guestSlot ? readActions(pressed,p2BindsRef.current) : undefined
      const data=JSON.stringify([p1,guest])
      if (sent!==data) {
        socketRef.current?.emit('input:send',{matchId:match.matchId,inputs:p1,guest})
        sent=data
      }
    } else {
      queueInput(pending.p1,p1)
      queueInput(pending.p2,readActions(pressed,p2BindsRef.current))
    }
  }
  const run=fixedClock(()=>{
    game.training=trainingRef.current
    if (practice && !game.drill && game.phase==='fight' && game.training.history) {
      const device=refs.deviceRef.current
      const binds=device==='keyboard' ? p1BindsRef.current : p1ControllerBindsRef.current
      recordInputs(game,pending.p1,binds,device)
    }
    step(game,{p1:pending.p1.splice(0),p2:pending.p2.splice(0)})
    game.sounds.splice(0).forEach(playSfx)
    if (practice) checkPracticeKO(game,game.training)
  })
  const advance=ms=>{
    const slow=practice && !game.drill && game.phase==='fight'
    run(ms*(slow ? trainingRef.current.speed || 1 : 1))
  }
  const refresh=(drill=false)=>{
    if (!practice) return
    pending.p1.length=pending.p2.length=0
    resetPractice(game,trainingRef.current,drill)
  }
  return {capture,advance,refresh}
}
