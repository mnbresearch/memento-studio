# Memento Studio

*memento vivere — live fully, on purpose.*

An open-source **creator OS** built for design students who are also content creators. One warm, editorial app that merges four things usually managed separately:

1. **Design Brain** — reference vault (tagged by *emotional mood*, not just style), Warm Autumn palette & material board, project sketchpad with a mandatory "defend your choice" reasoning field, and a skill log that bridges coursework into content ideas.
2. **Content Studio** — pillar-sorted idea bank (every idea must live in a pillar), a hook tester generating Confession / Specificity / Provocation variants, a fill-in-the-blank storytelling framework (Hook → Re-hook → Conflict → Turn → Value → CTA), and a series tracker with gentle "resting" flags — never shame.
3. **Storytelling Gym** — one micro-drill a day (tension loops, pattern disruption, emotional clarity, rhythm, vulnerability) and an audience-notes log for pattern recognition from *your own* data.
4. **Insights** — Instagram analytics that read like an editorial report: plain-language takeaways first, charts second. Audience-vs-target tracking, per-pillar performance, outlier detection that separates "viral but off-target" from "aligned growth", series performance, and cadence-vs-reach correlation for *your* account.

Plus: a **content idea generator** grounded in your pillars, your logged design concepts, and your own performance data — and a full **admin panel** (users, invites, usage stats, and the shared drill prompts / hook templates / nudges).

Design principles: Warm Autumn palette, serif headers, gold accents only. **No streaks, no red badges, no guilt loops.** A small optional "intentional act" nudge on launch — dismissible, never punitive.

**Total cost to run: ₹0.** No paid services, no API keys required, no build tools.

---

## Quick start

Requires [Node.js](https://nodejs.org) 18+ (free).

```bash
npm install
npm start
```

Open **http://localhost:3000**. The **first account you register becomes the admin.**

All data lives in a single file: `data/memento.db`. Back it up by copying that folder.

## Sharing it with other creators

This is multi-user out of the box — each creator gets their own private space (own pillars, ideas, posts, palette). Two ways to share:

- **Same network:** run it on your computer and share `http://<your-local-ip>:3000`.
- **On the internet, free:** deploy to any free Node host (Render, Railway, Fly.io free tiers, or an Oracle Cloud always-free VM). Set the `PORT` env var if the host requires it. Or expose your own machine with a free [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/).

As admin you can switch signups from **open** to **invite-only** (Admin → App Settings) and hand out invite codes.

> Note: free hosts with ephemeral disks can lose the SQLite file on redeploy — pick a host with a persistent disk/volume for `data/`, or run it on a machine you control.

## Admin panel

Admin → in the top nav (admins only):

- **Users** — promote/demote admins, disable/enable accounts, reset passwords, delete users, see per-user activity and last-seen.
- **Invites** — generate invite codes for invite-only mode.
- **Usage** — creators, weekly actives, totals, signups over time.
- **Drill Prompts / Hook Templates / Nudges** — edit the shared content every creator receives. Hook templates use `{topic}` as the placeholder.
- **App Settings** — rename the app, toggle open vs invite-only signup.

## AI generation (optional, still ₹0)

The idea generator and hook tester work **without any AI** — they run on smart templates fed by each user's own pillars, logged design concepts, and post data.

Any user can optionally upgrade their own generation in **Settings → AI engine** with a free key:

| Provider | Cost | Notes |
|---|---|---|
| [Groq](https://console.groq.com) | Free tier | Open models (Llama 3.3) — fast |
| [Google Gemini](https://aistudio.google.com) | Free tier | `gemini-1.5-flash` |
| [Ollama](https://ollama.com) | Free forever | Fully open source, runs on your own computer |
| Custom | — | Any OpenAI-compatible endpoint |

Keys are stored server-side per user and never sent to the browser.

## Instagram analytics — how data gets in

Three ways, in increasing order of automation:

1. **Manual logging** (works today): Insights → Post Log. Copy numbers from Instagram's own insights screen.
2. **CSV import** (works today): Insights → Import & Connect. See `sample-posts.csv` for the format. Only `posted_at` and `title` are required.
3. **Live Graph API sync** (free, needs one-time setup by the server owner):

### Going live with the Instagram API

1. Create a free Meta developer app at <https://developers.facebook.com/apps> (type: Business).
2. Add the **Instagram Graph API** product. The Instagram account must be **Business or Creator** and linked to a Facebook Page.
3. Copy `.env.example` to `.env` and fill in `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, and `APP_URL`.
4. In the Meta app settings, add `{APP_URL}/auth/instagram/callback` as a valid OAuth Redirect URI.
5. Restart the server. A **Connect Instagram** button appears in Insights → Import & Connect. Syncing pulls posts, reach, saves, shares, watch time, and follower demographics automatically.

**Important:** until your Meta app passes App Review (for `instagram_basic` + `instagram_manage_insights`), only accounts added as **testers** of your Meta app can connect. That's a Meta rule, not an app limitation — add your sister's account as a tester and it works immediately. Everyone else uses manual/CSV mode meanwhile, which produces identical dashboards.

## Tech

Node.js + Express + SQLite (better-sqlite3) + a zero-dependency vanilla-JS frontend. No build step, no CDNs, works offline. ~4 npm packages total.

- `server.js` — API and static serving
- `src/db.js` — schema + seed data (drills, hook templates, nudges, Warm Autumn swatches)
- `src/generator.js` — idea/hook generation (templates + optional LLM)
- `src/analytics.js` — the insights engine
- `src/instagram.js` — Graph API integration
- `public/` — the SPA

## License

MIT — use it, fork it, share it. See `LICENSE`.
