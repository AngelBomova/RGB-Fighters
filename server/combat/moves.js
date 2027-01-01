import {styles} from './styles.js'

// Frame 1 is the input tick. Startup is the first active frame. Advantage is
// measured from first contact, before cancels, late hits, status or air time.
export const knockdownFrames = 44
export const gravity = 1.2
export const airLimit = 12
export const comboLimit = 16
export const uppercutLimit = 2
export const comboPercent = hits => Math.max(10,100-12*(hits-1))

const damageRates={transparent:120,monochrome:150,rainbow:200}

// Keep the original power until combo and status modifiers have been applied.
export function hitDamage(m,percent=100) {
  if (m.damageRate) return Math.ceil(m.baseDamage*m.damageRate*percent/10000)
  return Math.floor(m.damage*percent/100)
}

// First-frame contact against a standing opponent. A delayed follow-up
// after hitstun expires starts a fresh combo.
function stringDamage(hits) {
  let count=0, stun=0, grounded=true
  return hits.map((m,i)=>{
    if (!grounded) return 0
    const delay=m.gap ? hits[i-1].active-1+m.gap : 0
    count=stun>=m.startup+delay ? count+1 : 1
    stun=m.hitstun-2*Math.max(0,count-3)
    if (m.technique && count>3 && !m.launch && !m.knockdown) m.hit=stun-m.active+1-m.recovery
    grounded=!m.knockdown
    return Math.max(1,hitDamage(m,comboPercent(count)))
  })
}
export const airGravity = hits => gravity + (hits ? .19 + (hits-1)*.045 : 0)
export const nextFallSpeed = (vy,hits) => Math.min(hits?9:Infinity,vy+airGravity(hits))

export const fatalHold = 180
export const fatalDuration = 300
export const fatalRange = 64
export const stageFinishers = {
  default: 'Platform Press', recursion: 'Infinite Descent', sky: 'Storm Strike',
  hourglass: 'Last Grain', bottom: 'Feeding Frenzy',
}
const alternate = {
  red:'Fault Line', blue:'Cold Front', green:'Borrowed Breath', black:'Missing Beats',
  white:'Spinal Tap', purple:'Blind Spot', yellow:'Loose Thread', orange:'Double Barrel',
  gray:'Eye of the Storm', brown:'Inside Job', pink:'Split Decision', transparent:'Heavy Footprint',
  monochrome:'Wild Instinct', rainbow:'Playback Error',
}
const finishers = {
  red:'Split Second', blue:'Cold Snap', green:'Acid Wash', black:'Critical Mass',
  white:'X-Ray', purple:'Free Kick', yellow:'Solar Flare', orange:'Double Tap',
  gray:'Overload', brown:'Identity Theft', pink:'Home Run', transparent:'Vanishing Act',
  monochrome:'Dead Pixel', rainbow:'Spectrum Break',
}

// Use the same discrete trajectory for frame data and juggle timing.
export function flightFrames(speed) {
  let y=0, frames=0, vy=-speed
  do {
    vy=nextFallSpeed(vy,1)
    y+=vy
    frames++
  } while (y<0)
  return frames
}

export function move(name, pose, type, damage, startup, active, recovery, hit, block, range, push, options = {}) {
  const remaining = options.travel ? recovery : active - 1 + recovery
  const hitstun = Math.max(0, remaining + hit)
  const blockstun = Math.max(0, remaining + block)
  // First actionable frame after a launch from level ground, with no platforms.
  const flight = options.launch ? flightFrames(options.launch) : 0
  const lock = flight || options.knockdown ? flight + knockdownFrames :
    Math.max(hitstun, (options.freeze || 0) - 1)
  return { name, pose, type, damage, startup, active, recovery, hitstun, blockstun,
    hit: lock - remaining, block: blockstun - remaining, total: startup + active - 1 + recovery,
    range, push, ...options }
}

