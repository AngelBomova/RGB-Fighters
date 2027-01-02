import { stages } from './combat/arena.js'
import { forcedColor } from './combat/access.js';
import { resultStatements } from './records.js';
import { randomUUID } from 'node:crypto';
import { competitions } from './events.js';
import { scoutOpponent, initializeTruth, findTruth, releaseTruth, startTruth, learnTruth } from './truth.js';
import { teamLadderOpponents } from './combat/match.js';
import { nextLadderLevel, startArena } from './arena.js';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import 'dotenv/config';
import pool, { initializeDatabase } from './db.js';
import ownerRoutes from './routes/owner.js';
import {record,pruneLogs} from './activity.js';
import authRoutes from './routes/auth.js';
import leaderboardRoutes from './routes/leaderboard.js';
import achievementsRoutes, { unlockAchievement, unlockedFighter, equipped } from './routes/achievements.js';
import friendsRoutes, { INVITE_TYPES, privateInvite, consumePrivate } from './routes/friends.js';
import { checkout, stripeWebhook } from './routes/shop.js';
import { verifySocketToken } from './middleware/auth.js';

const app = express();
const httpServer = createServer(app);
const SERVER_VERSION = 'combat-60hz-v1';
const configuredFrontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
const allowSocketOrigin = (origin, callback) => {
  const allowed =
    !origin ||
    origin === configuredFrontendUrl ||
    (configuredFrontendUrl === 'https://rgbfighters.com' && origin === 'https://www.rgbfighters.com') ||
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);

  callback(null, allowed);
};
const io = new Server(httpServer, {
  cors: {
    origin: allowSocketOrigin,
    methods: ['GET', 'POST'],
  },
});

app.use(cors());
app.use((req,res,next)=>{
  res.once('finish',()=>{
    if (res.statusCode>=500) {
      const route=req.route?.path || 'request'
      record('Server error',req.username || '',req.method+' '+route+' ('+res.statusCode+')')
    }
  })
  next()
});
app.post('/api/shop/webhook',express.raw({type:'application/json'}),stripeWebhook);
app.use(express.json());
app.use('/api/shop',checkout);

app.get('/api/health', (req, res) => {
  res.json({ ok: true, version: SERVER_VERSION, inviteTypes: [...INVITE_TYPES] });
});

app.use('/api/auth', authRoutes);
app.use('/api/owner',ownerRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/achievements', achievementsRoutes);
app.use('/api/friends', friendsRoutes);

app.post('/api/match/leave', async (req, res) => {
  try {
    const { token, matchId } = req.body || {};
    if (!token || !matchId) {
      return res.status(400).json({ ok: false, error: 'Missing token or matchId' });
    }

    let decoded;
    try { decoded = await verifySocketToken(token); }
    catch { return res.status(401).json({error:'Invalid or expired session'}); }
    const match = activeMatches.get(matchId);
    if (!match) {
      return res.json({ ok: true, ended: false });
    }

    const leavingSocketId =
      (match.players || [match.p1,match.p2]).find(p=>p.userId===decoded.id)?.socketId;

    if (!leavingSocketId) {
      return res.status(403).json({ ok: false, error: 'Not part of match' });
    }

    await forfeitMatch(matchId, leavingSocketId);
    return res.json({ ok: true, ended: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err) });
  }
});

const PORT = process.env.PORT || 3001;

const matchmakingQueue = [];
const teamMatchmakingQueue = [];
const activeMatches = new Map();
const socketUserMap = new Map();
const matchForUser = new Map();
function logMatch(event,match,detail='') {
  const players=match.players || [match.p1,match.p2]
  const names=players.map(p=>p.username || 'CPU').join(' / ')
  const mode=match.format || match.mode || '1v1'
  record(event,names,(match.private?'Private ':'')+mode+' '+detail)
}
function trackMatch(matchId, match) {
  logMatch('Match created',match)
  activeMatches.set(matchId, match);
  for (const player of match.players || [match.p1,match.p2]) {
    if (player.userId && !player.bot) matchForUser.set(player.userId,matchId);
  }
}
function removeMatch(matchId) {
  const match = activeMatches.get(matchId);
  if (!match) return;
  for (const player of match.players || [match.p1,match.p2]) {
    if (matchForUser.get(player.userId) === matchId) matchForUser.delete(player.userId);
  }
  if (match.p2.truth) releaseTruth();
  activeMatches.delete(matchId);
}

const social = io.of('/friends');
social.use(async (socket,next) => {
  try {
    socket.data.userId = (await verifySocketToken(socket.handshake.auth?.token)).id;
    next();
  } catch {
    next(new Error('Sign in to use Friends List'));
  }
});
social.on('connection',socket => socket.join('user:'+socket.data.userId));
app.locals.friendsChanged = (a,b) => social.to('user:'+a).to('user:'+b).emit('friends:changed');

