// Idea + hook generation.
// Default: smart templates using the user's own pillars, logged skills, and post data. ₹0, offline.
// Optional: if the user saved a free LLM API key in Settings (Groq / Gemini / Ollama /
// any OpenAI-compatible endpoint), generation upgrades to that model automatically.
const { db } = require('./db');

const HOOK_TYPES = ['confession', 'specificity', 'provocation'];

function pick(arr, n = 1) {
  const copy = [...arr];
  const out = [];
  while (copy.length && out.length < n) out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  return out;
}

// ---------- hooks ----------
function templateHooks(topic) {
  return HOOK_TYPES.map(type => {
    const rows = db.prepare('SELECT template FROM hook_templates WHERE hook_type=? AND active=1').all(type);
    const t = pick(rows)[0];
    return { type, text: (t ? t.template : '{topic}').replaceAll('{topic}', topic) };
  });
}

// ---------- ideas ----------
const IDEA_SEEDS = {
  Documenting: [
    'A day in my week where nothing went to plan — and what stayed constant',
    'The unglamorous 20 minutes behind my last {best} post',
    'What my workspace looks like at the end of a real deadline',
    'Documenting one habit for 7 days — honest results, no montage',
    'The before-anyone-follows-me era: what I’d tell that version of me',
  ],
  Making: [
    'Making one thing from scratch using only what’s already at home',
    'Process video: the 3 decisions that shaped this piece (and why)',
    'Recreating an expensive look for under a fixed budget — receipts shown',
    'The mistake mid-project I almost hid, and what it taught me',
    'Turning a class assignment into something I’d actually use',
  ],
  'Fashion / Hauls': [
    'Everything I almost bought this month and why I didn’t',
    'One item styled 4 ways for 4 completely different rooms/moods',
    'Honest review: what actually survived 10 wears',
    'Building an outfit around one “saved for later” piece',
    'The colour rule I follow that makes everything look intentional',
  ],
  'Talking Reels': [
    'The advice everyone gives beginners in my field that I disagree with',
    'A framework I use that sounds obvious but nobody actually does',
    'Answering the question I get asked most — properly, once',
    'The opinion I’ve changed my mind about this year',
    'What people get wrong about my niche — steelmanned, then answered',
  ],
};

function fitReason(pillarName, hookType, basis) {
  const reasons = {
    confession: 'a confession hook builds the trust your direct-to-camera style runs on',
    specificity: 'a specificity hook gives concrete stakes, which matches your framework-driven voice',
    provocation: 'a provocation hook invites the disagreement your CTAs already ask for',
  };
  return `${basis} — ${reasons[hookType]}.`;
}

function templateIdeas(userId, count = 4) {
  const pillars = db.prepare('SELECT * FROM pillars WHERE user_id=? ORDER BY position').all(userId);
  const skills = db.prepare('SELECT * FROM skills WHERE user_id=? ORDER BY created_at DESC LIMIT 10').all(userId);

  // Weight pillars by on-target engagement from the user's own post data.
  const perf = db.prepare(`
    SELECT pillar_id, AVG(CAST(likes+comments+shares+saves AS REAL)/MAX(reach,1)) er, COUNT(*) n
    FROM posts WHERE user_id=? AND on_target=1 AND reach>0 GROUP BY pillar_id`).all(userId);
  const weight = {};
  pillars.forEach(p => { weight[p.id] = 1; });
  perf.forEach(r => { if (r.pillar_id != null && r.n >= 2) weight[r.pillar_id] = 1 + Math.min(r.er * 25, 2); });

  const ideas = [];

  // 1) Bridge ideas from recently logged design skills (Making / Documenting).
  for (const s of pick(skills, Math.min(2, count))) {
    const target = pillars.find(p => /making/i.test(p.name)) || pillars.find(p => /document/i.test(p.name)) || pillars[0];
    const hookType = pick(HOOK_TYPES)[0];
    ideas.push({
      title: s.content_angle
        ? `${s.concept}: ${s.content_angle}`
        : `What learning “${s.concept}” in design school actually looks like`,
      pillar_id: target ? target.id : null,
      pillar: target ? target.name : '',
      hook_type: hookType,
      reason: fitReason(target ? target.name : '', hookType, `bridges your coursework (“${s.concept}”) into your brand`),
      source: 'from-skill',
      experimental: 0,
    });
  }

  // 2) Fill the rest from pillar seed banks, weighted toward what performs with the target demo.
  const bag = [];
  pillars.forEach(p => {
    const seeds = IDEA_SEEDS[p.name] || IDEA_SEEDS['Talking Reels'];
    const w = weight[p.id] || 1;
    seeds.forEach(s => { for (let i = 0; i < Math.round(w * 2); i++) bag.push({ p, s }); });
  });
  const seen = new Set(ideas.map(i => i.title));
  while (ideas.length < count && bag.length) {
    const { p, s } = pick(bag)[0];
    if (seen.has(s)) continue;
    seen.add(s);
    const hookType = pick(HOOK_TYPES)[0];
    const weighted = (weight[p.id] || 1) > 1;
    ideas.push({
      title: s.replaceAll('{best}', 'most-loved'),
      pillar_id: p.id, pillar: p.name, hook_type: hookType,
      reason: fitReason(p.name, hookType, weighted
        ? `“${p.name}” is over-performing with your target audience in your own data`
        : `fits your “${p.name}” pillar`),
      source: 'generated', experimental: 0,
    });
  }
  return ideas;
}