const cancel = { cancel: true }
const down = { knockdown: 'fall' }
const roll = { knockdown: 'roll' }
const normals = {
  1: move('High punch','jab','High',3,7,2,10,5,-2,58,3,cancel),
  2: move('Low punch','lowPunch','Low',5,11,3,14,4,-4,63,5,cancel),
  3: move('High kick','highKick','High',7,13,4,17,6,-5,74,12),
  4: move('Low kick','lowKick','Low',5,14,3,15,2,-6,67,7,cancel),
  F1: move('Step jab','straight','Mid',4,10,3,13,3,-3,67,4,cancel),
  F2: move('Driving fist','cross','Mid',6,13,3,16,5,-5,70,6,cancel),
  F3: move('Front kick','kick','Mid',6,14,4,16,5,-6,74,5,cancel),
  F4: move('Axe kick','axe','Overhead',9,23,4,23,6,-13,71,15,down),
  B1: move('Backfist','backhand','High',5,9,3,13,4,1,60,8,cancel),
  B2: move('Hammer fist','hammer','Overhead',7,21,3,19,4,-10,64,6,cancel),
  B3: move('Wheel kick','wheel','High',9,16,4,16,9,-10,78,12,{launch:25}),
  B4: move('Sweep','sweep','Low',8,17,4,21,6,-12,80,15,down),
  D2: move('Body poke','cross','Mid',2,6,2,10,10,-5,56,4),
  D1: move('Uppercut','upper','High',10,12,5,18,9,-16,61,12,{launch:25}),
  D3: move('Knee check','knee','Mid',4,10,3,13,4,-3,59,6,cancel),
  D4: move('Ankle poke','lowKick','Low',3,9,3,14,2,-5,69,8),
  J1: move('Air jab','jab','Mid',4,8,6,10,4,-2,57,5),
  J2: move('Diving fist','hammer','Overhead',6,12,6,13,6,-4,64,8,cancel),
  J3: move('Flying kick','kick','Overhead',7,11,8,15,5,-6,77,12),
  J4: move('Heel dive','axe','Overhead',8,15,6,19,6,-10,71,15,down),
}

// Follow-ups are separate moves. gap is extra recovery before the next link.
// A strong hit confirm can replace a cancelable follow-up with a special.
const links = {
  volley: move('Rose volley','wheel','Mid',7,10,3,17,4,-7,84,54,roll),
  ripple: move('Ripple','kick','Mid',3,7,2,12,6,-5,76,2,cancel),
  ascent: move('Petal ascent','wheel','Mid',6,9,3,14,6,-12,81,7,{launch:25}),
  tap: move('Double jab','cross','Mid',3,7,2,11,6,-2,63,3,cancel),
  blast: move('Blast fist','cross','Mid',9,11,4,20,6,-11,77,128,roll),
  spin: move('Turning kick','wheel','High',5,10,3,14,6,-4,78,3),
  thrust: move('Thrust kick','kick','Mid',8,11,4,18,6,-8,81,87),
  chop: move('Axe drop','axe','Overhead',9,16,4,21,7,-12,78,18,down),
  cart: move('Cartwheel','cartwheel','Overhead',10,18,5,22,7,-13,79,52,down),
  shove: move('Palm thrust','straight','Mid',6,10,3,15,5,-3,74,58),
  hook: move('Hook','backhand','High',5,8,3,12,5,1,67,8,cancel),
  body: move('Rib strike','cross','Mid',4,9,3,13,4,-3,69,4,cancel),
  heel: move('Heel drop','axe','Overhead',9,20,4,21,7,-12,75,15,{...down,gap:5}),
  // The two finishes share startup and recovery so one timed guard cannot cover both.
  smash: move('Hammer drop','hammer','Overhead',7,12,4,19,4,-10,80,20,down),
  reap: move('Leg reap','sweep','Low',7,12,4,19,4,-10,80,20,down),
  sting: move('Heel sting','lowKick','Low',4,10,3,15,1,-6,74,9,cancel),
}