app.locals.liveStats=()=>{
  const ids=new Set()
  for (const s of io.sockets.sockets.values()) ids.add(s.userId)
  for (const s of social.sockets.values()) ids.add(s.data.userId)
  return {ids,matches:activeMatches.size}
}
app.locals.disconnectUser=id=>{
  for (const s of io.sockets.sockets.values()) if (s.userId===id) s.disconnect(true)
  social.in('user:'+id).disconnectSockets(true)
}

const privateInviteSessions = new Map();
const privateByUser = new Map();
function clearPrivate(session, error) {
  if (privateInviteSessions.get(session.id) !== session) return;
  clearTimeout(session.timer);
  privateInviteSessions.delete(session.id);
  for (const player of session.players.values()) {
    privateByUser.delete(player.userId);
    if (error) io.to(player.socketId).emit('match:error',{error});
  }
}
app.locals.cancelPrivate = (a,b) => {
  events.unfriend(a,b);
  const entry=queuedTeams.get(a);
  if (entry && entry===queuedTeams.get(b)) dropTeam(entry,true);
  for (const user of [a,b]) {
    const session = privateByUser.get(user);
    if (session && [a,b].includes(session.from_user_id) && [a,b].includes(session.to_user_id)) {
      clearPrivate(session,'Friend removed');
    }
  }
};


const STAGES = Object.keys(stages);
const BOT_NAMES = ['VantaRush','EchoBlade','ArcWarden','NovaKnell','HexRunner','ZeroFlux','GlassFang','StormVeil','RiftHound','NightPulse','NeonDrift','IronComet','VoltShark','MoonBreaker','VoidBloom','AshCipher'];
const BOT_CHARACTERS = ['red', 'blue', 'green', 'black', 'white', 'purple', 'yellow', 'orange', 'gray', 'brown', 'pink'];
const BOT_DIFFICULTIES = ['hard','expert'];
const randomStage = () => STAGES[Math.floor(Math.random() * STAGES.length)];
const randomChoice = (items) => items[Math.floor(Math.random() * items.length)];
const isBotPlayer = (player) => !!player?.bot;
const socketIdsForMatch = (match) => {
  if (Array.isArray(match?.players)) return [...new Set(match.players.map(player=>player.socketId).filter(Boolean))];
  return [match?.p1?.socketId, match?.p2?.socketId].filter(Boolean);
};

const queuedTeams = new Map();
function dropTeam(entry, notify=false) {
  clearTimeout(entry.botTimer);
  const index=teamMatchmakingQueue.indexOf(entry);
  if(index>=0) teamMatchmakingQueue.splice(index,1);
  for(const p of entry.players) if(p.userId) {
    queuedTeams.delete(p.userId);
    if(notify) io.to(p.socketId).emit('queue:cancelled');
  }
}
function cancelTeam(socket) {
  const entry=queuedTeams.get(socket.userId);
  if(entry?.players.some(p=>p.socketId===socket.id)) dropTeam(entry,true);
}

class LockedTeamFighter extends Error {}

async function requireTeamFighter(socket,color,ownSlot=false) {
  if (!await unlockedFighter(socket.userId,socket.username,color,ownSlot))
    throw new LockedTeamFighter('Choose an unlocked fighter for each slot.');
}

async function teamMember(socket,options={}) {
  const {userId,username}=socket;
  const character=forcedColor(username) || options.color;
  await requireTeamFighter(socket,character,true);
  const enemies=[options.first ?? 'green',options.second ?? 'yellow'];
  for (const color of enemies) await requireTeamFighter(socket,color);
  const loadout=await equipped(userId,username,character);
  const stage=STAGES.includes(options.stage)?options.stage:'default';
  const difficulty=['easy','medium','hard'].includes(options.difficulty)?options.difficulty:'medium';

  return {socketId:socket.id,userId,username,character,stage,loadout,difficulty,enemies};
}
async function partner(socket,options) {
  const character=options.partner;
  await requireTeamFighter(socket,character);
  const loadout=await equipped(socket.userId,socket.username,character);
  return options.cpu ? {bot:true,character,username:'CPU',loadout} :
    {guest:true,socketId:socket.id,character,username:'Local P2',loadout};
}

function launchTeams(left,right,format,level=0) {
  const host=left[0], ladder=format==='ladder2v2';
  const matchId='team_'+randomUUID();
  const colors=ladder ? teamLadderOpponents(level,BOT_CHARACTERS) : host.enemies;
  const rivals=right || colors.map((character,i)=>({character,bot:true,username:'CPU '+(i+1)}));
  const players=[...left,...rivals].map((p,i)=>({...p,slot:['p1','p2','e1','e2'][i],team:i<2?1:2}));
  const match={matchId,mode:'2v2',private:format!=='online2v2',players,started:true,
    botDifficulty:ladder && level===9?'hard':format==='online2v2'?'medium':host.difficulty,
    stage:ladder?randomStage():resolveMapVote(players.map(p=>p.stage)),format,level};
  const common={matchId,mode:'online2v2',stage:match.stage,level:ladder?level+1:null};
  for(const p of players) {
    match[p.slot]=p;
    match[p.slot+'Loadout']=p.loadout;
    common[p.slot+'Username']=p.username;
    common[p.slot+'Char']=match[p.slot+'Char']=p.character;
  }
  trackMatch(matchId,match);
  for(const p of players.filter(p=>p.userId)) {
    const guest=players.find(q=>q.guest && q.socketId===p.socketId);
    io.to(p.socketId).emit('match:start',{...common,side:p.team===1?'left':'right',slot:p.slot,guestSlot:guest?.slot});
  }
  const room=io.to(socketIdsForMatch(match));
  match.arena=startArena(match,(state,reliable)=>{
    (reliable?room:room.volatile).emit('state:sync',{matchId,state});
  },()=>{
    if (nextLadderLevel(match,host.socketId)!==null) {
      // The arena clock has stopped. Keep both slots reserved until Continue or Exit.
      if (!left.every(p=>io.sockets.sockets.has(p.socketId))) closeLadder(match);
      return;
    }
    settleArena(match).catch(err=>console.error('Team result failed',err));
  });
}

