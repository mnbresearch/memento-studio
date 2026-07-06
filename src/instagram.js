// Instagram Graph API integration — API-ready, off by default.
//
// The app works fully without this (manual entry + CSV import). To go live:
//   1. Create a (free) Meta developer app: https://developers.facebook.com/apps
//   2. Add the "Instagram Graph API" product; the Instagram account must be Business/Creator
//      and linked to a Facebook Page.
//   3. Put INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET, APP_URL in .env
//   4. Add {APP_URL}/auth/instagram/callback as a valid OAuth redirect URI in the Meta app.
// Note: for accounts OTHER than the app owner's to connect, Meta requires App Review of the
// instagram_basic + instagram_manage_insights permissions. Until then, only accounts added
// as testers in the Meta app can connect. Manual/CSV mode has no such limits.
const { db } = require('./db');

const APP_ID = process.env.INSTAGRAM_APP_ID || '';
const APP_SECRET = process.env.INSTAGRAM_APP_SECRET || '';
const APP_URL = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const REDIRECT = `${APP_URL}/auth/instagram/callback`;
const SCOPES = 'instagram_basic,instagram_manage_insights,pages_show_list,pages_read_engagement';

const configured = () => !!(APP_ID && APP_SECRET);

function authUrl(state) {
  const q = new URLSearchParams({ client_id: APP_ID, redirect_uri: REDIRECT, scope: SCOPES, response_type: 'code', state });
  return `https://www.facebook.com/v19.0/dialog/oauth?${q}`;
}

async function fb(path, params = {}) {
  const q = new URLSearchParams(params);
  const r = await fetch(`https://graph.facebook.com/v19.0/${path}?${q}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j;
}

async function handleCallback(code, userId) {
  // code -> short-lived token -> long-lived token -> find IG business account id
  const tok = await fb('oauth/access_token', { client_id: APP_ID, client_secret: APP_SECRET, redirect_uri: REDIRECT, code });
  const long = await fb('oauth/access_token', { grant_type: 'fb_exchange_token', client_id: APP_ID, client_secret: APP_SECRET, fb_exchange_token: tok.access_token });
  const pages = await fb('me/accounts', { access_token: long.access_token });
  let igId = null;
  for (const page of pages.data || []) {
    const p = await fb(page.id, { fields: 'instagram_business_account', access_token: long.access_token });
    if (p.instagram_business_account) { igId = p.instagram_business_account.id; break; }
  }
  if (!igId) throw new Error('No Instagram Business/Creator account found on your Facebook pages.');

  const user = db.prepare('SELECT settings FROM users WHERE id=?').get(userId);
  const s = JSON.parse(user.settings || '{}');
  s.ig_token = long.access_token;
  s.ig_user_id = igId;
  s.ig_connected_at = new Date().toISOString();
  db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(s), userId);
  return igId;
}

async function sync(userId) {
  const user = db.prepare('SELECT settings FROM users WHERE id=?').get(userId);
  const s = JSON.parse(user.settings || '{}');
  if (!s.ig_token || !s.ig_user_id) throw new Error('Instagram not connected.');

  // 1) follower demographics -> audience snapshot
  let followers = 0;
  try {
    const acc = await fb(s.ig_user_id, { fields: 'followers_count', access_token: s.ig_token });
    followers = acc.followers_count || 0;
    const demo = await fb(`${s.ig_user_id}/insights`, {
      metric: 'follower_demographics', period: 'lifetime', metric_type: 'total_value',
      breakdown: 'age,gender', access_token: s.ig_token,
    });
    const results = demo.data?.[0]?.total_value?.breakdowns?.[0]?.results || [];
    const total = results.reduce((a, r) => a + r.value, 0) || 1;
    const data = {};
    results.forEach(r => {
      const [age, gender] = r.dimension_values; // e.g. ["18-24","F"]
      const key = `${(gender || 'u').toLowerCase()[0]}${age.replace('-', '_').replace('+', 'plus')}`;
      data[key] = Math.round((r.value / total) * 1000) / 10;
    });
    db.prepare('INSERT INTO audience_snapshots (user_id, date, followers, data) VALUES (?,?,?,?)')
      .run(userId, new Date().toISOString().slice(0, 10), followers, JSON.stringify(data));
  } catch (e) { /* demographics need >=100 followers; skip gracefully */ }

  // 2) media + insights -> posts (upsert by ig_id)
  const media = await fb(`${s.ig_user_id}/media`, { fields: 'id,caption,media_type,media_product_type,timestamp,like_count,comments_count', limit: '50', access_token: s.ig_token });
  let imported = 0;
  for (const m of media.data || []) {
    let reach = 0, saves = 0, shares = 0, watch = 0, views = 0;
    try {
      const metric = m.media_product_type === 'REELS' ? 'reach,saved,shares,ig_reels_avg_watch_time,views' : 'reach,saved,shares,views';
      const ins = await fb(`${m.id}/insights`, { metric, access_token: s.ig_token });
      for (const d of ins.data || []) {
        const v = d.values?.[0]?.value || 0;
        if (d.name === 'reach') reach = v;
        if (d.name === 'saved') saves = v;
        if (d.name === 'shares') shares = v;
        if (d.name === 'views') views = v;
        if (d.name === 'ig_reels_avg_watch_time') watch = v / 1000;
      }
    } catch (e) { /* some media types lack insights */ }
    const title = (m.caption || '(no caption)').split('\n')[0].slice(0, 120);
    const format = m.media_product_type === 'REELS' ? 'reel' : (m.media_type === 'CAROUSEL_ALBUM' ? 'carousel' : 'post');
    const existing = db.prepare('SELECT id FROM posts WHERE user_id=? AND ig_id=?').get(userId, m.id);
    if (existing) {
      db.prepare('UPDATE posts SET reach=?, views=?, likes=?, comments=?, shares=?, saves=?, watch_time=? WHERE id=?')
        .run(reach, views, m.like_count || 0, m.comments_count || 0, shares, saves, watch, existing.id);
    } else {
      db.prepare(`INSERT INTO posts (user_id, posted_at, format, title, reach, views, likes, comments, shares, saves, watch_time, ig_id)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(userId, (m.timestamp || '').slice(0, 10), format, title, reach, views, m.like_count || 0, m.comments_count || 0, shares, saves, watch, m.id);
      imported++;
    }
  }
  return { imported, total: (media.data || []).length, followers };
}

module.exports = { configured, authUrl, handleCallback, sync };
