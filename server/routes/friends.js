import express from 'express';
import pool, { USE_SQLITE } from '../db.js';
import { verifyToken } from '../middleware/auth.js';
import { normalizeUsername, isAllowedUsername } from '../usernameRules.js';

const router = express.Router();
const MAX_FRIENDS = 15;
export const INVITE_TYPES = new Set(['private1v1', 'private2v2', 'online2v2', 'ladder2v2', 'versus2v2']);
const cutoff = USE_SQLITE ? "datetime('now','-60 seconds')" : "CURRENT_TIMESTAMP - INTERVAL '60 seconds'";
const timeLeft = USE_SQLITE
  ? "60 + strftime('%s',gi.created_at) - strftime('%s','now')"
  : '60 + EXTRACT(EPOCH FROM (gi.created_at - CURRENT_TIMESTAMP))';
const pair = '((from_user_id=$1 AND to_user_id=$2) OR (from_user_id=$2 AND to_user_id=$1))';

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function id(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) fail(400, 'Invalid ID');
  return n;
}

router.use(verifyToken);
function route(method, path, run) {
  router[method](path, async (req,res) => {
    try {
      const result = await run(req.userId, req.body || {}, req);
      res.json(result);
    } catch (error) {
      if (!error.status) console.error('Friends operation failed', error);
      res.status(error.status || 500).json({error:error.status ? error.message : 'Could not update friends'});
    }
  });
}

// Serialize changes to either player's list. Ordered row locks avoid deadlocks
// between simultaneous acceptances, including across PostgreSQL connections.
async function withPair(a,b,run) {
  if (a===b) fail(400,'Choose another player');
  return pool.transaction(async db => {
    const lock = USE_SQLITE ? '' : ' FOR UPDATE';
    const users = await db.query('SELECT id FROM users WHERE id IN ($1,$2) ORDER BY id'+lock,[a,b]);
    if (users.rows.length !== 2) fail(404,'Player not found');
    return run(db);
  });
}
// A pending request reserves one slot for both players. Accepting it just
// converts that reservation into a friendship.
async function checkCapacity(db,me,other,{newRequest=false}={}) {
  const {rows} = await db.query(`SELECT u.id,
    (SELECT COUNT(*) FROM friends WHERE user_id=u.id) AS friends,
    (SELECT COUNT(*) FROM friend_requests WHERE to_user_id=u.id AND status='pending') +
    (SELECT COUNT(*) FROM friend_requests WHERE from_user_id=u.id AND status='pending') AS pending
    FROM users u WHERE u.id IN ($1,$2)`,[me,other]);
  for (const user of rows) {
    const used = Number(user.friends) + (newRequest ? Number(user.pending) : 0);
    if (used >= MAX_FRIENDS) {
      fail(409,user.id === me
        ? 'You have no open friend slots. Remove a friend or clear a pending request.'
        : 'This player has no open friend slots.');
    }
  }
}
async function friends(db,a,b) {
  const {rows} = await db.query('SELECT 1 FROM friends WHERE user_id=$1 AND friend_id=$2',[a,b]);
  return !!rows.length;
}

const pageSize = 20;
function requests(me, incoming, cursor) {
  const [owner, other] = incoming ? ['to_user_id','from_user_id'] : ['from_user_id','to_user_id'];
  return pool.query(`SELECT fr.id,fr.from_user_id,fr.to_user_id,u.username,fr.created_at
    FROM friend_requests fr JOIN users u ON u.id=fr.${other}
    WHERE fr.${owner}=$1 AND fr.status='pending' AND fr.id>$2
    ORDER BY fr.id ASC LIMIT $3`, [me,cursor ? id(cursor) : 0,pageSize+1]);
}

route('get','/summary',async me => {
  const {rows} = await pool.query(`SELECT
    EXISTS(SELECT 1 FROM friend_requests WHERE to_user_id=$1 AND status='pending') AS requests,
    EXISTS(SELECT 1 FROM game_invites WHERE created_at > ${cutoff}
      AND ((to_user_id=$1 AND status IN ('pending','accepted')) OR (from_user_id=$1 AND status='accepted'))) AS invites`,[me]);
  return {requests:!!rows[0].requests,invites:!!rows[0].invites};
});

