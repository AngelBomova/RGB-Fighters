import {randomUUID,randomInt} from 'node:crypto'
import pool from './db.js'
import {startArena,onlineConfig} from './arena.js'
import {createMatch,step} from './combat/match.js'

export function shuffle(players) {
  const list=[...players]
  for(let i=list.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[list[i],list[j]]=[list[j],list[i]]
  }
  return list
}

export function competitions({io,social,busy,member,launchTeams,bot,stage,track,remove,wait=60000,breakMs=5000}) {
  const rooms=new Map(), held=new Map(), invitations=new Map()
  let queue,teamQueue
  const seats=side=>side.members || [side]
  const label=side=>seats(side).map(p=>p.username).join(' + ')
  const withdrawn=side=>seats(side).every(p=>p.left)
  const send=(p,event,data)=>{if(p.socketId) io.to(p.socketId).emit(event,data)}
  function inbox(id) {
    const items=[...(invitations.get(id)||[])].map(r=>({
      id:r.id,host:r.players[0].username,kind:r.kind,expires:r.expires,
      side:r.ids.indexOf(id)<2?'Teammate':'Opponent'
    }))
    social.to('user:'+id).emit('events:invites',items)
  }
  social.on('connection',socket=>{
    const id=socket.data.userId
    inbox(id)
    socket.on('events:decline',key=>{
      const r=rooms.get(key)
      if(r && invitations.get(id)?.has(r)) close(r,'A friend declined the invitation.')
    })
  })
  function release(r) {
    if(queue===r) queue=null
    if(teamQueue===r) teamQueue=null
    clearTimeout(r.timer)
    rooms.delete(r.id)
    for(const id of r.ids.slice(1)){
      const set=invitations.get(id)
      if(set?.delete(r)){
        if(!set.size) invitations.delete(id)
        inbox(id)
      }
    }
  }
  function close(r,error) {
    release(r)
    for(const p of r.players){
      if(held.get(p.userId)===r) held.delete(p.userId)
      if(error) send(p,'match:error',{error})
    }
  }
  function publish(r) {
    const rounds=r.rounds.map(round=>round.map(pair=>({
      names:pair.players.map(label),winner:pair.winner && label(pair.winner)
    })))
    const players=r.players.map(p=>({name:p.username,color:p.character}))
    for(const p of r.players) send(p,'events:state',{kind:r.kind,players,rounds,
      scores:p.lastScores,searching:!!r.teams,expires:r.expires,champion:r.champion && label(r.champion),eliminated:p.out,playing:!!p.match})
  }
  function advance(r) {
    const round=r.rounds.at(-1)
    publish(r)
    if(!round.every(pair=>pair.winner)) return
    if(round.length>1) return schedule(r,round.map(pair=>pair.winner))
    const champion=round[0].winner
    const finish=()=>{r.champion=champion;publish(r);close(r)}
    if(r.teams){
      const awards=champion.members.filter(p=>!p.bot).map(p=>[
        'INSERT INTO team_tournament_titles(tournament_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[r.id,p.userId]
      ])
      if(!awards.length) return finish()
      return pool.batch(awards).then(finish).catch(err=>{console.error(err);close(r,'Could not save team titles.')})
    }
    if(champion.bot) return finish()
    pool.query('INSERT INTO tournament_titles(tournament_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[r.id,champion.userId])
      .then(finish).catch(err=>{console.error(err);close(r,'Could not save tournament result.')})
  }
  function fight(r,pair) {
    const [left,right]=pair.players
    const players=pair.players.flatMap(seats)
    const [p1,p2]=players
    const matchId=randomUUID()
    function settle(winner) {
      if(pair.winner) return
      pair.winner=winner
      for(const p of players){
        p.match=null
        if(!seats(winner).includes(p)) {
          p.out=true
          if(held.get(p.userId)===r) held.delete(p.userId)
        }
      }
      advance(r)
    }
    if(withdrawn(left) || withdrawn(right)) return settle(withdrawn(left)?right:left)
    const match={matchId,p1,p2,p1Char:p1.character,p2Char:p2.character,
      p1Loadout:p1.loadout,p2Loadout:p2.loadout,private:true,started:true,
      format:'tournament',stage:stage(),botDifficulty:'hard'}
    const common={matchId,stage:match.stage,mode:r.teams?'online2v2':'online'}
    if(r.teams) Object.assign(match,{mode:'2v2',players,format:'teamTournament'})
    players.forEach((p,i)=>{
      const slot=['p1','p2','e1','e2'][i]
      p.team=i<seats(left).length?1:2
      p.slot=slot
      match[slot]=p
      match[slot+'Loadout']=p.loadout
      common[slot+'Char']=match[slot+'Char']=p.character
      common[slot+'Username']=p.username
    })
    if(players.every(p=>p.bot)){
      // Use the combat engine without broadcasting or waiting on the frame clock.
      const game=createMatch(onlineConfig(match))
      const simulate=()=>{
        for(let i=0;i<64 && game.phase!=='over';i++) step(game)
        if(game.phase==='over') settle(game.winner===1?left:right)
        else setImmediate(simulate)
      }
      return setImmediate(simulate)
    }
    match.tournamentEnd=winner=>{
      if(pair.winner) return
      if(r.teams) for(const p of players) p.lastScores=match.arena.game.scores
      match.arena.stop()
      remove(matchId)
      settle(winner===1?left:right)
    }
    function audience(){
      const ids=players.filter(p=>!p.bot).map(p=>p.socketId)
      return ids.length?io.to(ids):null
    }
    let room=audience()
    if(r.teams) match.teamDeparture=p=>{
      if(!p || p.bot || pair.winner) return
      replace(p)
      room=audience()
      if(match.arena.game.rounds.includes(2)) return
      if(withdrawn(p.team===1?left:right)) return match.tournamentEnd(3-p.team)
      match.arena.takeover(p.slot,p.username)
      publish(r)
    }
    track(matchId,match)
    for(const p of players){
      p.match=matchId
      send(p,'match:start',{...common,side:p.team===1?'left':'right',slot:p.slot})
    }
    match.arena=startArena(match,(state,reliable)=>{
      if(room) (reliable?room:room.volatile).emit('state:sync',{matchId,state})
    },game=>match.tournamentEnd(game.winner))
  }
  function schedule(r,list) {
    const round=[]
    for(let i=0;i<list.length;i+=2) round.push({players:list.slice(i,i+2)})
    r.rounds.push(round)
    publish(r)
    r.timer=setTimeout(()=>{for(const pair of round) fight(r,pair)},breakMs)
  }
  function replace(p){
    held.delete(p.userId)
    p.left=p.bot=true
    p.username='CPU'
    p.socketId=null
  }
  function seedTeams(r){
    release(r)
    r.expires=null
    const names=new Set(r.players.map(p=>p.username))
    function opponent(){
      const p=bot(names)
      names.add(p.username)
      return p
    }
    while(r.teams.length<8) r.teams.push({members:[opponent(),opponent()]})
    r.players=r.teams.flatMap(seats)
    schedule(r,shuffle(r.teams))
  }
  function queueFriends(players){
    if(!teamQueue){
      const r={id:randomUUID(),kind:'duo',teams:[],players:[],rounds:[],ids:[],expires:Date.now()+wait}
      r.timer=setTimeout(()=>seedTeams(r),wait)
      teamQueue=r
    }
    teamQueue.teams.push({members:players})
    teamQueue.players.push(...players)
    for(const p of players) held.set(p.userId,teamQueue)
    if(teamQueue.teams.length===8) seedTeams(teamQueue)
    else publish(teamQueue)
  }
  function begin(r) {
    if(r.kind!=='public' && r.players.length!==r.ids.length) return close(r,'Invitations expired. The group was incomplete.')
    release(r)
    r.expires=null
    if(r.kind==='duo') return queueFriends(r.players)
    if(r.kind==='squad'){
      const seats=r.ids.map(id=>r.players.find(p=>p.userId===id))
      close(r)
      return launchTeams(seats.slice(0,2),seats.slice(2),'friends2v2')
    }
    const names=new Set(r.players.map(p=>p.username))
    while(r.players.length<8){
      const rival=bot(names)
      names.add(rival.username)
      r.players.push(rival)
    }
    schedule(r,shuffle(r.players))
  }
  function leave(socket) {
    const r=held.get(socket.userId)
    const p=r?.players.find(x=>x.socketId===socket.id)
    if(!p) return
    if(r.teams){
      if(p.match) return // Live departures go through the arena's forfeit handler.
      replace(p)
      if(!r.rounds.length){
        r.teams=r.teams.filter(team=>!withdrawn(team))
        r.players=r.teams.flatMap(seats)
        if(!r.teams.length) return close(r)
      }
      return publish(r)
    }
    held.delete(p.userId)
    if(r.rounds.length){p.left=true;return}
    if(r.kind!=='public') return close(r,'A player left the group.')
    r.players.splice(r.players.indexOf(p),1)
    if(!r.players.length) close(r)
    else publish(r)
  }
  function attach(socket) {
    const id=socket.userId
    let joining=false
    socket.on('disconnect',()=>leave(socket))
    socket.on('events:join',async data=>{
      if(joining) return
      joining=true
      const reject=error=>socket.emit('match:error',{error})
      try {
        const {kind,invite,ids=[],color}=data || {}
        if(busy(id) || held.has(id)) return reject('Already queued or playing.')
        const player=await member(socket,{color})
        let r
        if(invite){
          r=rooms.get(invite)
          if(!r || !r.ids.includes(id) || r.expires<=Date.now()) return reject('Invite expired or unavailable.')
        } else if(kind==='public') r=queue
        else {
          const count=kind==='duo'?1:kind==='squad'?3:kind==='friends'?7:0
          if(!count || !Array.isArray(ids) || ids.length!==count || new Set(ids).size!==count)
            return reject('Select distinct friends for every seat.')
          const {rows}=await pool.query('SELECT friend_id FROM friends WHERE user_id=$1',[id])
          if(!ids.every(x=>rows.some(row=>row.friend_id===x))) return reject('Select current friends only.')
        }
        if(!socket.connected || busy(id) || held.has(id)) return reject('Already queued or playing.')
        if(!r){
          r={kind,id:randomUUID(),ids:kind==='public'?[]:[id,...ids],players:[],rounds:[],expires:Date.now()+wait}
          rooms.set(r.id,r)
          if(kind==='public') queue=r
          r.timer=setTimeout(()=>begin(r),wait)
        }
        r.players.push(player)
        held.set(id,r)
        if(invite) {
          const pending=invitations.get(id)
          pending?.delete(r)
          if(!pending?.size) invitations.delete(id)
          inbox(id)
        }
        if(!invite) for(const target of r.ids.slice(1)){
          if(!invitations.has(target)) invitations.set(target,new Set())
          invitations.get(target).add(r)
          inbox(target)
        }
        if(r.players.length===(r.kind==='public'?8:r.ids.length)) begin(r)
        else publish(r)
      }catch{reject('Could not join. Check your fighter and friends.')}
      finally{joining=false}
    })
  }
  function unfriend(a,b){
    for(const [host,guest] of [[a,b],[b,a]]){
      const r=held.get(host)
      if(r?.expires && r.ids[0]===host && r.ids.includes(guest)) close(r,'Friend removed.')
    }
  }
  return {attach,held,unfriend}
}
