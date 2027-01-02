import { rgbGradient } from './projectiles.js'
import { fatalDuration } from '../server/combat/moves.js'

// A frame-addressable cutscene. Every client draws the same pose and debris
// directly from the match clock, including after skipped network snapshots.
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=x=>clamp(x)**2*(3-2*clamp(x))
const mix=(a,b,t)=>a+(b-a)*t
const tau=Math.PI*2
const ice='#93e7ff',bone='#fff8da'
const prism=['#ff424d','#ff962c','#ffe435','#38e99c','#4a9bff','#bf73ff']
const floor=390

function stroke(c,color,w,...points) {
  c.beginPath()
  for (const [i,[x,y]] of points.entries()) i?c.lineTo(x,y):c.moveTo(x,y)
  c.strokeStyle=color
  c.lineWidth=w
  c.stroke()
}
function orb(c,x,y,r,color) {
  c.beginPath()
  c.arc(x,y,r,0,tau)
  c.fillStyle=color
  c.fill()
}
function glow(c,x,y,r,color) {
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,color)
  g.addColorStop(1,'transparent')
  orb(c,x,y,r,g)
}
function polygon(c,color,...pts) {
  c.beginPath()
  pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y))
  c.closePath()
  c.fillStyle=color
  c.fill()
}
// Local artwork spans 120 units from the shoulder to the flash.
export function drawScattergun(c,origin,muzzle,flash=false,tick=null) {
  const dx=muzzle[0]-origin[0],dy=muzzle[1]-origin[1]
  const size=Math.hypot(dx,dy)/120
  c.save()
  c.translate(...origin)
  c.rotate(Math.atan2(dy,dx))
  c.scale(size,size)
  const ink='#101624'
  polygon(c,ink,[-6,-8],[28,-8],[48,1],[36,25],[25,24],[27,10],[-6,18])
  const rgb=tick===null?null:rgbGradient(c,tick,0,0,120,0)
  polygon(c,rgb || '#a34a21',[-2,-4],[26,-4],[36,1],[1,12])
  polygon(c,'#f59e42',[0,-4],[25,-4],[29,0],[0,2])
  c.fillStyle=ink
  c.fillRect(29,-12,91,16)
  c.fillRect(33,0,69,12)
  c.fillStyle='#8798af'
  c.fillRect(34,-9,83,4)
  c.fillStyle='#354158'
  c.fillRect(34,-4,27,12)
  c.fillStyle=rgb || '#ff922e'
  c.fillRect(39,-2,15,4)
  c.fillRect(66,1,29,9)
  c.fillRect(111,-16,6,5)
  c.fillStyle='#612612'
  for(let x=70;x<95;x+=6) c.fillRect(x,2,2,8)
  if (flash) {
    glow(c,126,-5,40,'#ff982a')
    polygon(c,'#fff2a3',[118,-5],[132,-23],[130,-10],[165,-6],[129,0],[134,13])
  }
  c.restore()
}
function skull(c,x,y) {
  orb(c,x,y-4,23,bone)
  c.fillStyle=bone
  c.fillRect(x-14,y+6,28,17)
  for (const side of [-1,1]) orb(c,x+side*9,y,7,'#111827')
  polygon(c,'#111827',[x,y+5],[x-4,y+11],[x+4,y+11])
  for(let i=-1;i<=1;i++) stroke(c,'#111827',2,[x+i*7,y+16],[x+i*7,y+23])
}
function ribs(c,x,y) {
  stroke(c,bone,6,[x,y-27],[x,y+28])
  for(let i=0;i<5;i++) {
    const w=21-Math.abs(i-2)*2,h=y-25+i*10
    stroke(c,bone,5,[x-w,h+7],[x-w+4,h+1],[x,h-1],[x+w-4,h+1],[x+w,h+7])
  }
}
function head(c,x,y,color,dir=1) {
  orb(c,x,y,29,'#d4e2ff')
  orb(c,x,y,27,'#090e1b')
  orb(c,x,y,23,color)
  stroke(c,'#10192a',9,[x+dir*4,y-4],[x+dir*18,y+2])
  stroke(c,'white',4,[x+dir*4,y-4],[x+dir*18,y+2])
}
function limb(c,color,w,...pts) {
  stroke(c,'#b9c9df',w+7,...pts)
  stroke(c,'#070b16',w+5,...pts)
  stroke(c,color,w,...pts)
}
function flames(c,x,y,t,size=1) {
  glow(c,x,y,85*size,'#ff781aaa')
  for(let i=0;i<30;i++){
    const u=(i*.347+t*.027)%1
    orb(c,x+size*(Math.sin(i*14)*24*(1-u)+8*Math.sin(i+u*7)),y-size*u*85,
      size*(1-u)*14,i%4===0?'#fff59a':i%2?'#ff7a17':'#ffce3d')
  }
}

// All joints are in local coordinates relative to the feet. Individual
// segments can follow separate transforms while keeping the cut lines aligned.
function actor(c,x,dir,color,t,opt={}) {
  const {lean=0,reach=0,raise=0,kick=0,split=0,crouch=0}=opt
  const ink=opt.skeleton?bone:color
  const w=opt.skeleton?9:20
  c.save()
  c.translate(x,floor+(opt.dy || 0))
  c.scale(dir,1)
  c.globalAlpha*=opt.opacity ?? 1
  const hip=[0,-88+crouch],neck=[lean,-150+crouch+2*Math.sin(t*.09)]
  if (!opt.noLegs) {
    const legColor=opt.frozen?ice:ink
    limb(c,legColor,w+2,hip,[-29,-50+crouch],[-45,0])
    limb(c,legColor,w+2,hip,[31+kick*28,-50+crouch-kick*30],[42+kick*76,-kick*89])
    if (opt.frozen) {
      for(let i=0;i<7;i++) {
        const u=(i-3)*15
        polygon(c,i%2?'#81dfffcc':'#ceeefdcc',[u-18,7],[u,-107+Math.abs(u)*1.2],[u+16,7])
        stroke(c,'#ecfeff',2,[u-10,-4],[u,-74+Math.abs(u)])
      }
    }
  }
  if (!opt.noTop) {
    c.translate(opt.tx || 0,opt.ty || 0)
    c.translate(0,-90)
    c.rotate(split)
    c.translate(0,90)
    const [a,b]=neck
    const hand=opt.hand || [a+47+reach*59,b+32-raise*65]
    const elbow=[(a+hand[0])/2-7,(b+hand[1])/2+29*(1-Math.abs(reach))]
    limb(c,ink,w-2,neck,[a-36,b+42],[a-12,b+56])
    limb(c,ink,w+7,hip,neck,[a,-169+crouch])
    if (opt.ribs || opt.skeleton) ribs(c,a*.55,b+36)
    if (!opt.armGone) limb(c,ink,w-2,neck,elbow,hand)
    if (!opt.noHead) {
      const hx=a+5,hy=b-34
      if (opt.flame) flames(c,hx,hy,t)
      if (opt.skull || opt.skeleton) skull(c,hx,hy)
      else head(c,hx,hy,ink)
    }
  }
  c.restore()
}

