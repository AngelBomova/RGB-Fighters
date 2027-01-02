import { nextFallSpeed, knockdownFrames } from './moves.js'
export const stages = {
  default: [380,[250,280,150],[500,280,150]],
  recursion: [460,[225,340,450],[337.5,220,225],[393.75,100,112.5]],
  sky: [405,[35,285,220],[615,255,250],[335,135,230]],
  hourglass: [430,[70,315,230],[600,315,230],[360,235,180],[115,145,190],[595,145,190]],
  bottom: [430,[35,350,175],[690,350,175],[165,260,180],[555,260,180],[360,145,180]],
  glitch: [420,[35,310,245],[620,310,245],[350,185,200,155,640,'#40ff86',34,'eight']],
  lair: [420,[130,328,190,85,480,'#ff455c',24,'orbit'],[580,280,190,-85,480,'#429cff',-24,'orbit'],[350,185,200,110,560,'#39ff90',18,'wave']],
}
export function platforms(stage) {
  const [ground,...rest]=stages[stage]
  return [[0,ground,900],...rest].map(([x,y,width,travel,period,light,lift,path])=>({
    x,y,width,height:20,...(travel?{origin:x,baseY:y,travel,period,light,lift,path}:{})
  })).sort((a,b)=>a.y-b.y)
}
// The server and renderer use the same combat clock, including hit stops.
export function platformPosition(ledge,clock) {
  const angle=clock*2*Math.PI/ledge.period
  const rise=ledge.path==='eight' ? Math.sin(2*angle)
    : ledge.path==='orbit' ? Math.cos(angle)-1 : Math.sin(angle)
  return {x:ledge.origin+ledge.travel*Math.sin(angle),y:ledge.baseY+ledge.lift*rise}
}

export function movePlatforms(g) {
  for(const ledge of g.platforms) {
    if(!ledge.travel) continue
    const next=platformPosition(ledge,g.clock)
    for(const p of g.fighters) {
      if(p.grounded && p.y===ledge.y && p.x>=ledge.x && p.x<=ledge.x+ledge.width) {
        p.x=clampX(p.x+(next.x-ledge.x))
        p.y=next.y
      }
    }
    ledge.previousY=ledge.y
    ledge.x=next.x
    ledge.y=next.y
  }
}

export const clampX=x=>Math.max(19,Math.min(881,x))
export const nearest=(g,p)=>g.fighters.filter(q=>q.team!==p.team && q.health>0)
  .sort((a,b)=>Math.hypot(p.x-a.x,p.y-a.y)-Math.hypot(p.x-b.x,p.y-b.y))[0]

export function land(p) {
  if (p.juggle) p.downKind="landing"
  p.down=knockdownFrames
  p.protect=0
  p.juggle=0
  p.launchFloor=null
  p.stun=0
  p.status.freeze=0
  p.combo=null
  p.ducking=false
}

export function physics(g,p) {
  const was=p.grounded
  p.x=clampX(p.x+p.walk+p.force)
  p.force*=.8
  if (p.burrow) return
  p.vy=nextFallSpeed(p.vy,p.juggle)
  const next=p.y+p.vy
  const floor=g.platforms.find(l=>(!p.juggle || l.y>=(p.launchFloor ?? -Infinity)) && p.x>=l.x && p.x<=l.x+l.width && (p.y<=l.y || (!was && p.y<=l.previousY && p.vy>=0)) && next>=l.y)
  p.grounded=!!floor
  p.y=floor?floor.y:next
  if (floor) {
    p.vy=0
    p.doubleJump=false
    if (!was) p.landing=5
    if (p.juggle) land(p)
  }
}

export function separate(g) {
  const solid=g.fighters.filter(p=>p.health>0 && !p.burrow && !p.phase)
  for (const [i,p] of solid.entries()) for (const q of solid.slice(i+1)) {
    if (Math.abs(p.y-q.y)>55) continue
    const overlap=37-Math.abs(p.x-q.x)
    if (overlap<=0) continue
    const [left,right]=p.x<q.x?[p,q]:[q,p]
    left.x=clampX(Math.min(left.x-overlap/2,844))
    right.x=left.x+37
  }
}
