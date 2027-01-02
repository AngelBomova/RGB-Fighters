import { platformPosition } from '../server/combat/arena.js'
import { drawPractice } from './practice.js'
import { renderFatal, drawScattergun } from './fatal.js'
import { pose } from '../server/combat/pose.js'
import { fatalHold, active, chargeDamage, chargeRadius } from '../server/combat/moves.js'
import { drawProjectile, rgbGradient } from './projectiles.js'

function line(ctx,points,color,width) {
  ctx.beginPath()
  points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y))
  ctx.strokeStyle=color
  ctx.lineWidth=width
  ctx.stroke()
}

function circle(ctx,x,y,r,color,stroke=0) {
  ctx.beginPath()
  ctx.arc(x,y,r,0,Math.PI*2)
  if (stroke) { ctx.strokeStyle=color;ctx.lineWidth=stroke;ctx.stroke() }
  else { ctx.fillStyle=color;ctx.fill() }
}

function paint(ctx,p,x,y,w,h) {
  if (p.color==='ultimate' || p.originalColor==='ultimate') return rgbGradient(ctx,p.rgbTick || 0,x,y,w,h)
  const colors=p.color==='rainbow'?['#fe4545','#ff9e22','#ffdf35','#22db86','#4693ff','#bf58ff']:
    p.color==='monochrome'?['#101525','#909bae','#fff','#212939']:null
  if (!colors) return p.hex
  const gradient=ctx.createLinearGradient(x,y,x+w,y+h)
  colors.forEach((c,i)=>gradient.addColorStop(i/(colors.length-1),c))
  return gradient
}

