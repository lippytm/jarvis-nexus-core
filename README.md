# JARVIS NEXUS CORE — AI Builds AI

AI Jarvis Assistants Swarms Systems — Intergalactic Corporate Services LLC

Four self-hosted AI services that replace n8n, HuggingFace, and Blotato for ~45/month on Hostinger.

- **Jarvis-Flow** (port 3002) — AI-native n8n replacement
- **Jarvis-Hub** (port 3003)  — AI-native HuggingFace replacement
- **Jarvis-Nexus** (port 3004) — Universal API engine + 6 autonomous swarms
- **Jarvis-Blast** (port 3005) — AI-native Blotato replacement (9 platforms)

Install: `bash <(curl -s https://raw.githubusercontent.com/lippytm/jarvis-nexus-core/main/jarvis-all-install.sh)`

## Integration bridge (Jarvis-Nexus)

Jarvis-Nexus connects ChatGPT Business/OpenAI, Hostinger, GitHub and the swarm. All routes except `/nexus/health` require `Authorization: Bearer $JARVIS_NEXUS_TOKEN`.

| Route | What it does |
|---|---|
| `GET /nexus/status` | Which integrations have keys + swarm service health |
| `POST /nexus/chatgpt` | `{prompt, system?, model?}` via ChatGPT Business / OpenAI key |
| `GET /nexus/hostinger/vps` · `/websites` · `/domains` · `/dns/:domain` · `/subscriptions` | Hostinger API reads |
| `POST /nexus/hostinger/vps/:id/restart` | Restart VPS, requires `{"confirm": true}` |
| `GET /nexus/github/repos` · `POST /nexus/github/issue` · `POST /nexus/github/dispatch` | GitHub repos, issues, workflow triggers |
| `POST /nexus/dispatch` | `{target: hub|flow|blast, ...}` route a task into the swarm |

Setup: copy `.env.example` to `.env` on the VPS and fill in keys. For auto-deploy, add repo secrets `HOSTINGER_VPS_HOST`, `HOSTINGER_VPS_USER`, `HOSTINGER_SSH_KEY`; `.github/workflows/deploy-hostinger.yml` then deploys on every push to `main`.

## Redundancy & continuity

| Layer | Protection |
|---|---|
| AI providers | Jarvis-Hub fails over primary → fallback → every other model with a key; a provider that fails 3 times is paused for 5 min (`HUB_BREAKER_THRESHOLD`, `HUB_BREAKER_COOLDOWN_MS`). |
| Hub outage | `POST /nexus/dispatch {target:"hub"}` answers directly through ChatGPT/OpenAI when Hub is unreachable. |
| VPS outage | `swarm-heartbeat.yml` checks every 15 min from GitHub, opens a `swarm-down` issue, optionally restarts the VPS via Hostinger API (`vars.HOSTINGER_AUTO_RESTART=true`), and closes the issue on recovery. |
| Repo loss | `backup-repos.yml` bundles every repo weekly (90-day artifacts); restore with `git clone <name>.bundle`. |
| Operator outage | Perplexity skills `jarvis-continuity` and `jarvis-swarm-ops` let another AI take over the runbook. |