// Route syntax: opening normal, then button:follow-up. Keep every prefix unambiguous.
const routes = {
  red: ['1 1:tap 2:blast','F3 3:cart','F2 F1:shove','2 1:body 4:reap','2 1:body 1:smash','B1 2:hook 3:heel','B2 4:sting','3 1:body 2:shove','3 3:spin 3:thrust','1 2:body 3:spin 4:chop'],
  pink:['F3 3:ripple 3:ripple 3:ascent','4 4:ripple 4:ripple 4:volley'],
}

const level={H:'High',M:'Mid',O:'Overhead',L:'Low'}
const universalDamage={D1:10,J1:4,J2:6,J3:7,J4:8}
const universalRange={1:65,2:70,3:76,4:84,F1:73,F2:80,F3:81,F4:85,B1:70,B2:78,B3:83,B4:85,
  D1:72,D2:68,D3:69,D4:77,J1:68,J2:73,J3:86,J4:81}

function normalKit(color,style) {
  const {reach,weight,poke,theme,core}=style
  const extra={
    F1:['Step in','Mid',12+weight,-4,core[1][4]],
    F2:['Drive','Mid',14+weight,-5,core[2][4]],
    F3:['Ground check','Low',14+weight,-6,core[3][4]],
    F4:['High arc','Overhead',20+weight,-12,'axe'],
    B1:['Backstep','High',10+weight,-2,'backhand'],
    B2:['Intercept','Mid',12+weight,-4,core[2][4]],
    B3:['Return kick','Mid',13+weight,-5,core[4]?.[4] || 'side'],
    D2:['Body check','Mid',poke,-5,core[1][4]],
    D3:['Knee check','Mid',poke+2,-4,'knee'],
    D4:['Ankle tap','Low',poke+3,-6,core[3][4]],
    J1:['Air jab','Mid',poke,-3,core[1][4]],
    J2:['Dive','Overhead',poke+4,-6,'hammer'],
    J3:['Flying kick','Overhead',poke+3,-6,'fly'],
    J4:['Heel dive','Overhead',poke+6,-10,'axe'],
  }
  const kit={}
  for (const command of Object.keys(normals)) {
    if (color==='pink' && (command==='4' || command==='F3')) continue
    const [label,type,startup,block,technique]=core[command] || extra[command]
    const name=core[command]?label:theme+' '+label.toLowerCase()
    const sweep=command.startsWith('B') && type==='Low' && command.endsWith(style.core.B4?.[1]==='Low'?'4':'3')
    const upper=command==='D1',air=command[0]==='J',crouch=command[0]==='D'
    const kick=Number(command.at(-1))>=3
    const pose=upper?'upper':sweep?'sweep':command==='D2'?'cross':
      kick?(type==='Low'?'lowKick':type==='Overhead'?'axe':technique==='knee'?'knee':'kick'):
      type==='Overhead'?'hammer':type==='High'?'jab':'cross'
    const damage=universalDamage[command] ?? (sweep?8:crouch && !core[command]?command==='D2'?2:3:
      type==='Overhead'?8:Math.max(3,({High:3,Mid:5,Low:4}[type])+(kick?1:0)+Math.sign(weight)))
    const active=air?6:upper?5:sweep?4:startup<11?2:3
    const recovery=upper?18+weight:sweep?21+weight:Math.max(10,Math.round(startup*.7)+7+weight)
    const options={technique}
    if (upper) options.launch=25
    else if (sweep || command==='J4' || (type==='Overhead' && !air && !style.routes.some(([input])=>input.startsWith(command+' ')))) options.knockdown='fall'
    else if (!air && !crouch && block>=-6 && startup<=16) options.cancel=true
    if (command.startsWith('F')) options.step=technique==='slide'?24:weight>=3?19:14
    if (technique==='retreat' || technique==='lean') options.step=-10
    const hit=command==='D2'?8:crouch?3:weight>=3?6:5
    const push=upper?12:sweep?17:command==='4'?16:command==='1'?3:5
    kit[command]={command,...move(name,pose,type,damage,startup,active,recovery,hit,block,
      universalRange[command]+reach,push,options)}
  }
  return kit
}

