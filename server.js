// Memento Studio — open-source creator OS. MIT licensed. Runs anywhere Node 18+ runs.
// Tiny .env loader (no dependency needed)
try {
  require('fs').readFileSync(require('path').join(__dirname, '.env'), 'utf8').split('\n').forEach(line => {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch {}

const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const multer = require('multer');
const { db, seedUserDefaults, DATA_DIR } = require('./src/db');
const gen = require('./src/generator');
const analytics = require('./src/analytics');
const ig = require('./src/instagram');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(DATA_DIR, 'uploads')));

const upload = multer({
  dest: path.join(DATA_DIR, 'uploads'),
  limits: { fileSize: 8 * 1024 * 1024 },
});

// ---------------- auth helpers ----------------
const SESSION_DAYS = 30;
function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(token, userId, expires);
  return token;
}
function getToken(req) {
  const c = req.headers.cookie || '';
  const m = c.match(/(?:^|;\s*)session=([a-f0-9]{64})/);
  return m ? m[1] : null;
}
function auth(req, res, next) {
  const token = getToken(req);
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token=? AND s.expires_at > datetime('now')`).get(token);
  if (!row) return res.status(401).json({ error: 'Session expired' });
  if (row.status !== 'active') return res.status(403).json({ error: 'Account disabled' });
  db.prepare(`UPDATE users SET last_active = datetime('now') WHERE id=?`).run(row.id);
  req.user = row;
  next();
}
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}
function setCookie(res, token) {
  res.setHeader('Set-Cookie', `session=${token}; HttpOnly; Path=/; Max-Age=${SESSION_DAYS * 86400}; SameSite=Lax`);
}
const publicUser = u => ({ id: u.id, email: u.email, name: u.name, handle: u.handle, role: u.role, status: u.status, created_at: u.created_at, last_active: u.last_active });
const gsGet = k => (db.prepare('SELECT value FROM global_settings WHERE key=?').get(k) || {}).value;
const gsSet = (k, v) => db.prepare('INSERT INTO global_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));

// ---------------- auth routes ----------------
app.post('/api/auth/register', (req, res) => {
  const { name, email, password, handle, invite } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const isFirst = count === 0;
  if (!isFirst && gsGet('open_signup') !== '1') {
    const inv = invite && db.prepare('SELECT * FROM invites WHERE code=? AND used_by IS NULL').get(invite.trim());
    if (!inv) return res.status(403).json({ error: 'Signups are invite-only right now. Ask the admin for an invite code.' });
  }
  try {
    const info = db.prepare('INSERT INTO users (email, name, handle, password_hash, role) VALUES (?,?,?,?,?)')
      .run(email.toLowerCase().trim(), name.trim(), (handle || '').trim(), bcrypt.hashSync(password, 10), isFirst ? 'admin' : 'user');
    seedUserDefaults(info.lastInsertRowid);
    if (!isFirst && invite) db.prepare(`UPDATE invites SET used_by=?, used_at=datetime('now') WHERE code=?`).run(info.lastInsertRowid, invite.trim());
    setCookie(res, createSession(info.lastInsertRowid));
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid);
    res.json({ user: publicUser(u), first: isFirst });
  } catch (e) {
    if (/UNIQUE/.test(e.message)) return res.status(409).json({ error: 'That email is already registered.' });
    throw e;
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE email=?').get((email || '').toLowerCase().trim());
  if (!u || !bcrypt.compareSync(password || '', u.password_hash)) return res.status(401).json({ error: 'Wrong email or password.' });
  if (u.status !== 'active') return res.status(403).json({ error: 'This account has been disabled.' });
  setCookie(res, createSession(u.id));
  res.json({ user: publicUser(u) });
});

app.post('/api/auth/logout', (req, res) => {
  const t = getToken(req);
  if (t) db.prepare('DELETE FROM sessions WHERE token=?').run(t);
  res.setHeader('Set-Cookie', 'session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/auth/me', auth, (req, res) => {
  const s = JSON.parse(req.user.settings || '{}');
  delete s.ig_token; delete s.ai_key; // never send secrets to the client
  s.ai_key_set = !!JSON.parse(req.user.settings || '{}').ai_key;
  s.ig_connected = !!JSON.parse(req.user.settings || '{}').ig_token;
  res.json({ user: publicUser(req.user), settings: s, open_signup: gsGet('open_signup') === '1', ig_configured: ig.configured() });
});

app.patch('/api/me', auth, (req, res) => {
  const { name, handle, password, settings } = req.body || {};
  if (name) db.prepare('UPDATE users SET name=? WHERE id=?').run(name.trim(), req.user.id);
  if (handle !== undefined) db.prepare('UPDATE users SET handle=? WHERE id=?').run(handle.trim(), req.user.id);
  if (password) {
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(password, 10), req.user.id);
  }
  if (settings && typeof settings === 'object') {
    const cur = JSON.parse(req.user.settings || '{}');
    for (const [k, v] of Object.entries(settings)) {
      if (v === null) delete cur[k]; else cur[k] = v;
    }
    db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(cur), req.user.id);
  }
  res.json({ ok: true });
});

// ---------------- generic CRUD for user-owned tables ----------------
const CRUD = {
  pillars:  { cols: ['name', 'description', 'position'] },
  series:   { cols: ['name', 'cadence_days', 'notes'] },
  ideas:    { cols: ['pillar_id', 'series_id', 'title', 'notes', 'status', 'hook_type', 'hooks', 'framework', 'source', 'experimental'], touch: true },
  refs:     { cols: ['title', 'url', 'image', 'mood_tags', 'style_tags', 'notes', 'off_palette'] },
  swatches: { cols: ['name', 'hex', 'kind', 'notes'] },
  projects: { cols: ['name', 'description'] },
  skills:   { cols: ['concept', 'course', 'notes', 'content_angle'] },
  'audience-notes': { table: 'audience_notes', cols: ['note', 'kind'] },
  posts:    { cols: ['posted_at', 'format', 'title', 'pillar_id', 'series_id', 'reach', 'views', 'likes', 'comments', 'shares', 'saves', 'follows', 'watch_time', 'on_target', 'notes'] },
  'audience-snapshots': { table: 'audience_snapshots', cols: ['date', 'followers', 'data'] },
};

for (const [route, cfg] of Object.entries(CRUD)) {
  const table = cfg.table || route;
  app.get(`/api/${route}`, auth, (req, res) => {
    res.json(db.prepare(`SELECT * FROM ${table} WHERE user_id=? ORDER BY id DESC`).all(req.user.id));
  });
  app.post(`/api/${route}`, auth, (req, res) => {
    const vals = cfg.cols.map(c => {
      let v = req.body[c];
      if (v && typeof v === 'object') v = JSON.stringify(v);
      return v === undefined ? null : v;
    });
    const placeholders = cfg.cols.map(() => '?').join(',');
    const info = db.prepare(`INSERT INTO ${table} (user_id, ${cfg.cols.join(',')}) VALUES (?, ${placeholders})`).run(req.user.id, ...vals);
    res.json(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(info.lastInsertRowid));
  });
  app.patch(`/api/${route}/:id`, auth, (req, res) => {
    const row = db.prepare(`SELECT * FROM ${table} WHERE id=? AND user_id=?`).get(req.params.id, req.user.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const sets = [], vals = [];
    for (const c of cfg.cols) {
      if (req.body[c] !== undefined) {
        let v = req.body[c];
        if (v && typeof v === 'object') v = JSON.stringify(v);
        sets.push(`${c}=?`); vals.push(v);
      }
    }
    if (cfg.touch) sets.push(`updated_at=datetime('now')`);
    if (sets.length) db.prepare(`UPDATE ${table} SET ${sets.join(',')} WHERE id=?`).run(...vals, row.id);
    res.json(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(row.id));
  });
  app.delete(`/api/${route}/:id`, auth, (req, res) => {
    db.prepare(`DELETE FROM ${table} WHERE id=? AND user_id=?`).run(req.params.id, req.user.id);
    res.json({ ok: true });
  });
}

// project entries (nested)
app.get('/api/projects/:id/entries', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM project_entries WHERE project_id=? AND user_id=? ORDER BY id DESC').all(req.params.id, req.user.id));
});
app.post('/api/projects/:id/entries', auth, (req, res) => {
  const { content, reasoning } = req.body || {};
  if (!content || !reasoning) return res.status(400).json({ error: 'Both the choice and its reasoning are required — defend it like it’s a crit.' });
  const p = db.prepare('SELECT id FROM projects WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!p) return res.status(404).json({ error: 'Project not found' });
  const info = db.prepare('INSERT INTO project_entries (project_id, user_id, content, reasoning) VALUES (?,?,?,?)').run(p.id, req.user.id, content, reasoning);
  res.json(db.prepare('SELECT * FROM project_entries WHERE id=?').get(info.lastInsertRowid));
});
app.delete('/api/project-entries/:id', auth, (req, res) => {
  db.prepare('DELETE FROM project_entries WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ---------------- storytelling gym ----------------
app.get('/api/drill/today', auth, (req, res) => {
  const prompts = db.prepare('SELECT * FROM drill_prompts WHERE active=1 ORDER BY id').all();
  if (!prompts.length) return res.json({ prompt: null });
  const day = Math.floor(Date.now() / 86400000);
  const prompt = prompts[day % prompts.length];
  const done = db.prepare(`SELECT * FROM drill_entries WHERE user_id=? AND prompt_id=? AND date(created_at)=date('now')`).get(req.user.id, prompt.id);
  res.json({ prompt, done: done || null });
});
app.get('/api/drill/entries', auth, (req, res) => {
  res.json(db.prepare(`SELECT e.*, p.prompt, p.category FROM drill_entries e LEFT JOIN drill_prompts p ON p.id=e.prompt_id WHERE e.user_id=? ORDER BY e.id DESC LIMIT 100`).all(req.user.id));
});
app.post('/api/drill/entries', auth, (req, res) => {
  const { prompt_id, response } = req.body || {};
  if (!response) return res.status(400).json({ error: 'Write something first — even one line counts.' });
  const info = db.prepare('INSERT INTO drill_entries (user_id, prompt_id, response) VALUES (?,?,?)').run(req.user.id, prompt_id || null, response);
  res.json(db.prepare('SELECT * FROM drill_entries WHERE id=?').get(info.lastInsertRowid));
});

// daily nudge (optional, dismissible, never punitive)
app.get('/api/nudge', auth, (req, res) => {
  const nudges = db.prepare('SELECT * FROM nudges WHERE active=1').all();
  if (!nudges.length) return res.json({ nudge: null });
  const day = Math.floor(Date.now() / 86400000);
  res.json({ nudge: nudges[day % nudges.length] });
});

// ---------------- generation ----------------
app.post('/api/generate/hooks', auth, async (req, res) => {
  const { topic } = req.body || {};
  if (!topic) return res.status(400).json({ error: 'Give me a topic or idea first.' });
  res.json(await gen.generateHooks(req.user, topic));
});
app.post('/api/generate/ideas', auth, async (req, res) => {
  const count = Math.min(Math.max(parseInt(req.body?.count) || 4, 1), 10);
  res.json(await gen.generateIdeas(req.user, count));
});

// ---------------- analytics ----------------
app.get('/api/analytics/overview', auth, (req, res) => res.json(analytics.overview(req.user.id)));

// CSV import for posts. Expected headers (any order, extra columns ignored):
// posted_at,title,format,pillar,series,reach,views,likes,comments,shares,saves,follows,watch_time,on_target
app.post('/api/posts/import-csv', auth, (req, res) => {
  const { csv } = req.body || {};
  if (!csv) return res.status(400).json({ error: 'No CSV content received.' });
  const lines = csv.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return res.status(400).json({ error: 'CSV needs a header row plus at least one data row.' });
  const parseLine = (line) => {
    const out = []; let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') inQ = false; else cur += ch; }
      else if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur); return out.map(s => s.trim());
  };
  const headers = parseLine(lines[0]).map(h => h.toLowerCase().replace(/\s+/g, '_'));
  const pillars = db.prepare('SELECT id, name FROM pillars WHERE user_id=?').all(req.user.id);
  const series = db.prepare('SELECT id, name FROM series WHERE user_id=?').all(req.user.id);
  const findId = (list, name) => { const m = list.find(x => x.name.toLowerCase() === (name || '').toLowerCase()); return m ? m.id : null; };
  let imported = 0, errors = [];
  const ins = db.prepare(`INSERT INTO posts (user_id, posted_at, format, title, pillar_id, series_id, reach, views, likes, comments, shares, saves, follows, watch_time, on_target)
                          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (let i = 1; i < lines.length; i++) {
    const vals = parseLine(lines[i]);
    const row = {}; headers.forEach((h, j) => { row[h] = vals[j] ?? ''; });
    if (!row.title || !row.posted_at) { errors.push(`Row ${i + 1}: missing title or posted_at`); continue; }
    const num = k => parseFloat(row[k]) || 0;
    ins.run(req.user.id, row.posted_at, row.format || 'reel', row.title,
      findId(pillars, row.pillar), findId(series, row.series),
      num('reach'), num('views'), num('likes'), num('comments'), num('shares'), num('saves'), num('follows'), num('watch_time'),
      /^(0|no|false)$/i.test(row.on_target || '') ? 0 : 1);
    imported++;
  }
  res.json({ imported, errors });
});