function closeLadder(match) {
  removeMatch(match.matchId);
  emitToMatch(match,'match:ended',{reason:'Teammate left'});
}

function queueTeam(players) {
  const waiting=teamMatchmakingQueue[0];
  if(waiting) {
    dropTeam(waiting);
    return launchTeams(waiting.players,players,'online2v2');
  }
  const entry={players};
  teamMatchmakingQueue.push(entry);
  for(const player of players.filter(p=>p.userId)) {
    queuedTeams.set(player.userId,entry);
    io.to(player.socketId).emit('team:queued');
  }
  entry.botTimer=setTimeout(()=>{
    dropTeam(entry);
    const names=BOT_NAMES.filter(name=>!/(CPU|Bot|AI)$/.test(name) && !players.some(p=>p.username===name));
    const opponents=players.map(()=>({
      bot:true,character:randomChoice(BOT_CHARACTERS),
      username:names.splice(Math.floor(Math.random()*names.length),1)[0]
    }));
    launchTeams(players,opponents,'online2v2');
  },15000);
}

function resolveMapVote(votes) {
  const counts = new Map();
  votes.filter((stage) => STAGES.includes(stage)).forEach((stage) => counts.set(stage, (counts.get(stage) || 0) + 1));
  if (!counts.size) return randomStage();
  const maxVotes = Math.max(...counts.values());
  const tied = [...counts.entries()].filter(([, count]) => count === maxVotes).map(([stage]) => stage);
  return randomChoice(tied);
}

function emitToMatch(match, event, payloadFactory) {
  socketIdsForMatch(match).forEach((socketId) => {
    const payload = typeof payloadFactory === 'function' ? payloadFactory(socketId) : payloadFactory;
    io.to(socketId).emit(event, payload);
  });
}

async function forfeitMatch(matchId, leavingSocketId) {
  const match = activeMatches.get(matchId);
  if (!match || match.resultRecorded) return false;
  if (nextLadderLevel(match,match.p1.socketId)!==null) {
    closeLadder(match);
    return true;
  }
  const leaving=(match.players || [match.p1,match.p2]).find(p=>p.socketId===leavingSocketId)
  if (match.teamDeparture && leaving) {
    match.teamDeparture(leaving)
    if(matchForUser.get(leaving.userId)===matchId) matchForUser.delete(leaving.userId)
    return true
  }
  // A disconnect during the cinematic cannot reverse a clinched result.
  if (match.arena?.game.rounds.includes(2)) return true;
  if (leaving) record('Forfeit',leaving.username,match.format || match.mode)

  if (match.tournamentEnd) { match.tournamentEnd(leaving===match.p1?2:1); return true; }
  if (match.mode === '2v2') {
    const leavingPlayer = match.players?.find((player) => player.socketId === leavingSocketId);
    const losingTeam = leavingPlayer?.team || 1;
    const winnerTeamText = losingTeam === 1 ? 'Team 2' : 'Team 1';
    try {
      await processMatchResult(matchId, winnerTeamText === 'Team 1' ? 2 : 0, winnerTeamText === 'Team 2' ? 2 : 0, null, winnerTeamText);
    } catch (err) {
      console.error('2v2 forfeit db err', err);
      return false;
    }
    emitToMatch(match, 'match:ended', { winnerTeam: winnerTeamText });
    return true;
  }

  const leavingIsP1 = match.p1.socketId === leavingSocketId;
  const winner = leavingIsP1 ? match.p2 : match.p1;
  const p1Rounds = leavingIsP1 ? 0 : 2;
  const p2Rounds = leavingIsP1 ? 2 : 0;

  try {
    await processMatchResult(matchId, p1Rounds, p2Rounds, winner.userId, leavingIsP1 ? 'Team 2' : 'Team 1');
  } catch (err) {
    console.error('match forfeit db err', err);
    return false;
  }

  emitToMatch(match, 'match:ended', { winner: winner.userId || null });
  return true;
}

function settleArena(match) {
  const {rounds, winner} = match.arena.game;
  const winnerId = match.mode === '2v2' ? null : match['p'+winner].userId;
  return processMatchResult(match.matchId, rounds[0], rounds[1], winnerId, 'Team '+winner);
}

