import { label } from './bindings.js'
import { newRound, practiceFatal } from '../server/combat/match.js'

const starts = {
  standard: [170,720],
  close: [424,476],
  corner: [824,876],
}

export function positionPractice(game,settings) {
  const [p,q]=game.fighters
  const [player,dummy]=starts[settings.position] || starts.standard
  p.x=settings.reverse ? 900-player : player
  q.x=settings.reverse ? 900-dummy : dummy
  p.facing=settings.reverse ? -1 : 1
  q.facing=-p.facing
}

export function resetPractice(game,settings,drill=false) {
  game.inputLog=[]
  game.resetAt=null
  game.sounds.length=0
  if (drill) return practiceFatal(game)
  newRound(game,true)
  positionPractice(game,settings)
}

export function checkPracticeKO(game,settings) {
  if (!settings.autoReset || game.drill || game.phase!=='fight' ||
      game.fighters.every(p=>p.owner || p.health>0)) {
    game.resetAt=null
    return
  }
  game.resetAt ??= game.tick+90
  if (game.tick>=game.resetAt) resetPractice(game,settings)
}

const arrows={moveLeft:'\u2190',moveRight:'\u2192',jump:'\u2191',duck:'\u2193'}

// Log changes that actually reach the simulation, including short taps between frames.
export function recordInputs(game,changes,binds,device) {
  const log=game.inputLog ??= []
  let previous=game.fighters[0].buffer.held
  for (const keys of changes) {
    if (Object.keys(keys).some(k=>!previous[k])) {
      const text=Object.keys(keys).map(k=>arrows[k] || label(binds[k],device)).join(' + ')
      const gap=log.length ? game.tick-log[0].tick : null
      log.unshift({text,tick:game.tick,gap})
      if (log.length>6) log.pop()
    }
    previous=keys
  }
}

export function drawPractice(ctx,game,settings) {
  const log=settings.history ? game.inputLog : null
  const speed=settings.speed || 1
  if (!settings.history && speed===1 && !game.resetAt) return
  ctx.save()
  const rows=settings.history ? Math.max(1,log?.length || 0) : 0
  ctx.fillStyle='#081327e8'
  ctx.fillRect(650,81,220,25+rows*18)
  ctx.fillStyle='#67e8f9'
  ctx.fillRect(650,81,3,25+rows*18)
  ctx.font='bold 11px Arial'
  ctx.textAlign='left'
  const heading=game.resetAt ? 'RESET IN '+Math.ceil((game.resetAt-game.tick)/60)+'s'
    : settings.history ? 'INPUTS' : 'PRACTICE'
  ctx.fillText(heading+(speed===1?'':'   '+speed*100+'%'),662,98)
  if (settings.history) {
    ctx.textAlign='right'
    ctx.fillStyle='#b6c7df'
    ctx.fillText('GAP',859,98)
    if (!log?.length) {
      ctx.textAlign='left'
      ctx.fillText('Waiting for input',662,115)
    }
    log?.forEach(({text,gap},i)=>{
      ctx.textAlign='left'
      ctx.fillStyle=i===0?'#ffffff':'#b6c7df'
      ctx.font='bold 13px Arial'
      ctx.fillText(text,662,115+i*18,138)
      ctx.textAlign='right'
      ctx.font='12px monospace'
      ctx.fillText(gap===null?'\u2014':gap+'f',859,115+i*18,51)
    })
  }
  ctx.restore()
}