// Fragment trajectories use a constant downward acceleration and deterministic
// launch angles. Sparks are bright geometric chips, never liquid.
function burst(c,x,y,age,colors,n=40,force=1) {
  if (age<0 || age>85) return
  c.save()
  c.globalAlpha*=1-ease((age-35)/50)
  if (age<10) glow(c,x,y,120-age*8,'#ffffffe0')
  for(let i=0;i<n;i++) {
    const a=i*2.4, speed=force*(2+(i*37%17)*.54)
    const u=x+Math.cos(a)*speed*age,v=y+(Math.sin(a)*speed-4)*age+.14*age*age
    if (v>floor+6) continue
    c.save()
    c.translate(u,v)
    c.rotate(a+age*.13)
    c.fillStyle=colors[i%colors.length]
    c.fillRect(-3,-2,4+(i%7)*2,3+i%6)
    c.restore()
  }
  c.restore()
}

function flyingHead(c,x,y,color,age,vx,vy) {
  const h=y+vy*age+.15*age*age
  if (age<0 || h>floor+45) return
  c.save()
  c.translate(x+vx*age,h)
  c.rotate(.14*age*Math.sign(vx))
  head(c,0,0,color,-1)
  c.restore()
}

function stage(c,t,color) {
  c.fillStyle='#000'
  c.fillRect(0,0,900,500)
  c.save()
  c.globalAlpha=ease((t-5)/22)
  glow(c,460,325,335,'#26334d')
  if (color==='ultimate') {
    for(const [i,tint] of ['#ff283645','#12da5045','#246bff45'].entries())
      glow(c,450+130*Math.sin(t/70+i*tau/3),398,260,tint)
  } else glow(c,445,398,260,color+'45')
  const horizon=c.createLinearGradient(0,0,900,0)
  horizon.addColorStop(0,'transparent')
  horizon.addColorStop(.5,'#bacbe6')
  horizon.addColorStop(1,'transparent')
  stroke(c,horizon,2,[50,floor+12],[850,floor+12])
  for(let i=0;i<70;i++) {
    const y=(i*43-t*.19+500)%410
    orb(c,45+(i*187%805)+5*Math.sin(t*.02+i),y,i%3*.62,'#ffffff55')
  }
  c.restore()
}

