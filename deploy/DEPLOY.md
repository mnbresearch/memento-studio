# Hosting Memento Studio for ₹0 — Oracle Cloud Always Free

Oracle's Always Free tier gives you a small VM that runs 24/7, forever, at no cost — with a real persistent disk, so the database is safe. Total setup: ~30 minutes, once.

> A credit/debit card is required at signup for identity verification only. Nothing is charged, and Always Free resources never convert to paid unless you explicitly upgrade.

## Step 1 — Put the code on GitHub (5 min)

1. Create a free account at https://github.com → **New repository** → name it `memento-studio`, Public, no README.
2. Easiest upload: on the new repo page click **"uploading an existing file"** and drag in everything from the `memento-studio` folder (not the folder itself — its contents). Commit.
   - Or with git: `git init && git add . && git commit -m "Memento Studio v1" && git remote add origin https://github.com/YOURNAME/memento-studio.git && git push -u origin main`
3. Copy the repo URL, e.g. `https://github.com/YOURNAME/memento-studio.git`

Your app is now officially open source. 🎉

## Step 2 — Create the Oracle account (10 min)

1. Go to https://www.oracle.com/cloud/free/ → **Start for free**.
2. Country: India. Use your real details; verify email and card (₹2-type hold, refunded).
3. **Home region:** pick one close to you (e.g. India South (Hyderabad) or India West (Mumbai)). This cannot be changed later.

## Step 3 — Create the free VM (5 min)

1. Console → ☰ menu → **Compute → Instances → Create instance**.
2. Name: `memento`. Image: **Ubuntu 24.04** (click *Edit* next to Image and shape).
3. Shape: click *Change shape* →
   - **Ampere → VM.Standard.A1.Flex** (up to 4 CPUs / 24 GB are free — 1 CPU / 6 GB is plenty), or
   - if A1 shows "out of capacity", use **VM.Standard.E2.1.Micro** (also Always Free, always available).
4. Under **Add SSH keys** choose *Generate a key pair for me* and **download the private key** — you can't get it later.
5. Create. Wait for state **Running**, then copy the **Public IP address**.

## Step 4 — Open web ports in Oracle's firewall (3 min)

1. On the instance page click its **subnet** → click the **Default Security List**.
2. **Add Ingress Rules** — add two rules, both with Source CIDR `0.0.0.0/0`, IP Protocol TCP:
   - Destination port `80`
   - Destination port `443`

## Step 5 — (Optional but recommended) Free domain + HTTPS (3 min)

1. Go to https://www.duckdns.org, sign in (GitHub login works), create a subdomain, e.g. `mementostudio` → gives you `mementostudio.duckdns.org`.
2. In the DuckDNS table, set **current ip** to your VM's public IP → *update ip*.

Skip this if you're fine sharing a plain `http://<ip>` link (works, just no padlock).

## Step 6 — SSH in and run the setup script (5 min)

On your computer (macOS/Linux Terminal, or Windows PowerShell):

```bash
chmod 400 ~/Downloads/ssh-key-*.key
ssh -i ~/Downloads/ssh-key-*.key ubuntu@<PUBLIC_IP>
```

Then on the server:

```bash
curl -fsSL https://raw.githubusercontent.com/YOURNAME/memento-studio/main/deploy/setup.sh -o setup.sh
bash setup.sh https://github.com/YOURNAME/memento-studio.git mementostudio.duckdns.org
```

(Leave the domain off to run plain HTTP on the IP.)

That's it. Open `https://mementostudio.duckdns.org`, **register the first account — that's the admin (you)** — and send the link to your sister.

## Afterwards

- **Logs:** `sudo journalctl -u memento -f`
- **Update after changing code on GitHub:** `cd /opt/memento-studio && sudo git pull && sudo npm install --omit=dev && sudo systemctl restart memento`
- **Backups:** nightly copy of the database to `/opt/memento-backups` (kept 14 days) is set up automatically. Download one anytime with `scp`.
- **Instagram API later:** create `.env` in `/opt/memento-studio` per `.env.example` (set `APP_URL=https://yourdomain`), add the callback URL in your Meta app, `sudo systemctl restart memento`.
- **Idle reclaim:** Oracle may reclaim *idle* Always Free instances. A small app with real users is rarely idle; the nightly cron also generates activity. If you ever get a warning email, just log in to the console once.
