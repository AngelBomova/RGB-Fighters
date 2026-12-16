import { actions } from '../server/combat/input.js'

export const DEFAULT_P1={moveLeft:'a',moveRight:'d',jump:'w',duck:'s',block:'p',
  attack1:'i',attack2:'o',attack3:'k',attack4:'l',breaker:'enter'}
export const DEFAULT_P2={moveLeft:'arrowleft',moveRight:'arrowright',jump:'arrowup',duck:'arrowdown',block:'0',
  attack1:'1',attack2:'2',attack3:'3',attack4:'4',breaker:'5'}
export const DEFAULT_P1_CONTROLLER={moveLeft:'xbox:dpad-left',moveRight:'xbox:dpad-right',
  jump:'xbox:dpad-up',duck:'xbox:dpad-down',block:'xbox:rt',attack1:'xbox:x',
  attack2:'xbox:y',attack3:'xbox:a',attack4:'xbox:b',breaker:'xbox:lt'}

export const ACTION_LABELS={moveLeft:'Move Left',moveRight:'Move Right',jump:'Jump',duck:'Duck',block:'Block',
  attack1:'1 · High Punch',attack2:'2 · Low Punch',attack3:'3 · High Kick',attack4:'4 · Low Kick',breaker:'Combo Breaker'}

export function migrate(saved,defaults) {
  if (!saved) return {...defaults}
  if ('attack1' in saved) return Object.fromEntries(actions.map(k=>[k,saved[k] ?? defaults[k]]))
  const pad=defaults===DEFAULT_P1_CONTROLLER
  const old={attack1:'punch',attack2:'kick',attack3:'special1',attack4:'special2'}
  const result={}
  for (const k of actions) {
    const binding=saved[old[k] || k] || defaults[k]
    result[k]=Object.values(result).includes(binding) || (pad && binding==='xbox:menu')?'':binding
  }
  return result
}

export function readActions(pressed,keyboard,pad={}) {
  const result={}
  for (const action of actions) {
    const k=keyboard[action],b=pad[action]
    const alias=b?.startsWith('xbox:dpad-')?b.replace('dpad','left-stick'):null
    if ((k && pressed[k]) || (b && pressed[b]) ||
       (alias && !Object.values(pad).includes(alias) && pressed[alias])) result[action]=true
  }
  return result
}

const ps={x:'□',y:'△',a:'×',b:'○',lt:'L2',rt:'R2',lb:'L1',rb:'R1',view:'Share'}
export function label(key,device) {
  if (!key) return '—'
  if (key===' ') return 'Space'
  if (key.startsWith('arrow')) return {arrowup:'↑',arrowdown:'↓',arrowleft:'←',arrowright:'→'}[key]
  if (!key.startsWith('xbox:')) return key.length===1?key.toUpperCase():key[0].toUpperCase()+key.slice(1)
  const code=key.slice(5)
  return (device==='ps' && ps[code]) || code.replace('dpad-','').replace('left-stick-','LS ').replace('right-stick-','RS ').toUpperCase()
}

export function commandText(command,binds,device,facing) {
  const dir={D:'duck',J:'jump',F:facing<0?'moveLeft':'moveRight',B:facing<0?'moveRight':'moveLeft'}
  return command.split(' ').map(part=>[...part].map(c=>label(binds[dir[c] || 'attack'+c],device))
    .join(part.length===2?' + ':' › ')).join(' , ')
}
