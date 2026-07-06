/* Memento Studio SPA — no build step, no frameworks, no CDNs. */
(() => {
'use strict';

// ---------- utilities ----------
const $app = document.getElementById('app');
let ME = null; // { user, settings, ig_configured }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => n >= 1000000 ? (n / 1000000).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(1) + 'K' : String(n ?? 0);

async function api(path, opts = {}) {
  const o = { headers: {}, ...opts };
  if (o.body && typeof o.body === 'object') { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
  const r = await fetch('/api' + path, o);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { ME = null; go('#/login'); throw new Error(j.error || 'Signed out'); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}

function toast(msg, ms = 2600) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 350); }, ms);
}
const oops = e => toast(e.message || 'Something went wrong');

function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }

function nav(active) {
  const links = [
    ['#/home', 'Home'], ['#/design', 'Design'], ['#/content', 'Content'],
    ['#/gym', 'Storytelling'], ['#/insights', 'Insights'], ['#/settings', 'Settings'],
  ];
  if (ME?.user.role === 'admin') links.push(['#/admin', 'Admin']);
  return `<nav class="topbar">
    <a class="brand" href="#/home">Memento <em>Studio</em></a>
    ${links.map(([h, l]) => `<a class="navlink ${h === active ? 'active' : ''}" href="${h}">${l}</a>`).join('')}
    <button class="ghost small" onclick="App.logout()">Sign out</button>
  </nav>`;
}

