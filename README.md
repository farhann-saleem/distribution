# Vaeryx

An AI that calls you for 10 minutes a day so you can practise speaking: any language, or your own work out loud.

This repo holds the waitlist site, the admin dashboard and the database SQL. **Agents: read [AGENTS.md](AGENTS.md) first.**

- `frontend/`: the public site, vaeryx.com (static, no build step)
- `admin/`: the private dashboard, admin.vaeryx.com (static)
- `supabase/`: database SQL, numbered in run order
- `assets/mascots/`: full-size agent mascots (1024×1024 PNG)

Run locally:

```bash
python3 -m http.server 4390 --directory frontend
```
