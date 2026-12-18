import { selectionColors, allRegularColors, forcedColor } from '../combat/access.js';
import { allowedOutfit } from '../combat/cosmetics.js';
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
    const outfits = await loadOutfits(req.userId,username,[...merged]);
    res.json({ achievements: [...merged].sort(), outfits });
  } catch (err) {
    console.error('Achievements fetch error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

async function loadOutfits(userId,username,keys) {
  const {rows}=await pool.query('SELECT color, outfit FROM outfits WHERE user_id = $1',[userId]);
  return Object.fromEntries(rows.map(row=>[row.color,allowedOutfit(username,keys,JSON.parse(row.outfit))]));
}

async function inventory(userId) {
  const {rows}=await pool.query('SELECT achievement_key FROM achievements WHERE user_id = $1',[userId]);
  return rows.map(row=>row.achievement_key);
}

export async function equipped(userId,username,color) {
  const outfits=await loadOutfits(userId,username,await inventory(userId));
  return outfits[color];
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

    if (!COLORS.has(color) || !DIFFICULTIES.has(difficulty)) {
      return res.status(400).json({ error: 'Invalid ladder achievement' });
    }

    await unlockAchievement(req.userId, `ladder:${color}:${difficulty}`);
    res.json({ ok: true });
  } catch (err) {
    console.error('Ladder achievement error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

export async function unlockedFighter(userId, username, color) {
  if (!selectionColors(username).includes(color)) return false;
  if (allRegularColors(username) || (color !== 'brown' && color !== 'pink')) return true;
  const { rows } = await pool.query('SELECT achievement_key FROM achievements WHERE user_id = $1', [userId]);
  const keys = new Set([...defaultAchievementsForUsername(username), ...rows.map(r => r.achievement_key)]);
  if (!OFFLINE_ACHIEVEMENTS.every(key => keys.has(key))) return false;
  if (color === 'brown') return true;
  const stats = await pool.query('SELECT wins FROM users WHERE id = $1', [userId]);
  return Number(stats.rows[0]?.wins) >= 50;
}

export { unlockAchievement };
export default router;