export function renderFatal(c,g,drawFighter,paint,image) {
  const p=g.fighters.find(f=>f.id===g.fatal.actor)
  const q=g.fighters.find(f=>f.id===g.fatal.target)
  const t=g.phase==='fatal'?fatalDuration-g.remaining:fatalDuration
  const color=p.color==='black'?'#56647f':p.hex
  c.lineCap=c.lineJoin='round'
  stage(c,t,p.color==='ultimate'?'ultimate':color)
  if (g.phase!=='fatal') {
    const age=p.victory
    const display=(g.fighters.length===2 && p.username) || 'Team '+g.winner
    c.textAlign='center'
    c.fillStyle='#f8fafc'
    c.font='bold 24px Arial'
    c.fillText(display+' won the game',450,71,780)
    c.save()
    c.globalAlpha=ease((age-12)/14)
    c.font='italic 1000 86px Arial Black, Arial'
    c.strokeStyle='#dfeaff'
    c.lineWidth=3
    const title='FATAL ERROR'
    c.strokeText(title,450,162,800)
    c.fillStyle=paint(c,p,140,85,620,0)
    c.fillText(title,450,162,800)
    c.restore()
    const winners=g.fighters.filter(f=>f.victory)
    winners.forEach((f,i)=>{
      c.save()
      c.translate(winners.length===1?450:355+190*i,388)
      c.scale(2.2,2.2)
      drawFighter(c,g,{...f,x:0,y:0,facing:i?-1:1},false)
      c.restore()
    })
    return
  }
  c.save()
  c.globalAlpha=ease((t-6)/18)*(1-ease((t-278)/22))
  if (p.x>q.x) { c.translate(900,0); c.scale(-1,1) }
  const A=paint(c,p,0,-210,0,210),B=paint(c,q,0,-210,0,210)
  const phase=(a,b)=>ease((t-a)/(b-a))
  const pulse=(a,b,d)=>phase(a,b)-phase(b,d)
  const hero=(x,opt={},dir=1,shade=A)=>actor(c,x,dir,shade,t,opt)
  const foe=(opt={})=>actor(c,560,-1,B,t,{lean:6*Math.sin(t*.08),...opt})
  const sparks=(x,y,at,colors=[color,'#fff'],n,force)=>burst(c,x,y,t-at,colors,n,force)
  const dash=(from,to,at,shade=color)=>{
    const x=mix(from,to,phase(at,at+17))
    if(t>=at && t<at+30) for(let i=0;i<8;i++){
      const y=242+i*15
      stroke(c,shade,2+i%3,[mix(from,x,phase(at+11,at+30)),y],[x,y])
    }
    return x
  }
  const step=phase(30,83)
  const recoil=pulse(88,102,135)
  const scatter=[B,'#c6d6e7','#687998']
  if (g.fatal.stage) {
    stageFatal(c,t,g.fatal.stage,A,B,image)
    c.restore()
    return
  }
  if (p.color==='ultimate') {
    const rgb=['#ff3030','#13ee58','#346cff']
    const ink=rgbGradient(c,t,0,-190,0,190)
    if (g.fatal.variant!==2) {
      // Channel Collapse: pull the three silhouettes apart, then recombine.
      const split=phase(52,112)-phase(155,192)
      hero(225,{reach:pulse(25,55,215),raise:phase(112,155)},1,ink)
      if (t<52) foe()
      for (const [i,tint] of rgb.entries()) {
        const x=584+(i-1)*136*split,y=300-(i===1?116:22)*split
        if (t>=52 && t<192) {
          actor(c,x,-1,tint,t,{dy:y-300,lean:(i-1)*28*split})
          stroke(c,tint,5,[300,262],[x,y])
        }
        sparks(584,300,192,[tint,'#fff'],36,1.4)
      }
      if(t>=192 && t<230) {
        glow(c,584,300,250*(1-phase(192,230)),'#fff')
        orb(c,584,300,85*(1-phase(192,215)),'#fff')
      }
    } else {
      // Pocket Universe: fold the arena into a marble and flick it into orbit.
      const fold=phase(42,125),flight=phase(156,225)
      const x=mix(560,342,fold)+301*flight,y=300-58*fold-139*flight-82*Math.sin(Math.PI*flight)
      const r=121-95*fold+39*flight
      hero(250,{reach:pulse(45,125,192),raise:pulse(130,157,194)},1,ink)
      c.save()
      c.translate(x,y)
      if (t>33) {
        orb(c,0,0,r+3,rgbGradient(c,t,-r,-r,2*r,2*r))
        orb(c,0,0,r,'#070c27')
        for(let i=0;i<46;i++){
          const a=i*2.4+t*.01,d=r*Math.sqrt(i/47)
          orb(c,d*Math.cos(a),d*Math.sin(a),1,rgb[i%3])
        }
      }
      c.rotate(phase(60,225)*tau*2)
      c.scale(r/121,r/121)
      c.translate(-560,-300)
      foe()
      c.restore()
      if(t>=225) for(let i=0;i<3;i++){
        c.save()
        c.translate(x,y)
        c.rotate(i*1.05+t*.018)
        c.beginPath()
        c.ellipse(0,0,104*phase(225,252),23,0,0,tau)
        c.strokeStyle=rgb[i]; c.lineWidth=3; c.stroke()
        c.restore()
      }
    }
    c.restore()
    return
  }
  if (g.fatal.variant===2) {
    alternateFatal(c,t,p.color,A,B)
    c.restore()
    return
  }
  switch (p.color) {
    case 'red': {
      const x=dash(309-122*step,687,88)
      const cut=phase(181,225)
      foe({ribs:t>=97,tx:cut*94,ty:cut*60,split:cut*1.92,hand:t>=97?[55,-71]:null})
      hero(x,{lean:recoil*34,reach:recoil+pulse(159,183,211),raise:pulse(142,166,190)},t>119?-1:1)
      sparks(552,269,98)
      if(t>=169 && t<202) {
        const u=phase(169,187)
        stroke(c,'#fa393e',9,[650,215],[650-213*u,215+129*u])
        stroke(c,'#fff',3,[650,215],[650-213*u,215+129*u])
      }
      sparks(555,291,181)
      break
    }
    case 'blue': {
      const freeze=phase(34,81),lift=phase(108,150),throwing=clamp((t-151)/64)
      hero(302+142*step,{hand:[101-25*lift-149*phase(147,173),-98-90*lift+63*throwing]})
      if (freeze>0 && t<115) stroke(c,ice,8,[388,294],[388+186*freeze,336])
      foe({frozen:freeze>.65,noTop:true})
      actor(c,560,-1,B,t,{noLegs:true,tx:lift*40+throwing*540,
        ty:-lift*72-throwing*290+throwing*throwing*515,split:throwing*5})
      sparks(560,320,71,[ice,'#ffffff'],60)
      sparks(560,286,120,[ice,'#c8f1ff'])
      break
    }
    case 'green': {
      hero(320,{lean:30*pulse(44,73,111)})
      foe({skull:t>=119,lean:-18*pulse(106,119,158)})
      for(let i=0;i<27;i++) {
        const u=(t-64-i*.95)/43
        if(u>=0 && u<1) orb(c,363+193*u,210-205*u*(1-u)+7*Math.sin(i),5+i%5,i%2?'#a3e635':'#43e16d')
      }
      sparks(555,206,110,['#e5ff60','#4df356'],60,.65)
      for(let i=0;i<12;i++) {
        const age=t-117-i*4
        if (age>0 && age<44) orb(c,537+i*3,219+age*age*.078,3,'#a3e635')
      }
      break
    }
    case 'black': {
      const take=phase(74,96),back=phase(104,156),toss=phase(173,197)
      const x=297+162*phase(64,90)-160*back
      const hx=mix(x+94-back*144,559,toss),hy=204-back*59+toss*123
      const wind=phase(65,91),release=phase(164,182)
      const palm=[mix(60,84-back*144,wind),mix(-120,-171-back*59,wind)]
      const hand=[mix(palm[0],101,release),mix(palm[1],-123,release)]
      if (t<92) {
        const charge=phase(20,62)
        glow(c,x+hand[0],floor+hand[1],35+charge*95,'#b08fff99')
        orb(c,x+hand[0],floor+hand[1],6+charge*28,'#020617')
      }
      hero(x,{hand,lean:take*12})
      if(t<197) foe({noHead:t>=91})
      if (t>=91 && t<197) {
        glow(c,hx,hy,44+back*32,'#b698ff88')
        head(c,hx,hy,B,-1)
      }
      sparks(550,207,91,['#b8a0ff','#fff'])
      sparks(558,273,196,scatter,150,1.4)
      break
    }
    case 'white': {
      const cover=phase(51,108)-phase(154,213)
      hero(320,{hand:[83,-221+cover*175],crouch:45*cover})
      foe({skeleton:t>125})
      c.fillStyle='#fff'
      c.fillRect(400,-8,333,420*cover)
      stroke(c,'#8997af',8,[395,420*cover-8],[738,420*cover-8])
      if(t>79 && t<179) glow(c,560,255,281,'#ffffff55')
      break
    }
    case 'purple': {
      const x=dash(270,702,71)
      const drop=phase(85,124)
      foe({noLegs:t>=85,dy:86*drop,noHead:t>=184,lean:-8*drop})
      if(t>=85) for (const d of [-1,1]) {
        limb(c,B,20,[560+d*9,308+drop*74],[560+d*34,358+drop*22],[560+d*(47+drop*28),389])
      }
      hero(x-32*phase(131,177),{crouch:59*pulse(56,79,108),kick:pulse(156,184,215)},t>102?-1:1)
      sparks(560,352,84)
      sparks(556,292,184)
      flyingHead(c,556,292,B,t-184,-9,-10)
      break
    }
    case 'yellow': {
      const take=phase(57,98),release=phase(151,178),burn=phase(178,231)
      hero(301,{hand:[26+take*18+release*54,-182-take*48+release*114],flame:t>=86,skull:t>=86})
      if (t>=86 && t<145) flyingHead(c,326,180,A,t-86,-5,-5)
      if(t>91 && t<179) {
        const x=355+release*200,y=191+release*72
        flames(c,x,y,t,.65)
        orb(c,x,y,4+20*phase(99,147),'#fff799')
      }
      foe({opacity:1-burn,dy:55*burn})
      if(t>=175 && t<235) for(let i=0;i<5;i++) flames(c,534+i*13,369-90*Math.sin(i)-42*burn,t+i,.9)
      sparks(556,245,182,['#fb923c','#fcef83','#9ca3af'],95)
      for(let i=0;i<75;i++) orb(c,501+(i*43)%118,388-(i%5)*burn,(2+i%5)*burn,i%2?'#808899':'#484e5b')
      break
    }
    case 'orange': {
      const second=phase(124,179),kick=pulse(90,96,118)+pulse(183,189,215)
      hero(285,{hand:[76-19*kick,-130-42*second],lean:-20*kick})
      if(t<96) foe()
      const age=t-96,hy=205-age*5.1+.055*age*age
      if(age>=0 && t<189) head(c,555,hy,B,-1)
      const muzzle=[432-19*kick,253-98*second]
      drawScattergun(c,[300-19*kick,267-28*second],muzzle,Math.abs(t-96)<4 || Math.abs(t-189)<4)
      for(const at of [96,189]) if(t>=at-6 && t<at+5) {
        glow(c,...muzzle,63,'#ffb539')
        for(let i=-2;i<=2;i++) stroke(c,'#ffdc83',3,muzzle,[560,(at===96?269:206)+14*i])
      }
      sparks(554,282,96,scatter,95)
      sparks(555,207,189,scatter,58)
      break
    }
    case 'gray': {
      const expand=phase(110,166),age=Math.max(0,t-155)
      hero(307+157*step-184*phase(82,131),{reach:pulse(47,78,110)})
      if (t<155) foe()
      else {
        const drop=ease((age-33)/26)
        limb(c,B,27,[560-30*drop,242+135*drop],[560+30*drop,303+77*drop])
        for(const d of [-1,1]) for(const leg of [0,1]){
          const x=560+d*(20+age*(leg?3:5)),y=Math.min(380,245+leg*59-5*age+.14*age*age)
          limb(c,B,19,[x,y],[x+28*d,y+12*Math.cos(age*.2)],[x+59*d,y-9])
        }
        flyingHead(c,555,205,B,age,1,-8)
      }
      if(t>=76 && t<215) {
        for(let i=0;i<12;i++) {
          const a=tau*i/12,u=Math.cos(a),v=Math.sin(a),r=23+88*expand
          polygon(c,i%2?'#dde5f1':'#899bb2',[560+u*9-v*11,269+v*9+u*11],
            [560+u*r,269+v*r],[560+u*9+v*11,269+v*9-u*11])
        }
        orb(c,560,269,23,'#374151')
        orb(c,560,269,8,'#fff')
      }
      sparks(560,269,155,['#a9bed1','#fff'])
      break
    }
    case 'brown': {
      const x=dash(295,666,61)
      const copy=q.color==='brown'?(p.hex==='#451a03'?'#92400e':'#451a03'):B
      const punch=pulse(148,174,206)
      foe({noHead:t>=171})
      hero(x,{hand:[94,-82-punch*146],crouch:36*pulse(121,148,168)},t>88?-1:1,t>=72 && t<225?copy:A)
      sparks(557,251,72,[copy,'#fff'])
      sparks(659,254,225,[A,'#ffe0a6'])
      sparks(555,205,171,scatter)
      flyingHead(c,555,205,B,t-171,-3,-7.5)
      break
    }
    case 'pink': {
      const x=305+144*step-78*phase(94,131),swing=phase(147,191)
      const hand=[93-51*phase(91,120)+45*swing,-111-42*swing]
      hero(x,{hand})
      foe({armGone:t>=88,noHead:t>=177})
      if(t>=88) {
        const a=.95-3.1*phase(89,129)+2.55*swing,u=x+hand[0],v=floor+hand[1]
        limb(c,B,18,[u,v],[u+51*Math.cos(a),v+51*Math.sin(a)],[u+116*Math.cos(a),v+116*Math.sin(a)])
      }
      sparks(496,269,88)
      sparks(552,206,177)
      flyingHead(c,552,206,B,t-177,8,-7)
      break
    }
    case 'transparent': {
      const fade=phase(75,165)
      hero(dash(291,696,51),{opacity:.62},t>88?-1:1)
      foe({opacity:1-fade,dy:-45*fade})
      for(let i=0;i<72;i++){
        const u=phase(85+i,179+i)
        if(u>0 && u<1) orb(c,554+Math.sin(i*97)*(36+u*141),363-i*2-u*220,6*(1-u),'#d9f3ff')
      }
      break
    }
    case 'monochrome': {
      const squeeze=phase(106,179)
      hero(321,{reach:phase(49,90)})
      c.save()
      c.translate(560,279)
      c.scale(1-squeeze,1-squeeze)
      c.translate(-560,-279)
      if(squeeze<1) actor(c,560,-1,t>85?'#9ca3af':B,t)
      c.restore()
      for(let i=0;i<6;i++) {
        const w=(112+i*9)*(1-squeeze)
        c.strokeStyle=i%2?'#fff':'#64748b'
        c.lineWidth=2
        if (t>46+6*i && w>0) c.strokeRect(560-w,279-w,w*2,w*2)
      }
      sparks(560,279,179,['#fff','#808b9e'],100)
      break
    }
    case 'rainbow': {
      hero(291,{raise:phase(28,86)})
      foe({opacity:1-phase(123,166)})
      for(let i=0;i<6;i++) {
        const r=phase(83+i*5,133+i*5)-phase(178,234)
        if(r>0) stroke(c,prism[i],9,[341,211+i*5],[341+441*r,94+60*i])
      }
      sparks(560,247,146,prism,143,1.3)
      break
    }
  }
  c.restore()
}

