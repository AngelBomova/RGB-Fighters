// Frame 1 is the input tick. Startup is the first active frame. Advantage is
// measured from first contact, before cancels, late hits, status or air time.
export const knockdownFrames = 44
export const gravity = 1.2
export const airLimit = 12
export const comboLimit = 16
export const uppercutLimit = 2
export const comboPercent = hits => Math.max(10,100-12*(hits-1))

// First-frame contact against a standing opponent. A delayed follow-up
// after hitstun expires starts a fresh combo.
function stringDamage(hits) {
  let count=0, stun=0, grounded=true
  return hits.map((m,i)=>{
    if (!grounded) return 0
    const delay=m.gap ? hits[i-1].active-1+m.gap : 0
    count=stun>=m.startup+delay ? count+1 : 1
    stun=m.hitstun-2*Math.max(0,count-3)
    grounded=!m.knockdown
    return Math.max(1,Math.floor(m.damage*comboPercent(count)/100))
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
  break: move('Guard breaker','cross','Mid',11,12,3,23,6,-12,82,74,roll),
  scissor: move('Scissor kick','wheel','Mid',10,11,3,19,6,-9,84,45,down),
  cleave: move('Cleave','hammer','Overhead',10,14,4,21,5,-12,81,30,down),
  clamp: move('Clinch','straight','Mid',9,10,3,19,5,-10,79,50,roll),
  burst: move('Flare burst','wheel','Mid',9,12,3,21,5,-10,83,95,roll),
  volley: move('Rose volley','wheel','Mid',7,10,3,17,4,-7,84,54,roll),
  drop: move('Sun drop','hammer','Overhead',6,13,3,18,4,-8,81,5,cancel),
  slice: move('Sun cut','straight','Mid',5,9,3,15,4,-4,78,6,cancel),
  split: move('Sunset heel','axe','Overhead',7,15,3,19,4,-9,83,40,down),
  snap: move('Snap kick','kick','Mid',6,9,3,14,6,-5,76,9,cancel),
  flare: move('Rose flare','highKick','Mid',7,9,3,15,5,-4,80,10,cancel),
  bloom: move('Late bloom','wheel','Mid',8,11,3,16,7,4,82,22,{gap:7}),
  ripple: move('Ripple','kick','Mid',3,7,2,12,6,-5,76,2,cancel),
  ascent: move('Petal ascent','wheel','Mid',6,9,3,14,6,-12,81,7,{launch:25}),
  flash: move('Flash step','kick','Mid',7,9,3,15,6,-3,78,8,cancel),
  tap: move('Double jab','cross','Mid',3,7,2,11,6,-2,63,3,cancel),
  blast: move('Blast fist','cross','Mid',9,11,4,20,6,-11,77,128,roll),
  spin: move('Turning kick','wheel','High',5,10,3,14,6,-4,78,3),
  thrust: move('Thrust kick','kick','Mid',8,11,4,18,6,-8,81,87),
  chop: move('Axe drop','axe','Overhead',9,16,4,21,7,-12,78,18,down),
  drive: move('Blast kick','kick','Mid',9,11,4,20,6,-11,77,65,roll),
  cart: move('Cartwheel','cartwheel','Overhead',10,18,5,22,7,-13,79,52,down),
  shove: move('Palm thrust','straight','Mid',6,10,3,15,5,-3,74,58),
  hook: move('Hook','backhand','High',5,8,3,12,5,1,67,8,cancel),
  body: move('Rib strike','cross','Mid',4,9,3,13,4,-3,69,4,cancel),
  heel: move('Heel drop','axe','Overhead',9,20,4,21,7,-12,75,15,{...down,gap:5}),
  // The two finishes share startup and recovery so one timed guard cannot cover both.
  smash: move('Hammer drop','hammer','Overhead',7,12,4,19,4,-10,80,20,down),
  reap: move('Leg reap','sweep','Low',7,12,4,19,4,-10,80,20,down),
  lift: move('Rising knee','knee','Mid',6,11,4,13,6,-11,69,9,{launch:25}),
  rise: move('Rising fist','upper','High',7,10,4,14,6,-12,67,7,{launch:25}),
  flip: move('Flip kick','wheel','High',8,12,3,15,6,-10,77,10,{launch:25}),
  arc: move('Arc kick','wheel','High',8,12,3,17,6,-5,78,24),
  sting: move('Heel sting','lowKick','Low',4,10,3,15,1,-6,74,9,cancel),
  crush: move('Crushing blow','hammer','Overhead',8,17,4,20,4,-9,70,12,{gap:7,cancel:true}),
}

// Route syntax: opening normal, then button:follow-up. Keep every prefix unambiguous.
const routes = {
  red: ['1 1:tap 2:blast','F3 3:cart','F2 F1:shove','2 1:body 4:reap','2 1:body 1:smash','B1 2:hook 3:heel','B2 4:sting','3 1:body 2:shove','3 3:spin 3:thrust','1 2:body 3:spin 4:chop'],
  blue: ['1 2:body 3:lift','F1 1:tap 4:sting','B2 2:shove','4 3:heel','F3 1:hook','2 2:blast'],
  green: ['2 4:sting 1:shove','F1 3:arc','B1 4:reap','4 2:body 3:lift','F2 2:crush','1 4:sting 1:shove'],
  black: ['1 2:body 4:reap','1 2:body 2:smash','B2 3:lift','F2 1:tap 2:crush','3 4:sting','B1 1:shove','2 3:body 4:drive'],
  white: ['1 1:tap 3:arc','F1 2:hook','B1 3:lift','2 4:sting 4:reap','2 4:sting 2:smash','F3 2:crush','4 1:shove'],
  purple: ['1 3:lift','2 1:tap 2:body','4 4:cart','F1 4:sting','B1 3:body 4:arc','F2 3:thrust'],
  yellow: ['1 1:tap 2:blast','B1 4:sting 1:shove','B1 4:sting 3:split','2 1:body 2:rise','2 1:body 2+4:burst',
    'F3 2:slice','F3 4:thrust','F4 2:drop 3:drive'],
  orange: ['2 2:body 3:drive','F2 4:reap','B2 1:hook','3 2:crush','1 4:sting 3:lift','F1 4:sting 2:shove'],
  gray: ['2 4:body 3:flip','F2 1:shove','B2 1:body 4:reap','3 3:heel','F1 1:body 2:crush','1 2:blast'],
  brown: ['1 2:body 1:hook','B1 4:sting 3:lift','F3 3:body 2:shove','4 2:reap','F2 3:body 3:heel','2 4:reap'],
  pink: ['1 2:body 3:flash','B1 2:body 4:flare','F4 3:snap U3:bloom','F3 3:ripple 3:ripple 3:ascent','4 4:ripple 4:ripple 4:volley','4 1:tap 4:reap','4 1:tap 2:smash','F2 4:sting 1:shove'],
  transparent: ['B2 1:body 2:crush','F1 4:sting 4:reap','1 3:body 2:rise','F3 1:body 4:sting','2 3:body 3:drive','B1 2:body 4:drive'],
  monochrome: ['F2 2:body 3:lift','3 1:body 4:reap','B2 4:sting 3:drive','1 1:tap 1:crush','2 1:shove','4 2:body 1:blast'],
  rainbow: ['1 3:body 3:cart','F3 4:sting 2:shove','B1 1:tap 3:flip','4 1:hook 3:arc','2 2:body 4:reap','2 2:body 2:smash','F1 3:body 4:thrust'],
}

// Directional starters and branching follow-ups use RGB's universal
// crouching controls and the existing special-cancel and juggle rules.
const bladeStrings=['1 1:tap 2:blast','1 2:body 2:cleave','2 1+3:clamp',
  'F2 1:body 2:blast','B3 1:body 2:cleave','F4 4:drive']
const extraRoutes={
  blue:['1 2:body 4:scissor','B1 4:sting 3:scissor','2 1:tap 2:break',
    'B2 1:body','F2 4:scissor','3 3:drive','B3 2:body 1:break'],
  green:['1 2:body 4:scissor','B1 2:cleave','2 1:tap 2:break','F2 1:shove'],
  black:['1 1:tap 2:blast','1 1:tap 3:scissor','2 1:tap 2:break','F2 2:body 1:tap 2:break'],
  white:['1 2:body 1:hook','1 2:body 2:break','F1 3:scissor','2 1:tap 4:drive','F2 1:body 4:scissor'],
  purple:['1 2:body D2:cleave','B1 3:body 1:break','B1 4:sting 2:cleave',
    'F2 2:tap 2:body 2:break','3 2:body 1:tap 2:break'],
  yellow:['1 1:tap','B1 4:sting','2 1:body','F4 2:drop','F3 2:slice 4:scissor'],
  orange:['1 1:tap 1:break','1 1:tap 4:scissor','B2 2:body 2:cleave',
    'F3 2:blast','B1 2:body 2:break','F2 1:body 2:tap 1:break'],
  gray:['1 1:tap 1:break','2 4:body 1:blast','B2 2:cleave','F2 2:break','F3 2:cleave'],
  brown:['B1 2:body 1+3:clamp','F1 1:tap 2:break','2 1:shove','3 2:body 1:break',
    'B3 1:body 2+4:scissor','F3 2:blast'],
  transparent:bladeStrings, monochrome:bladeStrings, rainbow:bladeStrings,
}

const bladeNormals={
  F2:move('Twin edge','straight','Mid',6,13,3,16,5,-5,79,4,cancel),
  B3:move('Hook step','lowKick','Low',5,12,3,14,4,-6,72,3,cancel),
  F4:move('Driving heel','kick','Mid',6,14,3,16,5,-7,80,4,cancel),
  B2:move('Downstroke','hammer','Overhead',8,20,4,21,5,-12,76,4,cancel),
}
const starters={
  blue:{
    B1:move('Cold reach','straight','High',6,12,3,15,4,-5,82,4,cancel),
    F2:move('Ice axe','hammer','Overhead',7,19,3,21,5,-12,73,4,cancel),
    B3:move('Frost bite','lowKick','Low',5,13,3,15,4,-6,72,3,cancel),
    F4:move('Glacier step','kick','Mid',8,16,4,18,6,-6,85,14,cancel),
  },
  green:{B1:move('Vine lash','straight','Mid',6,12,3,15,5,-4,85,4,cancel),
    F2:move('Canopy','hammer','Overhead',8,21,3,19,5,-10,82,4,cancel)},
  black:{F2:move('Shadow cross','cross','Mid',6,11,3,15,5,-5,76,3,cancel),
    B3:move('Night sweep','lowKick','Low',6,11,3,14,5,-5,72,6,cancel)},
  white:{F1:move('Quick palm','straight','Mid',5,10,3,13,4,-3,72,3,cancel),
    F4:move('Halo kick','kick','Mid',7,14,3,16,4,-6,80,12,cancel)},
  purple:{B1:move('Royal reach','backhand','Mid',5,12,3,15,4,-4,78,3,cancel),
    B2:move('Fan cross','cross','Mid',7,15,3,17,5,-6,82,4,cancel)},
  orange:{B2:move('Stock strike','hammer','Overhead',7,18,3,18,5,-10,75,3,cancel),
    F4:move('Outlaw kick','kick','Overhead',10,22,4,24,6,-14,89,26,roll)},
  gray:{F2:move('Granite fist','cross','Mid',7,12,3,16,5,-5,76,4,cancel),
    F3:move('Stone knee','knee','Mid',7,13,3,16,5,-5,73,4,cancel)},
  brown:{
    B1:move('Static palm','straight','Mid',5,11,3,15,5,-5,76,3,cancel),
    B2:move('Thunderclap','hammer','Overhead',9,19,4,21,5,-12,75,20,down),
    B3:move('Ground wire','lowKick','Low',5,12,3,15,4,-5,75,3,cancel),
    F3:move('Surge knee','knee','Mid',6,11,3,15,5,-4,72,3,cancel),
  },
  transparent:bladeNormals, monochrome:bladeNormals, rainbow:bladeNormals,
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

export const roster = Object.keys(routes)
export const books = Object.fromEntries(roster.map(color => {
  const strength = color === 'rainbow' ? 2 : color === 'monochrome' ? 1.5 : 1
  const scale = (m,command) => ({...m, command, range:m.range+10, damage:command==='D1'?m.damage:Math.floor(m.damage*strength)})
  const base = Object.fromEntries(Object.entries({...normals,...starters[color]}).map(([k,m]) => [k,scale(m,k)]))
  if (color==='pink') {
    base.F4=scale(move('Pulse kick','kick','Mid',4,9,3,14,5,-5,72,3,cancel),'F4')
    base.B1=scale(move('Reverse palm','backhand','Mid',4,10,3,14,5,-3,65,3,cancel),'B1')
    base.F3=scale(move('Ribbon kick','highKick','High',5,12,3,15,5,-6,73,2,cancel),'F3')
  }
  if (color==='pink' || color==='yellow') {
    const pink=color==='pink'
    const kit={
      1:move(pink?'Petal jab':'Spark jab','jab','High',3,7,2,10,5,-2,60,3,cancel),
      2:move(pink?'Palm cross':'Sun strike','cross','High',5,10,3,14,5,-3,67,4,cancel),
      3:move(pink?'Silk heel':'Arc heel','highKick','High',6,12,3,14,5,-4,75,5,cancel),
      4:move(pink?'Tempo kick':'Flash kick','kick','High',5,11,3,14,5,-4,73,2,cancel),
      B2:pink?move('Petal reach','straight','Mid',6,14,3,17,5,-6,81,6,cancel):
        move('Solar rise','upper','Mid',8,16,4,20,5,-10,79,14,{launch:25}),
      D2:{...normals.D2,name:pink?'Quick palm':'Quick jab',range:57},
      D1:{...normals.D1,name:pink?'Rose upper':'Sunburst'},
      D3:move(pink?'Toe tap':'Shin tap','lowKick','Low',3,8,2,12,4,-4,57,5,cancel),
      D4:move(pink?'Sliding heel':'Sand kick','lowKick','Low',4,10,3,15,3,-5,74,8),
      B4:move(pink?'Rose sweep':'Sand sweep','sweep','Low',8,pink?14:16,4,21,6,-12,82,15,down),
      B3:pink?move('Rose step','lowKick','Low',5,13,3,15,4,-5,70,4,cancel):
        move('Solar flip','cartwheel','Overhead',9,22,5,22,6,-12,81,32,down),
      F2:move(pink?'Falling palm':'Sunfall','hammer','Overhead',8,20,3,21,5,-9,75,18,down),
    }
    if (!pink) {
      kit.B1=move('Amber reach','straight','Mid',5,12,3,14,5,-4,80,3,cancel)
      kit.F3=move('Spark knee','knee','Mid',5,13,3,14,6,-2,72,3,cancel)
      kit.F4=move('Trip wire','lowKick','Low',4,16,3,15,4,-6,76,4,cancel)
    }
    for (const [key,m] of Object.entries(kit)) base[key]=scale(m,key)
  }
  const strings = routes[color].concat(extraRoutes[color] || []).map(route => {
    const [first,...rest] = route.split(' ')
    const hits = [base[first], ...rest.map(part => {
      const [key,link] = part.split(':')
      return scale(links[link],key)
    })]
    return { damage:stringDamage(hits), name:hits.at(-1).name, command:hits.map(m => m.command).join(' '), hits }
  })
  const throwDamage=color==='rainbow'?17:color==='monochrome'?13:9
  const grab=move('Forward throw','grab','Unblockable',throwDamage,10,3,35,0,-15,49,0,
    {command:'T',id:'throw',launch:14})
  return [color,{ grab, normals:base, strings, specials:specials[color], finishers:[finishers[color],alternate[color]].map(name=>({name,hold:fatalHold,range:fatalRange})) }]
}))
export const invincible = p => p.status.armor || p.action?.move.invincible
export const active = action => !!action && action.frame >= action.move.startup &&
  action.frame < action.move.startup + action.move.active

export const chargeDamage = a => a.move.damage + Math.floor(a.hold / a.move.chargeStep)
export const chargeRadius = a => 8 + Math.min(8, a.hold / 25)
