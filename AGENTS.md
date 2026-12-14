# Rules for every agent working in this repo

Codex, Claude, ChatGPT, Cursor, any tool: read this before you touch anything. The owner works with several agents at once. These rules stop agents from overwriting each other and from shipping half-done work to the live site.

## 1. What lives where

| Folder | What it is | Goes live at |
|---|---|---|
| `frontend/` | Public landing page + `/join/` waitlist + `/privacy/` | https://vaeryx.com |
| `admin/` | Private admin dashboard (reads `admin_people()`) | https://admin.vaeryx.com |
| `supabase/` | Database SQL, numbered in run order | Run by hand in Supabase → SQL Editor |
| `assets/` | Full-size mascot images | not deployed |

Both sites are **plain static files: no build step, no npm, no environment variables.** Vercel serves the folders as they are. Supabase URL, publishable key and Google client ID are public by design and live in the JS files.

## 2. Branches: the most important rule

- **`main` = production.** Every push to `main` goes live on both sites within about 30 seconds. **Never push to `main` unless the owner says so in this conversation** ("push", "ship", "merge it").
- **Do your work on your own branch:** `<agent>/<short-task>`, for example `codex/admin-charts`, `claude/join-fix`, `chatgpt/privacy-copy`.
- Pushing a branch is safe: Vercel builds a **Preview URL** for it (not the live site). Give the owner that URL to check.
- When the owner approves: merge the branch into `main` and push `main`. Then delete the branch.
- **Never** force-push `main`, rewrite its history, or reset it.

### Start of every task
```bash
git fetch origin
git status                      # must be clean, see rule below
git switch main && git pull --ff-only
git switch -c <agent>/<short-task>
```

### If `git status` shows changes you did not make
Another agent is working. **Stop.** Do not commit them, revert them, stash them or "clean up". Tell the owner which files are changed and ask what to do.

### Commits
Small and focused: one task per branch. The message says what changed and why. Stage files by name (`git add path/to/file`), never `git add -A` / `git add .`.

## 3. Database rules (Supabase)

- SQL files are numbered: `001_…`, `002_…`, `003_…`. **Never edit a file that has already been run.** A change = a new file with the next number.
- Already run in production: `001_waitlist.sql`, `002_signins_and_admin.sql`, `003_automatic_waitlist.sql`.
- **Only the owner runs SQL**, by pasting it into the Supabase SQL Editor. Say clearly which file to run and in what order.
- **Run the SQL before deploying any frontend code that needs it**, otherwise the live site breaks.
- Write SQL that is safe to run twice (`if not exists`, `create or replace`, `drop … if exists`).
- **Every new table:** `alter table … enable row level security;` + `revoke all … from anon;` + explicit policies. A table without RLS can be read by anyone with the public key.
- Writes that must not be faked go through `security definer` functions that use `auth.uid()` / `auth.jwt()`, never trusting user IDs, emails or times sent from the browser.
- Watch the `waitlist_guard` trigger (001): on insert it sets `id`, `email`, `full_name`, `created_at` and `referral_code` from the signed-in user. In the SQL Editor nobody is signed in, so bulk inserts there must `disable trigger waitlist_guard` first and `enable` it after (see 003).
- If Postgres is installed locally, test new SQL on a throwaway database with a mock `auth` schema before handing it over.

## 4. Front-end rules

- `frontend/_astro/*.js` and `*.css` are built bundles from an old Astro project. Edit them carefully and run `node --check file.js` after.
- When you change `frontend/theme.css` or `theme.js`, bump the `?v=` tag on them in **all three** pages (`index.html`, `join/index.html`, `privacy/index.html`) so browsers fetch the new copy.
- Keep the design: dark, calm, one indigo accent (`#444ce7`), Switzer + Geist Mono. No emoji, no glow/gradient overload, no stock-template "AI slop". Keep the hero animation and the 5 mascots.
- Text typed by users (names, motivation, city…) is shown with `textContent`, never `innerHTML`.
- Google sign-in: direct redirect to Google with an ID token, then `supabase.auth.signInWithIdToken`. Don't switch to `signInWithOAuth` (Google then shows the supabase.co domain) or Google's embedded button (fails on phones).
- Test locally before asking to ship:
  ```bash
  python3 -m http.server 4390 --directory frontend   # http://localhost:4390
  python3 -m http.server 4391 --directory admin      # http://localhost:4391
  ```

## 5. Secrets and privacy (the repo is PUBLIC)

- Never commit: `.env*`, `client_secret*.json`, any Supabase `service_role` / `sb_secret_…` key, the Google client secret, personal emails or phone numbers.
- Never put a secret key in browser code. Nothing in this repo needs one.
- Private notes stay local and are gitignored: `ASSIGNMENT.md`, `*_BRIEF.md`. Don't commit them or copy their contents into committed files.

## 6. Things only the owner does

- Running SQL in Supabase. Supabase and Vercel dashboard settings. DNS in Hostinger.
- Google Cloud OAuth settings. Current redirect URIs: `https://vaeryx.com/join/`, `https://www.vaeryx.com/join/`, `http://localhost:4390/join/`, plus `https://admin.vaeryx.com/` and `http://localhost:4391/` for the admin site.
- Signing in with real Google accounts to test. Agents don't sign in as the owner.
- Saying "ship it". Until then, work stays on a branch.