function buildRoute(style,base,[command,name,levels,block,role,lastStartup]) {
  const keys=command.split(' ')
  const {weight,reach}=style
  const hits=[base[keys[0]]]
  for (let i=1;i<keys.length;i++) {
    const key=keys[i],end=i===keys.length-1,type=level[levels[i]]
    const kick=Number(key)>=3
    const launcher=end && role==='launch'
    const down=end && ['down','delayedDown','reset','overhead'].includes(role)
    const startup=end?lastStartup:Math.max(7,7+i+Math.sign(weight))
    const pose=kick?(type==='Low'?'lowKick':type==='Overhead'?'axe':key==='3'?'kick':'wheel'):
      type==='Overhead'?'hammer':type==='High'?'jab':'cross'
    const technique=type==='Overhead'?(kick?'axe':'elbow'):type==='Low'?style.core[3][4]:
      launcher?(kick?'crescent':'lift'):style.core[key]?.[4] || 'spin'
    const options={command:key,technique}
    if (launcher) options.launch=25
    if (down) options.knockdown=role==='reset'?'roll':'fall'
    if (!end || ['confirm','cancel','extend','punish'].includes(role)) options.cancel=true
    if (end && (role==='delay' || role==='delayedDown' || (role==='overhead' && startup>=16))) options.gap=6
    const push=end?({carry:100,push:85,space:53,reset:76,down:24,extend:2,advance:32}[role] ?? 8):3
    const damage=end?(launcher?6:down?8:role==='carry'?9:block>0?5:6):3
    const range=Math.max(hits[0].range+9*i,78+reach)
    const carry=Math.max(0,hits.at(-1).blockstun-startup)
    hits.push(move(end?name:name+' '+(i+1),pose,type,damage,startup,end?3:2,
      end?Math.max(14,16+weight,carry-block-2):12,end?5:6,end?block:-3,range,push,options))
  }
  return {name,command,role,hits}
}

