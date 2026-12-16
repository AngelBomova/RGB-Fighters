import { isBoss } from './access.js'
import { active, knockdownFrames } from './moves.js'

const clamp = x => Math.min(1,Math.max(0,x))
const mix = (a,b,t) => a.map((n,i) => n+(b[i]-n)*t)
const smooth = x => clamp(x)**2*(3-2*clamp(x))
const turn = ([x,y],angle) => [x*Math.cos(angle)-y*Math.sin(angle), x*Math.sin(angle)+y*Math.cos(angle)]

// Two-link limbs bend in opposite directions at the elbow and knee.
function bend(a,b,length,side) {
  const dx=b[0]-a[0], dy=b[1]-a[1]
  const d=Math.max(1,Math.hypot(dx,dy))
  const h=side*Math.sqrt(Math.max(0,length**2-d*d/4))/d
  return [(a[0]+b[0])/2-dy*h,(a[1]+b[1])/2+dx*h]
}

export function pose(p,tick) {
  const a=p.action, m=a?.move, name=m?.pose
  const air=!p.grounded, walk=p.walk || 0
  const step=Math.sin(p.stride || 0)
  const idle=Math.sin(tick*.095)
  const guard=p.blocking || name==='guard'
  const squat=p.ducking ? 23 : (p.landing || 0)*1.25
  let pelvis=[-3,-35+squat*.73+idle]
  let shoulder=[4,-60+squat+idle*1.6]
  let angle=0, lift=0
  let fists=[[9,-54+squat],[23,-53+squat]]
  let feet=[[-18,0],[18,0]]
  if (walk && !air) {
    feet=feet.map(([x],i)=>[x+step*10*(i?1:-1),-Math.max(0,Math.cos(p.stride)*(i?1:-1)*Math.sign(walk))*8])
    shoulder[0]+=Math.sign(walk)*p.facing*4
  }
  if (air) {
    feet=[[-15,-10],[14,-21]]
    shoulder[0]+=Math.max(-5,Math.min(5,-p.vy*.35))
  }
  if (guard) {
    fists=[[8,-66+squat],[16,-61+squat]]
    shoulder[0]-=p.blockstun?6:2
  }
  let limb=null
  if (a) {
    const progress=a.frame/m.total
    const reach=smooth((a.frame/m.startup-.26)/.74) * (1-smooth((a.frame-m.startup-m.active+1)/m.recovery))
    const wind=Math.sin(Math.PI*clamp(a.frame/m.startup))
    const swing=clamp((a.frame-m.startup+1)/m.active)
    const leg=['kick','highKick','lowKick','axe','wheel','cartwheel','sweep','knee','roll'].includes(name)
    const rear=['cross','hammer','wheel','sweep','highKick','kick','backhand'].includes(name)
    const index=rear?0:1
    const extent=m.range > 130 && m.id!=='monochromegrab' ? 38 : m.range
    let height={High:60,Mid:36,Low:10,Overhead:44}[m.type] || 44
    if (m.command.startsWith('J')) height-=22
    if (name==='upper') height=34+swing*50
    if (name==='axe' || name==='hammer') height+=wind*39-swing*13
    if (name==='sweep') height=7
    if (name==='knee') height=31
    if (name==='guard') {
      const pulse=Math.sin(a.frame*.18)
      if (m.id==='reflect' || m.id==='parry') fists=[[11,-56+squat],[28,-49+squat+pulse*2]]
      else {
        // Gather inward during the charge, then open both arms on release.
        const opening=active(a)?1:wind*.18
        fists=[[-4-20*opening,-43+pulse*2],[12+20*opening,-43-pulse*2]]
        shoulder[1]+=wind*6
      }
    } else {
      shoulder[0]+=reach*(leg?-11:12)-wind*7
      pelvis[0]+=reach*(leg?11:6)
      if (!m.special) {
        const shift=reach*12
        shoulder[0]+=shift
        pelvis[0]+=shift
        fists[1-index][0]+=shift
        if (!leg) feet[1][0]+=shift
      }
      if (name==='upper') shoulder[1]-=reach*16
      if (name==='sweep' || name==='roll') shoulder[1]+=reach*14
      const ends=leg?feet:fists
      const target=[extent,-height]
      ends[index]=mix([ends[index][0]-wind*10,ends[index][1]-wind*(leg?18:3)],target,reach)
      if (name==='cartwheel') {
        // Plant both hands midway through the rotation and scissor the legs.
        angle=Math.PI*2*smooth(progress)
        lift=Math.sin(Math.PI*progress)*8
        fists=[[-18,-70],[19,-70]]
        feet[0]=[-31,-2]
        feet[1]=mix([30,0],turn([extent,37-height],-angle).map((n,i)=>n-(i?37:0)),reach)
      }
      if (name==='roll') angle=progress*Math.PI*4
      if (name==='wheel') feet[1][0]-=reach*17
      if (name==='backhand') fists[index][1]-=wind*18
      if (name==='cast') fists[0]=mix(fists[0],[29,-43],reach)
      limb={leg,index}
    }
  }
  if (p.dizzy) {
    shoulder[0]=-17*(p.reel || 0)/12+8*Math.sin(tick*.21)+2*Math.sin(tick*1.7)
    shoulder[1]+=6+idle*3
    fists=[[-13,-23],[16,-20]]
  } else if (p.victory) {
    const t=smooth(p.victory/28)
    pelvis=[0,-36]
    if (isBoss(p.color)) {
      const bow=t*(1-.85*smooth((p.victory-70)/26))
      shoulder=[26*Math.sin(bow*1.22),-36-26*Math.cos(bow*1.22)]
      fists=[[-9,-30],[12+bow*9,-44+bow*6]]
    } else {
      shoulder=[0,-61-idle]
      fists=[[-15-5*t,-42-36*t],[15+5*t,-42-36*t]]
    }
  } else if (p.breakTime) {
    fists=[[-31,-54],[36,-55]]
  } else if (p.down || p.defeat) {
    const age=p.defeat ? p.defeat : knockdownFrames-p.down
    const impact=p.downKind==='landing' ? 1 : smooth(age/12)
    angle=-Math.PI*.5*impact*(p.defeat?1:smooth(p.down/14))
    if (p.downKind==='roll') angle-=Math.PI*2*smooth(age/23)
    lift=-25*Math.abs(Math.sin(angle))
    fists=[[-17,-44],[24,-39]]
  } else if (p.juggle || p.stun || p.status.freeze) {
    angle=p.juggle ? -.55-clamp((p.vy+8)/26)*.9 : -.32*clamp(p.stun/8)
    fists=[[-28,-45],[20,-33]]
    if (p.juggle) feet=[[-14,-8],[24,-2]]
  }
  const head=[shoulder[0]+3,shoulder[1]-12]
  if (p.victory && isBoss(p.color)) {
    head[0]=shoulder[0]*1.5
    head[1]=shoulder[1]+(shoulder[1]+36)*.5
  }
  const world=([x,y])=>{
    const [u,v]=turn([x,y+37],angle)
    return [p.x+u*p.facing,p.y+v-37-lift]
  }
  const arms=fists.map((end,i)=>{
    const start=i?shoulder:[shoulder[0]-7,shoulder[1]+2]
    if (p.victory && !isBoss(p.color)) {
      const t=smooth(p.victory/28),dir=i?1:-1
      return [[dir*6,shoulder[1]],[dir*(19+11*t),-49-12*t],end].map(world)
    }
    const joint=bend(start,end,16,end[0]<start[0]?-1:1)
    return [start,joint,end].map(world)
  })
  const legs=feet.map(end=>[pelvis,bend(pelvis,end,21,-1),end].map(world))
  const spine=[world(pelvis),world(shoulder),world(head)]
  const strike=limb && active(a) ? (limb.leg?legs:arms)[limb.index] : null
  // The head, torso and legs form the vulnerable core. Gloves never extend it.
  const hurt=[[spine[2],11],[spine[1],12],[mix(spine[0],spine[1],.5),13],[spine[0],12],
    ...legs.map(l=>[l[1],9]),[[p.x,p.y-8],10]]
  return {arms,legs,spine,hurt,strike}
}

export function touches(line, hurt, radius=8) {
  return hurt.some(([[x,y],r])=>line.some(([u,v],i)=>{
    const [ex,ey]=line[i+1] || [u,v]
    const dx=ex-u,dy=ey-v
    const t=clamp(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy || 1))
    return (u+t*dx-x)**2+(v+t*dy-y)**2 <= (r+radius)**2
  }))
}
