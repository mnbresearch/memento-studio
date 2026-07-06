// Database: schema + seed data. SQLite via better-sqlite3, stored in ./data/
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const db = new Database(path.join(DATA_DIR, 'memento.db'));
try { db.pragma('journal_mode = WAL'); } catch { /* some filesystems (network mounts) don't support WAL */ }
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  handle TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',          -- 'admin' | 'user'
  status TEXT NOT NULL DEFAULT 'active',      -- 'active' | 'disabled'
  settings TEXT NOT NULL DEFAULT '{}',        -- JSON: ai provider/key, prefs
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_active TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
  code TEXT PRIMARY KEY,
  created_by INTEGER REFERENCES users(id),
  used_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  used_at TEXT
);
CREATE TABLE IF NOT EXISTS pillars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  position INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cadence_days INTEGER DEFAULT 7,
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pillar_id INTEGER REFERENCES pillars(id) ON DELETE SET NULL,
  series_id INTEGER REFERENCES series(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'spark',       -- spark | drafting | filmed | posted | parked
  hook_type TEXT DEFAULT '',                  -- confession | specificity | provocation
  hooks TEXT DEFAULT '[]',                    -- JSON array of drafted hook variants
  framework TEXT DEFAULT '{}',                -- JSON: hook, rehook, conflict, turn, value, cta
  source TEXT DEFAULT 'manual',               -- manual | generated | from-skill
  experimental INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT DEFAULT '',
  image TEXT DEFAULT '',
  mood_tags TEXT DEFAULT '',                  -- comma separated, emotional moods
  style_tags TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  off_palette INTEGER DEFAULT 0,              -- informational flag, never restrictive
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS swatches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  hex TEXT DEFAULT '',
  kind TEXT DEFAULT 'color',                  -- color | material | metal
  notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS project_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  reasoning TEXT NOT NULL,                    -- mandatory: defend the choice
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concept TEXT NOT NULL,
  course TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  content_angle TEXT DEFAULT '',              -- "how could this show up in content?"
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS drill_prompts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  prompt TEXT NOT NULL,
  active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS drill_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prompt_id INTEGER REFERENCES drill_prompts(id) ON DELETE SET NULL,
  response TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audience_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  kind TEXT DEFAULT 'observation',            -- resonated | mismatch | observation
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  posted_at TEXT NOT NULL,
  format TEXT DEFAULT 'reel',                 -- reel | post | carousel | story
  title TEXT NOT NULL,
  pillar_id INTEGER REFERENCES pillars(id) ON DELETE SET NULL,
  series_id INTEGER REFERENCES series(id) ON DELETE SET NULL,
  reach INTEGER DEFAULT 0,
  views INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  saves INTEGER DEFAULT 0,
  follows INTEGER DEFAULT 0,
  watch_time REAL DEFAULT 0,                  -- avg seconds
  on_target INTEGER DEFAULT 1,                -- reached the intended audience?
  ig_id TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audience_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  followers INTEGER DEFAULT 0,
  data TEXT NOT NULL DEFAULT '{}',            -- JSON: {"f18_24":34,"f25_34":22,"m18_24":18,...} percentages
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS hook_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hook_type TEXT NOT NULL,                    -- confession | specificity | provocation
  template TEXT NOT NULL,                     -- uses {topic}
  active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS nudges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS global_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// ---------- global seeds (run once) ----------
function seedGlobals() {
  const has = db.prepare('SELECT COUNT(*) c FROM drill_prompts').get().c;
  if (has) return;

  const drills = [
    ['tension loops', 'Write one sentence that opens a question you refuse to answer until the last line. Draft the first and last line only.'],
    ['tension loops', 'Take something ordinary from today and write a 3-line setup that makes someone need to know how it ends.'],
    ['tension loops', 'Rewrite a recent caption so the payoff lands one beat later than the viewer expects.'],
    ['pattern disruption', 'Take a piece of common advice in your niche and open with the opposite claim. One line.'],
    ['pattern disruption', 'Write a hook that starts mid-sentence, as if the viewer walked in on a conversation.'],
    ['pattern disruption', 'Describe your morning in the format of a product review. 4 lines max.'],
    ['emotional clarity', 'Name the exact emotion behind the last thing you wanted to post but didn’t. One word, then one sentence on why.'],
    ['emotional clarity', 'Write two lines: what you did today, and what it actually meant to you. The second line is the content.'],
    ['emotional clarity', 'Pick a recent reel you loved (anyone’s). What feeling did it hand you in the first 3 seconds?'],
    ['rhythm', 'Write the same sentence three ways: 5 words, 12 words, 25 words. Which one breathes right?'],
    ['rhythm', 'Draft a 5-line talking script where line 4 is only two words long.'],
    ['rhythm', 'Read your last caption out loud. Cut every word that made you slow down. Log the before/after.'],
    ['authenticity as vulnerability', 'Write one true sentence you’d hesitate to say on camera. You don’t have to post it. Just write it.'],
    ['authenticity as vulnerability', 'Describe a small recent failure in a way that offers the viewer something useful, not sympathy.'],
    ['authenticity as vulnerability', 'What’s a belief you hold about your craft that might be wrong? Steelman the other side in 3 lines.'],
  ];
  const di = db.prepare('INSERT INTO drill_prompts (category, prompt) VALUES (?,?)');
  drills.forEach(d => di.run(d[0], d[1]));

  const hooks = [
    ['confession', 'I need to admit something about {topic} that I’ve been avoiding saying out loud…'],
    ['confession', 'Nobody asked, but here’s the truth about how I actually handle {topic}.'],
    ['confession', 'I was wrong about {topic} — and it cost me.'],
    ['confession', 'I almost didn’t post this, because {topic} is embarrassingly personal.'],
    ['specificity', 'It took me exactly [N] [days/attempts/rupees] to figure out {topic}.'],
    ['specificity', 'Here are the 3 precise things that changed once I started {topic}.'],
    ['specificity', 'At [exact moment/time], {topic} stopped being theory and became real. Here’s what happened.'],
    ['specificity', 'One number explains everything about {topic}: [N].'],
    ['provocation', 'Everyone praising {topic} is missing the point — and I’ll prove it.'],
    ['provocation', 'Unpopular opinion: {topic} is overrated, and the alternative is sitting right there.'],
    ['provocation', 'If you still believe [common take] about {topic}, this will annoy you. Good.'],
    ['provocation', 'Hot take: the way most people do {topic} is exactly backwards.'],
  ];
  const hi = db.prepare('INSERT INTO hook_templates (hook_type, template) VALUES (?,?)');
  hooks.forEach(h => hi.run(h[0], h[1]));

  const nudges = [
    'Before you scroll: notice one thing in the room you’re in that you’d keep in every home you ever live in.',
    'Send one voice note today instead of a text. Say the thing properly.',
    'Take a photo of light doing something interesting. No posting required.',
    'Do one thing slower than necessary today, on purpose.',
    'Write down the best sentence you heard or read today. That’s it.',
    'Rearrange one small corner of your space until it feels like exhaling.',
    'Tell one person specifically why you appreciate them. Specifically.',
    'Wear the thing you’ve been saving. Today counts as an occasion.',
    'Cook or make one thing with your hands today, even if it’s tiny.',
    'Look up from your phone at the next golden-hour light. Let it be unrecorded.',
    'Ask someone older than you what a home should feel like. Note the answer.',
    'Memento vivere: pick one thing today you’ll do fully, not half-attending.',
  ];
  const ni = db.prepare('INSERT INTO nudges (text) VALUES (?)');
  nudges.forEach(n => ni.run(n));

  const gs = db.prepare('INSERT OR IGNORE INTO global_settings (key, value) VALUES (?,?)');
  gs.run('open_signup', '1');
  gs.run('app_name', 'Memento Studio');
  gs.run('target_demo', 'women 18–35');
}
seedGlobals();

// ---------- per-user seeds (on registration) ----------
const DEFAULT_PILLARS = [
  ['Documenting', 'Life, process, behind-the-scenes — the ongoing record.'],
  ['Making', 'Creating things: design work, crafts, builds, transformations.'],
  ['Fashion / Hauls', 'Style, outfits, finds, honest reviews.'],
  ['Talking Reels', 'Direct-to-camera takes, frameworks, opinions, stories.'],
];

const WARM_AUTUMN_SWATCHES = [
  ['Terracotta', '#C1674A', 'color'], ['Rust', '#A34A2A', 'color'],
  ['Mustard', '#D9A031', 'color'], ['Olive', '#77743B', 'color'],
  ['Burgundy', '#6E2A35', 'color'], ['Burnt Sienna', '#8F4B2E', 'color'],
  ['Camel', '#B98A54', 'color'], ['Cream', '#F2E7D5', 'color'],
  ['Deep Teal (accent)', '#2F5D5A', 'color'], ['Chocolate', '#4A2F23', 'color'],
  ['Antique Gold', '#B08D3E', 'metal'], ['Brushed Brass', '#9C7A3C', 'metal'],
  ['Walnut wood', '#5D4230', 'material'], ['Cane / Rattan', '#C7A46B', 'material'],
  ['Terracotta tile', '#B35A38', 'material'], ['Linen (natural)', '#E4D6BE', 'material'],
  ['Velvet (rust)', '#993D24', 'material'], ['Aged leather', '#7A4A2B', 'material'],
];

function seedUserDefaults(userId) {
  const pi = db.prepare('INSERT INTO pillars (user_id, name, description, position) VALUES (?,?,?,?)');
  DEFAULT_PILLARS.forEach((p, i) => pi.run(userId, p[0], p[1], i));
  const si = db.prepare('INSERT INTO swatches (user_id, name, hex, kind) VALUES (?,?,?,?)');
  WARM_AUTUMN_SWATCHES.forEach(s => si.run(userId, s[0], s[1], s[2]));
}

module.exports = { db, seedUserDefaults, DATA_DIR };