function special(command, id, name, type, damage, startup, active, recovery, cooldown, options = {}) {
  const { pose = 'cast', hitstun = 16, blockstun = 10, range = 900, push = 12 } = options
  // Projectile casts benefit most. Keep startup separate from held charge and recovery.
  const projectile = options.speed || options.pellets || ['greenarc','blackball','chargeball','whitedrop',
    'yellowwave','graypeak','pinkplus','rainbowgrenade'].includes(id)
  startup = Math.max(5,Math.round(startup*(projectile ? .72 : .86)))
  const tail = options.travel ? recovery : active - 1 + recovery
  return move(name,pose,type,damage,startup,active,recovery,hitstun-tail,blockstun-tail,range,push,
    { command, id, cooldown, special:true, ...options })
}
const guard = { pose:'guard', range:0, hitstun:0, blockstun:0 }
const specials = {
  red: [
    special('BF2','fireball','Fireball','High',5,14,1,20,30,{speed:8}),
    special('BF4','dash','Blazing dash','Unblockable',4,12,25,10,120,{pose:'straight',range:52,launch:25,push:7,travel:12}),
    special('DB1','fireanti','Flame halo','Unblockable',4,15,5,10,60,{pose:'upper',range:96,launch:25,push:6}),
  ],
  blue: [
    special('BF2','iceball','Ice ball','High',4,17,1,25,300,{speed:7,freeze:180}),
    special('DF2','sloworb','Glacial orb','Mid',9,22,1,23,240,{speed:2.2,launch:25}),
    special('DB1','snowflake','Snowflake','High',3,12,1,16,30,{speed:10,radius:15}),
  ],
  green: [
    special('BF2','poisonorb','Poison drain','Unblockable',0,32,1,25,150,{speed:12,push:0,hitstun:0,ticks:5,drain:1}),
    special('DD2','heal','Regenerate','Self',0,70,1,12,20,{...guard,channel:true,healInterval:30}),
    special('DB1','greenarc','Toxic arc','Unblockable',4,26,1,21,90),
  ],
  black: [
    special('BF2','blackball','Void seal','Mid',7,19,1,23,150,{launch:25}),
    special('DB1','chargeball','Charged void','Mid',8,16,1,24,180,{hitstun:18,hold:'release',chargeStep:12.5}),
    special('DD4','haste','Time bend','Self',0,60,1,10,600,guard),
  ],
  white: [
    special('BF4','whiteball','Low light','Low',5,16,1,18,60,{speed:8}),
    special('DB1','whitedrop','Light drop','Overhead',8,22,1,21,180,{launch:25}),
    special('BF2','tripleball','Triple ray','High',5,20,1,25,120,{speed:11}),
  ],
  purple: [
    special('BF2','purpleball','Amplify','High',4,16,1,19,60,{speed:12}),
    special('DD3','boost','Overdrive','Self',0,60,1,10,600,guard),
    special('BF4','purpleroll','Psychic roll','Low',6,12,120,14,120,{pose:'roll',range:39,travel:10,launch:25}),
  ],
  yellow: [
    special('BF2','yellowspear','Lightning tether','Mid',2,18,1,5,300,{speed:20,radius:7,hold:'release',freeze:180,push:0}),
    special('DB2','reflect','Reflect','Self',0,6,1,8,86,{...guard,channel:true}),
    special('DF4','yellowwave','Rising current','Low',5,30,1,19,90,{launch:25}),
  ],
  orange: [
    special('BF2','shotgunpellet','Scatter shot','Mid',5,14,1,23,120,{pellets:4,push:145}),
    special('DD2','downshot','Blast jump','Overhead',5,11,1,17,120,{pellets:4,push:145}),
    special('FB1','orangeharpoon','Harpoon / pull','Mid',2,14,1,18,180,{speed:14,radius:7,push:0,hitstun:6}),
  ],
  gray: [
    special('BF2','graywind','Gale','Mid',8,22,1,24,180,{speed:12,push:224,fullPush:true}),
    special('DF2','grayhammer','Orbit hammer','Mid',4,17,120,22,240,{pose:'wheel',range:112,push:22}),
    special('DB4','graypeak','Stone peak','Low',6,19,1,19,120,{range:64,hitstun:60}),
  ],
  brown: [
    special('BF3','brownshift','Earth shift','Mid',5,16,80,15,300,{range:31,travel:12,freeze:180}),
    special('DD2','armor','Stone skin','Self',0,60,1,12,900,guard),
    special('BF2','browncolorball','Mimic','High',2,15,1,18,60,{speed:8}),
  ],
  pink: [
    special('BF2','pinkplus','Eight points','High',4,17,1,22,120),
    special('DB2','parry','Counter','Counter',7,7,30,16,60,{pose:'guard',launch:25,range:0}),
    special('DD4','pinkteleport','Mark / return','Unblockable',4,30,1,18,300,{range:106,launch:25}),
  ],
  transparent: [
    special('DF1','transparentrise','Burrow','Unblockable',12,28,5,22,480,{pose:'upper',range:48,launch:25,hold:153}),
    special('DD2','transparentpound','Ground pound','Unblockable',9,60,18,22,360,{invincible:true,pose:'hammer',freeze:180}),
    special('BF2','transparentdebuff','Weaken','Mid',7,18,1,20,180,{speed:12}),
  ],
  monochrome: [
    special('BF2','monochromeball','Tracking missile','Overhead',3,19,1,19,60,{homing:true,speed:8.5,launch:25}),
    special('DB4','monochromewave','Null wave','Unblockable',12,38,1,27,480,{speed:7.5,radius:16,freeze:180}),
    special('DF2','monochromegrab','Long throw','Unblockable',17,30,1,26,240,{pose:'straight',range:190,launch:17,push:0}),
  ],
  rainbow: [
    special('BF2','rainbowball','Prism turret','High',3,24,180,24,600,{homing:true,speed:12}),
    special('DD2','summon','Call ally','Self',0,36,1,20,1200,guard),
    special('DB1','rainbowgrenade','Prism grenade','Unblockable',33,32,1,24,300,{launch:25}),
  ],
}