route('get','/',async (me,body,req) => {
  const [received,sent,list,invites] = await Promise.all([
    requests(me,true,req.query.incoming),
    requests(me,false,req.query.outgoing),
    pool.query(`SELECT u.id,u.username,u.elo,u.wins,u.losses FROM friends f JOIN users u ON u.id=f.friend_id
      WHERE f.user_id=$1 ORDER BY lower(u.username)`,[me]),
    pool.query(`SELECT gi.id,gi.from_user_id,gi.to_user_id,gi.invite_type,gi.status,u.username,gi.created_at,
      ${timeLeft} AS seconds_left
      FROM game_invites gi JOIN users u ON u.id=CASE WHEN gi.from_user_id=$1 THEN gi.to_user_id ELSE gi.from_user_id END
      JOIN friends f ON f.user_id=$1 AND f.friend_id=u.id
      WHERE (gi.to_user_id=$1 OR gi.from_user_id=$1) AND gi.status IN ('pending','accepted')
      AND gi.created_at > ${cutoff} ORDER BY gi.id DESC`,[me]),
  ]);
  const incoming = type => invites.rows.filter(i=>i.to_user_id===me && i.status==='pending' && i.invite_type===type);
  return {
    limit:MAX_FRIENDS, friends:list.rows,
    incoming:received.rows.slice(0,pageSize),
    outgoing:sent.rows.slice(0,pageSize),
    moreIncoming:received.rows.length>pageSize,
    moreOutgoing:sent.rows.length>pageSize,
    private1v1Requests:incoming('private1v1'),
    teamRequests:invites.rows.filter(i=>i.to_user_id===me && i.status==='pending' && i.invite_type!=='private1v1'),
    private2v2Requests:incoming('private2v2'),
    online2v2Requests:incoming('online2v2'),
    sentInvites:invites.rows.filter(i=>i.from_user_id===me && i.status==='pending'),
    acceptedInvites:invites.rows.filter(i=>i.status==='accepted'),
  };
});

route('post','/request',async (me,body,req)=>{
  const username=normalizeUsername(body.username);
  if (!isAllowedUsername(username)) fail(400,'Enter a valid username');
  const {rows}=await pool.query(`SELECT id,username FROM users WHERE email<>'truth@bot.invalid' AND lower(username)=lower($1) ORDER BY (username=$1) DESC LIMIT 2`,[username]);
  const target=rows.find(u=>u.username===username) || (rows.length===1 && rows[0]);
  if (!target) fail(404,'Player not found. Check the spelling and capitalization.');
  const other=target.id;
  await withPair(me,other,async db=>{
    if (await friends(db,me,other)) fail(409,'Already friends');
    const existing=await db.query(`SELECT id FROM friend_requests WHERE ${pair} AND status='pending'`,[me,other]);
    if (existing.rows.length) fail(409,'A friend request is already pending');
    await checkCapacity(db,me,other,{newRequest:true});
    await db.query(`INSERT INTO friend_requests (from_user_id,to_user_id) VALUES ($1,$2)
      ON CONFLICT (from_user_id,to_user_id) DO UPDATE SET status='pending',created_at=CURRENT_TIMESTAMP`,[me,other]);
  });
  req.app.locals.friendsChanged(me,other);
  return {ok:true,username:target.username};
});

route('post','/respond',async (me,body,req)=>{
  const requestId=id(body.requestId);
  if (!['accept','decline','cancel'].includes(body.action)) fail(400,'Choose a response');
  const cancel=body.action==='cancel';
  const role=cancel?'from_user_id':'to_user_id';
  const {rows}=await pool.query(`SELECT from_user_id,to_user_id FROM friend_requests
    WHERE id=$1 AND ${role}=$2 AND status='pending'`,[requestId,me]);
  if (!rows.length) fail(404,'Request no longer available');
  const other=cancel?rows[0].to_user_id:rows[0].from_user_id;
  const accept=body.action==='accept';
  await withPair(me,other,async db=>{
    const update=await db.query(`UPDATE friend_requests SET status=$1 WHERE id=$2 AND ${role}=$3 AND status='pending'`,
      [accept?'accepted':'declined',requestId,me]);
    if (!update.rowCount) fail(409,'Request already handled');
    if (!accept) return;
    await checkCapacity(db,me,other);
    await db.query(`INSERT INTO friends (user_id,friend_id) VALUES ($1,$2),($2,$1)
      ON CONFLICT (user_id,friend_id) DO NOTHING`,[me,other]);
  });
  req.app.locals.friendsChanged(me,other);
  return {ok:true};
});