const field = (label, inner) => `<div><label>${label}</label>${inner}</div>`;
const sel = (id, options, val = '', empty = '—') =>
  `<select id="${id}"><option value="">${empty}</option>${options.map(o => `<option value="${o.id}" ${String(o.id) === String(val) ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
const v = id => document.getElementById(id)?.value?.trim() ?? '';
const chk = id => document.getElementById(id)?.checked ? 1 : 0;

// ---------- auth ----------
function authView(mode = 'login') {
  $app.innerHTML = `<div class="auth-wrap">
    <div class="brand-big">Memento Studio</div>
    <div class="motto">memento vivere — live fully, on purpose</div>
    <div class="card">
      <h2>${mode === 'login' ? 'Welcome back' : 'Create your studio'}</h2>
      ${mode === 'register' ? `
        ${field('Your name', `<input id="f-name" placeholder="Vanini">`)}
        ${field('Instagram handle (optional)', `<input id="f-handle" placeholder="@vaniniesqueee">`)}` : ''}
      ${field('Email', `<input id="f-email" type="email" autocomplete="email">`)}
      ${field('Password', `<input id="f-pass" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}">`)}
      ${mode === 'register' ? field('Invite code (only if signups are invite-only)', `<input id="f-invite" placeholder="optional">`) : ''}
      <div class="row">
        <button onclick="App.${mode === 'login' ? 'doLogin' : 'doRegister'}()">${mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button class="ghost" onclick="App.authView('${mode === 'login' ? 'register' : 'login'}')">${mode === 'login' ? 'New here? Register' : 'Have an account? Sign in'}</button>
      </div>
      <p class="muted" style="margin-top:12px">The first account ever created becomes the admin.</p>
    </div>
  </div>`;
  document.getElementById('f-pass').addEventListener('keydown', e => { if (e.key === 'Enter') (mode === 'login' ? App.doLogin : App.doRegister)(); });
}
async function doLogin() {
  try { await api('/auth/login', { method: 'POST', body: { email: v('f-email'), password: v('f-pass') } }); await loadMe(); go('#/home'); }
  catch (e) { oops(e); }
}
async function doRegister() {
  try {
    const r = await api('/auth/register', { method: 'POST', body: { name: v('f-name'), handle: v('f-handle'), email: v('f-email'), password: v('f-pass'), invite: v('f-invite') } });
    await loadMe();
    if (r.first) toast('You are the admin of this studio. Welcome.');
    go('#/home');
  } catch (e) { oops(e); }
}
async function logout() { try { await api('/auth/logout', { method: 'POST' }); } catch {} ME = null; go('#/login'); }
async function loadMe() { try { ME = await api('/auth/me'); } catch { ME = null; } return ME; }

// ---------- home ----------
async function homeView() {
  const [nudge, ideas, drill] = await Promise.all([api('/nudge'), api('/ideas'), api('/drill/today')]);
  const today = new Date().toISOString().slice(0, 10);
  const nudgeDismissed = localStorage.getItem('nudge-dismissed') === today;
  const sparks = ideas.filter(i => i.status === 'spark').length;
  $app.innerHTML = nav('#/home') + `
    <h1>Hi ${esc(ME.user.name.split(' ')[0])}.</h1>
    <p class="lede">What are we making today?</p>
    ${nudge.nudge && !nudgeDismissed ? `<div class="nudge">
      <span class="label">One intentional act</span>
      <span>${esc(nudge.nudge.text)}</span>
      <button class="ghost small" onclick="localStorage.setItem('nudge-dismissed','${today}');App.homeView()">Not today</button>
    </div>` : ''}
    <div class="tiles">
      <a class="tile rust" href="#/design"><span class="kicker">Module 01</span><h2>Design Brain</h2><p>Reference vault, palette board, project sketchpad, skill log.</p></a>
      <a class="tile olive" href="#/content"><span class="kicker">Module 02</span><h2>Content Studio</h2><p>Idea bank, hook tester, framework, series tracker.</p></a>
      <a class="tile mustard" href="#/gym"><span class="kicker">Module 03</span><h2>Storytelling Gym</h2><p>Daily drill and audience pattern notes.</p></a>
      <a class="tile burgundy" href="#/insights"><span class="kicker">Module 04</span><h2>Insights</h2><p>Your Instagram, read like an editorial — not a dashboard dump.</p></a>
    </div>
    <div class="grid2">
      <div class="card"><div class="stat-big">${sparks}</div><div class="stat-label">ideas waiting in the bank</div></div>
      <div class="card"><div class="stat-big">${drill.done ? 'Done' : 'Open'}</div><div class="stat-label">today's storytelling drill${drill.done ? ' — nicely done' : ''}</div></div>
    </div>`;
}

// ---------- module 1: design brain ----------
async function designView(tab = 'vault') {
  const tabs = [['vault', 'Reference Vault'], ['palette', 'Palette & Materials'], ['projects', 'Project Sketchpad'], ['skills', 'Skill Log']];
  let body = '';
  if (tab === 'vault') {
    const refs = await api('/refs');
    body = `<div class="card">
      <h3>Save a reference</h3>
      <div class="grid2">
        ${field('Title', `<input id="r-title" placeholder="Courtyard that feels like exhaling">`)}
        ${field('Link (optional)', `<input id="r-url" placeholder="https://…">`)}
      </div>
      <div class="grid2">
        ${field('Image URL (or upload below)', `<input id="r-image" placeholder="https://…/photo.jpg">`)}
        ${field('Upload image', `<input id="r-file" type="file" accept="image/*">`)}
      </div>
      <div class="grid2">
        ${field('Mood tags — how it *feels*', `<input id="r-mood" placeholder="spaces that feel like exhaling, golden-hour calm">`)}
        ${field('Style tags', `<input id="r-style" placeholder="mid-century, terracotta tile, cane">`)}
      </div>
      ${field('Notes', `<textarea id="r-notes"></textarea>`)}
      <div class="row"><label style="margin:0"><input type="checkbox" id="r-off" style="width:auto"> outside my Warm Autumn palette</label>
      <button onclick="App.addRef()">Save reference</button></div>
    </div>
    <div class="grid3">${refs.map(r => `<div class="ref-card">
      ${r.image ? `<img class="ref-thumb" src="${esc(r.image)}" loading="lazy" onerror="this.remove()">` : ''}
      <div class="body">
        <strong>${esc(r.title)}</strong> ${r.off_palette ? `<div><span class="badge-note">outside your palette — noted, not judged</span></div>` : ''}
        <div>${r.mood_tags ? r.mood_tags.split(',').map(t => `<span class="chip mood">${esc(t.trim())}</span>`).join('') : ''}
             ${r.style_tags ? r.style_tags.split(',').map(t => `<span class="chip">${esc(t.trim())}</span>`).join('') : ''}</div>
        ${r.notes ? `<p class="muted">${esc(r.notes)}</p>` : ''}
        <div class="row">${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">open ↗</a>` : ''}
        <button class="ghost small" onclick="App.del('refs',${r.id},'design','vault')">remove</button></div>
      </div></div>`).join('') || '<p class="muted">Nothing saved yet. Start collecting spaces that make you feel something.</p>'}</div>`;
  }
  if (tab === 'palette') {
    const sw = await api('/swatches');
    const kinds = [['color', 'Colours'], ['metal', 'Metals'], ['material', 'Materials']];
    body = `<div class="card"><h3>Add a swatch</h3><div class="row">
      <input id="s-name" placeholder="Name" style="max-width:200px">
      <input id="s-hex" type="color" value="#C1674A" style="max-width:70px;height:40px;padding:3px">
      <select id="s-kind" style="max-width:140px"><option value="color">colour</option><option value="material">material</option><option value="metal">metal</option></select>
      <button onclick="App.addSwatch()">Add</button></div></div>
      ${kinds.map(([k, label]) => {
        const list = sw.filter(s => s.kind === k);
        return list.length ? `<h3>${label}</h3><div class="grid3" style="margin-bottom:20px">${list.map(s => `
          <div class="swatch"><div class="color" style="background:${esc(s.hex || '#ccc')}"></div>
          <div class="meta"><span>${esc(s.name)}</span><span class="muted">${esc(s.hex)}</span>
          <button class="ghost small" onclick="App.del('swatches',${s.id},'design','palette')">×</button></div></div>`).join('')}</div>` : '';
      }).join('')}`;
  }
  if (tab === 'projects') {
    const projects = await api('/projects');
    body = `<div class="card"><h3>New project</h3><div class="row">
      <input id="p-name" placeholder="Project name" style="max-width:260px">
      <input id="p-desc" placeholder="One-line brief" style="flex:1">
      <button onclick="App.addProject()">Create</button></div></div>
      ${await Promise.all(projects.map(async p => {
        const entries = await api(`/projects/${p.id}/entries`);
        return `<div class="card"><div class="row" style="justify-content:space-between">
          <h3 style="margin:0">${esc(p.name)}</h3>
          <button class="ghost small" onclick="App.del('projects',${p.id},'design','projects')">delete project</button></div>
          <p class="muted">${esc(p.description)}</p>
          ${field('Design choice / note', `<textarea id="pe-content-${p.id}" placeholder="Chose rust-toned microcement for the feature wall…"></textarea>`)}
          ${field('Reasoning — defend it like it’s a crit (required)', `<textarea id="pe-reason-${p.id}" placeholder="Because…"></textarea>`)}
          <button class="olive" onclick="App.addEntry(${p.id})">Log choice</button>
          ${entries.length ? `<hr class="divider">` + entries.map(e => `<div style="margin-bottom:14px">
            <div>${esc(e.content)}</div>
            <div class="muted" style="border-left:3px solid var(--gold);padding-left:10px;margin-top:4px"><em>Why:</em> ${esc(e.reasoning)}</div>
          </div>`).join('') : ''}
        </div>`;
      })).then(x => x.join('')) || ''}`;
  }
  if (tab === 'skills') {
    const skills = await api('/skills');
    body = `<div class="card"><h3>Log a concept from coursework</h3>
      <div class="grid2">${field('Concept', `<input id="k-concept" placeholder="Load-bearing vs partition walls">`)}
      ${field('Course / context', `<input id="k-course" placeholder="Structures I">`)}</div>
      ${field('Notes', `<textarea id="k-notes"></textarea>`)}
      ${field('How could this show up in content? (the bridge)', `<textarea id="k-angle" placeholder="A reel: “things your landlord won’t tell you about that wall”"></textarea>`)}
      <button onclick="App.addSkill()">Log it</button></div>
      ${skills.map(s => `<div class="card">
        <div class="row" style="justify-content:space-between"><strong>${esc(s.concept)}</strong>
        <span>${s.course ? `<span class="chip">${esc(s.course)}</span>` : ''}
        <button class="small gold" onclick="App.skillToIdea(${s.id})">→ make it content</button>
        <button class="ghost small" onclick="App.del('skills',${s.id},'design','skills')">×</button></span></div>
        ${s.notes ? `<p class="muted">${esc(s.notes)}</p>` : ''}
        ${s.content_angle ? `<div class="takeaway">${esc(s.content_angle)}</div>` : ''}
      </div>`).join('') || '<p class="muted">Each concept you log here can become content. That’s the whole bridge.</p>'}`;
  }
  $app.innerHTML = nav('#/design') + `<h1>Design Brain</h1>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" onclick="App.designView('${k}')">${l}</button>`).join('')}</div>${body}`;
}

async function addRef() {
  try {
    let image = v('r-image');
    const file = document.getElementById('r-file').files[0];
    if (file) {
      const fd = new FormData(); fd.append('file', file);
      const r = await fetch('/api/upload', { method: 'POST', body: fd }).then(r => r.json());
      if (r.url) image = r.url;
    }
    if (!v('r-title')) return toast('Give it a title');
    await api('/refs', { method: 'POST', body: { title: v('r-title'), url: v('r-url'), image, mood_tags: v('r-mood'), style_tags: v('r-style'), notes: v('r-notes'), off_palette: chk('r-off') } });
    designView('vault');
  } catch (e) { oops(e); }
}
async function addSwatch() { try { if (!v('s-name')) return toast('Name it first'); await api('/swatches', { method: 'POST', body: { name: v('s-name'), hex: v('s-hex'), kind: v('s-kind') } }); designView('palette'); } catch (e) { oops(e); } }
async function addProject() { try { if (!v('p-name')) return toast('Name the project'); await api('/projects', { method: 'POST', body: { name: v('p-name'), description: v('p-desc') } }); designView('projects'); } catch (e) { oops(e); } }
async function addEntry(pid) {
  try {
    await api(`/projects/${pid}/entries`, { method: 'POST', body: { content: v(`pe-content-${pid}`), reasoning: v(`pe-reason-${pid}`) } });
    designView('projects');
  } catch (e) { oops(e); }
}
async function addSkill() { try { if (!v('k-concept')) return toast('What did you learn?'); await api('/skills', { method: 'POST', body: { concept: v('k-concept'), course: v('k-course'), notes: v('k-notes'), content_angle: v('k-angle') } }); designView('skills'); } catch (e) { oops(e); } }
async function skillToIdea(id) {
  try {
    const skills = await api('/skills'); const s = skills.find(x => x.id === id);
    const pillars = await api('/pillars');
    const making = pillars.find(p => /making/i.test(p.name)) || pillars[0];
    await api('/ideas', { method: 'POST', body: { title: s.content_angle ? `${s.concept}: ${s.content_angle}` : `What “${s.concept}” looks like in real life`, pillar_id: making?.id, notes: `From skill log: ${s.concept}${s.course ? ` (${s.course})` : ''}`, source: 'from-skill' } });
    toast('Sent to the idea bank under ' + (making?.name || 'your first pillar'));
  } catch (e) { oops(e); }
}
async function del(resource, id, view, tab) {
  if (!confirm('Remove this?')) return;
  try { await api(`/${resource}/${id}`, { method: 'DELETE' }); route(view && tab ? undefined : undefined); (App[view + 'View'] || route)(tab); } catch (e) { oops(e); }
}

// ---------- module 2: content studio ----------
const STATUSES = ['spark', 'drafting', 'filmed', 'posted', 'parked'];
const FRAMEWORK = [
  ['hook', 'Hook', 'Stop the scroll. One line.'],
  ['rehook', 'Re-hook with stakes', 'Why should they stay? What’s at risk?'],
  ['conflict', 'Conflict — steelman the other side', 'Give the counterargument its best version.'],
  ['turn', 'The turn — your actual point', 'Now answer it. Your real take.'],
  ['value', 'Value / payoff', 'What do they leave with?'],
  ['cta', 'CTA — invite disagreement', '“Tell me why I’m wrong” beats “follow for more”.'],
];

async function contentView(tab = 'ideas', openIdea = null) {
  const tabs = [['ideas', 'Idea Bank'], ['generate', 'Idea Generator'], ['series', 'Series Tracker']];
  const [pillars, series, ideas] = await Promise.all([api('/pillars'), api('/series'), api('/ideas')]);
  let body = '';

  if (tab === 'ideas') {
    const detail = openIdea ? ideas.find(i => i.id === openIdea) : null;
    body = `<div class="card"><h3>New idea</h3><div class="row">
      <input id="i-title" placeholder="The idea, one line" style="flex:2;min-width:220px">
      ${sel('i-pillar', pillars, '', 'pick a pillar (required)').replace('<select', '<select style="max-width:210px"')}
      <button onclick="App.addIdea()">File it</button></div>
      <p class="muted">Every idea lives in a pillar. That’s the rule that keeps the brand a brand.</p></div>`;

    if (detail) {
      const fw = JSON.parse(detail.framework || '{}');
      const hooks = JSON.parse(detail.hooks || '[]');
      body += `<div class="card" style="border-color:var(--gold)">
        <div class="row" style="justify-content:space-between">
          <h3 style="margin:0">${esc(detail.title)}</h3>
          <button class="ghost small" onclick="App.contentView('ideas')">close</button></div>
        <div class="row" style="margin:10px 0">
          ${sel('d-pillar', pillars, detail.pillar_id, 'pillar').replace('<select', '<select style="max-width:180px"')}
          ${sel('d-series', series, detail.series_id, 'series (optional)').replace('<select', '<select style="max-width:200px"')}
          <select id="d-status" style="max-width:140px">${STATUSES.map(s => `<option ${s === detail.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <button class="small olive" onclick="App.saveIdea(${detail.id})">Save</button>
          <button class="ghost small" onclick="App.del('ideas',${detail.id},'content','ideas')">delete</button>
        </div>
        ${field('Notes', `<textarea id="d-notes">${esc(detail.notes)}</textarea>`)}
        <hr class="divider"><h3>Hook tester</h3>
        <p class="muted">Three variants from your tested formats — Confession, Specificity, Provocation.</p>
        <button class="gold" onclick="App.testHooks(${detail.id})">Draft 3 hooks</button>
        <div id="hook-results">${hooks.map(h => `<div class="takeaway"><span class="chip rust">${esc(h.type)}</span> ${esc(h.text)}</div>`).join('')}</div>
        <hr class="divider"><h3>Framework</h3>
        <p class="muted">Fill-in-the-blank, not a script. Skip beats that don’t apply.</p>
        ${FRAMEWORK.map(([k, label, hint]) => `<div class="framework-step">
          <label>${label}</label><textarea id="fw-${k}" placeholder="${esc(hint)}" style="min-height:48px">${esc(fw[k] || '')}</textarea>
        </div>`).join('')}
        <button class="olive" onclick="App.saveIdea(${detail.id})">Save everything</button>
      </div>`;
    }

    body += `<div class="lanes">${pillars.map(p => {
      const list = ideas.filter(i => i.pillar_id === p.id && i.status !== 'posted' && i.status !== 'parked');
      return `<div class="lane"><h4>${esc(p.name)} <span class="muted">(${list.length})</span></h4>
        ${list.map(i => `<div class="idea-card" onclick="App.contentView('ideas',${i.id})" style="cursor:pointer">
          <div class="title">${esc(i.title)}</div>
          <div class="meta">${esc(i.status)}${i.hook_type ? ` · ${esc(i.hook_type)}` : ''}${i.experimental ? ' · <span class="chip gold">experimental</span>' : ''}${i.source === 'from-skill' ? ' · from skill log' : ''}</div>
        </div>`).join('') || '<p class="muted" style="margin:6px">empty lane</p>'}</div>`;
    }).join('')}</div>
    <details style="margin-top:16px"><summary>Posted & parked ideas</summary>
      ${ideas.filter(i => i.status === 'posted' || i.status === 'parked').map(i => `<div class="idea-card" onclick="App.contentView('ideas',${i.id})" style="cursor:pointer"><span class="title">${esc(i.title)}</span> <span class="meta">${esc(i.status)}</span></div>`).join('') || '<p class="muted">none yet</p>'}
    </details>`;
  }

  if (tab === 'generate') {
    body = `<div class="card"><h3>Generate ideas that sound like you</h3>
      <p class="muted">Pulled from your pillars, your logged design concepts, and weighted toward what your own data says works with your target audience. ${ME.settings.ai_provider && ME.settings.ai_provider !== 'none' ? 'AI engine: <strong>' + esc(ME.settings.ai_provider) + '</strong>.' : 'Running on the built-in engine — add a free AI key in Settings to upgrade (optional).'}</p>
      <div class="row"><select id="g-count" style="max-width:110px"><option>4</option><option>6</option><option>8</option></select>
      <button onclick="App.genIdeas()">Generate</button></div>
      <div id="gen-results"></div></div>`;
  }

  if (tab === 'series') {
    const analyticsData = await api('/analytics/overview').catch(() => null);
    const sMap = {}; (analyticsData?.series || []).forEach(s => sMap[s.name] = s);
    body = `<div class="card"><h3>New series</h3><div class="row">
      <input id="se-name" placeholder="Series name (e.g. Mustichesty)" style="max-width:260px">
      <input id="se-cad" type="number" placeholder="cadence (days)" style="max-width:150px" value="7">
      <button onclick="App.addSeries()">Track it</button></div>
      <p class="muted">Try: Mustichesty · Vanini Unfiltered · Beaded, Not Bought</p></div>
      ${series.map(s => { const a = sMap[s.name] || {};
        return `<div class="card"><div class="row" style="justify-content:space-between">
        <h3 style="margin:0">${esc(s.name)}</h3>
        <span>${a.quiet && a.posts > 0 ? `<span class="badge-note">resting for ${a.days_since} days — here when you want it</span>` : ''}
        <button class="ghost small" onclick="App.del('series',${s.id},'content','series')">×</button></span></div>
        <p class="muted">every ~${s.cadence_days} days · ${a.posts || 0} posts logged${a.last_posted ? ` · last on ${a.last_posted}` : ''}${a.er ? ` · ${a.er}% engagement` : ''}</p>
      </div>`; }).join('') || ''}`;
  }

  $app.innerHTML = nav('#/content') + `<h1>Content Studio</h1>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" onclick="App.contentView('${k}')">${l}</button>`).join('')}</div>${body}`;
}

async function addIdea() {
  try {
    if (!v('i-title')) return toast('Write the idea first');
    if (!v('i-pillar')) return toast('Pick a pillar — every idea needs a home');
    await api('/ideas', { method: 'POST', body: { title: v('i-title'), pillar_id: +v('i-pillar') } });
    contentView('ideas');
  } catch (e) { oops(e); }
}
async function saveIdea(id) {
  try {
    const fw = {}; FRAMEWORK.forEach(([k]) => { const el = document.getElementById('fw-' + k); if (el) fw[k] = el.value; });
    await api(`/ideas/${id}`, { method: 'PATCH', body: { pillar_id: +v('d-pillar') || null, series_id: +v('d-series') || null, status: v('d-status'), notes: v('d-notes'), framework: fw } });
    toast('Saved'); contentView('ideas', id);
  } catch (e) { oops(e); }
}
async function testHooks(id) {
  const el = document.getElementById('hook-results');
  el.innerHTML = '<p class="muted">drafting…</p>';
  try {
    const ideas = await api('/ideas'); const idea = ideas.find(i => i.id === id);
    const r = await api('/generate/hooks', { method: 'POST', body: { topic: idea.title } });
    await api(`/ideas/${id}`, { method: 'PATCH', body: { hooks: r.hooks } });
    el.innerHTML = r.hooks.map(h => `<div class="takeaway"><span class="chip rust">${esc(h.type)}</span> ${esc(h.text)}</div>`).join('') +
      `<p class="muted">engine: ${r.engine === 'ai' ? 'your AI model' : 'built-in templates'} — saved to this idea.</p>`;
  } catch (e) { el.innerHTML = ''; oops(e); }
}
async function genIdeas() {
  const el = document.getElementById('gen-results');
  el.innerHTML = '<p class="muted">thinking in your voice…</p>';
  try {
    const r = await api('/generate/ideas', { method: 'POST', body: { count: +v('g-count') || 4 } });
    window._gen = r.ideas;
    el.innerHTML = r.ideas.map((i, idx) => `<div class="card" style="margin-top:12px">
      <strong>${esc(i.title)}</strong>
      <div style="margin:6px 0">${i.pillar ? `<span class="chip">${esc(i.pillar)}</span>` : ''}<span class="chip rust">${esc(i.hook_type)}</span>${i.experimental ? '<span class="chip gold">experimental — outside your pillars</span>' : ''}</div>
      <p class="muted">${esc(i.reason)}</p>
      <button class="small olive" onclick="App.keepIdea(${idx})">Save to idea bank</button>
    </div>`).join('') + `<p class="muted" style="margin-top:10px">engine: ${r.engine === 'ai' ? 'your AI model' : 'built-in (add a free AI key in Settings to upgrade)'}</p>`;
  } catch (e) { el.innerHTML = ''; oops(e); }
}
async function keepIdea(idx) {
  try {
    const i = window._gen[idx];
    await api('/ideas', { method: 'POST', body: { title: i.title, pillar_id: i.pillar_id, hook_type: i.hook_type, notes: i.reason, source: 'generated', experimental: i.experimental || 0 } });
    toast('Filed in the bank');
  } catch (e) { oops(e); }
}
async function addSeries() { try { if (!v('se-name')) return toast('Name the series'); await api('/series', { method: 'POST', body: { name: v('se-name'), cadence_days: +v('se-cad') || 7 } }); contentView('series'); } catch (e) { oops(e); } }

// ---------- module 3: storytelling gym ----------
async function gymView(tab = 'drill') {
  const tabs = [['drill', 'Daily Drill'], ['notes', 'Audience Notes'], ['history', 'Past Drills']];
  let body = '';
  if (tab === 'drill') {
    const d = await api('/drill/today');
    body = d.prompt ? `<div class="card">
      <span class="chip gold">${esc(d.prompt.category)}</span>
      <h2 style="margin-top:10px">${esc(d.prompt.prompt)}</h2>
      ${d.done ? `<div class="takeaway">${esc(d.done.response)}</div><p class="muted">Done for today. It counts.</p>`
      : `${field('Your response', `<textarea id="dr-resp" style="min-height:120px"></textarea>`)}
        <button onclick="App.doDrill(${d.prompt.id})">Log it</button>
        <p class="muted" style="margin-top:10px">One drill a day. Miss a day? Nothing happens. That’s the point.</p>`}
    </div>` : '<div class="card"><p class="muted">No drills configured yet — ask your admin.</p></div>';
  }
  if (tab === 'notes') {
    const notes = await api('/audience-notes');
    body = `<div class="card"><h3>What actually resonated?</h3>
      <p class="muted">Record patterns from your own audience (women 18–35) — not generic advice. This becomes your private playbook.</p>
      ${field('Observation', `<textarea id="an-note" placeholder="Talking reels where I admit a mistake get saved 3× more than tips…"></textarea>`)}
      <div class="row"><select id="an-kind" style="max-width:190px">
        <option value="resonated">resonated with my audience</option>
        <option value="mismatch">mismatched traffic</option>
        <option value="observation">general observation</option></select>
      <button onclick="App.addNote()">Log it</button></div></div>
      ${notes.map(n => `<div class="card"><span class="chip ${n.kind === 'resonated' ? 'gold' : n.kind === 'mismatch' ? 'rust' : ''}">${esc(n.kind)}</span>
        <p style="margin:8px 0 0">${esc(n.note)}</p><p class="muted">${esc((n.created_at || '').slice(0, 10))}</p>
        <button class="ghost small" onclick="App.del('audience-notes',${n.id},'gym','notes')">×</button></div>`).join('')}`;
  }
  if (tab === 'history') {
    const entries = await api('/drill/entries');
    body = entries.map(e => `<div class="card"><span class="chip">${esc(e.category || 'drill')}</span>
      <p class="muted" style="margin:6px 0 2px">${esc(e.prompt || '')}</p>
      <div>${esc(e.response)}</div><p class="muted">${esc((e.created_at || '').slice(0, 10))}</p></div>`).join('') || '<p class="muted">No drills logged yet.</p>';
  }
  $app.innerHTML = nav('#/gym') + `<h1>Storytelling Gym</h1>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" onclick="App.gymView('${k}')">${l}</button>`).join('')}</div>${body}`;
}
async function doDrill(pid) { try { await api('/drill/entries', { method: 'POST', body: { prompt_id: pid, response: v('dr-resp') } }); gymView('drill'); } catch (e) { oops(e); } }
async function addNote() { try { if (!v('an-note')) return toast('Write the observation'); await api('/audience-notes', { method: 'POST', body: { note: v('an-note'), kind: v('an-kind') } }); gymView('notes'); } catch (e) { oops(e); } }