// full personal data export (own your data)
app.get('/api/export', auth, (req, res) => {
  const out = { exported_at: new Date().toISOString(), user: publicUser(req.user) };
  const tables = ['pillars', 'series', 'ideas', 'refs', 'swatches', 'projects', 'project_entries', 'skills', 'drill_entries', 'audience_notes', 'posts', 'audience_snapshots'];
  tables.forEach(t => { out[t] = db.prepare(`SELECT * FROM ${t} WHERE user_id=?`).all(req.user.id); });
  res.setHeader('Content-Disposition', 'attachment; filename="memento-export.json"');
  res.json(out);
});

// image upload (reference vault)
app.post('/api/upload', auth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file received.' });
  res.json({ url: `/uploads/${req.file.filename}` });
});

// ---------------- instagram ----------------
app.get('/api/instagram/status', auth, (req, res) => {
  const s = JSON.parse(req.user.settings || '{}');
  res.json({ configured: ig.configured(), connected: !!s.ig_token, connected_at: s.ig_connected_at || null });
});
app.get('/auth/instagram', auth, (req, res) => {
  if (!ig.configured()) return res.status(400).send('Instagram API is not configured on this server. See README → “Going live with the Instagram API”.');
  const state = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run('igstate:' + state, req.user.id, new Date(Date.now() + 600000).toISOString());
  res.redirect(ig.authUrl(state));
});
app.get('/auth/instagram/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const row = db.prepare(`SELECT user_id FROM sessions WHERE token=? AND expires_at > datetime('now')`).get('igstate:' + state);
    if (!row) return res.status(400).send('OAuth state expired — try connecting again.');
    db.prepare('DELETE FROM sessions WHERE token=?').run('igstate:' + state);
    await ig.handleCallback(code, row.user_id);
    res.redirect('/#/insights?connected=1');
  } catch (e) { res.status(500).send('Instagram connection failed: ' + e.message); }
});
app.post('/api/instagram/sync', auth, async (req, res) => {
  try { res.json(await ig.sync(req.user.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/instagram/disconnect', auth, (req, res) => {
  const s = JSON.parse(req.user.settings || '{}');
  delete s.ig_token; delete s.ig_user_id; delete s.ig_connected_at;
  db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(s), req.user.id);
  res.json({ ok: true });
});

// ---------------- admin ----------------
app.get('/api/admin/users', auth, adminOnly, (req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY created_at').all().map(publicUser);
  const counts = {};
  for (const t of ['ideas', 'posts', 'refs', 'drill_entries']) {
    db.prepare(`SELECT user_id, COUNT(*) c FROM ${t} GROUP BY user_id`).all().forEach(r => {
      counts[r.user_id] = counts[r.user_id] || {}; counts[r.user_id][t] = r.c;
    });
  }
  res.json(users.map(u => ({ ...u, activity: counts[u.id] || {} })));
});
app.patch('/api/admin/users/:id', auth, adminOnly, (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  const { role, status, new_password } = req.body || {};
  if (target.id === req.user.id && (role === 'user' || status === 'disabled'))
    return res.status(400).json({ error: 'You can’t demote or disable yourself.' });
  if (role) db.prepare('UPDATE users SET role=? WHERE id=?').run(role === 'admin' ? 'admin' : 'user', target.id);
  if (status) db.prepare('UPDATE users SET status=? WHERE id=?').run(status === 'disabled' ? 'disabled' : 'active', target.id);
  if (status === 'disabled') db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
  if (new_password) {
    if (new_password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(new_password, 10), target.id);
  }
  res.json(publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(target.id)));
});
app.delete('/api/admin/users/:id', auth, adminOnly, (req, res) => {
  if (String(req.user.id) === String(req.params.id)) return res.status(400).json({ error: 'You can’t delete yourself.' });
  db.prepare('DELETE FROM users WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});
app.get('/api/admin/stats', auth, adminOnly, (req, res) => {
  const q = sql => db.prepare(sql).get().c;
  res.json({
    users: q('SELECT COUNT(*) c FROM users'),
    active_7d: q(`SELECT COUNT(*) c FROM users WHERE last_active > datetime('now','-7 days')`),
    ideas: q('SELECT COUNT(*) c FROM ideas'),
    posts: q('SELECT COUNT(*) c FROM posts'),
    refs: q('SELECT COUNT(*) c FROM refs'),
    drills: q('SELECT COUNT(*) c FROM drill_entries'),
    signups: db.prepare(`SELECT date(created_at) d, COUNT(*) c FROM users GROUP BY date(created_at) ORDER BY d DESC LIMIT 30`).all(),
  });
});
app.get('/api/admin/invites', auth, adminOnly, (req, res) => {
  res.json(db.prepare('SELECT i.*, u.email used_by_email FROM invites i LEFT JOIN users u ON u.id=i.used_by ORDER BY i.created_at DESC').all());
});
app.post('/api/admin/invites', auth, adminOnly, (req, res) => {
  const code = crypto.randomBytes(4).toString('hex');
  db.prepare('INSERT INTO invites (code, created_by) VALUES (?,?)').run(code, req.user.id);
  res.json({ code });
});
app.get('/api/admin/settings', auth, adminOnly, (req, res) => {
  const rows = db.prepare('SELECT * FROM global_settings').all();
  res.json(Object.fromEntries(rows.map(r => [r.key, r.value])));
});
app.patch('/api/admin/settings', auth, adminOnly, (req, res) => {
  for (const [k, v] of Object.entries(req.body || {})) gsSet(k, v);
  res.json({ ok: true });
});
// global content: drills, hook templates, nudges
const GLOBAL_CRUD = { drills: { table: 'drill_prompts', cols: ['category', 'prompt', 'active'] }, hooks: { table: 'hook_templates', cols: ['hook_type', 'template', 'active'] }, nudges: { table: 'nudges', cols: ['text', 'active'] } };
for (const [route, cfg] of Object.entries(GLOBAL_CRUD)) {
  app.get(`/api/admin/${route}`, auth, adminOnly, (req, res) => res.json(db.prepare(`SELECT * FROM ${cfg.table} ORDER BY id`).all()));
  app.post(`/api/admin/${route}`, auth, adminOnly, (req, res) => {
    const vals = cfg.cols.map(c => req.body[c] === undefined ? (c === 'active' ? 1 : '') : req.body[c]);
    const info = db.prepare(`INSERT INTO ${cfg.table} (${cfg.cols.join(',')}) VALUES (${cfg.cols.map(() => '?').join(',')})`).run(...vals);
    res.json(db.prepare(`SELECT * FROM ${cfg.table} WHERE id=?`).get(info.lastInsertRowid));
  });
  app.patch(`/api/admin/${route}/:id`, auth, adminOnly, (req, res) => {
    const sets = [], vals = [];
    cfg.cols.forEach(c => { if (req.body[c] !== undefined) { sets.push(`${c}=?`); vals.push(req.body[c]); } });
    if (sets.length) db.prepare(`UPDATE ${cfg.table} SET ${sets.join(',')} WHERE id=?`).run(...vals, req.params.id);
    res.json(db.prepare(`SELECT * FROM ${cfg.table} WHERE id=?`).get(req.params.id));
  });
  app.delete(`/api/admin/${route}/:id`, auth, adminOnly, (req, res) => {
    db.prepare(`DELETE FROM ${cfg.table} WHERE id=?`).run(req.params.id);
    res.json({ ok: true });
  });
}

// SPA fallback
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// cleanup expired sessions hourly
setInterval(() => db.prepare(`DELETE FROM sessions WHERE expires_at < datetime('now')`).run(), 3600000).unref();

app.listen(PORT, () => {
  console.log(`\n  Memento Studio is running → http://localhost:${PORT}`);
  console.log(`  First account to register becomes the admin.\n`);
});
