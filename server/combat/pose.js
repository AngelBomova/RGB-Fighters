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

// Windup lean, lift, victim rotation, release limb and target height.
const throws={
  red:       [-.42, 9, .46,'fist',56],
  blue:      [ .25,22,-.72,'palm',36],
  green:     [ .58, 4, .75,'knee',28],
  black:     [-.65,42,1.35,'palm',66],
  white:     [ .12,28,-1.1,'heel',62],
  purple:    [-.32,17, .65,'heel',44],
  yellow:    [ .38,12,-.48,'fist',75],
  orange:    [-.22, 3, .28,'knee',48],
  gray:      [ .68,32,1.55,'palm',20],
  brown:     [-.55, 6,-.82,'fist',31],
  pink:      [ .33,19,1.14,'heel',26],
  transparent:[-.3,34,-1.6,'knee',64],
  monochrome:[ .48,47,2.25,'fist',18],
  ultimate:  [.4,35,1.8,'palm',55],
  rainbow:   [-.72,55,-2.7,'heel',76],
}

// Stance, windup and shoulder rotation in local fighter coordinates.
const form={
  green:[-6,3,8], blue:[5,6,6], black:[9,9,15], white:[-8,1,4],
  purple:[3,-4,17], yellow:[6,2,3], orange:[10,5,12], pink:[-5,-3,14],
  brown:[2,11,9], gray:[0,2,5], transparent:[-12,7,16],
  monochrome:[-2,0,10], rainbow:[4,-2,19],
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
  let limb=null, strikingJoint=null
  if (a) {
    const progress=a.frame/m.total
    const reach=smooth((a.frame/m.startup-.26)/.74) * (1-smooth((a.frame-m.startup-m.active+1)/m.recovery))
    const wind=Math.sin(Math.PI*clamp(a.frame/m.startup))
    const swing=clamp((a.frame-m.startup+1)/m.active)
    const leg=['kick','highKick','lowKick','axe','wheel','cartwheel','sweep','knee','roll'].includes(name)
    const rear=['lowPunch','cross','hammer','wheel','sweep','highKick','kick','backhand'].includes(name)
    const index=rear?0:1
    const extent=m.range > 130 && m.id!=='monochromegrab' ? 38 : m.range
    let height={High:60,Mid:36,Low:10,Overhead:44}[m.type] || 44
    if (m.command.startsWith('J')) height-=22
    if (name==='upper') height=39+swing*47
    if (name==='jab' && m.type==='High') height=68
    if (name==='highKick') height=71
    if (name==='lowPunch') height=21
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
      if (name==='lowPunch') {
        shoulder[1]+=reach*25
        pelvis[1]+=reach*13
        fists[1]=mix(fists[1],[35,-38],reach)
      }
      if (name==='upper') shoulder[1]+=wind*10-reach*8
      if (name==='highKick') shoulder[0]-=reach*10
      if (name==='lowKick') shoulder[0]+=reach*9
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
      if (m.technique) {
        const tech=m.technique
        const [lean,dip,twist]=form[p.color==='ultimate'?p.kit:p.color] || form.brown
        const body=reach+wind*.4
        const arc=Math.sin(Math.PI*progress)
        const rotation=Math.sin(progress*Math.PI*2)
        const spin=['spin','spinElbow','spinPalm','circle','highSpin','twist','spiral','reverse','duckSweep'].includes(tech)
        const crouch=m.type==='Low'
        shoulder[0]+=lean*body-twist*wind
        shoulder[1]+=dip*body+(crouch?10:0)*reach
        pelvis[1]+=dip*body*.6
        fists[1-index]=mix(fists[1-index],[lean-8,-55+dip+twist],body)
        if (spin || tech==='alternate') {
          shoulder[0]+=rotation*twist*(name==='upper'?wind:1)
          fists[1-index][0]-=rotation*33
          feet[1-index][0]+=rotation*19
          ends[index][0]-=wind*28
        }
        if (tech==='lean' || tech==='slip' || tech==='retreat') shoulder[0]-=24*wind
        if (tech==='duckSweep' || tech==='slip') shoulder[1]+=14*arc
        if (tech==='slide' || tech==='mule') {
          shoulder[0]-=17*arc
          pelvis[1]+=12*arc
          feet[1-index][0]-=13*arc
        }
        if (tech==='cartwheel') {
          angle=Math.PI*2*smooth(progress)
          fists=[[-17,-70],[18,-70]]
          feet[1-index]=[-25,-6]
          feet[index]=mix([25,0],turn([extent,37-height],-angle).map((n,i)=>n-(i?37:0)),reach)
        }
        if (tech==='leap' || tech==='leapHeel' || tech==='fly') {
          lift=arc*13*(tech==='leap'?wind:1)
          feet[1-index]=mix(feet[1-index],[-34,-16],arc)
        }
        if (tech==='side' || tech==='push' || tech==='fly') shoulder[0]-=18*reach
        if (tech==='double') fists[1-index]=mix(fists[1-index],[extent-8,-height-9],reach)
        if (tech==='shoulder' || tech==='body' || tech==='power') {
          shoulder[0]+=reach*(tech==='shoulder'?6:13)
          shoulder[1]+=wind*12
        }
        if (tech==='palm' || tech==='spear' || tech==='lunge') ends[index][1]+=18*wind
        if (tech==='box' || tech==='jab' || tech==='compact') fists[1-index]=mix(fists[1-index],[15,-67],arc)
        if (tech==='hook' || tech==='hookSweep' || tech==='backhand') ends[index][0]-=wind*26
        if (tech==='diagonal' || tech==='lift' || tech==='flick') ends[index][1]+=wind*28
        if (tech==='flick') ends[index][0]-=22*wind
        if (tech==='crescent' || tech==='heel' || tech==='stomp' || tech==='snap' || tech==='hammer')
          ends[index][1]-=wind*(tech==='snap'?19:36)
        if (tech==='elbow' || tech==='spinElbow' || tech==='knee' || tech==='shoulder') {
          strikingJoint=ends[index]
          ends[index]=mix(strikingJoint,[strikingJoint[0]-25,strikingJoint[1]+(leg?23:-13)],reach)
        }
      }
      limb={leg,index}
    }
  }
  if (['shotgunpellet','downshot','orangeharpoon'].includes(m?.id)) {
    const recoil=a.frame<m.startup?0:clamp(1-(a.frame-m.startup)/8)
    fists=m.id==='downshot'?[[11,-37-recoil*6],[6,-18-recoil*6]]:
      [[23-recoil*7,-43],[46-recoil*7,-40-recoil*6]]
    shoulder=[4-recoil*7,-58]
  }
  if (name==='grab' && a.grip!=null) {
    const [lean,rise,,limb,height]=throws[p.color]
    const t=1-a.grip/20
    const wind=Math.sin(Math.PI*t)
    const release=smooth((t-.6)/.4)*(1-smooth((a.frame-m.startup-22)/13))
    angle=lean*wind
    shoulder[0]+=release*9
    fists=[[30,-44-rise*wind],[39,-52-rise*wind]]
    if (limb==='heel' || limb==='knee') {
      feet[0]=mix(feet[0],[limb==='heel'?68:38,-height],release)
    } else {
      fists[0]=mix(fists[0],[64,-height],release)
      if (limb==='palm') fists[1]=mix(fists[1],[61,-height-12],release)
    }
    fists=fists.map((f,i)=>mix(f,[10+i*13,-54],smooth((a.frame-m.startup-22)/13)))
  }
  if (p.thrown?.grip) {
    const [,rise,turn]=throws[p.thrown.style]
    const t=1-p.thrown.grip/20
    angle=turn*smooth(t)
    lift=rise*Math.sin(t*Math.PI*.76)
    fists=[[-19,-31],[27,-47]]
    feet=[[-25,-10],[16,-5]]
  } else if (p.thrown?.style) {
    angle=throws[p.thrown.style][2]-(p.vy+14)*.13
    lift=throws[p.thrown.style][1]*.68*clamp(-p.vy/14)
    fists=[[-29,-53],[30,-43]]
  } else if (p.dizzy) {
    shoulder[0]=8*Math.sin(tick*.21)+2*Math.sin(tick*1.7)
    shoulder[1]+=6+idle*3
    fists=[[-13,-23],[16,-20]]
  } else if (p.dance) {
    // Two rocking steps, alternating knee lifts and a double fist pump.
    const beat=tick*Math.PI/30
    const sway=Math.sin(beat), bounce=Math.abs(sway)
    const pump=(1-Math.cos(beat*2))*.5
    const both=(1-Math.cos(beat*.5))*.5
    pelvis=[8*sway,-31-5*bounce]
    shoulder=[-6*sway,-55-6*bounce]
    fists=[-1,1].map(side=>{
      const up=pump*(both+(1-both)*Math.max(0,side*sway))
      return [shoulder[0]+side*(26-9*up),shoulder[1]+9-40*up]
    })
    feet=[-1,1].map(side=>{
      const step=Math.max(0,-side*sway)
      return [side*(16+10*step),-21*step]
    })
  } else if (p.victory && !a) {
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
    const t=1-p.breakTime/18
    const burst=Math.sin(Math.PI*t)
    if (p.breakerPose==='burst') {
      const spread=smooth(t*3)*(1-smooth((t-.55)/.45))
      fists=[mix([17,-58],[-39,-59],spread),mix([5,-49],[56,-50],spread)]
      feet[1]=[18+burst*14,-burst*22]
      shoulder[1]+=9*(1-spread)
    } else {
      angle=-burst*.61
      fists=[[-22,-42],[16,-38]]
      feet[1]=[26,-burst*13]
    }
  } else if (p.down || (p.defeat && !p.juggle)) {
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
  if (p.victory && !a && isBoss(p.color)) {
    head[0]=shoulder[0]*1.5
    head[1]=shoulder[1]+(shoulder[1]+36)*.5
  }
  const world=([x,y])=>{
    const [u,v]=turn([x,y+37],angle)
    return [p.x+u*p.facing,p.y+v-37-lift]
  }
  const arms=fists.map((end,i)=>{
    const start=i?shoulder:[shoulder[0]-7,shoulder[1]+2]
    if (p.victory && !a && !isBoss(p.color)) {
      const t=smooth(p.victory/28),dir=i?1:-1
      return [[dir*6,shoulder[1]],[dir*(19+11*t),-49-12*t],end].map(world)
    }
    const joint=strikingJoint && !limb.leg && limb.index===i?strikingJoint:bend(start,end,16,end[0]<start[0]?-1:1)
    return [start,joint,end].map(world)
  })
  const legs=feet.map((end,i)=>{
    const knee=strikingJoint && limb.leg && limb.index===i?strikingJoint:bend(pelvis,end,21,-1)
    return [pelvis,knee,end].map(world)
  })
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