// ---------- module 4: insights ----------
const AGE_KEYS = [['f13_17', 'W 13–17'], ['f18_24', 'W 18–24'], ['f25_34', 'W 25–34'], ['f35_44', 'W 35–44'], ['f45plus', 'W 45+'], ['m13_17', 'M 13–17'], ['m18_24', 'M 18–24'], ['m25_34', 'M 25–34'], ['m35_44', 'M 35–44'], ['m45plus', 'M 45+']];

async function insightsView(tab = 'report') {
  const tabs = [['report', 'The Report'], ['posts', 'Post Log'], ['audience', 'Audience'], ['connect', 'Import & Connect']];
  const [pillars, series] = await Promise.all([api('/pillars'), api('/series')]);
  let body = '';

  if (tab === 'report') {
    const a = await api('/analytics/overview');
    const maxEr = Math.max(...a.pillars.map(p => p.er_on_target), 0.01);
    body = `${a.takeaways.map(t => `<div class="takeaway">${esc(t)}</div>`).join('')}
      ${a.account ? `<div class="grid2" style="margin-top:16px">
        <div class="card"><div class="stat-big">${fmt(a.account.median_reach)}</div><div class="stat-label">median reach (your true normal)</div></div>
        <div class="card"><div class="stat-big">${a.account.avg_engagement}%</div><div class="stat-label">average engagement rate</div></div>
      </div>` : ''}
      ${a.pillars.length ? `<div class="card"><h3>Engagement by pillar — aligned audience only</h3>
        <p class="muted">Off-target viral posts are excluded from these bars, so a fluke can’t flatter a pillar.</p>
        ${a.pillars.map((p, i) => `<div class="bar-row"><span>${esc(p.name)} <span class="muted">(${p.posts})</span></span>
          <div class="bar-track"><div class="bar-fill ${['', 'olive', 'gold', 'burgundy'][i % 4]}" style="width:${Math.max((p.er_on_target / maxEr) * 100, 2)}%"></div></div>
          <strong>${p.er_on_target}%</strong></div>`).join('')}</div>` : ''}
      ${a.outliers.off_target_viral.length || a.outliers.over.length ? `<div class="card"><h3>Outliers</h3>
        ${a.outliers.over.map(o => `<p><span class="chip gold">aligned overperformer</span> <strong>${esc(o.title)}</strong> — ${o.ratio}× your median reach. Study this one.</p>`).join('')}
        ${a.outliers.off_target_viral.map(o => `<p><span class="chip rust">viral, off-target</span> <strong>${esc(o.title)}</strong> — ${o.ratio}× reach, wrong crowd. A fun number, not a strategy.</p>`).join('')}
        ${a.outliers.under.slice(0, 3).map(o => `<p><span class="chip">quiet one</span> ${esc(o.title)} — under-reached. Sometimes it’s the hook, sometimes it’s the algorithm’s mood.</p>`).join('')}
      </div>` : ''}
      ${a.series.filter(s => s.posts > 0).length ? `<div class="card"><h3>Series report</h3><table><tr><th>Series</th><th>Posts</th><th>Engagement</th><th>Median reach</th><th>Last posted</th></tr>
        ${a.series.filter(s => s.posts > 0).map(s => `<tr><td><strong>${esc(s.name)}</strong>${s.quiet ? ' <span class="badge-note">resting</span>' : ''}</td><td>${s.posts}</td><td>${s.er}%</td><td>${fmt(s.reach_median)}</td><td>${s.last_posted || '—'}</td></tr>`).join('')}</table></div>` : ''}
      ${a.cadence ? `<div class="card"><h3>Consistency vs reach — your account, not generic advice</h3>
        <div class="spark">${a.cadence.weeks.slice(-16).map(w => { const max = Math.max(...a.cadence.weeks.map(x => x.median_reach), 1); return `<div class="s" title="${w.week}: ${w.posts} posts, median reach ${fmt(w.median_reach)}" style="height:${Math.max((w.median_reach / max) * 100, 4)}%"></div>`; }).join('')}</div>
        <p class="muted">Weekly median reach, last ${Math.min(a.cadence.weeks.length, 16)} weeks. Correlation between posts-per-week and reach: <strong>${a.cadence.correlation}</strong>.</p></div>` : ''}
      ${!a.posts_count ? '' : `<p class="muted">Based on ${a.posts_count} logged posts.</p>`}`;
  }

  if (tab === 'posts') {
    const posts = await api('/posts');
    body = `<div class="card"><h3>Log a post</h3>
      <div class="grid2">${field('Title / first caption line', `<input id="po-title">`)}${field('Posted on', `<input id="po-date" type="date" value="${new Date().toISOString().slice(0, 10)}">`)}</div>
      <div class="row">
        <select id="po-format" style="max-width:120px"><option>reel</option><option>post</option><option>carousel</option><option>story</option></select>
        ${sel('po-pillar', pillars, '', 'pillar').replace('<select', '<select style="max-width:170px"')}
        ${sel('po-series', series, '', 'series').replace('<select', '<select style="max-width:170px"')}
      </div><div class="spacer"></div>
      <div class="row">${['reach', 'views', 'likes', 'comments', 'shares', 'saves', 'follows'].map(m => `<input id="po-${m}" type="number" placeholder="${m}" style="max-width:105px">`).join('')}
      <input id="po-watch" type="number" step="0.1" placeholder="avg watch (s)" style="max-width:130px"></div>
      <div class="row"><label style="margin:0;text-transform:none;letter-spacing:0"><input type="checkbox" id="po-target" checked style="width:auto"> reached my intended audience</label>
      <button onclick="App.addPost()">Log post</button></div></div>
      <div class="card"><table><tr><th>Date</th><th>Title</th><th>Pillar</th><th>Reach</th><th>Eng.</th><th>Target</th><th></th></tr>
      ${posts.map(p => { const e = p.reach ? (((p.likes + p.comments + p.shares + p.saves) / p.reach) * 100).toFixed(1) : '—';
        const pl = pillars.find(x => x.id === p.pillar_id);
        return `<tr><td>${esc(p.posted_at)}</td><td>${esc(p.title)}</td><td>${pl ? esc(pl.name) : '<span class="muted">untagged</span>'}</td><td>${fmt(p.reach)}</td><td>${e}%</td><td>${p.on_target ? '●' : '<span class="muted">off</span>'}</td>
        <td><button class="ghost small" onclick="App.del('posts',${p.id},'insights','posts')">×</button></td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">No posts yet — log a few or import a CSV.</td></tr>'}</table></div>`;
  }

  if (tab === 'audience') {
    const snaps = await api('/audience-snapshots');
    const latest = snaps[0] ? JSON.parse(snaps[0].data || '{}') : null;
    body = `<div class="card"><h3>Log an audience snapshot</h3>
      <p class="muted">From Instagram → Insights → Followers. Enter percentages; monthly is plenty. (Connecting the API automates this.)</p>
      <div class="row">${field('Date', `<input id="as-date" type="date" value="${new Date().toISOString().slice(0, 10)}" style="max-width:170px">`)}
      ${field('Total followers', `<input id="as-followers" type="number" style="max-width:150px">`)}</div>
      <div class="row" style="margin-top:8px">${AGE_KEYS.map(([k, l]) => `<div><label>${l} %</label><input id="as-${k}" type="number" step="0.1" style="max-width:92px"></div>`).join('')}</div>
      <button onclick="App.addSnapshot()">Save snapshot</button></div>
      ${latest ? `<div class="card"><h3>Latest breakdown — ${esc(snaps[0].date)} (${fmt(snaps[0].followers)} followers)</h3>
        ${AGE_KEYS.filter(([k]) => latest[k]).map(([k, l]) => `<div class="bar-row"><span>${l}${(k === 'f18_24' || k === 'f25_34') ? ' <span class="chip gold">target</span>' : ''}</span>
        <div class="bar-track"><div class="bar-fill ${k.startsWith('f') ? 'gold' : 'olive'}" style="width:${Math.min(latest[k] * 2.2, 100)}%"></div></div><strong>${latest[k]}%</strong></div>`).join('')}
        <p class="takeaway">Women 18–35: <strong>${(((latest.f18_24 || 0) + (latest.f25_34 || 0))).toFixed(1)}%</strong> of your audience. That’s the number that matters — watch it move, slowly, in the right direction.</p>
      </div>` : ''}
      ${snaps.length > 1 ? `<div class="card"><h3>Target-audience share over time</h3>
        ${snaps.slice().reverse().map(s => { const d = JSON.parse(s.data || '{}'); const t = (d.f18_24 || 0) + (d.f25_34 || 0);
          return `<div class="bar-row"><span>${esc(s.date)}</span><div class="bar-track"><div class="bar-fill gold" style="width:${Math.min(t * 1.4, 100)}%"></div></div><strong>${t.toFixed(1)}%</strong></div>`; }).join('')}</div>` : ''}`;
  }

  if (tab === 'connect') {
    const st = await api('/instagram/status');
    body = `<div class="card"><h3>Instagram connection</h3>
      ${st.connected ? `<p>Connected since ${esc((st.connected_at || '').slice(0, 10))}.</p>
        <div class="row"><button class="gold" onclick="App.igSync()">Sync now</button>
        <button class="ghost" onclick="App.igDisconnect()">Disconnect</button></div>`
      : st.configured ? `<p class="muted">This server has Meta API credentials. Your Instagram must be a Business or Creator account linked to a Facebook Page.</p>
        <a class="btn gold" href="/auth/instagram">Connect Instagram</a>`
      : `<p class="muted">The live API isn’t configured on this server yet — everything still works via manual logging and CSV import. To go live (free), the server owner adds Meta app credentials — see the README, “Going live with the Instagram API”.</p>`}
    </div>
    <div class="card"><h3>Import posts from CSV</h3>
      <p class="muted">Columns: <code>posted_at,title,format,pillar,series,reach,views,likes,comments,shares,saves,follows,watch_time,on_target</code>. Only <code>posted_at</code> and <code>title</code> are required. A sample file ships with the app (<code>sample-posts.csv</code>).</p>
      ${field('Paste CSV or choose a file', `<textarea id="csv-text" style="min-height:110px" placeholder="posted_at,title,pillar,reach,likes…"></textarea>`)}
      <div class="row"><input id="csv-file" type="file" accept=".csv,text/csv" style="max-width:280px"><button onclick="App.importCsv()">Import</button></div>
    </div>
    <div class="card"><h3>Own your data</h3>
      <p class="muted">Everything you’ve ever put in, out again in one file.</p>
      <a class="btn ghost" style="border:1px solid var(--line);color:var(--ink-soft)" href="/api/export">Download full export (JSON)</a>
    </div>`;
  }

  $app.innerHTML = nav('#/insights') + `<h1>Insights</h1>
    <p class="lede">An editorial read of your account — takeaways first, numbers second.</p>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" onclick="App.insightsView('${k}')">${l}</button>`).join('')}</div>${body}`;
}

async function addPost() {
  try {
    if (!v('po-title')) return toast('Give the post a title');
    const num = id => +v(id) || 0;
    await api('/posts', { method: 'POST', body: {
      title: v('po-title'), posted_at: v('po-date'), format: v('po-format'),
      pillar_id: +v('po-pillar') || null, series_id: +v('po-series') || null,
      reach: num('po-reach'), views: num('po-views'), likes: num('po-likes'), comments: num('po-comments'),
      shares: num('po-shares'), saves: num('po-saves'), follows: num('po-follows'), watch_time: +v('po-watch') || 0,
      on_target: chk('po-target'),
    } });
    insightsView('posts');
  } catch (e) { oops(e); }
}
async function addSnapshot() {
  try {
    const data = {}; AGE_KEYS.forEach(([k]) => { const x = +v('as-' + k); if (x) data[k] = x; });
    await api('/audience-snapshots', { method: 'POST', body: { date: v('as-date'), followers: +v('as-followers') || 0, data } });
    insightsView('audience');
  } catch (e) { oops(e); }
}
async function importCsv() {
  try {
    let csv = v('csv-text');
    const f = document.getElementById('csv-file').files[0];
    if (f) csv = await f.text();
    if (!csv) return toast('Paste CSV or pick a file');
    const r = await api('/posts/import-csv', { method: 'POST', body: { csv } });
    toast(`Imported ${r.imported} posts${r.errors.length ? ` (${r.errors.length} rows skipped)` : ''}`);
    insightsView('posts');
  } catch (e) { oops(e); }
}
async function igSync() { try { toast('Syncing…', 8000); const r = await api('/instagram/sync', { method: 'POST' }); toast(`Synced: ${r.imported} new of ${r.total} posts`); insightsView('report'); } catch (e) { oops(e); } }
async function igDisconnect() { try { await api('/instagram/disconnect', { method: 'POST' }); insightsView('connect'); } catch (e) { oops(e); } }

// ---------- settings ----------
async function settingsView() {
  const s = ME.settings;
  $app.innerHTML = nav('#/settings') + `<h1>Settings</h1>
    <div class="grid2">
    <div class="card"><h3>Profile</h3>
      ${field('Name', `<input id="st-name" value="${esc(ME.user.name)}">`)}
      ${field('Instagram handle', `<input id="st-handle" value="${esc(ME.user.handle)}">`)}
      ${field('Your tone (used by the idea generator)', `<input id="st-tone" value="${esc(s.tone || '')}" placeholder="Hinglish, direct-to-camera, framework-driven">`)}
      ${field('Target audience', `<input id="st-demo" value="${esc(s.target_demo || '')}" placeholder="women 18–35">`)}
      ${field('New password (leave blank to keep)', `<input id="st-pass" type="password" autocomplete="new-password">`)}
      <button onclick="App.saveProfile()">Save</button>
    </div>
    <div class="card"><h3>AI engine (optional, free)</h3>
      <p class="muted">The app works fully without this. Add a free key to make hooks & ideas model-generated instead of template-based. Free options: <strong>Groq</strong> (free tier, open Llama models), <strong>Google Gemini</strong> (free tier), or <strong>Ollama</strong> (open models, runs on your own computer).</p>
      ${field('Provider', `<select id="ai-prov">
        <option value="none" ${!s.ai_provider || s.ai_provider === 'none' ? 'selected' : ''}>Built-in templates (no AI)</option>
        <option value="groq" ${s.ai_provider === 'groq' ? 'selected' : ''}>Groq (free, open models)</option>
        <option value="gemini" ${s.ai_provider === 'gemini' ? 'selected' : ''}>Google Gemini (free tier)</option>
        <option value="ollama" ${s.ai_provider === 'ollama' ? 'selected' : ''}>Ollama (local, open source)</option>
        <option value="custom" ${s.ai_provider === 'custom' ? 'selected' : ''}>Custom OpenAI-compatible</option>
      </select>`)}
      ${field('API key ' + (s.ai_key_set ? '(saved — enter to replace)' : ''), `<input id="ai-key" type="password" placeholder="${s.ai_key_set ? '••••••••' : 'not needed for Ollama'}">`)}
      ${field('Model (optional)', `<input id="ai-model" value="${esc(s.ai_model || '')}" placeholder="llama-3.3-70b-versatile / gemini-1.5-flash / llama3.2">`)}
      ${field('Base URL (Ollama/custom only)', `<input id="ai-url" value="${esc(s.ai_base_url || '')}" placeholder="http://localhost:11434">`)}
      <button onclick="App.saveAI()">Save AI settings</button>
    </div></div>`;
}
async function saveProfile() {
  try {
    const body = { name: v('st-name'), handle: v('st-handle'), settings: { tone: v('st-tone'), target_demo: v('st-demo') } };
    if (v('st-pass')) body.password = v('st-pass');
    await api('/me', { method: 'PATCH', body }); await loadMe(); toast('Saved');
  } catch (e) { oops(e); }
}
async function saveAI() {
  try {
    const settings = { ai_provider: v('ai-prov'), ai_model: v('ai-model'), ai_base_url: v('ai-url') };
    if (v('ai-key')) settings.ai_key = v('ai-key');
    if (v('ai-prov') === 'none') settings.ai_key = null;
    await api('/me', { method: 'PATCH', body: { settings } }); await loadMe(); toast('AI settings saved');
  } catch (e) { oops(e); }
}

// ---------- admin ----------
async function adminView(tab = 'users') {
  const tabs = [['users', 'Users'], ['invites', 'Invites'], ['stats', 'Usage'], ['drills', 'Drill Prompts'], ['hooks', 'Hook Templates'], ['nudges', 'Nudges'], ['settings', 'App Settings']];
  let body = '';
  if (tab === 'users') {
    const users = await api('/admin/users');
    body = `<div class="card"><table><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Activity</th><th>Last seen</th><th>Actions</th></tr>
      ${users.map(u => `<tr>
        <td><strong>${esc(u.name)}</strong>${u.handle ? `<br><span class="muted">${esc(u.handle)}</span>` : ''}</td>
        <td>${esc(u.email)}</td>
        <td>${u.role === 'admin' ? '<span class="chip gold">admin</span>' : 'user'}</td>
        <td>${u.status === 'active' ? '●' : '<span class="chip rust">disabled</span>'}</td>
        <td class="muted">${u.activity.ideas || 0} ideas · ${u.activity.posts || 0} posts · ${u.activity.drill_entries || 0} drills</td>
        <td class="muted">${u.last_active ? esc(u.last_active.slice(0, 10)) : '—'}</td>
        <td><div class="row">
          ${u.id !== ME.user.id ? `
            <button class="small ghost" onclick="App.adminUser(${u.id},{role:'${u.role === 'admin' ? 'user' : 'admin'}'})">${u.role === 'admin' ? 'demote' : 'make admin'}</button>
            <button class="small ghost" onclick="App.adminUser(${u.id},{status:'${u.status === 'active' ? 'disabled' : 'active'}'})">${u.status === 'active' ? 'disable' : 'enable'}</button>
            <button class="small ghost" onclick="App.adminResetPw(${u.id})">reset pw</button>
            <button class="small burgundy" onclick="App.adminDelete(${u.id},'${esc(u.name)}')">delete</button>` : '<span class="muted">you</span>'}
        </div></td></tr>`).join('')}</table></div>`;
  }
  if (tab === 'invites') {
    const inv = await api('/admin/invites');
    body = `<div class="card"><div class="row"><button class="gold" onclick="App.adminInvite()">Generate invite code</button>
      <span class="muted">Share a code with a creator you want to let in (used when signups are invite-only).</span></div></div>
      <div class="card"><table><tr><th>Code</th><th>Created</th><th>Used by</th></tr>
      ${inv.map(i => `<tr><td><code>${esc(i.code)}</code></td><td>${esc((i.created_at || '').slice(0, 10))}</td><td>${i.used_by_email ? esc(i.used_by_email) : '<span class="muted">unused</span>'}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No invites yet.</td></tr>'}</table></div>`;
  }
  if (tab === 'stats') {
    const s = await api('/admin/stats');
    body = `<div class="grid3">
      ${[['users', 'creators'], ['active_7d', 'active this week'], ['ideas', 'ideas filed'], ['posts', 'posts logged'], ['refs', 'references saved'], ['drills', 'drills completed']].map(([k, l]) =>
        `<div class="card"><div class="stat-big">${s[k]}</div><div class="stat-label">${l}</div></div>`).join('')}</div>
      <div class="card"><h3>Signups (last 30 days with activity)</h3>
      ${s.signups.map(r => `<div class="bar-row"><span>${esc(r.d)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.min(r.c * 20, 100)}%"></div></div><strong>${r.c}</strong></div>`).join('') || '<p class="muted">—</p>'}</div>`;
  }
  if (tab === 'drills' || tab === 'hooks' || tab === 'nudges') {
    const items = await api('/admin/' + tab);
    const cols = tab === 'drills' ? ['category', 'prompt'] : tab === 'hooks' ? ['hook_type', 'template'] : ['text'];
    body = `<div class="card"><h3>Add ${tab.slice(0, -1)}</h3><div class="row">
      ${cols.map(c => `<input id="gc-${c}" placeholder="${c.replace('_', ' ')}${c === 'template' ? ' (use {topic})' : ''}" style="flex:${c === cols[cols.length - 1] ? 2 : 1};min-width:160px">`).join('')}
      <button onclick="App.adminAddGlobal('${tab}', ${JSON.stringify(cols).replace(/"/g, "'")})">Add</button></div>
      <p class="muted">These are shared by every creator on this server.</p></div>
      <div class="card"><table><tr>${cols.map(c => `<th>${c.replace('_', ' ')}</th>`).join('')}<th>Active</th><th></th></tr>
      ${items.map(i => `<tr>${cols.map(c => `<td>${esc(i[c])}</td>`).join('')}
        <td><button class="small ghost" onclick="App.adminPatchGlobal('${tab}',${i.id},{active:${i.active ? 0 : 1}})">${i.active ? 'on' : 'off'}</button></td>
        <td><button class="small ghost" onclick="App.adminDelGlobal('${tab}',${i.id})">×</button></td></tr>`).join('')}</table></div>`;
  }
  if (tab === 'settings') {
    const gs = await api('/admin/settings');
    body = `<div class="card"><h3>App settings</h3>
      ${field('App name', `<input id="gs-name" value="${esc(gs.app_name || 'Memento Studio')}">`)}
      ${field('Signups', `<select id="gs-signup"><option value="1" ${gs.open_signup === '1' ? 'selected' : ''}>Open — anyone can register</option><option value="0" ${gs.open_signup !== '1' ? 'selected' : ''}>Invite-only</option></select>`)}
      <button onclick="App.adminSaveSettings()">Save</button></div>`;
  }
  $app.innerHTML = nav('#/admin') + `<h1>Admin</h1>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'active' : ''}" onclick="App.adminView('${k}')">${l}</button>`).join('')}</div>${body}`;
}
async function adminUser(id, body) { try { await api('/admin/users/' + id, { method: 'PATCH', body }); adminView('users'); } catch (e) { oops(e); } }
async function adminResetPw(id) {
  const pw = prompt('New password for this user (min 8 chars):');
  if (!pw) return;
  try { await api('/admin/users/' + id, { method: 'PATCH', body: { new_password: pw } }); toast('Password reset'); } catch (e) { oops(e); }
}
async function adminDelete(id, name) {
  if (!confirm(`Delete ${name} and ALL their data? This cannot be undone.`)) return;
  try { await api('/admin/users/' + id, { method: 'DELETE' }); adminView('users'); } catch (e) { oops(e); }
}
async function adminInvite() { try { const r = await api('/admin/invites', { method: 'POST' }); toast('Invite code: ' + r.code, 8000); adminView('invites'); } catch (e) { oops(e); } }
async function adminAddGlobal(tab, cols) {
  try {
    const body = {}; cols.forEach(c => body[c] = v('gc-' + c));
    if (!Object.values(body).every(Boolean)) return toast('Fill all fields');
    await api('/admin/' + tab, { method: 'POST', body }); adminView(tab);
  } catch (e) { oops(e); }
}
async function adminPatchGlobal(tab, id, body) { try { await api(`/admin/${tab}/${id}`, { method: 'PATCH', body }); adminView(tab); } catch (e) { oops(e); } }
async function adminDelGlobal(tab, id) { try { await api(`/admin/${tab}/${id}`, { method: 'DELETE' }); adminView(tab); } catch (e) { oops(e); } }
async function adminSaveSettings() { try { await api('/admin/settings', { method: 'PATCH', body: { app_name: v('gs-name'), open_signup: v('gs-signup') } }); toast('Saved'); } catch (e) { oops(e); } }

// ---------- router ----------
const routes = {
  '#/login': () => authView('login'),
  '#/register': () => authView('register'),
  '#/home': homeView, '#/design': () => designView(), '#/content': () => contentView(),
  '#/gym': () => gymView(), '#/insights': () => insightsView(), '#/settings': settingsView, '#/admin': () => adminView(),
};
async function route() {
  const hash = (location.hash || '#/home').split('?')[0];
  if (!ME && !['#/login', '#/register'].includes(hash)) { await loadMe(); }
  if (!ME && !['#/login', '#/register'].includes(hash)) return authView('login');
  if (ME && ['#/login', '#/register'].includes(hash)) return go('#/home');
  const fn = routes[hash] || homeView;
  try { await fn(); } catch (e) { if (e.message !== 'Signed out') { console.error(e); oops(e); } }
}
window.addEventListener('hashchange', route);

// expose handlers
window.App = {
  authView, doLogin, doRegister, logout,
  homeView, designView, addRef, addSwatch, addProject, addEntry, addSkill, skillToIdea, del,
  contentView, addIdea, saveIdea, testHooks, genIdeas, keepIdea, addSeries,
  gymView, doDrill, addNote,
  insightsView, addPost, addSnapshot, importCsv, igSync, igDisconnect,
  settingsView, saveProfile, saveAI,
  adminView, adminUser, adminResetPw, adminDelete, adminInvite, adminAddGlobal, adminPatchGlobal, adminDelGlobal, adminSaveSettings,
};
route();
})();