route('post','/unfriend',async (me,body,req)=>{
  const other=id(body.friendId);
  await withPair(me,other,async db=>{
    const result=await db.query(`DELETE FROM friends WHERE (user_id=$1 AND friend_id=$2)
      OR (user_id=$2 AND friend_id=$1)`,[me,other]);
    if (!result.rowCount) fail(404,'Friend not found');
    await db.query(`UPDATE game_invites SET status='cancelled' WHERE ${pair} AND status IN ('pending','accepted')`,[me,other]);
  });
  req.app.locals.friendsChanged(me,other);
  req.app.locals.cancelPrivate(me,other);
  return {ok:true};
});

route('post','/invite',async (me,body,req)=>{
  const other=id(body.friendId);
  const type=body.inviteType || 'private1v1';
  if (!INVITE_TYPES.has(type)) fail(400,'Invalid invite');
  const inviteId=await withPair(me,other,async db=>{
    if (!await friends(db,me,other)) fail(403,'You can only invite friends');
    const args=[me,other,type];
    const existing=await db.query(`SELECT id FROM game_invites WHERE ${pair}
      AND status IN ('pending','accepted') AND created_at > ${cutoff}`,[me,other]);
    if (existing.rows.length) fail(409,'You already have an active invite together');
    await db.query('INSERT INTO game_invites (from_user_id,to_user_id,invite_type) VALUES ($1,$2,$3)',args);
    const {rows}=await db.query(`SELECT id FROM game_invites WHERE from_user_id=$1 AND to_user_id=$2
      AND invite_type=$3 ORDER BY id DESC LIMIT 1`,args);
    // Keep one generation per pair. Insert first so SQLite cannot recycle the old ID.
    await db.query(`DELETE FROM game_invites WHERE ${pair} AND invite_type=$3 AND id<>$4`,[...args,rows[0].id]);
    return rows[0].id;
  });
  req.app.locals.friendsChanged(me,other);
  return {ok:true,inviteId};
});

route('post','/invite/respond',async (me,body,req)=>{
  const inviteId=id(body.inviteId);
  if (!['accept','decline','cancel'].includes(body.action)) fail(400,'Choose a response');
  const cancel=body.action==='cancel';
  const role=cancel?'from_user_id':'to_user_id';
  const {rows}=await pool.query(`SELECT from_user_id,to_user_id,invite_type FROM game_invites
    WHERE id=$1 AND ${role}=$2 AND status='pending'`,[inviteId,me]);
  if (!rows.length) fail(404,'Invite no longer available');
  const other=cancel?rows[0].to_user_id:rows[0].from_user_id;
  await withPair(me,other,async db=>{
    if (!await friends(db,me,other)) fail(403,'Only friends can play privately');
    const result=await db.query(`UPDATE game_invites SET status=$1,created_at=CURRENT_TIMESTAMP
      WHERE id=$2 AND status='pending' AND created_at > ${cutoff}`,
      [body.action==='accept'?'accepted':'declined',inviteId]);
    if (!result.rowCount) fail(409,'Invite expired or already handled');
  });
  req.app.locals.friendsChanged(me,other);
  return {ok:true,inviteId,inviteType:rows[0].invite_type,fromUserId:rows[0].from_user_id};
});

export async function privateInvite(inviteId,me) {
  const {rows}=await pool.query(`SELECT gi.invite_type,gi.from_user_id,gi.to_user_id,${timeLeft} AS seconds_left
    FROM game_invites gi JOIN friends f ON f.user_id=gi.from_user_id AND f.friend_id=gi.to_user_id
    WHERE gi.id=$1 AND (gi.to_user_id=$2 OR gi.from_user_id=$2)
    AND gi.status='accepted' AND gi.created_at > ${cutoff}`,[inviteId,me]);
  return rows[0];
}

export async function consumePrivate(inviteId,a,b) {
  return withPair(a,b,async db=>{
    if (!await friends(db,a,b)) return false;
    const result=await db.query(`UPDATE game_invites SET status='consumed'
      WHERE id=$1 AND from_user_id=$2 AND to_user_id=$3
      AND status='accepted' AND created_at > ${cutoff}`,[inviteId,a,b]);
    return result.rowCount===1;
  });
}

export default router;
