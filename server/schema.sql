CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  elo INTEGER DEFAULT 1000 NOT NULL,
  wins INTEGER DEFAULT 0 NOT NULL,
  losses INTEGER DEFAULT 0 NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS team_tournament_titles (
  tournament_id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY(user_id,tournament_id)
);

CREATE TABLE IF NOT EXISTS tournament_titles (
  tournament_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS titles_by_player ON tournament_titles(user_id);

CREATE TABLE IF NOT EXISTS truth_days (
  day_key TEXT PRIMARY KEY,
  games INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS truth_habits (
  opponent INTEGER PRIMARY KEY,
  high REAL NOT NULL,
  low REAL NOT NULL,
  jumps REAL NOT NULL,
  samples REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS applied_migrations (
  name TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS outfits (
  user_id INTEGER REFERENCES users(id),
  color TEXT NOT NULL,
  outfit TEXT NOT NULL,
  PRIMARY KEY (user_id,color)
);

CREATE TABLE IF NOT EXISTS matches (
  id SERIAL PRIMARY KEY,
  player1_id INTEGER REFERENCES users(id),
  player2_id INTEGER REFERENCES users(id),
  winner_id INTEGER REFERENCES users(id),
  p1_rounds INTEGER NOT NULL,
  p2_rounds INTEGER NOT NULL,
  elo_change INTEGER NOT NULL,
  played_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS team_matches (
  id SERIAL PRIMARY KEY,
  p1 INTEGER NOT NULL REFERENCES users(id),
  p2 INTEGER NOT NULL REFERENCES users(id),
  e1 INTEGER REFERENCES users(id),
  e2 INTEGER REFERENCES users(id),
  winning_team INTEGER NOT NULL,
  p1_rounds INTEGER NOT NULL,
  p2_rounds INTEGER NOT NULL,
  played_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS achievements (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  achievement_key TEXT NOT NULL,
  achieved_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id, achievement_key)
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id SERIAL PRIMARY KEY,
  from_user_id INTEGER REFERENCES users(id),
  to_user_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(from_user_id, to_user_id)
);

CREATE TABLE IF NOT EXISTS friends (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  friend_id INTEGER REFERENCES users(id),
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id, friend_id)
);

CREATE TABLE IF NOT EXISTS game_invites (
  id SERIAL PRIMARY KEY,
  from_user_id INTEGER REFERENCES users(id),
  to_user_id INTEGER REFERENCES users(id),
  invite_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_elo ON users(elo DESC);
CREATE INDEX IF NOT EXISTS idx_users_wins ON users(wins DESC);
CREATE INDEX IF NOT EXISTS idx_achievements_user ON achievements(user_id);
CREATE INDEX IF NOT EXISTS idx_friend_requests_to_user ON friend_requests(to_user_id, status);
CREATE INDEX IF NOT EXISTS idx_friends_user ON friends(user_id);
CREATE INDEX IF NOT EXISTS idx_game_invites_to_user ON game_invites(to_user_id, status, invite_type);

CREATE INDEX IF NOT EXISTS idx_users_lower_username ON users(lower(username));
CREATE INDEX IF NOT EXISTS idx_requests_outgoing ON friend_requests(from_user_id, status, id);
CREATE INDEX IF NOT EXISTS idx_requests_incoming ON friend_requests(to_user_id, status, id);
CREATE INDEX IF NOT EXISTS idx_invites_from ON game_invites(from_user_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_invites_to ON game_invites(to_user_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_invites_pair ON game_invites(from_user_id, to_user_id, invite_type, id);

CREATE TABLE IF NOT EXISTS owner_access (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  password_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS account_moderation (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  revoked_ms BIGINT NOT NULL,
  banned_until BIGINT NOT NULL,
  reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_log (
  id SERIAL PRIMARY KEY,
  time_ms BIGINT NOT NULL,
  event TEXT NOT NULL,
  username TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS log_time ON activity_log(time_ms);
CREATE INDEX IF NOT EXISTS log_event ON activity_log(event,id);
