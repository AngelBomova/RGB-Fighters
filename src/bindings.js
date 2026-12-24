import { actions } from '../server/combat/input.js'

export const DEFAULT_P1={moveLeft:'a',moveRight:'d',jump:'w',duck:'s',block:'p',
  attack1:'o',attack2:'i',attack3:'l',attack4:'k',throw:'[',breaker:'enter'}
export const DEFAULT_P2={moveLeft:'arrowleft',moveRight:'arrowright',jump:'arrowup',duck:'arrowdown',block:'6',
  attack1:'7',attack2:'8',attack3:'9',attack4:'0',throw:']',breaker:'5'}
export const DEFAULT_P1_CONTROLLER={moveLeft:'xbox:dpad-left',moveRight:'xbox:dpad-right',
  jump:'xbox:dpad-up',duck:'xbox:dpad-down',block:'xbox:rt',attack1:'xbox:y',
  attack2:'xbox:x',attack3:'xbox:a',attack4:'xbox:b',throw:'xbox:rb',breaker:'xbox:lt'}

export const ACTION_LABELS={moveLeft:'Move Left',moveRight:'Move Right',jump:'Jump',duck:'Duck',block:'Block',
  attack1:'1 · High Punch',attack2:'2 · Low Punch',attack3:'3 · High Kick',attack4:'4 · Low Kick',throw:'Forward Throw',breaker:'Combo Breaker'}

// Only upgrade complete stock layouts. Save subsequent edits under v5.
export function upgradeKeyboard(saved,defaults) {
  const layout=migrate(saved,defaults)
  const old=defaults===DEFAULT_P1
    ? {...defaults,attack1:'i',attack2:'o',attack3:'k',attack4:'l'}
    : {...defaults,block:'0',attack1:'1',attack2:'2',attack3:'3',attack4:'4'}
  return actions.every(key=>layout[key]===old[key]) ? {...defaults} : layout
}

export function upgradeController(saved,version=2) {
  const layout=migrate(saved,DEFAULT_P1_CONTROLLER)
  const previous={
    2:[{attack1:'xbox:x',attack2:'xbox:y'}],
    3:[{attack3:'xbox:b',attack4:'xbox:a'},
       {attack1:'xbox:b',attack2:'xbox:y',attack3:'xbox:x',attack4:'xbox:a'}],
    4:[{attack2:'xbox:b',attack3:'xbox:x',attack4:'xbox:a'}],
  }[version] || []
  for (const bindings of previous) {
    const stock={...DEFAULT_P1_CONTROLLER,...bindings}
    if (actions.every(key=>layout[key]===stock[key])) return {...DEFAULT_P1_CONTROLLER}
  }
  return layout
}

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

// The online player uses local controls even when assigned the right slot.
export function localSlot(match) {
  return match?.slot || (match?.side==='right'?'p2':'p1')
}

export function visiblePins(pins,match) {
  return match ? pins.filter(pin=>pin.slot===localSlot(match) || pin.slot===match.guestSlot) : pins
}

export function commandText(command,binds,device) {
  if (command==='breaker') return label(binds.breaker,device)
  const directions={D:'Down',U:'Up',J:'Jump',F:'Forward',B:'Back'}
  // Specials use two directions followed by the attack name on every device.
  const special=/^[DBF]{2}[1-4]$/.test(command)
  const parts=command.split(' ')
  return parts.map(part=>[...part.replace('+','')].map(c=>{
    if (directions[c]) return directions[c]
    const action=c==='T'?'throw':'attack'+c
    const name=ACTION_LABELS[action].replace(/^\d . /,'')
    if (special) return name
    const key=label(binds[action],device)
    return parts.length>1 ? key : name+' ('+key+')'
  }).join(part.length===2 || part.includes('+')?' + ':' \u203a ')).join(' , ')
}