// All clothing follows the final world-space joints. Collision uses pose alone.
function dress(ctx,p,{legs,arms,spine},color,tick) {
  const {Hats,Shirts,Pants,Shoes}=p.outfit
  const ink='#0f172a',trim=p.color==='white'?'#64748b':'#fff'
  const [hip,neck,head]=spine
  const band=(points,width,fill=color)=>{
    line(ctx,points,ink,width+2.6)
    line(ctx,points,fill,width)
  }
  const between=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)
  const gold='#fbbf24', steel='#334155', light='#e2e8f0'
  const neon='hsl('+(184+22*Math.sin(tick*.07))+' 100% 68%)'
  const plate=(points,fill,border=ink)=>{
    ctx.beginPath()
    for (const [x,y] of points) ctx.lineTo(x,y)
    ctx.closePath()
    ctx.fillStyle=fill
    ctx.fill()
    ctx.strokeStyle=border
    ctx.lineWidth=1.5
    ctx.stroke()
  }
  if (Pants==='cargo' || Pants==='pulse') for (const [start,knee,foot] of legs) {
    const cargo=Pants==='cargo'
    const ankle=between(knee,foot,.8)
    band([start,knee,ankle],cargo?14:12,cargo?color:ink)
    line(ctx,[start,knee,ankle],cargo?'#0004':color,cargo?14:9)
    if (cargo) {
      const [x,y]=between(start,knee,.57)
      ctx.save()
      ctx.translate(x,y)
      ctx.rotate(Math.atan2(start[0]-knee[0],knee[1]-start[1]))
      plate([[-6,-5],[6,-5],[6,4],[0,6],[-6,4]],color)
      line(ctx,[[-5,-3],[0,0],[5,-3]],steel,2)
      circle(ctx,0,0,1.3,light)
      ctx.restore()
      line(ctx,[between(knee,foot,.12),between(knee,foot,.3)],steel,10)
    } else {
      ctx.save()
      ctx.shadowColor=neon
      ctx.shadowBlur=6
      line(ctx,[between(start,knee,.2),knee,between(knee,ankle,.65)],neon,2.3)
      circle(ctx,...ankle,4,neon,1.5)
      ctx.restore()
    }
  }
  if (Pants==='shorts') for (const [start,knee] of legs) {
    band([start,between(start,knee,.72)],15)
    line(ctx,[between(start,knee,.3),between(start,knee,.72)],trim,2)
  }
  if (['denim','track','guard','ember'].includes(Pants)) for (const [start,knee,foot] of legs) {
    const cuff=between(knee,foot,.75)
    if(Pants==='ember'){
      const edge=between(start,knee,.72)
      band([start,edge],17,ink)
      ctx.save()
      ctx.translate(...edge)
      ctx.rotate(Math.atan2(start[0]-knee[0],knee[1]-start[1]))
      plate([[-8,4],[-7,-8],[-3,-4],[0,-14],[4,-5],[7,-9],[8,4]],'#ef4422')
      plate([[-5,4],[0,-6],[4,4]],gold,'#fb923c')
      ctx.restore()
    } else if(Pants==='guard'){
      band([start,knee,cuff],13,steel)
      for(const t of [.1,.38,.66]){
        band([between(knee,foot,t),between(knee,foot,t+.06)],14,color)
        circle(ctx,...between(knee,foot,t),1.6,gold)
      }
      circle(ctx,...knee,6,gold)
      circle(ctx,...knee,4,steel)
    } else if(Pants==='track'){
      band([start,knee,cuff],13,ink)
      line(ctx,[start,knee,cuff],color,6)
      line(ctx,[start,knee,cuff],trim,1.4)
    } else {
      band([start,knee,cuff],15,'#345789')
      line(ctx,[start,knee,cuff],'#6088b6',2)
      band([between(knee,foot,.67),cuff],14,'#a6c8e6')
      circle(ctx,...between(start,knee,.25),1.6,gold)
    }
  }
  if (Shoes) for (const [,knee,[x,y]] of legs) {
    ctx.save()
    ctx.translate(x,y)
    if (!p.grounded || y<p.y-6) ctx.rotate(Math.atan2(knee[0]-x,y-knee[1]))
    ctx.scale(p.facing,1)
    if (Shoes==='slides') {
      band([[-6,4],[12,4]],3,light)
      plate([[-2,2],[0,-6],[7,-5],[9,2]],color)
      line(ctx,[[2,-4],[5,-3]],trim,2)
    } else if (Shoes==='jet') {
      const flare=18+3*Math.sin(tick*.42)
      plate([[-7,-6],[-flare,-1],[-8,2]],'#fb923c')
      line(ctx,[[-8,-3],[-flare+3,-1]],'#fff59d',2)
      plate([[-8,-10],[6,-10],[6,-4],[14,0],[12,5],[-8,5]],steel)
      line(ctx,[[-6,2],[10,2]],neon,2)
      band([[-6,-9],[5,-9]],3)
    } else if (Shoes==='skate') {
      plate([[-7,-10],[5,-10],[7,-4],[14,-1],[13,3],[-7,3]],color)
      line(ctx,[[-4,-6],[1,-2],[7,-2]],trim,2)
      for(const x of [-4,3,10]){
        circle(ctx,x,5,3.6,ink)
        circle(ctx,x,5,2.2,'#f472b6')
        circle(ctx,x,5,.9,light)
      }
    } else if (Shoes==='spike') {
      for(const x of [-5,2,9]) plate([[x-2,3],[x,8],[x+2,3]],light)
      band([[-2,-3],[-2,0],[9,0]],8,ink)
      for(const x of [0,4,8]) line(ctx,[[x,-3],[x-2,2]],gold,1.7)
    } else if (Shoes==='boots') {
      plate([[-7,-12],[5,-12],[6,-4],[13,-2],[14,4],[-7,4]],steel)
      band([[-5,-11],[4,-11]],3,color)
      line(ctx,[[8,-2],[11,0]],color,4)
      for (const y of [-7,-4,-1]) line(ctx,[[0,y],[4,y]],light,1.4)
      line(ctx,[[-6,4],[13,4]],ink,4)
      for (let i=-5;i<=12;i+=4) line(ctx,[[i,5],[i,6]],ink,2)
    } else {
      band([[-1,-4],[-1,0],[8,1]],10)
      line(ctx,[[-6,4],[12,4]],Shoes==='wings'?gold:'#fff',3)
      line(ctx,[[2,-4],[4,-2]],trim,2)
      if (Shoes==='wings') {
        ctx.rotate(.13*Math.sin(tick*.17))
        plate([[-2,-2],[-16,-5],[-12,-7],[-19,-11],[-13,-10],[-20,-18],[-6,-13],[0,-6]],'#fff')
        line(ctx,[[-13,-12],[-5,-7]],'#94a3b8',1.5)
        circle(ctx,-3,-4,4,ink)
        circle(ctx,-3,-4,3,gold)
      }
    }
    ctx.restore()
  }
  if (Shirts==='varsity' || Shirts==='reactor') {
    const armor=Shirts==='reactor'
    for (const [start,elbow,wrist] of arms) {
      band([start,elbow,between(elbow,wrist,.6)],12,armor?steel:light)
      band([between(elbow,wrist,.56),between(elbow,wrist,.7)],10,color)
    }
    ctx.save()
    ctx.translate(...hip)
    ctx.rotate(Math.atan2(neck[0]-hip[0],hip[1]-neck[1]))
    ctx.scale(p.facing,Math.hypot(neck[0]-hip[0],neck[1]-hip[1])/30)
    if (armor) {
      plate([[-14,-27],[12,-27],[9,-5],[0,1],[-10,-4]],steel)
      for (const y of [-13,-7]) line(ctx,[[-8,y],[0,y+4],[8,y]],color,3)
      plate([[-15,-27],[-6,-31],[0,-26],[7,-30],[14,-26],[11,-17],[0,-11],[-12,-17]],color)
      band([[-13,-25],[-16,-21]],8,color)
      ctx.shadowBlur=8
      ctx.shadowColor=neon
      plate([[-4,-21],[1,-26],[6,-21],[1,-14]],neon)
      circle(ctx,1,-21,2,'white')
    } else {
      plate([[-12,-25],[-6,-30],[6,-30],[12,-25],[10,1],[-10,1]],color)
      line(ctx,[[-9,-3],[9,-3]],ink,5)
      line(ctx,[[-9,-3],[9,-3]],light,1.5)
      line(ctx,[[-7,-29],[0,-24],[7,-29]],ink,4)
      line(ctx,[[-7,-29],[0,-24],[7,-29]],light,1.6)
      line(ctx,[[1,-23],[1,-6]],ink,1.5)
      for (const y of [-20,-14,-8]) circle(ctx,1,y,1.2,'#fff')
      plate([[-10,-22],[-3,-22],[-3,-16],[-6,-13],[-10,-16]],gold)
    }
    ctx.restore()
  }
  if (['heart','sailor','bolt','tank','knight'].includes(Shirts)) {
    const fabric=Shirts==='heart' ? (p.color==='black'?light:ink) : Shirts==='sailor' ? '#fff' : Shirts==='knight' ? steel : color
    if(Shirts!=='tank') for(const [start,elbow] of arms) band([start,between(start,elbow,.48)],13,fabric)
    ctx.save()
    ctx.translate(...hip)
    ctx.rotate(Math.atan2(neck[0]-hip[0],hip[1]-neck[1]))
    ctx.scale(1,Math.hypot(neck[0]-hip[0],neck[1]-hip[1])/30)
    plate([[-11,-26],[-5,-29],[0,-25],[5,-29],[11,-26],[10,0],[-10,0]],fabric)
    if(Shirts==='heart'){
      ctx.beginPath()
      ctx.moveTo(0,-6)
      ctx.bezierCurveTo(-19,-19,-5,-27,0,-19)
      ctx.bezierCurveTo(5,-27,19,-19,0,-6)
      ctx.fillStyle=color
      ctx.fill()
      ctx.strokeStyle=trim
      ctx.lineWidth=1
      ctx.stroke()
    } else if(Shirts==='sailor'){
      for(const y of [-4,-10,-16]) line(ctx,[[-9,y],[9,y]],'#1e3a8a',3)
      band([[-8,-26],[0,-18],[8,-26]],3,'#dc2626')
    } else if(Shirts==='bolt'){
      plate([[1,-25],[8,-25],[2,-17],[8,-17],[-5,-3],[-1,-13],[-7,-13]],gold)
      line(ctx,[[-9,-2],[9,-2]],trim,2)
    } else if(Shirts==='tank'){
      band([[-8,-27],[-4,-20],[4,-20],[8,-27]],2,trim)
      line(ctx,[[-9,-8],[9,-8]],trim,4)
    } else {
      for(const y of [-23,-18,-13,-8]) line(ctx,[[-8,y],[0,y+4],[8,y]],light,2)
      for(const d of [-1,1]) plate([[5*d,-29],[14*d,-30],[17*d,-21],[9*d,-20]],gold)
      plate([[0,-24],[5,-17],[0,-11],[-5,-17]],color)
    }
    ctx.restore()
  }
  if (Shirts==='hoodie') {
    for (const [start,elbow,wrist] of arms) band([start,elbow,between(elbow,wrist,.63)],12)
    band([between(hip,neck,.18),between(hip,neck,.82)],21)
    line(ctx,[between(hip,neck,.12),between(hip,neck,.85)],'#0002',19)
    const [x,y]=neck,d=p.facing
    band([[x-4*d,y-2],[x-16*d,y+5],[x-17*d,y+11]],10)
    for (const i of [0,5]) line(ctx,[[x+i*d,y+3],[x+(i+1)*d,y+11]],trim,1.6)
    line(ctx,[[hip[0]-5,hip[1]-3],[hip[0]-3,hip[1]-7],[hip[0]+4,hip[1]-7],[hip[0]+6,hip[1]-3]],trim,1.3)
  }
  if (Pants==='champion') {
    for (const [start,knee] of legs) {
      const end=between(start,knee,.76)
      band([start,end],17)
      line(ctx,[between(start,knee,.32),end],trim,2)
      const angle=Math.atan2(knee[1]-start[1],knee[0]-start[0])
      const hem=d=>[end[0]-d*Math.sin(angle),end[1]+d*Math.cos(angle)]
      line(ctx,[hem(-7),hem(7)],trim,2)
    }
    ctx.save()
    ctx.translate(...hip)
    ctx.rotate(Math.atan2(neck[0]-hip[0],hip[1]-neck[1]))
    plate([[-11,-5],[11,-5],[14,9],[0,7],[-14,9]],color)
    plate([[-12,-9],[12,-9],[12,-1],[-12,-1]],rgbGradient(ctx,tick,-12,0,24,0))
    ctx.fillStyle=ink
    ctx.fillRect(-13,0,26,7)
    ctx.fillStyle='#fff'
    ctx.font='900 6px Arial'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillText('CHAMPION',0,3.8,24)
    ctx.restore()
  }
  if (!Hats) return
  ctx.save()
  ctx.translate(...head)
  ctx.rotate(Math.atan2(head[0]-neck[0],neck[1]-head[1])-p.facing*.24)
  ctx.scale(p.facing,1)
  if(Hats==='first'){
    plate([[-12,-7],[-11,-17],[-6,-22],[6,-22],[12,-16],[12,-7]],p.color==='black'?light:ink)
    band([[-11,-7],[18,-7]],3,gold)
    ctx.scale(p.facing,1)
    ctx.fillStyle=color
    ctx.font='900 12px Arial'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillText('#1',0,-14,17)
  } else if(Hats==='beanie'){
    plate([[-12,-6],[-10,-15],[-4,-20],[4,-20],[10,-15],[12,-6]],color)
    band([[-11,-7],[11,-7]],5,trim)
    circle(ctx,0,-22,5,ink)
    circle(ctx,0,-22,4,trim)
  } else if(Hats==='cowboy'){
    plate([[-12,-8],[-9,-23],[0,-19],[9,-23],[12,-8]],'#a35b2b')
    line(ctx,[[-10,-12],[10,-12]],ink,4)
    band([[-19,-12],[-12,-7],[12,-7],[19,-12]],3,'#d39450')
    circle(ctx,2,-12,3,gold)
  } else if(Hats==='halo'){
    ctx.translate(0,-21+Math.sin(tick*.08)*1.7)
    ctx.scale(1,.32)
    ctx.shadowBlur=7
    ctx.shadowColor=gold
    circle(ctx,0,0,15,ink,5)
    circle(ctx,0,0,15,gold,3)
    circle(ctx,0,0,15,'#fffbd1',1)
  } else if(Hats==='dragon'){
    band([[-11,-8],[11,-8]],5,steel)
    for(const d of [-1,1]){
      plate([[3*d,-9],[8*d,-18],[17*d,-26],[13*d,-16],[12*d,-7]],color)
      line(ctx,[[7*d,-12],[12*d,-10]],gold,2)
    }
    plate([[0,-15],[4,-9],[0,-5],[-4,-9]],gold)
  } else if (Hats==='tophat') {
    plate([[-9,-8],[-12,-26],[12,-26],[9,-8]],steel)
    line(ctx,[[-7,-23],[-6,-15]],'#64748b',2)
    plate([[-10,-15],[10,-15],[10,-9],[-10,-9]],color)
    plate([[3,-15],[9,-15],[9,-9],[3,-9]],gold)
    band([[-15,-8],[15,-8]],3,steel)
  } else if (Hats==='kabuto') {
    for (let i=0;i<3;i++) {
      const x=-11-i*2,y=-8+i*5
      plate([[x,y],[-6,y],[-5,y+6],[x-3,y+6]],color)
    }
    plate([[-14,-6],[-11,-15],[-5,-20],[5,-20],[11,-15],[14,-6]],color)
    line(ctx,[[-12,-7],[14,-7]],ink,3)
    plate([[-18,-24],[-8,-17],[0,-15],[10,-18],[18,-25],[15,-16],[0,-9],[-14,-15]],gold)
    plate([[-4,-15],[0,-21],[4,-15],[0,-10]],color)
  } else if (Hats==='headband') {
    band([[-10,-6],[-22,-9+Math.sin(tick*.12)*2]],3)
    band([[-10,-6],[-19,1]],3)
    band([[-10,-6],[10,-6]],4)
    line(ctx,[[-8,-7],[7,-7]],trim,1)
  } else if (Hats==='santa') {
    ctx.beginPath()
    ctx.moveTo(-11,-8)
    ctx.quadraticCurveTo(-6,-30,-21,-11)
    ctx.quadraticCurveTo(-4,-43,11,-8)
    ctx.closePath()
    ctx.lineWidth=2;ctx.strokeStyle=ink;ctx.stroke()
    ctx.fillStyle=color;ctx.fill()
    band([[-11,-8],[10,-8]],5,'white')
    circle(ctx,-20,-11,5,ink);circle(ctx,-20,-11,4,'white')
  } else if (Hats==='crown') {
    const gradient=ctx.createLinearGradient(-14,0,14,0)
    for (let i=0;i<=6;i++) gradient.addColorStop(i/6,'hsl('+(tick*3+i*60)+' 96% 58%)')
    ctx.beginPath()
    ctx.moveTo(-10,-7)
    for (const pt of [[-14,-22],[-6,-15],[0,-26],[6,-15],[14,-22],[10,-7]]) ctx.lineTo(...pt)
    ctx.closePath()
    ctx.fillStyle=gradient;ctx.fill()
    ctx.lineWidth=2;ctx.strokeStyle=ink;ctx.stroke()
    line(ctx,[[-8,-10],[8,-10]],'#fff',1.5)
  }
  ctx.restore()
}

