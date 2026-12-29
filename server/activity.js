import pool from './db.js'

export const owner = 'Server Owner'
export function logEntry(event,username='',detail='') {
  return ['INSERT INTO activity_log(time_ms,event,username,detail) VALUES ($1,$2,$3,$4)',
    [Date.now(),event,username,detail.slice(0,300)]]
}

export function record(event,username,detail) {
  return pool.query(...logEntry(event,username,detail)).catch(()=>console.error('Activity log write failed',event))
}

export function pruneLogs() {
  return pool.query("DELETE FROM activity_log WHERE time_ms < $1 AND event NOT IN ('Ban','Unban','Kick')",
    [Date.now()-30*86400000]).catch(()=>console.error('Activity cleanup failed'))
}

export function banned(until) {
  return Number(until)===-1 || Number(until)>Date.now()
}
