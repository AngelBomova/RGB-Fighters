import jwt from 'jsonwebtoken'
import { randomBytes } from 'node:crypto'
import pool from '../db.js'
import { banned } from '../activity.js'

const configured=process.env.JWT_SECRET
export const JWT_SECRET=configured && configured!=='your-secret-key-change-in-production'
  ? configured : randomBytes(32)

export async function verifyToken(req,res,next) {
  const token=req.headers.authorization?.split(' ')[1]
  try {
    const decoded=await verifySocketToken(token)
    req.userId=decoded.id
    req.username=decoded.username
    req.loginToken=token
  } catch {
    return res.status(401).json({error:'Invalid or expired session'})
  }
  next()
}

export function signToken(userId,username) {
  return jwt.sign({id:userId,username,issued:Date.now()},JWT_SECRET,{expiresIn:'30d'})
}

export async function verifySocketToken(token) {
  const decoded=jwt.verify(token,JWT_SECRET,{algorithms:['HS256']})
  const {rows:[user]}=await pool.query(
    'SELECT u.username,m.revoked_ms,m.banned_until FROM users u LEFT JOIN account_moderation m ON m.user_id=u.id WHERE u.id=$1',
    [decoded.id])
  if (!user || user.username!==decoded.username || banned(user.banned_until) ||
      (user.revoked_ms && (decoded.issued ?? decoded.iat*1000)<=Number(user.revoked_ms)))
    throw new Error('Session revoked')
  return decoded
}