export function drawPreview(canvas,p,tick) {
  const ctx=canvas.getContext('2d')
  ctx.setTransform(4,0,0,4,0,0)
  ctx.clearRect(0,0,128,140)
  fighter(ctx,{clock:tick},{...p,x:60,y:123})
}

function fighter(ctx,g,p,debug) {
  const {arms,legs,spine,strike,hurt}=pose(p,g.clock)
  const m=p.action?.move, id=m?.id
  const color=paint(ctx,p,p.x,p.y-77,0,77)
  const [x,y]=spine[2]
  ctx.save()
  ctx.lineCap='round'
  ctx.lineJoin='round'
  const rgb=p.color==='ultimate' || p.originalColor==='ultimate'
  if (rgb && strike) line(ctx,strike,color,18)
  if (p.color==='rainbow' && m?.technique && strike) {
    for(const [i,tint] of ['#f43f5e80','#facc1580','#38bdf880'].entries())
      line(ctx,strike.map(([u,v])=>[u-(i+1)*4*p.facing,v+3*i]),tint,5)
  }
  if (p.marker) {
    const marker=rgb?rgbGradient(ctx,g.tick,p.marker.x,p.marker.y-77,0,77):'#f9a8d4'
    const ghost=pose({...p.marker,grounded:true,status:{}},g.clock)
    ctx.save()
    ctx.globalAlpha=.6
    for (const limb of [...ghost.legs,ghost.spine,...ghost.arms]) {
      line(ctx,limb,marker,12)
      line(ctx,limb,rgb?marker:'#831843',8)
    }
    circle(ctx,...ghost.spine[2],11,rgb?marker:'#831843')
    circle(ctx,...ghost.spine[2],11,marker,2)
    ctx.restore()
  }
  if (p.tether || p.pull) {
    const t=g.fighters.find(f=>f.id===(p.tether || p.pull))
    if (t) line(ctx,[spine[1],[t.x,t.y-37]],rgb || t.rgbTick?rgbGradient(ctx,g.tick,p.x,p.y,t.x-p.x,t.y-p.y):'#f97316',2)
  }
  ctx.fillStyle='#02061745'
  ctx.beginPath()
  ctx.ellipse(p.x,p.y+1,23,4,0,0,Math.PI*2)
  ctx.fill()
  if (p.burrow || p.phase) {
    if (p.burrow) {
      const r=12+20*p.action.frame/m.startup
      line(ctx,[[p.x-r,p.y-2],[p.x+r,p.y-2]],'#ffbe37',4)
    }
    circle(ctx,p.x,p.y-(p.phase?34:4),p.phase?16:8,color)
    circle(ctx,p.x,p.y-(p.phase?34:4),20+g.clock%9,color,2)
    ctx.restore()
    return
  }
  if (p.color==='transparent') ctx.globalAlpha=.55
  if (p.owner) ctx.globalAlpha=.8
  const ink=p.color==='black'?'#94a3b8':'#10172a'
  for (const [part,width] of [[legs[0],10],[arms[0],9],[spine,13],[legs[1],10],[arms[1],9]]) {
    line(ctx,part,ink,width+3.5)
    line(ctx,part,color,width)
    if (part!==spine) {
      const end=part[2]
      circle(ctx,...end,width*.64,ink)
      circle(ctx,...end,width*.49,color)
    }
  }
  circle(ctx,x,y,12,ink)
  circle(ctx,x,y,10.1,color)
  line(ctx,[[x+2*p.facing,y-2],[x+8*p.facing,y]],ink,3.8)
  line(ctx,[[x+3*p.facing,y-2],[x+8*p.facing,y]],'#fff',1.7)
  if (p.outfit) dress(ctx,p,{legs,arms,spine},color,g.clock)
  const armed=id==='shotgunpellet' || id==='downshot' || id==='orangeharpoon'
  if (armed) {
    const age=p.action.frame-m.startup
    const recoil=age>=0?Math.max(0,1-age/8):0
    ctx.save()
    ctx.translate(p.x,p.y)
    ctx.scale(p.facing,1)
    const drop=id==='downshot'
    drawScattergun(ctx,drop?[10,-57-recoil*6]:[4-recoil*7,-48],
      drop?[3,0-recoil*7]:[68-recoil*7,-41-recoil*9],age>=0 && age<4 && !p.action.pullTarget,rgb?g.tick:null)
    ctx.restore()
  }
  if (p.dizzy) for(let i=0;i<3;i++) {
    const a=g.tick*.11+i*2.094
    circle(ctx,x+18*Math.cos(a),y-20+4*Math.sin(a),2.5,'#ffda55')
  }
  if (p.breakTime || p.protect || p.status.armor || p.status.freeze || p.form ||
      (active(p.action) && ['parry','reflect','rainbowball'].includes(id))) {
    const radius=p.breakTime?42+2*(18-p.breakTime):43
    const tint=p.status.armor?'#eab451':p.form?'#a16207':id==='parry'?'#ec4899':id==='reflect'?'#facc15':'#48bcff'
    circle(ctx,p.x,p.y-36,radius,tint+'44')
    circle(ctx,p.x,p.y-36,radius,rgb?color:tint,2.5)
  }
  if (id==='reflect' && active(p.action)) {
    const x=p.x+p.facing*29
    line(ctx,[[x,p.y-70],[x,p.y-7]],'#854d0e',11)
    line(ctx,[[x,p.y-70],[x,p.y-7]],rgb?color:'#facc15',8)
  }
  if (p.status.poison || p.status.amplify || p.status.weaken || p.status.seal || p.status.boost ||
      p.status.haste || p.status.noJump || p.flakes.length) {
    const tint=p.status.poison?'#4ade80':p.status.amplify || p.status.boost?'#c084fc':
      p.status.seal?'#0f172a':p.status.haste?'#fb923c':'#bae6fd'
    for(let i=0;i<6;i++) circle(ctx,p.x+24*Math.sin(i+g.clock*.12),p.y-(i*13+g.clock)%78,3,rgb?color:tint)
  }
  if (!armed && m?.special && p.action.frame<m.startup) {
    const charge=p.action.frame/m.startup
    if (m.chargeStep) {
      circle(ctx,...arms[1][2],chargeRadius(p.action),rgb?color:'#111827')
      circle(ctx,...arms[1][2],chargeRadius(p.action),'#e2e8f0',2)
      const value=String(chargeDamage(p.action))
      ctx.textAlign='center';ctx.font='900 19px Arial'
      ctx.lineWidth=4;ctx.strokeStyle='#111827';ctx.fillStyle='#fff'
      ctx.strokeText(value,p.x,p.y-94)
      ctx.fillText(value,p.x,p.y-94)
    } else if (id==='yellowspear') {
      circle(ctx,...arms[1][2],4+charge*5,ink)
      circle(ctx,...arms[1][2],2+charge*5,rgb?color:'#facc15')
    } else circle(ctx,...arms[1][2],4+charge*10,color,2)
    if (m.type==='Unblockable') {
      circle(ctx,p.x,p.y-36,48-charge*10,'#ffbe37',2)
      circle(ctx,p.x,p.y-36,52-charge*10,'#fff5cf',1)
    }
  }
  if (active(p.action)) {
    if (id==='fireanti') {
      ctx.beginPath()
      ctx.arc(p.x,p.y-36,84,Math.PI*1.1,Math.PI*1.9)
      ctx.lineWidth=18; ctx.strokeStyle='#ff782eaa'; ctx.stroke()
    } else if (id==='grayhammer') {
      const a=p.action.frame*Math.PI/15
      const end=[p.x+98*Math.cos(a),p.y-38+36*Math.sin(a)]
      line(ctx,[arms[1][2],end],ink,5)
      circle(ctx,...end,14,'#94a3b8')
    } else if (id==='heal') circle(ctx,p.x,p.y-36,30+g.clock%16,'#4ade80',3)
    else if (id==='pinkteleport' && p.action.explode) circle(ctx,p.x,p.y-36,m.range,'#f9a8d4',4)
  }
  if (debug) {
    for(const [point,r] of hurt) circle(ctx,...point,r,'#00fff9',1)
    if (strike && (!m.special || ['dash','monochromegrab','purpleroll'].includes(id))) line(ctx,strike,'#ff264990',16)
  }
  ctx.restore()
}