// ---------- optional LLM upgrade ----------
async function llmComplete(settings, system, user) {
  const { ai_provider, ai_key, ai_model, ai_base_url } = settings;
  let url, headers = { 'Content-Type': 'application/json' }, body;

  if (ai_provider === 'gemini') {
    const model = ai_model || 'gemini-1.5-flash';
    url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${ai_key}`;
    body = { contents: [{ parts: [{ text: system + '\n\n' + user }] }] };
    const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`Gemini ${r.status}`);
    const j = await r.json();
    return j.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  // OpenAI-compatible: groq, ollama, custom
  if (ai_provider === 'groq') { url = 'https://api.groq.com/openai/v1/chat/completions'; headers.Authorization = `Bearer ${ai_key}`; }
  else if (ai_provider === 'ollama') { url = (ai_base_url || 'http://localhost:11434') + '/v1/chat/completions'; }
  else { url = (ai_base_url || '').replace(/\/$/, '') + '/chat/completions'; if (ai_key) headers.Authorization = `Bearer ${ai_key}`; }

  const model = ai_model || (ai_provider === 'groq' ? 'llama-3.3-70b-versatile' : 'llama3.2');
  body = { model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0.9 };
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`LLM ${r.status}`);
  const j = await r.json();
  return j.choices?.[0]?.message?.content || '';
}

function parseJsonBlock(text) {
  const m = text.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
  if (!m) throw new Error('no JSON in LLM reply');
  return JSON.parse(m[0]);
}

function brandContext(user, userId) {
  const pillars = db.prepare('SELECT name FROM pillars WHERE user_id=?').all(userId).map(p => p.name).join(', ');
  const s = JSON.parse(user.settings || '{}');
  return `Creator: ${user.name} (${user.handle || 'no handle'}). Content pillars: ${pillars}. ` +
    `Tone: ${s.tone || 'Hinglish, direct-to-camera, framework-driven, honest'}. ` +
    `Target audience: ${s.target_demo || 'women 18–35'}. ` +
    `Never suggest ideas outside the pillars without marking "experimental": true. ` +
    `Hook types available: confession, specificity, provocation.`;
}

async function generateHooks(user, topic) {
  const settings = JSON.parse(user.settings || '{}');
  if (settings.ai_provider && settings.ai_provider !== 'none') {
    try {
      const text = await llmComplete(settings,
        `You write short-form video hooks. ${brandContext(user, user.id)} Reply with ONLY a JSON array of exactly 3 objects: {"type":"confession|specificity|provocation","text":"..."} — one of each type, under 20 words each, in the creator's tone.`,
        `Topic: ${topic}`);
      const arr = parseJsonBlock(text);
      if (Array.isArray(arr) && arr.length) return { hooks: arr.slice(0, 3), engine: 'ai' };
    } catch (e) { /* fall through to templates */ }
  }
  return { hooks: templateHooks(topic), engine: 'templates' };
}

async function generateIdeas(user, count = 4) {
  const settings = JSON.parse(user.settings || '{}');
  if (settings.ai_provider && settings.ai_provider !== 'none') {
    try {
      const skills = db.prepare('SELECT concept, content_angle FROM skills WHERE user_id=? ORDER BY created_at DESC LIMIT 6').all(user.id);
      const pillars = db.prepare('SELECT id, name FROM pillars WHERE user_id=?').all(user.id);
      const text = await llmComplete(settings,
        `You generate specific (never generic) content ideas. ${brandContext(user, user.id)} Recent design-school concepts logged: ${JSON.stringify(skills)}. Reply with ONLY a JSON array of ${count} objects: {"title","pillar","hook_type","reason","experimental":false}. "reason" = one line on why it fits this creator's brand.`,
        `Generate ${count} ideas. At least one should bridge a logged design concept into content.`);
      const arr = parseJsonBlock(text);
      if (Array.isArray(arr) && arr.length) {
        const byName = {}; pillars.forEach(p => { byName[p.name.toLowerCase()] = p.id; });
        return {
          ideas: arr.slice(0, count).map(i => ({
            title: i.title, pillar: i.pillar, hook_type: (i.hook_type || '').toLowerCase(),
            pillar_id: byName[(i.pillar || '').toLowerCase()] ?? null,
            reason: i.reason || '', experimental: i.experimental ? 1 : 0, source: 'generated',
          })), engine: 'ai',
        };
      }
    } catch (e) { /* fall through */ }
  }
  return { ideas: templateIdeas(user.id, count), engine: 'templates' };
}

module.exports = { generateHooks, generateIdeas, templateHooks, templateIdeas };
