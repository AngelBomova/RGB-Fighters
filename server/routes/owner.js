import express from 'express'
import bcrypt from 'bcryptjs'
import {randomBytes} from 'node:crypto'
import pool from '../db.js'
import {verifyToken} from '../middleware/auth.js'
import {panelUsers} from "../combat/access.js"
import {record,logEntry,banned} from '../activity.js'

const router=express.Router()
const pageSize=25
const access=new Map()
const route=handler=>async(req,res)=>{
  try { await handler(req,res) }
  catch { res.status(500).json({error:'Panel request failed'}) }
}
router.use(verifyToken,(req,res,next)=>{
  res.set('Cache-Control','no-store')
  if (!panelUsers.includes(req.username)) return res.sendStatus(403)
  if (!access.has(req.userId)) access.set(req.userId,{attempts:0,resetAt:0})
  req.panel=access.get(req.userId)
  next()
})

router.get('/status',route(async(req,res)=>{
  const {rows}=await pool.query('SELECT user_id FROM owner_access WHERE user_id=$1',[req.userId])
  res.json({setup:!rows.length})
}))

router.post('/unlock',route(async(req,res)=>{
  const now=Date.now()
  if (now>=req.panel.resetAt) { req.panel.attempts=0; req.panel.resetAt=now+60000 }
  if (++req.panel.attempts>5) return res.status(429).json({error:'Too many attempts. Wait one minute.'})
  const {password,current}=req.body || {}
  const {rows:[user]}=await pool.query(
    'SELECT u.password_hash,a.password_hash AS panel FROM users u LEFT JOIN owner_access a ON a.user_id=u.id WHERE u.id=$1 AND u.username=$2',
    [req.userId,req.username])
  const deny=()=>{
    record('Panel denied',req.username)
    return res.status(403).json({error:'Password check failed'})
  }
  if (!user || typeof password!=='string' || Buffer.byteLength(password)>72) return deny()
  if (!user.panel) {
    if (typeof current!=='string' || !await bcrypt.compare(current,user.password_hash)) return deny()
    if (password.trim().length<12 || await bcrypt.compare(password,user.password_hash))
      return res.status(400).json({error:'Use a different panel password of at least 12 characters.'})
    // Only the request that inserted the credential can complete setup.
    const result=await pool.query('INSERT INTO owner_access(user_id,password_hash) VALUES ($1,$2) ON CONFLICT(user_id) DO NOTHING',
      [req.userId,await bcrypt.hash(password,12)])
    if (result.rowCount!==1) return deny()
    record('Panel setup',req.username)
  } else if (!await bcrypt.compare(password,user.panel)) return deny()
  req.panel.attempts=0
  const session=req.panel.session={key:randomBytes(32).toString('hex'),login:req.loginToken,expires:Date.now()+900000}
  record('Panel unlocked',req.username)
  res.json({key:session.key,expires:session.expires})
}))

router.use((req,res,next)=>{
  const session=req.panel.session
  if (!session || session.expires<=Date.now() || session.login!==req.loginToken ||
      session.key!==req.get('X-Owner-Session')) return res.status(403).json({error:'Unlock the panel again.'})
  next()
})
router.post('/lock',(req,res)=>{
  req.panel.session=null
  record('Panel locked',req.username)
  res.json({ok:true})
})

router.get('/view',route(async(req,res)=>{
  const tab=req.query.tab
  const players=tab==='Players' || tab==='Bans'
  const offset=Math.max(0,Math.min(1000000,parseInt(req.query.offset,10)||0))
  const search='%'+String(req.query.q||'').slice(0,64).toLowerCase().replace(/[!_%]/g,'!$&')+'%'
  const now=Date.now()
  const result=players ? await pool.query(`
    SELECT u.id,u.username,u.wins,u.losses,u.team_wins,u.team_losses,m.banned_until,m.reason
    FROM users u LEFT JOIN account_moderation m ON u.id=m.user_id
    WHERE u.password_hash<>'!' AND LOWER(u.username) LIKE $1 ESCAPE '!'
    ${tab==='Bans'?'AND (m.banned_until=-1 OR m.banned_until>$4)':''}
    ORDER BY u.id DESC LIMIT $2 OFFSET $3`,[search,pageSize+1,offset,...(tab==='Bans'?[now]:[])]) :
    await pool.query(`SELECT id,time_ms,event,username,detail FROM activity_log
      WHERE LOWER(username || ' ' || event || ' ' || detail) LIKE $1 ESCAPE '!'
      ORDER BY id DESC LIMIT $2 OFFSET $3`,[search,pageSize+1,offset])
  const live=req.app.locals.liveStats()
  const {rows:[counts]}=await pool.query(`SELECT (SELECT COUNT(*) FROM users WHERE password_hash<>'!') AS accounts,
    (SELECT COUNT(*) FROM account_moderation WHERE banned_until=-1 OR banned_until>$1) AS bans`,[now])
  const rows=result.rows.slice(0,pageSize)
  if (players) for (const row of rows) {
    row.online=live.ids.has(row.id)
    row.banned=banned(row.banned_until)
  }
  res.json({rows,more:result.rows.length>pageSize,stats:{...counts,online:live.ids.size,matches:live.matches}})
}))

router.post('/moderate',route(async(req,res)=>{
  const {id,action,hours,reason}=req.body || {}
  if (!Number.isSafeInteger(id) || !['Ban','Unban','Kick'].includes(action) ||
      typeof reason!=='string' || !reason.trim() || reason.length>180 ||
      (action==='Ban' && ![1,24,168,720,-1].includes(hours)))
    return res.status(400).json({error:'Choose an action and provide a reason.'})
  const {rows:[target]}=await pool.query("SELECT username FROM users WHERE id=$1 AND password_hash<>'!'",[id])
  if (!target || panelUsers.includes(target.username) || id===req.userId) return res.sendStatus(403)
  const now=Date.now()
  const until=action!=='Ban'?0:hours===-1?-1:now+hours*3600000
  const duration=until===-1?'Permanent - ':until?hours+'h - ':''
  await pool.transaction(async db=>{
    if (action==='Kick') {
      await db.query(`INSERT INTO account_moderation(user_id,revoked_ms,banned_until,reason)
        VALUES ($1,$2,0,'') ON CONFLICT(user_id) DO UPDATE SET revoked_ms=excluded.revoked_ms`,[id,now])
    } else {
      await db.query(`INSERT INTO account_moderation(user_id,revoked_ms,banned_until,reason)
        VALUES ($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET revoked_ms=excluded.revoked_ms,
        banned_until=excluded.banned_until,reason=excluded.reason`,[id,now,until,reason.trim()])
    }
    await db.query(...logEntry(action,target.username,req.username+' / '+duration+reason.trim()))
  })
  if (action!=='Unban') req.app.locals.disconnectUser(id)
  res.json({ok:true})
}))

export default router
