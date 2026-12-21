import test from 'node:test'
import assert from 'node:assert/strict'
import {createMatch,step} from '../server/combat/match.js'
import {onlineConfig} from '../server/arena.js'

test('The Truth learns from visible guards and respects the Eastern daily limit',async t=>{
  process.env.USE_SQLITE='1'
  process.env.SQLITE_DB_FILE=':memory:'
  const {default:db,initializeDatabase}=await import('../server/db.js')
  const {initializeTruth,findTruth,releaseTruth,startTruth,learnTruth,dayKey}=await import('../server/truth.js')
  await initializeDatabase()
  t.after(()=>db.close())
  await initializeTruth()
  await initializeTruth()
  const agent=await findTruth(22)
  assert.equal(agent.username,'The Truth')
  assert.equal(await findTruth(23),null)
  const g=createMatch(onlineConfig({p1:{username:'Test'},p2:{...agent,bot:true},botDifficulty:agent.difficulty,p1Char:'blue',p2Char:'red'}))
  g.scouting={prior:agent.habits,observed:agent.observed}
  for(let i=0;i<700;i++) step(g,{p1:{block:true,duck:true}})
  assert.ok(agent.observed.low>0)
  await learnTruth(22,agent.observed)
  releaseTruth()
  assert.ok((await findTruth(22)).habits.low>0)
  releaseTruth()
  const results=await Promise.all(Array.from({length:15},()=>startTruth()))
  assert.equal(results.filter(Boolean).length,10)
  assert.equal(await findTruth(22),null)
  assert.notEqual(dayKey(new Date('2026-12-22T04:59Z')),dayKey(new Date('2026-12-22T05:00Z')))
  assert.equal(await startTruth(new Date(Date.now()+86400000*2)),true)
})
