// Instagram-style analytics computed from the user's post log.
// Works identically whether posts were entered manually, imported via CSV, or synced from the Graph API.
const { db } = require('./db');

const er = p => (p.likes + p.comments + p.shares + p.saves) / Math.max(p.reach, 1);
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function pearson(xs, ys) {
  const n = xs.length; if (n < 3) return null;
  const mx = mean(xs), my = mean(ys);
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); dx += (xs[i] - mx) ** 2; dy += (ys[i] - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : 0;
}

function overview(userId) {
  const posts = db.prepare(`
    SELECT p.*, pl.name pillar_name, s.name series_name FROM posts p
    LEFT JOIN pillars pl ON pl.id = p.pillar_id
    LEFT JOIN series s ON s.id = p.series_id
    WHERE p.user_id = ? ORDER BY p.posted_at DESC`).all(userId);

  const takeaways = [];
  const result = { posts_count: posts.length, takeaways, pillars: [], series: [], outliers: { over: [], under: [], off_target_viral: [] }, cadence: null, audience: null, account: null };

  // ----- audience gap vs target demo -----
  const snaps = db.prepare('SELECT * FROM audience_snapshots WHERE user_id=? ORDER BY date').all(userId);
  if (snaps.length) {
    const latest = snaps[snaps.length - 1];
    const d = JSON.parse(latest.data || '{}');
    const target = (d.f18_24 || 0) + (d.f25_34 || 0);
    result.audience = { latest: { date: latest.date, followers: latest.followers, breakdown: d, target_pct: round(target, 1) }, history: snaps.map(s => ({ date: s.date, followers: s.followers, target_pct: round(((JSON.parse(s.data || '{}').f18_24 || 0) + (JSON.parse(s.data || '{}').f25_34 || 0)), 1) })) };
    if (snaps.length >= 2) {
      const prev = result.audience.history[result.audience.history.length - 2];
      const delta = round(result.audience.latest.target_pct - prev.target_pct, 1);
      takeaways.push(delta >= 0
        ? `Your target audience (women 18–35) is now ${result.audience.latest.target_pct}% of followers — up ${delta} points since ${prev.date}. The gap is closing.`
        : `Women 18–35 slipped to ${result.audience.latest.target_pct}% of followers (down ${Math.abs(delta)} points since ${prev.date}). Worth watching, not worth panicking.`);
    } else {
      takeaways.push(`Women 18–35 currently make up ${result.audience.latest.target_pct}% of your audience. Log a snapshot each month to see the trend.`);
    }
  }

  if (!posts.length) { takeaways.push('No posts logged yet. Add a few (or import a CSV) and this page starts talking.'); return result; }

  // ----- account baseline -----
  const reaches = posts.map(p => p.reach).filter(r => r > 0);
  const medReach = median(reaches);
  const ers = posts.filter(p => p.reach > 0).map(er);
  result.account = { median_reach: Math.round(medReach), avg_engagement: round(mean(ers) * 100, 2) };

  // ----- per pillar (on-target only vs all, so virality doesn't distort) -----
  const byPillar = {};
  posts.forEach(p => {
    const k = p.pillar_name || 'Untagged';
    (byPillar[k] = byPillar[k] || []).push(p);
  });
  for (const [name, list] of Object.entries(byPillar)) {
    const onTarget = list.filter(p => p.on_target && p.reach > 0);
    result.pillars.push({
      name, posts: list.length,
      reach_median: Math.round(median(list.map(p => p.reach))),
      er_all: round(mean(list.filter(p => p.reach > 0).map(er)) * 100, 2),
      er_on_target: round(mean(onTarget.map(er)) * 100, 2) || 0,
      watch_time: round(mean(list.filter(p => p.watch_time > 0).map(p => p.watch_time)), 1) || 0,
    });
  }
  result.pillars.sort((a, b) => b.er_on_target - a.er_on_target);
  const top = result.pillars.find(p => p.name !== 'Untagged' && p.posts >= 2);
  if (top) takeaways.push(`“${top.name}” is your strongest pillar with your intended audience — ${top.er_on_target}% engagement on aligned posts. That's the lane your real audience lives in.`);
  const untagged = byPillar['Untagged'];
  if (untagged && untagged.length >= 3) takeaways.push(`${untagged.length} posts have no pillar tag. Tag them and the per-pillar picture sharpens.`);

  // ----- outliers -----
  posts.filter(p => p.reach > 0).forEach(p => {
    const ratio = medReach ? p.reach / medReach : 0;
    const item = { id: p.id, title: p.title, reach: p.reach, ratio: round(ratio, 1), pillar: p.pillar_name, posted_at: p.posted_at, on_target: !!p.on_target };
    if (ratio >= 3 && !p.on_target) result.outliers.off_target_viral.push(item);
    else if (ratio >= 3) result.outliers.over.push(item);
    else if (ratio <= 0.33 && posts.length >= 5) result.outliers.under.push(item);
  });
  if (result.outliers.off_target_viral.length) {
    const v = result.outliers.off_target_viral[0];
    takeaways.push(`“${v.title}” reached ${v.ratio}× your normal audience but was off-target. Enjoy the number, don't let it steer strategy — your aligned posts are the signal.`);
  }
  if (result.outliers.over.length) {
    const v = result.outliers.over[0];
    takeaways.push(`“${v.title}” overperformed (${v.ratio}× your median reach) *with the right audience*. Whatever you did there — do it again.`);
  }

  // ----- series -----
  const bySeries = {};
  posts.filter(p => p.series_name).forEach(p => (bySeries[p.series_name] = bySeries[p.series_name] || []).push(p));
  const allSeries = db.prepare('SELECT * FROM series WHERE user_id=?').all(userId);
  const now = Date.now();
  allSeries.forEach(s => {
    const list = bySeries[s.name] || [];
    const last = list.length ? Math.max(...list.map(p => new Date(p.posted_at).getTime())) : null;
    const daysSince = last ? Math.floor((now - last) / 86400000) : null;
    result.series.push({
      name: s.name, cadence_days: s.cadence_days, posts: list.length,
      er: round(mean(list.filter(p => p.reach > 0).map(er)) * 100, 2) || 0,
      reach_median: Math.round(median(list.map(p => p.reach))) || 0,
      last_posted: last ? new Date(last).toISOString().slice(0, 10) : null,
      quiet: daysSince != null && s.cadence_days ? daysSince > s.cadence_days * 2 : list.length === 0,
      days_since: daysSince,
    });
  });
  const quiet = result.series.filter(s => s.quiet && s.posts > 0);
  if (quiet.length) takeaways.push(`“${quiet[0].name}” has been resting for ${quiet[0].days_since} days. No pressure — just a note, in case it wants to come back.`);
  const bestSeries = [...result.series].filter(s => s.posts >= 2).sort((a, b) => b.er - a.er)[0];
  if (bestSeries) takeaways.push(`Of your named series, “${bestSeries.name}” resonates most (${bestSeries.er}% engagement across ${bestSeries.posts} posts).`);

  // ----- cadence vs performance (weekly, this account only) -----
  const weeks = {};
  posts.filter(p => p.reach > 0).forEach(p => {
    const d = new Date(p.posted_at); const y = d.getFullYear();
    const week = Math.floor((d - new Date(y, 0, 1)) / (7 * 86400000));
    const k = `${y}-w${String(week).padStart(2, '0')}`;
    (weeks[k] = weeks[k] || []).push(p.reach);
  });
  const keys = Object.keys(weeks).sort();
  if (keys.length >= 4) {
    const counts = keys.map(k => weeks[k].length);
    const medReaches = keys.map(k => median(weeks[k]));
    const r = pearson(counts, medReaches);
    result.cadence = { weeks: keys.map((k, i) => ({ week: k, posts: counts[i], median_reach: Math.round(medReaches[i]) })), correlation: r == null ? null : round(r, 2) };
    if (r != null) {
      takeaways.push(r > 0.3 ? `For your account specifically, weeks with more posts do reach further (correlation ${round(r, 2)}). Consistency is earning its keep.`
        : r < -0.3 ? `Interesting: posting more per week hasn't meant more reach for you (correlation ${round(r, 2)}). Quality of the hook seems to matter more than volume here.`
        : `Posting frequency and reach aren't strongly linked in your data yet (correlation ${round(r, 2)}). Keep logging — patterns need a few more weeks.`);
    }
  }

  return result;
}

module.exports = { overview };
