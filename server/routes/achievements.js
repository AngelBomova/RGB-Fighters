import { hasSecondFatal, fighterUnlocked, selectionColors, allRegularColors, forcedColor } from '../combat/access.js';
import { allowedOutfit } from '../combat/cosmetics.js';
import { shopEnabled } from './shop.js';
import { roster } from '../combat/moves.js';
import express from 'express';
import pool from '../db.js';
import { verifyToken } from '../middleware/auth.js';

const router = express.Router();
const COLORS = new Set(['red', 'blue', 'green', 'black', 'white', 'purple', 'yellow', 'orange', 'gray']);
const DIFFICULTIES = new Set(['hard']);
const OFFLINE_ACHIEVEMENTS = [...COLORS].flatMap((color) => [...DIFFICULTIES].map((difficulty) => `ladder:${color}:${difficulty}`));
const SPECIAL_ACHIEVEMENTS = ['online:rainbow'];
const FULL_ACHIEVEMENTS = [...OFFLINE_ACHIEVEMENTS, ...SPECIAL_ACHIEVEMENTS];

const defaultAchievementsForUsername = (username) => {
  if (forcedColor(username) || username === 'Server Owner' || username === 'Jinxy' || username === 'Austin7') return FULL_ACHIEVEMENTS;
  if (username === 'Sebas') return OFFLINE_ACHIEVEMENTS;
  return [];
};

const unlockAchievement = async (userId, achievementKey) => {
  await pool.query(
    'INSERT INTO achievements (user_id, achievement_key) VALUES ($1, $2) ON CONFLICT (user_id, achievement_key) DO NOTHING',
    [userId, achievementKey]
  );
};

router.get('/', verifyToken, async (req, res) => {
  try {
    const userResult = await pool.query('SELECT username FROM users WHERE id = $1', [req.userId]);
    const username = userResult.rows?.[0]?.username || '';
    const result = await pool.query(
      'SELECT achievement_key FROM achievements WHERE user_id = $1 ORDER BY achievement_key',
      [req.userId]
    );
    const merged = new Set([
      ...result.rows.map((row) => row.achievement_key),
      ...defaultAchievementsForUsername(username),
    ]);
    const {tournamentWins,teamTournamentWins}=await tournamentRewards(req.userId,merged)
    const outfits = await loadOutfits(req.userId,username,[...merged]);
    res.json({ teamTournamentWins, tournamentWins, achievements: [...merged].sort(), outfits, shopEnabled });
  } catch (err) {
    console.error('Achievements fetch error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

async function loadOutfits(userId,username,keys) {
  const {rows}=await pool.query('SELECT color, outfit FROM outfits WHERE user_id = $1',[userId]);
  return Object.fromEntries(rows.map(row=>[row.color,allowedOutfit(username,keys,JSON.parse(row.outfit))]));
}

async function tournamentRewards(userId,merged) {
    const {rows:[titles]}=await pool.query('SELECT COUNT(*) AS wins FROM tournament_titles WHERE user_id=$1',[userId])
    const tournamentWins=Number(titles.wins)
    if(tournamentWins) merged.add('tournament:champion')
    const {rows:[teamTitles]}=await pool.query('SELECT COUNT(*) AS wins FROM team_tournament_titles WHERE user_id=$1',[userId])
    const teamTournamentWins=Number(teamTitles.wins)
    if(teamTournamentWins) merged.add('tournament:team-champion')
    return {tournamentWins,teamTournamentWins}
}

async function inventory(userId) {
  const {rows}=await pool.query('SELECT achievement_key FROM achievements WHERE user_id = $1',[userId]);
  const keys=new Set(rows.map(row=>row.achievement_key))
  await tournamentRewards(userId,keys)
  return [...keys]
}

export async function equipped(userId,username,color) {
  const keys=await inventory(userId);
  const outfits=await loadOutfits(userId,username,keys);
  return {outfit:outfits[color],secondFatal:hasSecondFatal(username,keys,color)};
}

router.post('/outfit',verifyToken,async (req,res)=>{
  try {
    const {color,outfit}=req.body || {};
    if (!roster.includes(color) || !outfit || typeof outfit!=='object' || Array.isArray(outfit))
      return res.status(400).json({error:'Invalid outfit'});
    const {rows}=await pool.query('SELECT username FROM users WHERE id = $1',[req.userId]);
    const clean=allowedOutfit(rows[0].username,await inventory(req.userId),outfit);
    if (Object.keys(clean).length!==Object.keys(outfit).length)
      return res.status(403).json({error:'Item locked'});
    await pool.query('INSERT INTO outfits (user_id,color,outfit) VALUES ($1,$2,$3) ON CONFLICT (user_id,color) DO UPDATE SET outfit = excluded.outfit',
      [req.userId,color,JSON.stringify(clean)]);
    res.json({outfit:clean});
  } catch (err) {
    console.error('Outfit save failed',err);
    res.status(500).json({error:'Could not save outfit'});
  }
});

router.post('/ladder', verifyToken, async (req, res) => {
  try {
    const color = String(req.body?.color || '').toLowerCase();
    const difficulty = String(req.body?.difficulty || '').toLowerCase();

    const team = req.body?.team === true;
    const hard = DIFFICULTIES.has(difficulty);
    const ultimate=req.body?.ultimate===true && !team;
    if (!roster.includes(color) || (!hard && !((team || ultimate) && ['easy','medium'].includes(difficulty)))) {
      return res.status(400).json({ error: 'Invalid ladder achievement' });
    }

    if (req.body?.ultimate === true) {
      if (team) return res.status(400).json({error:'Requires solo ladder'});
      await unlockAchievement(req.userId,hard?'ladder:ultimate:hard':'ladder:ultimate:win');
    }
    if (team) await unlockAchievement(req.userId,'ladder:team');
    if (hard) await unlockAchievement(req.userId, `ladder:${color}:${difficulty}`);
    res.json({ ok: true });
  } catch (err) {
    console.error('Ladder achievement error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

export async function unlockedFighter(userId, username, color, ownSlot=true) {
  if (!selectionColors(username,ownSlot).includes(color)) return false;
  if (allRegularColors(username) || (color !== 'brown' && color !== 'pink')) return true;
  if (color === 'brown') {
    const keys = [...defaultAchievementsForUsername(username), ...await inventory(userId)];
    return fighterUnlocked(username,color,keys,0);
  }
  const stats = await pool.query('SELECT wins FROM users WHERE id = $1', [userId]);
  return fighterUnlocked(username,color,[],stats.rows[0]?.wins);
}

export { unlockAchievement };
export default router;
