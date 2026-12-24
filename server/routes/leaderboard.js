import express from 'express'
import pool from '../db.js'

const router=express.Router()
const metrics={
  wins:'wins DESC',
  wlr:'wlr DESC, wins DESC',
  current:'current_streak DESC, wins DESC',
  highest:'highest_streak DESC, wins DESC',
}

// Only fixed column names enter the query. Never send a full user table to the client.
function records(team) {
  const p=team?'team_':''
  return `SELECT id,username,${p}wins AS wins,${p}losses AS losses,
    ${p}current_streak AS current_streak,${p}highest_streak AS highest_streak,
    CAST(${p}wins AS DOUBLE PRECISION)/CASE WHEN ${p}losses=0 THEN 1 ELSE ${p}losses END AS wlr
    FROM users ${team?'WHERE team_wins+team_losses>0':''}`
}

async function top(team,metric) {
  const {rows}=await pool.query(`SELECT * FROM (${records(team)}) AS scores
    ORDER BY ${metrics[metric]},lower(username),id LIMIT 10`)
  return rows
}

async function rank(username,team) {
  const {rows}=await pool.query(`SELECT * FROM (
    SELECT scores.*,row_number() OVER (ORDER BY ${metrics.wins},lower(username),id) AS wins_rank,
      row_number() OVER (ORDER BY ${metrics.wlr},lower(username),id) AS wlr_rank
    FROM (${records(team)}) AS scores
  ) AS ranked WHERE username=$1`,[username])
  if (!rows.length) return null
  const {wins_rank,wlr_rank,...user}=rows[0]
  return {...user,winsRank:Number(wins_rank),wlrRank:Number(wlr_rank)}
}

function route(path,load) {
  router.get(path,async (req,res)=>{
    try {
      const result=await load(req.query.mode==='2v2',req)
      if (!result) return res.status(404).json({error:'User not found'})
      res.json(result)
    } catch (error) {
      console.error('Leaderboard error',error)
      res.status(500).json({error:'Could not load leaderboard'})
    }
  })
}

route('/',async team=>Object.fromEntries(await Promise.all(
  Object.keys(metrics).map(async key=>[key,await top(team,key)]))))
for (const key of Object.keys(metrics)) route('/top-'+key,team=>top(team,key))
route('/rank/:username',async (_,req)=>{
  const [solo,team]=await Promise.all([false,true].map(t=>rank(req.params.username,t)))
  if (!solo) return null
  return {...solo,team:team || {wins:0,losses:0,wlr:0,current_streak:0,highest_streak:0}}
})

export default router