export function drawChampion(canvas,p,tick) {
  const ctx=canvas.getContext('2d')
  ctx.setTransform(4,0,0,4,0,0)
  ctx.clearRect(0,0,canvas.width/4,canvas.height/4)
  fighter(ctx,{clock:tick},{...p,x:64,y:112,dance:true})
}

function hud(ctx,g,p,index) {
  const right=p.team===2,x=right?650:30,y=14+index*69
  const identity=p.originalColor || p.color
  const name=identity==='ultimate'?'The Ultimate RGB Fighter':identity[0].toUpperCase()+identity.slice(1)
  ctx.fillStyle='#fffffff2'
  ctx.fillRect(x,y,220,61)
  ctx.strokeStyle='#111827';ctx.lineWidth=2.5;ctx.strokeRect(x,y,220,61)
  ctx.fillStyle='#111827';ctx.font='900 13px Arial'
  if (identity==='ultimate') ctx.fillText(name,x+8,y+16,147)
  else ctx.fillText(name+'  ·  '+(p.username || (p.dummy?'Dummy':p.id.toUpperCase())),x+8,y+16,147)
  ctx.textAlign='right'
  const hp=p.dizzy?0:Math.max(0,p.health)
  ctx.fillText(hp+' HP',x+212,y+16)
  ctx.textAlign='left'
  const w=Math.round(hp/p.maxHealth*204)
  const start=x+8+(right?204-w:0)
  ctx.fillStyle='#475569';ctx.fillRect(x+8,y+22,204,19)
  for (let i=0;i<194;i+=9) line(ctx,[[x+8+i,y+41],[x+17+i,y+22]],'#64748b',3)
  ctx.fillStyle=paint(ctx,p,x+8,y,204,0)
  ctx.fillRect(start,y+22,w,19)
  ctx.fillStyle='#ffffff66';ctx.fillRect(start,y+22,w,4)
  if (w && w<204) {
    const edge=right?start:start+w
    ctx.fillStyle='#111827';ctx.fillRect(edge-2,y+22,4,19)
    ctx.fillStyle='#fff';ctx.fillRect(edge-1,y+22,2,19)
  }
  ctx.lineWidth=3;ctx.strokeStyle='#0f172a';ctx.strokeRect(x+8,y+22,204,19)
  for (let i=0;i<3;i++) {
    const u=x+9+15*i,v=y+46
    ctx.beginPath()
    ctx.moveTo(u,v);ctx.lineTo(u+10,v);ctx.lineTo(u+9,v+6);ctx.lineTo(u+5,v+10);ctx.lineTo(u+1,v+6)
    ctx.closePath()
    ctx.fillStyle=i<p.breakers?'#2284fa':'#fff'
    ctx.fill();ctx.strokeStyle=i<p.breakers?'#144c9a':'#94a3b8';ctx.lineWidth=1.2;ctx.stroke()
  }
  if (g.phase==='checkmate' && p.team===g.winner && p.health>0 && !p.owner) {
    const holding=p.fatalHold>0
    const n=holding?Math.floor(5*p.fatalHold/fatalHold):p.ducks?.length || 0
    if (holding || p.stageReady || n) {
      ctx.font='bold 10px Arial'
      ctx.fillStyle='#0f172a'
      ctx.fillText(holding?'HOLD':p.stageReady?'STAGE':'MERCY',x+58,y+55)
      for (let i=0;i<5;i++) {
        ctx.fillStyle=i<n?(p.stageReady?'#d97706':'#2563eb'):'#cbd5e1'
        ctx.fillRect(x+104+i*13,y+48,10,7)
      }
    }
  }
  if (!index) for (let i=0;i<2;i++) circle(ctx,x+206-i*14,y+51,4.4,i<g.rounds[p.team-1]?'#eab308':'#bcc6d4')
  if (p.counter) {
    ctx.save()
    const u=right?870:30,v=(g.fighters.filter(f=>!f.owner).length>2?172:104)+index*50
    ctx.globalAlpha=Math.min(1,p.counter.ttl/22)
    ctx.textAlign=right?'right':'left'
    ctx.lineJoin='round';ctx.strokeStyle='#070c18';ctx.fillStyle='#fff'
    ctx.lineWidth=6;ctx.font='italic 1000 29px Arial Black, Arial'
    const hits=p.counter.hits+' HITS',damage=p.counter.damage+' DAMAGE'
    ctx.strokeText(hits,u,v);ctx.fillText(hits,u,v)
    ctx.lineWidth=5;ctx.font='1000 18px Arial Black, Arial'
    ctx.fillStyle='#ffdf76'
    ctx.strokeText(damage,u,v+22);ctx.fillText(damage,u,v+22)
    ctx.restore()
  }
}