// The second set uses the same five-second simulation clock and mirrored stage.
function alternateFatal(c,t,kind,A,B) {
  const phase=(a,b)=>ease((t-a)/(b-a))
  const pulse=(a,b,d)=>phase(a,b)-phase(b,d)
  const hero=(x,opt={})=>actor(c,x,1,A,t,opt)
  const victim=(opt={})=>actor(c,560,-1,B,t,opt)
  const chips=(x,y,start,n=55)=>burst(c,x,y,t-start,[B,bone,'#e34862'],n)
  const transform=(x,y,angle,sx,sy,draw)=>{
    c.save()
    c.translate(x,y)
    c.rotate(angle)
    c.scale(sx,sy)
    draw()
    c.restore()
  }
  const fall=(start,opts={})=>{
    const u=phase(start,start+32)
    transform(560,floor,u*1.47,1,1,()=>actor(c,0,-1,B,t,{...opts,dy:-floor}))
  }
  const heart=(x,y)=>{
    const beat=1+.12*Math.sin(t*.4)
    transform(x,y,0,beat,beat,()=>{
      glow(c,0,0,40,'#ff225599')
      for(const d of [-1,1]) orb(c,d*7,-5,9,'#fc3156')
      polygon(c,'#fc3156',[-16,-3],[16,-3],[0,17])
      orb(c,-8,-8,3,'#ffa2b7')
    })
  }
  const approach=310+139*phase(26,78)
  switch(kind) {
    case 'red': {
      const cut=phase(145,172),open=phase(171,224)
      for(const d of [-1,1]) transform(560+d*80*open,390,-d*1.45*open,1,1,()=>{
        c.beginPath(); c.rect(d<0?-130:0,-260,130,300); c.clip()
        actor(c,0,-1,B,t,{dy:-390})
        if(t>=92) orb(c,-5,-184,15,'#030510')
      })
      const x=310+137*phase(100,140)
      hero(x,{hand:[100,-184+100*phase(95,123)-138*phase(123,145)+149*cut],crouch:50*cut})
      if(t>43 && t<116) {
        const u=410+370*phase(68,113)
        flames(c,u,206,t,.65);orb(c,u,206,14,'#ffeb80')
      }
      chips(555,206,92)
      if(t>=141 && t<184) {
        stroke(c,'#ff4028',16,[560,138],[560,141+247*cut])
        stroke(c,'#fff4af',4,[560,138],[560,141+247*cut])
      }
      chips(560,295,172)
      break
    }
    case 'blue': {
      const freeze=phase(52,119),upper=pulse(148,177,222)
      hero(approach,{crouch:26*pulse(120,148,175),hand:[100,-111-126*upper]})
      if(t<170) {
        victim({opacity:1-freeze})
        c.save(); c.globalAlpha=freeze
        for(const [y,r] of [[338,54],[260,40],[200,29]]) orb(c,560,y,r,'#e3f8ff')
        for(const d of [-1,1]) {
          stroke(c,'#975333',6,[560+d*34,260],[560+d*76,229])
          orb(c,560+d*11,194,4,'#142035')
        }
        polygon(c,'#fb8526',[560,201],[560,210],[522,209])
        for(let i=0;i<3;i++) orb(c,555,240+i*19,5,'#142035')
        stroke(c,'#2898fa',12,[532,225],[590,225],[600,254])
        c.restore()
      }
      for(let i=0;i<3;i++) burst(c,560,195+i*75,t-170,[ice,'white','#3aaaff'],62,1.2)
      break
    }
    case 'green': {
      const drain=phase(83,216),lift=pulse(70,101,230)
      fall(223,{dy:-38*lift,opacity:1-drain})
      if(drain) {
        c.save();c.globalAlpha=drain
        transform(560,390-38*lift,1.45*phase(223,251),1-.34*drain,1-.21*drain,
          ()=>actor(c,0,-1,bone,t,{skeleton:true,dy:-390}))
        c.restore()
      }
      hero(approach,{hand:[109,-162-38*lift+44*phase(215,245)]})
      if(t>76 && t<225) for(let i=0;i<28;i++) {
        const u=(t*.018+i/28)%1,x=550-103*u,y=249-42*Math.sin(u*Math.PI)+13*Math.sin(i+t*.1)
        glow(c,x,y,19,'#36ff85');orb(c,x,y,3,'#cdffb8')
      }
      glow(c,447,265,105,'#3aff8688')
      stroke(c,'#10271b',11,[388,130],[504,130])
      stroke(c,'#62ff94',7,[388,130],[400+104*drain,130])
      break
    }
    case 'black': {
      const pull=phase(197,233),jab=Math.sin(t*.85)
      fall(208)
      const holes=Math.floor(20*phase(69,171))
      for(let i=0;i<holes && t<212;i++) orb(c,553+i*13%15,228+i*23%86,6,'#000')
      const hit=t>65 && t<174
      const x=approach-48*pull,hx=x+(hit?82+30*jab:110-48*pull),hy=hit?260+43*Math.sin(t*.21):259-92*pull
      if(hit) {
        limb(c,A,16,[435,242],[466,284],[529-27*jab,276-32*Math.sin(t*.21)])
        if(jab>.6) glow(c,hx,hy,28,'#fff')
      }
      hero(x,{hand:[hx-x,hy-floor]})
      chips(560,257,198)
      if(t>=198) heart(hx,hy-12)
      break
    }
    case 'white': {
      const pull=phase(85,124),x=approach-96*pull
      if(t<206) victim({noHead:t>=86})
      hero(x,{hand:[103,-170-61*pull]})
      if(t>=86) {
        const hx=x+103,hy=204-61*pull
        for(let i=0;i<11;i++) orb(c,hx+7*Math.sin(i*.41+t*.1),hy+24+i*8,6,bone)
        head(c,hx,hy,B,-1);skull(c,hx,hy)
      }
      chips(554,218,86)
      for(let i=0;i<3;i++) {
        const u=phase(143+i*16,174+i*16)
        if(u>0 && u<1) {
          const bx=365+195*u,by=268+i*17
          glow(c,bx,by,43,'#fff');orb(c,bx,by,12,'white')
        }
        chips(560,268+i*17,174+i*16,i===2?112:19)
      }
      break
    }
    case 'purple': {
      const pull=phase(86,117),stab=phase(132,153),kick=pulse(180,202,232)
      const x=550-69*pull+70*stab,y=273-70*stab
      fall(201,{ribs:t>=65})
      hero(approach,{kick,hand:[x-approach-35*phase(155,179),y-floor+79*phase(155,179)]})
      if(t>=86 && t<211) for(const d of [-1,1])
        stroke(c,bone,6,[x-29,y+d*14],[x-10,y+d*10],[x+9,y+d*6])
      chips(552,270,86);chips(552,204,153,27);chips(680,386,231)
      break
    }
    case 'yellow': {
      const hook=phase(49,86),pull=phase(109,168)
      const x=338+217*hook-170*pull
      hero(270,{hand:[68,-180+46*pull]})
      transform(560,390,0,1+pull*.7,1-.94*pull,()=>actor(c,0,-1,B,t,{dy:-390}))
      if(t>=109) actor(c,x,-1,bone,t,{skeleton:true,opacity:phase(109,128),dy:-20*Math.sin(pull*Math.PI)})
      stroke(c,'#d99422',6,[338,210+46*pull],[x,206])
      polygon(c,'#ffea8d',[x-15,196],[x+18,206],[x-15,216])
      chips(554,206,86);chips(560,375,164)
      break
    }
    case 'orange': {
      const insert=phase(114,162),x=310+138*insert
      const recoil=pulse(75,78,90)+pulse(190,194,210)
      fall(206,{noHead:t>=191})
      if(t>=76 && t<210) orb(c,560,277,19,'#050811')
      const hand=[x+27+71*insert-15*recoil,277+72*insert]
      hero(x,{hand:[hand[0]-x,hand[1]-390]})
      drawScattergun(c,hand,[x+164-53*insert-16*recoil,277-9*insert],recoil>.45)
      chips(560,277,76);chips(560,210,191)
      flyingHead(c,555,206,B,t-191,4,-10)
      break
    }
    case 'gray': {
      const wind=pulse(38,103,225),age=Math.min(t,205)
      hero(300,{raise:wind})
      if(t<101) victim({dy:-78*wind,split:wind*.65})
      if(wind) for(let i=0;i<29;i++) {
        const a=t*.19+i*.8,r=(38+i*5)*wind
        c.beginPath()
        c.ellipse(560,381-i*10,r,15,.04*Math.sin(i),a,a+4)
        c.strokeStyle=i%2?'#e3f3ff88':'#a6b7da66';c.lineWidth=5;c.stroke()
      }
      chips(560,212,101)
      if(t>=101) for(let i=0;i<31;i++) {
        const a=age*.13+i*2.4,r=60+i*43%106
        const x=560+r*Math.cos(a),y=Math.min(380,120+i*59%182+26*Math.sin(a)+.24*Math.max(0,t-205)**2)
        transform(x,y,age*.21+i,1,1,()=>{
          if(i===0) heart(0,0)
          else if(i===1) {
            for(let j=0;j<9;j++) orb(c,j%3*10-10,Math.floor(j/3)*8-8,8,j%2?'#ffa6b9':'#de6286')
          } else if(i===2) skull(c,0,0)
          else {
            stroke(c,i%3?bone:B,i%3?6:14,[-12,0],[12,0])
            for(const d of [-1,1]) orb(c,d*12,0,5,bone)
          }
        })
      }
      break
    }
    case 'brown': {
      const merge=phase(45,98),lift=phase(142,188)
      hero(300+260*merge,{opacity:1-merge})
      victim({noHead:t>=142,armGone:t>=110})
      glow(c,560,251,132,'rgba(233,151,71,'+pulse(75,98,125)+')')
      if(t>=110) {
        const x=555-89*lift,y=206-68*lift
        limb(c,B,18,[560,242],[510,237-47*lift],[x,y+16])
        if(t>=142) {
          head(c,555,206,A)
          head(c,x,y,B,-1)
        }
      }
      chips(555,208,142,24)
      break
    }
    case 'pink': {
      const grip=phase(55,94),tear=phase(117,158),slam=phase(183,205)
      const tug=Math.sin(t*.45)*6*pulse(88,107,137)
      const gap=100+99*tear+tug
      for(const d of [-1,1]) {
        const x=560+d*gap
        const handY=284+102*grip-112*tear+101*slam
        actor(c,x,-d,A,t,{opacity:d===1?phase(33,66):1,hand:[55,handY-floor],crouch:44*grip-41*tear+43*slam})
        if(t<205) transform(x-d*55,390-112*tear+101*slam,-d*1.5*slam,1,1,()=>{
          c.translate(-45*d,0)
          c.beginPath();c.rect(d<0?-120:0,-240,120,270);c.clip()
          actor(c,0,-1,B,t,{dy:-390})
        })
        chips(x-d*100,378,205,103)
      }
      burst(c,660,265,t-37,['#fe67b8','white'],48,.6)
      chips(560,279,118)
      break
    }
    case 'transparent': {
      const size=1+1.29*phase(32,100),up=pulse(94,144,170),down=phase(163,170)
      const footY=390-257*up
      transform(560,390,0,1+1.35*down,1-.96*down,()=>actor(c,0,-1,B,t,{dy:-390}))
      c.save()
      c.globalAlpha=.8
      transform(326,390,0,size,size,()=>actor(c,0,1,A,t,{noLegs:true,dy:-390,crouch:49*phase(32,100)}))
      const hip=[326,390-size*(88-49*phase(32,100))]
      limb(c,A,22*size,hip,[261,319],[213,390])
      limb(c,A,22*size,hip,[410+28*up,316-215*up],[540,footY-25],[605,footY-25])
      c.restore()
      chips(564,389,170,90)
      break
    }
    case 'monochrome': {
      const morph=pulse(35,80,255)
      const bear=phase(35,80)-phase(211,252)
      const maul=pulse(89,112,207)
      const lunge=maul*Math.sin(t*.28)
      hero(approach,{opacity:1-bear,crouch:42*morph})
      fall(164,{lean:lunge*17})
      if(bear>0) transform(approach-60,390,0,bear,bear,()=>{
        const fur='#414859',snout='#acb4bc'
        const hx=99+28*maul+19*lunge,hy=-192+40*maul+16*lunge
        for(const d of [-1,1]) limb(c,fur,43,[0,-99],[48*d,-53],[56*d,0])
        orb(c,0,-118,85,fur);orb(c,25,-115,57,'#626c7c')
        limb(c,fur,62,[0,-155],[hx,hy])
        for(const d of [-1,1]) orb(c,hx+d*31,hy-34,16,fur)
        orb(c,hx,hy,51,fur);orb(c,hx+34,hy+15,27,snout);orb(c,hx+52,hy+6,11,'#05070c')
        orb(c,hx+23,hy-14,5,'#fff')
        for(const d of [-1,1]) {
          const y=-120+59*lunge*d,x=129+48*maul
          limb(c,fur,31,[d*28,-150],[78,y-22],[x,y])
          for(let i=-1;i<=1;i++) polygon(c,bone,[x,y+i*9-4],[x+24,y+i*9+9],[x,y+i*9+4])
        }
      })
      for(let i=0;i<5;i++) chips(559,223+i*22,96+i*18,24)
      break
    }
    case 'rainbow': {
      // Reverse the beam and the same fragment trajectories before the throw.
      const clock=t<113?t:226-t
      const beam=ease((clock-33)/31)
      const grab=phase(167,195),flight=phase(196,227),slide=phase(240,282)
      hero(300+150*grab,{hand:[92+18*grab,-133-36*grab+51*flight]})
      if(clock>=82) burst(c,560,262,clock-82,prism,140,1.3)
      else if(t<196) {
        victim({dy:-45*grab})
        if(beam) {
          for(let i=0;i<6;i++) stroke(c,prism[i],7,[392,245+i*6],[392+167*beam,244+i*6])
          glow(c,554,270,140,prism[Math.floor(clock/4)%6]+'cc')
          actor(c,560,-1,A,t,{opacity:beam})
        }
      } else {
        const zoom=1+1.53*flight
        transform(560-110*flight,390+278*flight+405*slide,-.24*Math.sin(flight*Math.PI),zoom,zoom,
          ()=>actor(c,0,-1,B,t,{dy:-390,noHead:t>=232,hand:[89,-170]}))
        chips(440,204,232,125)
      }
      if(t>112 && t<165) for(const x of [390,453])
        polygon(c,'#ffffffcd',[x,97],[x+51,66],[x+51,128])
      if(t>=227) for(let i=0;i<17;i++) {
        const a=i*2.4,r=130+(i*47)%330
        const pt=(v,b)=>[450+v*Math.cos(a+b),235+v*Math.sin(a+b)]
        stroke(c,'#e2faffcb',1+i%3,[450,235],pt(63,0),pt(105,.14),pt(r,0))
        stroke(c,'#c7ebffaa',1,pt(105,.14),pt(182,.49))
      }
      break
    }
  }
}