async function processMatchResult(matchId, p1Rounds, p2Rounds, winnerId, winnerTeamText = '') {
  const match = activeMatches.get(matchId);
  if (!match) return false;
  if (match.resultRecorded) return true;
  match.resultRecorded = true;
  logMatch('Match ended',match,p1Rounds+' - '+p2Rounds+' '+winnerTeamText);
  match.arena?.stop();

  try {
    let eloChange = 0;
    let isP1Winner = false;
    const p1WonText = winnerTeamText === 'Team 1';
    const p2WonText = winnerTeamText === 'Team 2';

    if (match.p2.truth && !match.arena) {
      emitToMatch(match,'char:forfeit',{reason:'selection cancelled'});
      removeMatch(matchId);
      return true;
    }
    if (match.private) {
      if (match.format==='ladder2v2' && match.level===9 && p1WonText && match.arena?.game.phase==='over') {
        for(const p of [match.p1,match.p2]) {
          await unlockAchievement(p.userId,'ladder:team');
          if (match.p1.difficulty==='hard') await unlockAchievement(p.userId,'ladder:'+p.character+':hard');
        }
      }
      if (match.mode!=='2v2' && winnerId && match.arena?.game.phase==='over' && (p1WonText?match.p2Char:match.p1Char)==='rainbow')
        await unlockAchievement(winnerId,'online:rainbow');
      emitToMatch(match, 'match:result', (socketId) => {
        const player = match.players?.find((entry) => entry.socketId === socketId);
        const winner = player ? (player.team === 1 ? p1WonText : p2WonText) : socketId === match.p1?.socketId ? p1WonText : p2WonText;
        return { winner, scores:match.arena?.game.scores, winnerTeamText, wins: undefined, losses: undefined, eloChange: 0 };
      });
      removeMatch(matchId);
      return true;
    }

    if (match.mode === '2v2') {
      const team1Won = winnerTeamText === 'Team 1' || p1Rounds > p2Rounds;
      const humans = (match.players || []).filter((player) => player.userId && !player.bot);
      const winner=team1Won?1:2;
      await pool.batch([
        ...humans.flatMap(p=>resultStatements(p.userId,p.team===winner,true)),
        ['INSERT INTO team_matches (p1,p2,e1,e2,winning_team,p1_rounds,p2_rounds) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [match.p1.userId,match.p2.userId,match.e1.userId ?? null,match.e2.userId ?? null,winner,p1Rounds,p2Rounds]]
      ]);
      for (const player of humans) {
        io.to(player.socketId).emit('match:result', {winner:player.team===winner,mode:'2v2',scores:match.arena?.game.scores,winnerTeamText,eloChange:0});
      }
      removeMatch(matchId);
      return true;
    }
    const p1IsBot = isBotPlayer(match.p1);
    const p2IsBot = isBotPlayer(match.p2);
    const p1Won = winnerTeamText === 'Team 1' || (!!winnerId && String(winnerId) === String(match.p1.userId));
    const p2Won = winnerTeamText === 'Team 2' || (!!winnerId && String(winnerId) === String(match.p2.userId));

    if (p1IsBot || p2IsBot) {
      isP1Winner = p1Won;
      const human = p1IsBot ? match.p2 : match.p1;
      const humanWon = p1IsBot ? p2Won : p1Won;
      const bot = p1IsBot ? match.p1 : match.p2;

      if (bot.truth || bot.adaptive) {
        await learnTruth(human.userId,bot.observed).catch(err => console.error('AI learning failed',err));
      }
      if (human?.userId) {
        await pool.batch([
          ...(bot.truth ? resultStatements(bot.userId,!humanWon) : []),
          ...resultStatements(human.userId,humanWon),
          ['INSERT INTO matches (player1_id, player2_id, winner_id, p1_rounds, p2_rounds, elo_change) VALUES ($1, $2, $3, $4, $5, $6)',
            [match.p1.userId ?? null,match.p2.userId ?? null,(humanWon ? human.userId : bot.userId) ?? null,p1Rounds,p2Rounds,0]]
        ]);
        if (humanWon && String(bot?.character || '').toLowerCase() === 'rainbow') {
          await unlockAchievement(human.userId, 'online:rainbow');
        }
      }
    } else if (!winnerId) {
      await pool.batch([
        ...resultStatements(match.p1.userId,false),
        ...resultStatements(match.p2.userId,false),
        ['INSERT INTO matches (player1_id, player2_id, winner_id, p1_rounds, p2_rounds, elo_change) VALUES ($1, $2, $3, $4, $5, $6)',
          [match.p1.userId,match.p2.userId,null,p1Rounds,p2Rounds,0]]
      ]);
    } else {
      isP1Winner = String(winnerId) === String(match.p1.userId);
      const winnerRounds = isP1Winner ? p1Rounds : p2Rounds;
      const loserRounds = isP1Winner ? p2Rounds : p1Rounds;
      eloChange = winnerRounds === 2 && loserRounds === 0 ? 20 : winnerRounds === 2 && loserRounds === 1 ? 10 : 0;

      await pool.batch([
        ...resultStatements(winnerId,true,false,eloChange),
        ...resultStatements(isP1Winner ? match.p2.userId : match.p1.userId,false,false,-eloChange),
        ['INSERT INTO matches (player1_id, player2_id, winner_id, p1_rounds, p2_rounds, elo_change) VALUES ($1, $2, $3, $4, $5, $6)',
          [match.p1.userId, match.p2.userId, winnerId, p1Rounds, p2Rounds, eloChange]],
      ]);

      const loserChar = String((isP1Winner ? match.p2Char : match.p1Char) || '').toLowerCase();
      if (loserChar === 'rainbow') {
        await unlockAchievement(winnerId, 'online:rainbow');
      }
    }

    const p1Data = match.p1.userId ? await pool.query('SELECT elo, wins, losses FROM users WHERE id = $1', [match.p1.userId]) : { rows: [] };
    const p2Data = match.p2.userId ? await pool.query('SELECT elo, wins, losses FROM users WHERE id = $1', [match.p2.userId]) : { rows: [] };
    const p1Record = p1Data.rows?.[0] || { elo: 0, wins: 0, losses: 0 };
    const p2Record = p2Data.rows?.[0] || { elo: 0, wins: 0, losses: 0 };

    if (match.p1.socketId) {
      io.to(match.p1.socketId).emit('match:result', {
        winner: p1Won,
        newElo: p1Record.elo,
        wins: p1Record.wins,
        losses: p1Record.losses,
        eloChange: winnerId ? (isP1Winner ? eloChange : -eloChange) : 0,
      });
    }

    if (match.p2.socketId) {
      io.to(match.p2.socketId).emit('match:result', {
        winner: p2Won,
        newElo: p2Record.elo,
        wins: p2Record.wins,
        losses: p2Record.losses,
        eloChange: winnerId ? (isP1Winner ? -eloChange : eloChange) : 0,
      });
    }

    console.log('Match result recorded:', {
      matchId,
      p1UserId: match.p1.userId,
      p2UserId: match.p2.userId,
      p1Rounds,
      p2Rounds,
      winnerId,
      p1Record,
      p2Record,
    });

    removeMatch(matchId);
    return true;
    } catch (err) {
      // Never replay writes after a post-commit failure.
      removeMatch(matchId);
      emitToMatch(match, 'match:error', { error: 'Could not confirm match result' });
      console.error('Match end error:', err);
      throw err;
    }
  }


io.use(async(socket,next)=>{
  try {
    const token=socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(' ')[1]
    const decoded=await verifySocketToken(token)
    socket.userId=decoded.id
    socket.username=decoded.username
    next()
  } catch {
    next(new Error('Invalid or expired session'))
  }
})

const events=competitions({io,social,
  ...(process.env.NODE_ENV==='test' && process.env.FAST_EVENTS==='1'?{wait:2500,breakMs:150}:{}),
  member:teamMember,launchTeams,stage:randomStage,track:trackMatch,remove:removeMatch,
  busy:id=>privateByUser.has(id) || queuedTeams.has(id) || matchForUser.has(id) || matchmakingQueue.some(p=>p.userId===id),
  bot:names=>({username:randomChoice(BOT_NAMES.filter(n=>!names.has(n))),character:randomChoice(BOT_CHARACTERS),bot:true})
})

io.on('connection', (socket) => {
  events.attach(socket)
  record('Connected',socket.username)
  console.log(`Player connected: ${socket.id} (${socket.username})`);

  const getOpponentStats = async (oppId, fallbackUsername = 'Player') => {
    if (!oppId) return { username: fallbackUsername, wins: 0, losses: 0 };
    const result = await pool.query(
      'SELECT username, wins, losses FROM users WHERE id = $1',
      [oppId]
    );
    return result.rows[0] || { username: fallbackUsername, wins: 0, losses: 0 };
  };

  const loadPlayerStats = async (match) => {
    try {
      return await Promise.all([match.p1,match.p2].map(p => getOpponentStats(p.userId,p.username)));
    } catch (err) {
      removeMatch(match.matchId);
      emitToMatch(match,'match:error',{error:'Could not start the match. Please try again.'});
      console.error('Could not load players',err);
      return null;
    }
  };

  const startSelectTimer = (matchId) => {
    const match = activeMatches.get(matchId);
    if (!match) return;

    emitToMatch(match, 'char:selectStart', (socketId) => ({
      timeLimit: 20000,
      matchId,
      side: socketId === match.p1.socketId ? 'left' : 'right',
      slot: socketId === match.p2.socketId ? 'p2' : 'p1',
      mode: match.mode === '2v2' ? 'online2v2' : 'online',
      requireMap: true,
      stages: STAGES,
    }));

    setTimeout(async () => {
      const current = activeMatches.get(matchId);
      if (!current || current.started) return;

      if (current.p1Ready && !current.p1Map) current.p1Map = randomStage();
      if (current.p2Ready && !current.p2Map) current.p2Map = randomStage();

      const p1Ready = !!current.p1Ready && !!current.p1Map;
      const p2Ready = !!current.p2Ready && !!current.p2Map;
      if (p1Ready && p2Ready) {
        maybeStartMatch(matchId);
        return;
      }

      if (current.private) {
        emitToMatch(current, 'char:forfeit', { reason: 'private-timeout' });
        removeMatch(matchId);
        return;
      }

      if (!p1Ready && !p2Ready) {
        await processMatchResult(matchId, 0, 0, null).catch((e) => console.error('both timeout result err', e));
        emitToMatch(current, 'char:forfeit', { reason: 'both' });
        removeMatch(matchId);
        return;
      }

      const winner = p1Ready ? current.p1 : current.p2;
      const p1Rounds = winner === current.p1 ? 2 : 0;
      const p2Rounds = winner === current.p2 ? 2 : 0;
      await processMatchResult(matchId, p1Rounds, p2Rounds, winner.userId || null, winner === current.p1 ? 'Team 1' : 'Team 2')
        .catch((e) => console.error('forfeit result err', e));
      emitToMatch(current, 'char:forfeit', { reason: 'no-character-or-map', winner: winner.userId || null });
      removeMatch(matchId);
    }, 20000);
  };

  const maybeStartMatch = async (matchId) => {
    const match = activeMatches.get(matchId);
    if (!match || match.started) return;
    if (!match.p1Ready || !match.p2Ready || !match.p1Map || !match.p2Map) return;

    match.stage = resolveMapVote([match.p1Map, match.p2Map]);
    match.started = true;
    if (match.p2.truth) {
      let allowed = false;
      try { allowed = await startTruth(); }
      catch (err) { console.error('Could not confirm daily AI limit',err); }
      if (activeMatches.get(matchId) !== match || match.resultRecorded) return;
      if (!allowed) {
        emitToMatch(match,'char:forfeit',{reason:'AI unavailable'});
        removeMatch(matchId);
        return;
      }
    }
    match.arena = startArena(match, (state, reliable) => {
      const room = io.to(socketIdsForMatch(match));
      (reliable ? room : room.volatile).emit('state:sync', { matchId, state });
    }, () => settleArena(match).catch(err => console.error('Result failed', err)));

    if (match.mode === '2v2') {
      return;
    }

    const common = {
      matchId,
      p1Char: match.p1Char,
      p2Char: match.p2Char,
      p1UserId: match.p1.userId || null,
      p2UserId: match.p2.userId || null,
      p1Username: match.p1.username,
      p2Username: match.p2.username,
      stage: match.stage,
      bot: !!match.bot,
      botDifficulty: match.botDifficulty || null,
    };

    if (match.p1.socketId) {
      io.to(match.p1.socketId).emit('match:start', {
        ...common,
        side: 'left',
      });
    }
    if (match.p2.socketId) {
      io.to(match.p2.socketId).emit('match:start', {
        ...common,
        side: 'right',
      });
    }
  };

  const createOnline1v1Match = async (p1, p2, { bot = false, privateMatch = false } = {}) => {
    const matchId = `${p1.socketId || 'bot'}_${p2.socketId || 'bot'}_${Date.now()}`;


    trackMatch(matchId, {
      matchId,
      mode: '1v1',
      private: privateMatch,
      p1,
      p2,
      bot,
      botDifficulty: p2.bot ? p2.difficulty : p1.bot ? p1.difficulty : null,
      p1Ready: !!p1.bot,
      p2Ready: !!p2.bot,
      p1Char: p1.bot ? p1.character : null,
      p2Char: p2.bot ? p2.character : null,
      p1Map: p1.bot ? p1.stage : null,
      p2Map: p2.bot ? p2.stage : null,
      stage: null,
      startTime: Date.now(),
      started: false,
    });

    const match = activeMatches.get(matchId);
    const stats = await loadPlayerStats(match);
    if (!stats || activeMatches.get(matchId) !== match) return;
    const [p1Stats,p2Stats] = stats;

    if (p1.socketId) {
      io.to(p1.socketId).emit('queue:matched', {
        matchId,
        opponent: { username: p2.username, wins: p2Stats.wins, losses: p2Stats.losses, bot: !!p2.bot },
        side: 'left',
        bot: !!p2.bot,
      });
    }
    if (p2.socketId) {
      io.to(p2.socketId).emit('queue:matched', {
        matchId,
        opponent: { username: p1.username, wins: p1Stats.wins, losses: p1Stats.losses, bot: !!p1.bot },
        side: 'right',
        bot: !!p1.bot,
      });
    }

    setTimeout(() => {
      const current = activeMatches.get(matchId);
      if (!current) return;
      startSelectTimer(matchId);
      maybeStartMatch(matchId);
    }, 600);

    return match;
  };

  const createBotOpponent = () => ({
    socketId: null,
    userId: null,
    username: randomChoice(BOT_NAMES),
    bot: true,
    character: randomChoice(BOT_CHARACTERS),
    difficulty: randomChoice(BOT_DIFFICULTIES),
    stage: randomStage(),
  });

  socket.on('queue:join', async (data) => {
    const { side, mode = '1v1' } = data || {};
    const userId = socket.userId;
    const username = socket.username;
    socketUserMap.set(socket.id, { userId, username, side, mode });

    console.log(`${username} (${socket.id}) joined queue, side: ${side}, mode: ${mode}`);

    if (mode !== '1v1') {
      socket.emit('match:error', { error: 'Use a 2v2 Online friend invite, then Join Team Queue.' });
      return;
    }

    if (events.held.has(userId) || matchmakingQueue.some(p => p.userId === userId) ||
        privateByUser.has(userId) || queuedTeams.has(userId) || matchForUser.has(userId)) {
      return socket.emit('match:error',{error:'You are already in a queue or match.'});
    }
    const queuePlayer = { socketId: socket.id, userId, username, side, mode };
    const opponentIndex = matchmakingQueue.findIndex((player) => player.mode === mode && player.socketId !== socket.id);
    if (opponentIndex !== -1) {
      const opponent = matchmakingQueue.splice(opponentIndex, 1)[0];
      if (opponent.botTimer) clearTimeout(opponent.botTimer);
      await createOnline1v1Match(opponent, queuePlayer);
    } else {
      queuePlayer.botTimer = setTimeout(async () => {
        const agent = await findTruth(userId);
        const habits=agent?null:await scoutOpponent(userId).catch(()=>null);
        const index = matchmakingQueue.indexOf(queuePlayer);
        if (index === -1) {
          if (agent) releaseTruth();
          return;
        }
        const [waitingPlayer] = matchmakingQueue.splice(index, 1);
        const rival=createBotOpponent()
        if(habits) {
          const style=BOT_NAMES.indexOf(rival.username)%3
          habits[['high','low','jumps'][style]]+=12
          habits.samples+=12
          Object.assign(rival,{adaptive:true,habits,observed:{high:0,low:0,jumps:0,samples:0}})
        }
        await createOnline1v1Match(waitingPlayer, {...rival, ...agent}, { bot: true }).catch((err) => console.error('bot match err', err));
      }, 15000);
      matchmakingQueue.push(queuePlayer);
    }
  });

  let joinRevision = 0;
  function leavePrivate() {
    joinRevision++;
    const session = privateByUser.get(socket.userId);
    if (session?.players.get(socket.userId)?.socketId === socket.id) {
      clearPrivate(session,'Private lobby closed. Rejoin from Friends List.');
    }
  }
  socket.on('private:join', async data => {
    const inviteId = Number(data?.inviteId);
    const userId = socket.userId;
    const revision = ++joinRevision;
    const reject = error => socket.emit('match:error',{error});
    let session;
    try {
      if (!Number.isSafeInteger(inviteId) || inviteId <= 0) return reject('Invalid invite');
      const invite = await privateInvite(inviteId,userId);
      let member;
      if(invite && invite.invite_type!=='private1v1') {
        member=await teamMember(socket,data.team);
        if(invite.invite_type==='versus2v2') member.partner=await partner(socket,data.team);
      }
      if (revision !== joinRevision || !socket.connected) return;
      if (!invite) return reject('Invite expired or unavailable.');
      if (events.held.has(userId) || privateByUser.has(userId) || queuedTeams.has(userId) || matchForUser.has(userId) ||
          matchmakingQueue.some(p => p.userId === userId)) {
        return reject('You are already in a queue or match.');
      }

      session = privateInviteSessions.get(inviteId);
      if (!session) {
        session = { ...invite, id: inviteId, players: new Map() };
        session.timer = setTimeout(() => clearPrivate(session,'Private invite expired.'), Math.ceil(invite.seconds_left*1000));
        privateInviteSessions.set(inviteId,session);
      }
      privateByUser.set(userId,session);
      session.players.set(userId,member || {socketId:socket.id,userId,username:socket.username});
      if (session.players.size === 1) return socket.emit('private:waiting',{inviteId});

      const {from_user_id:a,to_user_id:b} = invite;
      const consumed = await consumePrivate(inviteId,a,b);
      if (consumed) app.locals.friendsChanged(a,b);
      if (privateInviteSessions.get(inviteId) !== session) return;
      if (!consumed) return clearPrivate(session,'Invite expired or unavailable.');
      clearPrivate(session);
      const first=session.players.get(a), second=session.players.get(b);
      switch(invite.invite_type) {
        case 'private1v1': return await createOnline1v1Match(first,second,{privateMatch:true});
        case 'online2v2': return queueTeam([first,second]);
        case 'versus2v2': return launchTeams([first,first.partner],[second,second.partner],'versus2v2');
        default: return launchTeams([first,second],null,invite.invite_type);
      }
    } catch (err) {
      if (err instanceof LockedTeamFighter) return reject(err.message);
      console.error('private join error',err);
      if (session) clearPrivate(session,'Could not join private match.');
      else reject('Could not join private match.');
    }
  });

  // Only an accepted online2v2 invitation can queue a pair.
  socket.on('team:join', () => {
    socket.emit('match:error',{error:'Invite a friend to play 2v2 Online.'});
  });

  socket.on('char:selected', async (data) => {
    const { matchId, character } = data || {};
    const match = activeMatches.get(matchId);
    if (!match || match.started) return;

    // ensure socket is participant
    if (socket.id !== match.p1.socketId && socket.id !== match.p2.socketId) return;

    const isP1 = socket.id === match.p1.socketId;
    const playerUsername = isP1 ? match.p1.username : match.p2.username;
    const selectedCharacter = forcedColor(playerUsername) || character;
    let loadout;
    const revision = socket.selectionRevision = (socket.selectionRevision || 0) + 1;
    try {
      if (!await unlockedFighter(socket.userId, playerUsername, selectedCharacter)) {
        socket.emit('match:error', { error: 'Fighter is locked' });
        return;
      }
      loadout = await equipped(socket.userId, playerUsername, selectedCharacter);
    } catch (error) {
      console.error('Character validation failed', error);
      socket.emit('match:error', { error: 'Could not verify fighter unlock' });
      return;
    }
    if (match.started || activeMatches.get(matchId) !== match || socket.selectionRevision !== revision) return;
    if (isP1) {
      match.p1Loadout = loadout;
      match.p1Char = selectedCharacter;
      match.p1Ready = true;
      if (match.p2.socketId) io.to(match.p2.socketId).emit('opponent:charSelected', { character: selectedCharacter, slot: 'p1' });
    } else {
      match.p2Loadout = loadout;
      match.p2Char = selectedCharacter;
      match.p2Ready = true;
      if (match.p1.socketId) io.to(match.p1.socketId).emit('opponent:charSelected', { character: selectedCharacter, slot: 'p2' });
    }

    maybeStartMatch(matchId);
  });

  socket.on('map:selected', (data) => {
    const { matchId, stage } = data || {};
    const match = activeMatches.get(matchId);
    if (!match || match.started || !STAGES.includes(stage)) return;
    if (socket.id !== match.p1.socketId && socket.id !== match.p2.socketId) return;

    if (socket.id === match.p1.socketId) {
      match.p1Map = stage;
      if (match.p2.socketId) io.to(match.p2.socketId).emit('opponent:mapSelected', { stage });
    } else {
      match.p2Map = stage;
      if (match.p1.socketId) io.to(match.p1.socketId).emit('opponent:mapSelected', { stage });
    }

    maybeStartMatch(matchId);
  });

  socket.on('ladder:continue', data => {
    const match=activeMatches.get(data?.matchId);
    const next=nextLadderLevel(match,socket.id);
    if (next===null) return;
    const party=[match.p1,match.p2];
    if (!party.every(p=>io.sockets.sockets.has(p.socketId))) return closeLadder(match);
    // Retire this ID before launching so repeated clicks cannot skip a battle.
    removeMatch(match.matchId);
    launchTeams(party,null,match.format,next);
  });

  socket.on('input:send', (data) => {
    const arena=activeMatches.get(data?.matchId)?.arena;
    arena?.input(socket.id,data?.inputs);
    if(data?.guest) arena?.input(socket.id,data.guest,true);
  });

  socket.on('queue:cancel', () => {
    leavePrivate();
    const idx = matchmakingQueue.findIndex((p) => p.socketId === socket.id);
    if (idx !== -1) {
      const [queued] = matchmakingQueue.splice(idx, 1);
      if (queued?.botTimer) clearTimeout(queued.botTimer);
      socket.emit('queue:cancelled');
    }
    cancelTeam(socket);
  });

  function leaveMatch() {
    const matchId = matchForUser.get(socket.userId);
    const match = activeMatches.get(matchId);
    if (match && socketIdsForMatch(match).includes(socket.id)) {
      forfeitMatch(matchId, socket.id).catch(err => console.error('forfeit error',err));
    }
  }
  socket.on('match:leave', leaveMatch);
  socket.on('disconnect', () => {
    leavePrivate();
    leaveMatch();
    record('Disconnected',socket.username);
    console.log(`Player disconnected: ${socket.id}`);
    const queueIndex = matchmakingQueue.findIndex((p) => p.socketId === socket.id);
    if (queueIndex !== -1) {
      const [queued] = matchmakingQueue.splice(queueIndex, 1);
      if (queued?.botTimer) clearTimeout(queued.botTimer);
    }
    cancelTeam(socket);
    socketUserMap.delete(socket.id);
  });
});

async function start() {
  try {
    await initializeDatabase();
    await initializeTruth();
    await pruneLogs();
    setInterval(pruneLogs,3600000).unref();
    record('Server started');
    console.log('Database ready');

    httpServer.listen(PORT, () => {
      console.log(`RGB Fighters server running on port ${PORT}`);
      console.log(`Server version: ${SERVER_VERSION}`);
      console.log(`CORS enabled for: ${configuredFrontendUrl} and local dev ports`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