// Fit the highest fighter and the floor in the playfield. The HUD stays in screen space.
export function arenaZoom(fighters) {
  const top=fighters.filter(p=>p.health>0).reduce((y,p)=>Math.min(y,p.y-101),500)
  const margin=fighters.filter(p=>!p.owner).length>2?151:82
  return Math.min(1,(500-margin)/Math.max(1,500-top))
}

export function render(canvas,g,terrain,image,training) {
  const dpr=window.devicePixelRatio || 1
  const width=Math.round(innerWidth*dpr),height=Math.round(innerHeight*dpr)
  if (canvas.width!==width || canvas.height!==height) {
    canvas.width=width;canvas.height=height
    canvas.style.width='100vw';canvas.style.height='100vh'
  }
  const ctx=canvas.getContext('2d')
  const scale=Math.min(width/900,height/500)
  ctx.setTransform(1,0,0,1,0,0)
  ctx.fillStyle=g.fatal?'#000':'#020617';ctx.fillRect(0,0,width,height)
  ctx.save()
  ctx.setTransform(scale,0,0,scale,(width-900*scale)/2,(height-500*scale)/2)
  ctx.beginPath();ctx.rect(0,0,900,500);ctx.clip()
  ctx.save()
  if (g.fatal) {
    renderFatal(ctx,g,fighter,paint,image)
    ctx.restore()
    ctx.restore()
    return
  }
  if (g.stop && g.effects.some(e=>e.power)) ctx.translate(g.tick%2?2:-2,1)
  if (image.complete && image.naturalWidth) ctx.drawImage(image,0,0,900,500)
  const zoom=arenaZoom(g.fighters)
  ctx.translate(450*(1-zoom),500*(1-zoom))
  ctx.scale(zoom,zoom)
  if(terrain.some(l=>l.travel)) terrain=terrain.map(l=>l.travel?{...l,...platformPosition(l,g.clock)}:l)
  for (const l of terrain) {
    if(l.travel) {
      ctx.save()
      ctx.translate(l.x,l.y)
      const w=l.width
      ctx.fillStyle='#101a30'
      if(l.path==='eight'){
        ctx.fillRect(0,0,w,14)
        for(let i=0;i<w;i+=10){
          const h=3+Math.floor(5+5*Math.sin(i*3+Math.floor(g.clock/6)))
          ctx.fillStyle=i%30?'#084836':l.light
          ctx.fillRect(i,14,8,h)
          ctx.fillStyle=l.light
          ctx.fillRect(i,6,h*.6,3)
        }
      } else {
        ctx.beginPath()
        for(const [x,y] of [[0,0],[w,0],[w-18,17],[w/2+16,17],[w/2,28],[w/2-16,17],[18,17]]) ctx.lineTo(x,y)
        ctx.closePath()
        ctx.fill()
        for(const d of [-1,1]) line(ctx,[[w/2+d*16,11],[w/2+d*(w/2-20),11]],l.light,2)
        ctx.save()
        ctx.translate(w/2,13)
        ctx.rotate(Math.PI/4)
        ctx.fillStyle=l.light
        ctx.shadowColor=l.light
        ctx.shadowBlur=8
        ctx.fillRect(-6,-6,12,12)
        ctx.fillStyle='white'
        ctx.fillRect(-2,-2,4,4)
        ctx.restore()
      }
      ctx.fillStyle=l.light
      ctx.fillRect(0,0,w,4)
      ctx.restore()
      continue
    }
    ctx.fillStyle='#64748b';ctx.fillRect(l.x,l.y,l.width,20)
    ctx.strokeStyle='#334155';ctx.lineWidth=2;ctx.strokeRect(l.x,l.y,l.width,20)
    ctx.fillStyle='#cbd5e1';ctx.fillRect(l.x,l.y,l.width,4)
  }
  if (g.fighters.some(p=>p.action?.move.id==='transparentpound' && active(p.action))) {
    for (const l of terrain) line(ctx,[[l.x,l.y],[l.x+l.width,l.y]],'#fff',5)
  }
  g.fighters.forEach(p=>fighter(ctx,g,p,training?.boxes))
  for (const b of g.shots) {
    if (b.delay) continue
    drawProjectile(ctx,b,g.clock)
    if (training?.boxes) {
      const peak=b.type==='graypeak'
      if (peak) {
        ctx.beginPath()
        ctx.roundRect(b.x,b.y,b.width,b.height,b.radius)
        ctx.strokeStyle='#ff2649';ctx.lineWidth=1.5;ctx.stroke()
      } else circle(ctx,b.x,b.y-(b.height || 0)/2,b.radius,'#ff2649',1.5)
    }
  }
  for(const e of g.effects) {
    const effect=e.rgb?rgbGradient(ctx,g.clock,e.x-20,e.y-20,40,40):e.color
    if (e.blast) circle(ctx,e.x,e.y,e.radius ? e.radius*(1-(e.life-1)/26) : (15-e.life)*5,effect,4)
    else for(let i=0;i<8;i++) {
      const a=i*.785+e.life*.055
      const at=d=>[e.x+Math.cos(a)*d,e.y+Math.sin(a)*d]
      line(ctx,[at(12-e.life),at(28-e.life)],effect,e.life*.38)
    }
  }
  ctx.restore()
  for (const team of [1,2]) g.fighters.filter(f=>f.team===team && !f.owner).forEach((f,i)=>hud(ctx,g,f,i))
  ctx.textAlign='center'
  if (g.phase==='checkmate') {
    ctx.fillStyle='#fff';ctx.strokeStyle='#111827';ctx.lineWidth=6;ctx.font='italic 900 42px Arial'
    ctx.strokeText('CHECKMATE',450,60);ctx.fillText('CHECKMATE',450,60)
  } else if (g.phase==='countdown') {
    ctx.fillStyle='#ffffffe5';ctx.fillRect(370,190,160,120)
    ctx.fillStyle='#111827';ctx.font='bold 58px Arial'
    ctx.fillText(String(Math.ceil(g.remaining/60)-1 || 'GO'),450,271)
  } else if (g.phase==='fight' && !training) {
    ctx.fillStyle='#fffffff0';ctx.fillRect(411,18,78,33)
    ctx.fillStyle='#111827';ctx.font='bold 20px Arial'
    ctx.fillText(String(Math.ceil(g.time/60)),450,42)
  }
  if (g.secondChance) {
    ctx.fillStyle='#0f172aeb';ctx.fillRect(310,110,280,54)
    ctx.fillStyle='#7dd3fc';ctx.font='italic 900 26px Arial'
    ctx.fillText('SECOND CHANCE',450,146)
  }
  if (training && !g.drill && g.phase==='fight') drawPractice(ctx,g,training)
  if (training?.frames && g.phase==='fight') {
    const [p,q]=g.fighters,m=p.lastMove
    ctx.fillStyle='#091329e6';ctx.fillRect(268,18,364,48)
    ctx.fillStyle='white';ctx.font='bold 12px monospace'
    ctx.fillText(m?m.name+'    '+m.startup+' / '+m.active+' / '+m.recovery+'    Hit '+m.hit+'  Block '+m.block:'Startup / Active / Recovery',450,37)
    ctx.fillText('Frame '+(p.action?.frame || 0)+'    Stun '+q.stun+'    Guard '+q.blockstun+'    Hits '+(q.combo?.hits || 0),450,55)
  }
  ctx.restore()
}