export const roster = ['red','blue','green','black','white','purple','yellow','orange','gray','brown','pink','transparent','monochrome','rainbow']
export const books = Object.fromEntries(roster.map(color => {
  const style=styles[color]
  const scale=(m,command)=>({...m,command,range:m.range+10})
  const base=style?normalKit(color,style):Object.fromEntries(Object.entries(normals).map(([k,m])=>[k,scale(m,k)]))
  if (color==='pink') {
    base.F3=scale(move('Ribbon kick','highKick','High',5,12,3,15,5,-6,73,2,cancel),'F3')
    base[4]=scale(move('Tempo kick','lowKick','Low',5,11,3,14,5,-4,73,2,cancel),'4')
  }
  const strings=(routes[color] || []).map(route=>{
    const [first,...rest]=route.split(' ')
    const hits=[base[first],...rest.map(part=>{
      const [key,link]=part.split(':')
      return scale(links[link],key)
    })]
    return {name:hits.at(-1).name,command:hits.map(m=>m.command).join(' '),hits}
  })
  if (style) strings.push(...style.routes.map(route=>buildRoute(style,base,route)))
  const grab=move('Forward throw','grab','Unblockable',9,10,3,35,0,-15,49,0,
    {command:'T',id:'throw',launch:14})
  const rate=damageRates[color]
  if (rate) {
    // String openers share their normal's move object.
    const moves=new Set([...Object.values(base),...strings.flatMap(r=>r.hits),...specials[color],grab])
    for (const m of moves) {
      if (!m.damage) continue
      m.baseDamage=m.damage
      m.damageRate=rate
      m.damage=hitDamage(m)
    }
  }
  for (const route of strings) route.damage=stringDamage(route.hits)
  return [color,{ grab, normals:base, strings, specials:specials[color], finishers:[finishers[color],alternate[color]].map(name=>({name,hold:fatalHold,range:fatalRange})) }]
}))
// The ladder AI chooses a source before buffering a string. Identical inputs
// from different fighters must keep their own links and animation data.
const ultimateStyles=Object.fromEntries(roster.map(color=>{
  const source=books[color]
  const plain=m=>{
    if (!m.damageRate) return m
    const move={...m,damage:m.baseDamage}
    delete move.damageRate
    delete move.baseDamage
    return move
  }
  const normals=Object.fromEntries(Object.entries(source.normals).map(([k,m])=>[k,plain(m)]))
  const strings=source.strings.map(r=>{
    const hits=[normals[r.hits[0].command],...r.hits.slice(1).map(plain)]
    return {...r,hits,damage:stringDamage(hits)}
  })
  return [color,{normals,strings}]
}))
books.ultimate={
  normals:books.red.normals,grab:books.red.grab,
  strings:Object.values(ultimateStyles).flatMap(s=>s.strings),
  specials:roster.filter(c=>!damageRates[c]).flatMap(c=>books[c].specials),
  finishers:['Channel Collapse','Pocket Universe'].map(name=>({name,hold:fatalHold,range:fatalRange}))
}
export const combatBook=p=>p.color==='ultimate'
  ? {...books.ultimate,...ultimateStyles[p.kit || 'red']} : books[p.color]

export const invincible = p => p.status.armor || p.action?.move.invincible
export const active = action => !!action && action.frame >= action.move.startup &&
  action.frame < action.move.startup + action.move.active

export const chargeDamage = a => a.move.damage + Math.floor(a.hold / a.move.chargeStep)
export const chargeRadius = a => 8 + Math.min(8, a.hold / 25)
