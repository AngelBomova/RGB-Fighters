import pool from './db.js'

export const truthName = 'The Truth'
const email = 'truth@bot.invalid'
const dailyLimit = 10
const eastern = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'})
export const dayKey = (now = new Date()) => eastern.format(now)
let busy = false

export async function initializeTruth() {
  // No usable password. Never take over an existing player's account.
  await pool.query(`INSERT INTO users (username,email,password_hash)
    SELECT $1,$2,'!' WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(username)=lower($1))
    ON CONFLICT DO NOTHING`,[truthName,email])
}

export async function findTruth(opponentId) {
  if (busy) return null
  busy = true
  try {
    const {rows} = await pool.query(`SELECT u.id, d.games FROM users u
      LEFT JOIN truth_days d ON d.day_key=$1 WHERE u.username=$2 AND u.email=$3`,
      [dayKey(),truthName,email])
    if (rows.length && Number(rows[0].games)<dailyLimit) {
      const habits=await scoutOpponent(opponentId)
      return {username:truthName,userId:rows[0].id,difficulty:'expert',truth:true,habits,
        observed:{high:0,low:0,jumps:0,samples:0}}
    }
  } catch (err) { console.error('AI unavailable',err) }
  busy = false
  return null
}

export function releaseTruth() { busy = false }

// Count at fight start, never at character select. The conditional write
// also enforces the daily limit across restarts and concurrent workers.
export async function startTruth(now) {
  const result = await pool.query(`INSERT INTO truth_days (day_key,games) VALUES ($1,1)
    ON CONFLICT (day_key) DO UPDATE SET games=truth_days.games+1 WHERE truth_days.games<$2`,
    [dayKey(now),dailyLimit])
  return result.rowCount===1
}

export async function learnTruth(opponentId, observed) {
  if (!observed.samples) return
  const sql = `INSERT INTO truth_habits (opponent,high,low,jumps,samples) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (opponent) DO UPDATE SET
      high=truth_habits.high*0.85+excluded.high, low=truth_habits.low*0.85+excluded.low,
      jumps=truth_habits.jumps*0.85+excluded.jumps, samples=truth_habits.samples*0.85+excluded.samples`
  await pool.batch([0,opponentId].map(id=>[sql,[id,observed.high,observed.low,observed.jumps,observed.samples]]))
}

export async function scoutOpponent(opponentId) {
  const history = await pool.query(`SELECT * FROM truth_habits WHERE opponent IN (0,$1)`,[opponentId])
  const habits = {high:0,low:0,jumps:0,samples:0}
  for (const row of history.rows) {
    // Prioritize returning opponents over the population average.
    const weight = Math.min(1,(row.opponent ? 600 : 120)/Math.max(1,row.samples))
    for (const key of Object.keys(habits)) habits[key] += row[key]*weight
  }
  return habits
}