// Everything follows the authoritative scene clock, including particles
// and camera motion, so skipped packets cannot desync the two screens.
function stageFatal(c,t,key,A,B,image) {
  const phase=(a,b)=>ease((t-a)/(b-a))
  const hit=phase(44,57)-phase(57,79)
  const launch=phase(57,103)
  const x=604
  const accent={default:'#fb5863',sky:'#a5f3fc',bottom:'#2dd4bf',recursion:'#c084fc',hourglass:'#fcd34d',glitch:'#56ff83',lair:'#e0f2fe'}[key]
  const impact={default:169,sky:153,bottom:185,recursion:202,hourglass:192,glitch:193,lair:201}[key]
  const shake=9*(1-phase(impact,impact+20))*Number(t>=impact)+hit*3
  c.translate(shake*Math.sin(t*4),shake*Math.cos(t*3))
  if (image?.complete && image.naturalWidth) c.drawImage(image,-10,-10,920,520)
  c.fillStyle='#02061796'
  c.fillRect(-10,-10,920,520)
  glow(c,x,260,275,accent+'55')
  const platform=(left,y,width)=>{
    c.fillStyle='#0f172a'
    c.fillRect(left,y,width,35)
    c.fillStyle='#475569'
    c.fillRect(left+3,y+4,width-6,17)
    c.fillStyle=accent
    c.fillRect(left,y,width,4)
    for(let i=14;i<width-9;i+=30) orb(c,left+i,y+13,3,'#1e293b')
  }
  platform(-18,402,460)
  const open=phase(64,111)
  platform(442+375*open,402,480)
  actor(c,250+75*phase(18,48)-54*launch,1,A,t,{
    crouch:22*(phase(15,37)-phase(37,54)),lean:15*hit,kick:hit,
    hand:[48+46*launch,-116-69*launch-35*phase(210,250)]
  })
  const target=(px,py,angle=0,size=1,opt={})=>{
    c.save()
    c.translate(px,py)
    c.rotate(angle)
    c.scale(size,size)
    actor(c,0,-1,B,t,{dy:100-floor,...opt})
    c.restore()
  }
  const debris=(py,n=96)=>burst(c,x,py,t-impact,[B,accent,'#ffffff','#64748b'],n,1.25)
  if (t<103) {
    target(474+130*launch,290-55*launch-53*Math.sin(launch*Math.PI),.42*Math.sin(launch*Math.PI))
    burst(c,455,298,t-57,[accent,'#fff'],26,.62)
  }
  if (key==='default') {
    const close=phase(145,169), release=phase(198,248)
    const gap=157-148*close+190*release
    if(t>=103 && t<169) target(x,235+8*Math.sin((t-103)*.09),0,1-.6*close)
    for(const d of [-1,1]) {
      c.save()
      c.translate(x,235+d*gap)
      c.scale(1,d)
      platform(-149,0,298)
      for(let i=-132;i<=132;i+=24) {
        polygon(c,'#dbeafe',[i-11,0],[i,-31],[i+11,0])
        polygon(c,'#64748b',[i,0],[i,-31],[i+11,0])
      }
      c.restore()
    }
    debris(235)
  } else if (key==='glitch') {
    const split=phase(110,193), fade=1-phase(193,269)
    const scan=phase(106,190)
    c.save()
    c.globalAlpha*=phase(65,103)*fade
    // The portal reads the fighter one strip at a time, then ejects the broken pixels.
    for(let i=0;i<36;i++){
      const a=i*Math.PI/18+t*.018
      if((i+Math.floor(t/5))%6===0) continue
      c.save()
      c.translate(x,235)
      c.rotate(a)
      c.fillStyle=i%3?accent:'#eeffbd'
      c.fillRect(137+5*Math.sin(t*.2+i),-9,5+i%4,17)
      c.restore()
    }
    if(t>=103 && t<impact) for(let i=0;i<18;i++){
      const y=100+i*15
      const dx=Math.sin(i*45+Math.floor(t/4))*phase(107+i*3,155+i*2)*95*split
      c.save()
      c.beginPath()
      c.rect(x-235,y,470,15)
      c.clip()
      target(x+dx,235)
      c.restore()
      c.fillStyle=accent+'88'
      c.fillRect(x+dx-48,y,96*split,2)
    }
    if(t<impact) {
      const y=105+260*scan
      glow(c,x,y,100,'#66ff7799')
      stroke(c,'#ebffce',4,[x-170,y],[x+170,y])
    } else for(let i=0;i<130;i++){
      const age=t-impact
      c.fillStyle=[B,accent,'#ebffce','#0a703b'][i%4]
      c.fillRect(x+Math.sin(i*7)*(20+age*(i%7)),105+i*31%245+age*age*.045,5+i%18,3+i%8)
    }
    c.restore()
    debris(235,42)
  } else if (key==='lair') {
    const colors=['#ff365e','#36ff89','#428aff']
    const charge=phase(111,181), collapse=phase(181,201)
    const radius=175-168*collapse+220*phase(201,255)
    const gems=colors.map((_,i)=>{
      const a=i*2*Math.PI/3+t*.013+charge*4
      return [x+radius*Math.cos(a),235+radius*Math.sin(a)]
    })
    if(t>=103 && t<impact) target(x,235,charge*Math.PI*2,1-.88*collapse)
    c.save()
    c.globalAlpha*=phase(68,108)*(1-phase(207,260))
    gems.forEach(([cx,cy],i)=>{
      const tint=colors[i]
      stroke(c,tint,3,[cx,cy],gems[(i+1)%3])
      glow(c,cx,cy,70,tint+'aa')
      const beam=phase(112+14*i,134+14*i)
      if(beam && t<impact){
        const end=[mix(cx,x,beam),mix(cy,235,beam)]
        stroke(c,tint,18*beam,[cx,cy],end)
        stroke(c,'#fff',5*beam,[cx,cy],end)
      }
      polygon(c,tint,[cx,cy-32],[cx+21,cy],[cx,cy+32],[cx-21,cy])
      polygon(c,'#ffffffa0',[cx,cy-32],[cx+21,cy],[cx-9,cy+5])
      polygon(c,'#02061766',[cx-21,cy],[cx,cy+32],[cx-9,cy+5])
    })
    c.restore()
    if(t>=impact){
      const age=t-impact
      glow(c,x,235,290*(1-phase(201,233))+1,'#ffffffcc')
      for(const [i,tint] of colors.entries()){
        c.save()
        c.globalAlpha*=1-phase(213,260)
        c.beginPath()
        c.arc(x,235,age*(5+i*1.7),0,Math.PI*2)
        c.strokeStyle=tint
        c.lineWidth=6
        c.stroke()
        c.restore()
      }
      burst(c,x,235,age,[...colors,'#fff',B],154,1.6)
    }
  } else if (key==='recursion') {
    const speed=phase(93,202)
    for(let i=0;i<11;i++) {
      const z=(i/11+speed*1.6)%1
      const r=13+190*z*z
      c.save()
      c.translate(x,235)
      c.rotate(z*1.6+t*.012)
      c.strokeStyle=i%2?accent:'#67e8f9'
      c.lineWidth=1+4*z
      c.globalAlpha*=Math.sin(z*Math.PI)*(1-phase(202,230))
      c.strokeRect(-r,-r,2*r,2*r)
      c.restore()
    }
    if(t>=103 && t<202) for(let i=4;i>=0;i--) {
      const v=phase(103+i*4,202)
      c.save()
      c.globalAlpha*=i?.18:1
      target(x+82*Math.sin(v*tau*2)*(1-v),235+78*Math.sin(v*tau*3)*(1-v),v*tau*2,1-v)
      c.restore()
    }
    debris(235,145)
  } else if (key==='sky') {
    const lift=phase(103,153)
    const y=235-80*lift
    if(t>=103 && t<153) target(x,y,-lift*.55,1,{skeleton:t>133 && t%6<3})
    for(let i=0;i<45;i++) {
      const u=(i*151-t*3+1800)%940, v=(i*71+t*9)%510
      stroke(c,'#b8edff88',1,[u,v],[u-6,v+20])
    }
    if(t>=110 && t<174) {
      const bolt=(sx,sy,ex,ey,w)=>{
        const path=[[sx,sy]]
        for(let j=1;j<11;j++) path.push([mix(sx,ex,j/11)+22*Math.sin(j*17+sx+Math.floor(t/3)),mix(sy,ey,j/11)])
        path.push([ex,ey])
        stroke(c,'#38bdf899',w*3,...path)
        stroke(c,'#e0ffff',w,...path)
      }
      bolt(542,-10,x,y,2+6*phase(126,153))
      bolt(830,45,x,y,2)
      if(t>=153) bolt(x,y,x+50,520,5)
      glow(c,x,y,45+110*phase(127,154),'#cffafeec')
    }
    debris(y,140)
  } else if (key==='hourglass') {
    const sand=phase(109,192)
    if (t>=103 && t<192) target(x,235-69*sand,-sand*1.9,1-sand)
    c.save()
    c.translate(x,235)
    c.rotate(Math.PI*phase(192,242))
    c.globalAlpha*=phase(72,104)
    for(const d of [-1,1]) {
      c.save()
      c.scale(1,d)
      polygon(c,'#fde68a24',[-124,171],[-9,0],[9,0],[124,171])
      for (const side of [-1,1]) stroke(c,'#fff1bd',4,[side*124,171],[side*96,101],[side*9,0])
      stroke(c,'#b77922',16,[-138,175],[138,175])
      stroke(c,accent,4,[-134,171],[134,171])
      const h=95*(d===1?sand:1-sand)
      polygon(c,accent,[-112,165],[0,165-h],[112,165])
      c.restore()
    }
    for(let i=0;i<170;i++) {
      const y=((t*4+i*31)%290)-145
      orb(c,Math.sin(i*37)*(4+Math.abs(y)*.35),y,1+i%3,i%3?accent:B)
    }
    c.restore()
    debris(235,60)
  } else if (key==='bottom') {
    const rise=phase(94,166), chomp=phase(168,185), sink=phase(201,265)
    const y=590-330*rise+360*sink
    if(t>=103 && t<185) target(x,235+46*phase(103,181),-.3*rise,1-.6*chomp)
    for(let i=0;i<60;i++) {
      const v=(i*67+t*(1+i%3))%540
      orb(c,444+i*73%450+10*Math.sin(v*.03),520-v,1+i%5,'#c3ffff70')
    }
    for (const d of [-1,1]) {
      c.save()
      c.translate(x,y+d*(135-129*chomp))
      c.scale(1,d)
      polygon(c,'#062033',[-169,0],[-138,100],[0,178],[138,100],[169,0])
      stroke(c,'#149b9a',10,[-169,0],[0,10],[169,0])
      for(let i=-144;i<=144;i+=32) polygon(c,bone,[i-15,0],[i+7,-39-i%13],[i+15,0])
      if(d<0) for(const eye of [-91,91]) {
        glow(c,eye,54,44,'#22ffff99')
        orb(c,eye,54,13,accent)
        stroke(c,'#020617',6,[eye,46],[eye,62])
      }
      c.restore()
    }
    debris(267)
  }
}
