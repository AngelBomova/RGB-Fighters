import { useEffect } from 'react'
import { createMatch } from '../server/combat/match.js'
import { hasSecondFatal } from '../server/combat/access.js'
import { gameDriver, fatalPlayback } from './gameLogic.js'
import { render } from './render.js'
import classic from './assets/Background1.png'
import recursion from './assets/Background2.png'
import sky from './assets/Background3.png'
import hourglass from './assets/Background4.png'
import bottom from './assets/Background5.png'

import glitch from './assets/Glitch.png'
import lair from './assets/Lair.png'

export const backgrounds={default:classic,recursion,sky,hourglass,bottom,glitch,lair}

export function useArena(enabled,config,restart,refs,events) {
  useEffect(()=>{
    if (!enabled) return
    const {canvasRef,keysPressed,pausedRef,deviceRef,trainingRef,onlineMatchRef,remoteRef,
      p1BindsRef,p2BindsRef,practiceRefreshRef,fightersRef,
      inputRef,listeningForRef}=refs
    const {playSfx,openSettings,display}=events
    const canvas=canvasRef.current
    const game=createMatch({...config,humans:config.humans.map(entry=>({
      ...entry,outfit:events.outfits[entry.color],
      secondFatal:hasSecondFatal(events.username,events.achievements,entry.color),
    }))})
    const match=onlineMatchRef.current
    const image=new Image()
    image.src=backgrounds[config.stage]
    let previous='',request,last
    const {capture,advance,refresh}=gameDriver(game,match,refs,playSfx)
    inputRef.current=capture
    function keyboard(e) {
      if (listeningForRef.current || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName) || e.target?.isContentEditable) return
      const down=e.type==='keydown'
      if (e.key==='Escape' && down && !e.repeat) { openSettings(); return }
      if (pausedRef.current || e.repeat) return
      const k=e.key.toLowerCase()
      if (!Object.values(p1BindsRef.current).includes(k) && !Object.values(p2BindsRef.current).includes(k)) return
      e.preventDefault()
      if (down && deviceRef.current!=='keyboard') { deviceRef.current='keyboard'; events.setPinDevice('keyboard') }
      keysPressed.current[k]=down
      capture()
    }
    practiceRefreshRef.current=refresh
    const playback=fatalPlayback()
    const loop=now=>{
      const dt=last===undefined?0:now-last
      last=now
      capture()
      if (!match && !pausedRef.current) advance(dt)
      const state=match?remoteRef.current:game
      if (state) {
        fightersRef.current=state.fighters
        if (state.phase!==previous) {
          previous=state.phase
          display(state)
        }
        render(canvas,match?playback(state,now):state,game.platforms,image,config.practiceDummy?trainingRef.current:null)
      }
      request=requestAnimationFrame(loop)
    }
    // A keyup outside the tab would otherwise leave movement or block held.
    const release=()=>{keysPressed.current={};capture()}
    window.addEventListener('blur',release)
    window.addEventListener('keydown',keyboard)
    window.addEventListener('keyup',keyboard)
    request=requestAnimationFrame(loop)
    return ()=>{
      cancelAnimationFrame(request)
      window.removeEventListener('blur',release)
      window.removeEventListener('keydown',keyboard)
      window.removeEventListener('keyup',keyboard)
      practiceRefreshRef.current=inputRef.current=null
    }
    // The match owns its clock. Settings and current bindings are read via refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[enabled,config,restart])
}
