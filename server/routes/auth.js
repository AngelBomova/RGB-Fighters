import express from 'express';
import bcryptjs from 'bcryptjs';
import pool from '../db.js';
import { signToken, verifyToken, verifySocketToken } from '../middleware/auth.js';
import { isAllowedUsername, normalizeUsername, MAX_USERNAME_LENGTH } from '../usernameRules.js';
import { ensureSpecialWins, withSpecialWins } from '../specialWins.js';

import { panelUsers } from '../combat/access.js';
import { banned, record } from '../activity.js';

const router = express.Router();

router.post('/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    const cleanUsername = normalizeUsername(username);

    if (!cleanUsername || !password) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    if (cleanUsername.length > MAX_USERNAME_LENGTH) {
      return res.status(400).json({ error: `Username must be ${MAX_USERNAME_LENGTH} characters or fewer` });
    }

    if (!isAllowedUsername(cleanUsername)) {
      return res.status(400).json({ error: 'Username can only use letters, numbers, spaces, underscores, and hyphens' });
    }

    if (panelUsers.some(name=>name.toLowerCase()===cleanUsername.toLowerCase()))
      return res.status(400).json({error:'Username unavailable'});

    const existingUser = await pool.query(
      'SELECT id FROM users WHERE username = $1',
      [cleanUsername]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({ error: 'Username already exists' });
    }

    const hash = await bcryptjs.hash(password, 10);

    const emailPlaceholder = `${cleanUsername}@local`;
    const result = await pool.query(
      'INSERT INTO users (email, username, password_hash) VALUES ($1, $2, $3) RETURNING id, username, elo, wins, losses',
      [emailPlaceholder, cleanUsername, hash]
    );

    record('Registration',cleanUsername);
    await ensureSpecialWins(pool, cleanUsername);
    const user = withSpecialWins(result.rows[0]);
    const token = signToken(user.id, user.username);

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        elo: user.elo,
        wins: user.wins,
        losses: user.losses,
      },
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const cleanUsername = normalizeUsername(username);

    if (!cleanUsername || !password) {
      return res.status(400).json({ error: 'Missing username or password' });
    }

    const result = await pool.query(
      'SELECT u.id, u.username, u.password_hash, u.elo, u.wins, u.losses, m.banned_until FROM users u LEFT JOIN account_moderation m ON m.user_id=u.id WHERE u.username = $1',
      [cleanUsername]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const rawUser = result.rows[0];
    const valid = await bcryptjs.compare(password, rawUser.password_hash);

    if (!valid) {
      record('Login failed',rawUser.username);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (banned(rawUser.banned_until)) {
      record('Banned login',rawUser.username);
      return res.status(403).json({error:'This account is banned.'});
    }
    record('Login',rawUser.username);
    await ensureSpecialWins(pool, rawUser.username);
    const user = withSpecialWins(rawUser);
    const token = signToken(user.id, user.username);

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        elo: user.elo,
        wins: user.wins,
        losses: user.losses,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/me', verifyToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, username, elo, wins, losses FROM users WHERE id = $1',
      [req.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(withSpecialWins(result.rows[0]));
  } catch (err) {
    console.error('Me error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const headerToken = req.headers.authorization?.split(' ')[1];
    const bodyToken = req.body?.token;
    let decoded;
    try {
      decoded = await verifySocketToken(headerToken || bodyToken);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired login. Please log in again.' });
    }
    const { currentPassword, newPassword } = req.body || {};

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Missing current or new password' });
    }

    const result = await pool.query(
      'SELECT id, username, password_hash FROM users WHERE id = $1',
      [decoded.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = result.rows[0];
    const valid = await bcryptjs.compare(currentPassword, user.password_hash);

    if (!valid) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const hash = await bcryptjs.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, user.id]);

    record('Password changed',user.username);
    res.json({ ok: true });
  } catch (err) {
    console.error('Password reset error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
