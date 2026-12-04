/**
 * JARVIS-NEXUS — Universal Integration Bridge
 * Connects ChatGPT/OpenAI, Hostinger, GitHub and the Jarvis swarm (Flow, Hub, Blast)
 * Part of: AI Jarvis Assistants Swarms Systems — Intergalactic Corporate Services LLC
 * Author: Lippy Killjoy (lippytm) | AI Builds AI
 * Port: 3004
 *
 * Secrets come from environment variables only (see .env.example). Never commit keys.
 */

const express = require('express');
const app = express();
app.use(express.json({ limit: '2mb' }));

const ENV = process.env;
const HOSTINGER_API = 'https://developers.hostinger.com';
const GITHUB_API = 'https://api.github.com';
const OPENAI_API = 'https://api.openai.com/v1';
const SWARM = {
  flow: ENV.JARVIS_FLOW_URL || 'http://localhost:3002',
  hub: ENV.JARVIS_HUB_URL || 'http://localhost:3003',
  blast: ENV.JARVIS_BLAST_URL || 'http://localhost:3005'
};

// ── Auth: every route except /nexus/health needs the Nexus token ─────────────
app.use((req, res, next) => {
  if (req.path === '/nexus/health') return next();
  if (!ENV.JARVIS_NEXUS_TOKEN) return res.status(503).json({ error: 'JARVIS_NEXUS_TOKEN not set on server' });
  const auth = req.get('authorization') || '';
  if (auth !== `Bearer ${ENV.JARVIS_NEXUS_TOKEN}`) return res.status(401).json({ error: 'unauthorized' });
  next();
});

// ── HTTP helper ───────────────────────────────────────────────────────────────
async function call(url, { method = 'GET', headers = {}, body, timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal
    });
    const text = await resp.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    if (!resp.ok) { const e = new Error(`${method} ${url} -> ${resp.status}`); e.status = resp.status; e.data = data; throw e; }
    return data;
  } finally { clearTimeout(t); }
}

const wrap = fn => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (err) { res.status(err.status || 500).json({ error: err.message, details: err.data }); }
};

const need = (name) => { if (!ENV[name]) { const e = new Error(`${name} not configured`); e.status = 503; throw e; } return ENV[name]; };

// ── Hostinger ─────────────────────────────────────────────────────────────────
const hostinger = (path, opts = {}) =>
  call(`${HOSTINGER_API}${path}`, { ...opts, headers: { Authorization: `Bearer ${need('HOSTINGER_API_TOKEN')}` } });

app.get('/nexus/hostinger/vps', wrap(() => hostinger('/api/vps/v1/virtual-machines')));
app.get('/nexus/hostinger/websites', wrap(() => hostinger('/api/hosting/v1/websites')));
app.get('/nexus/hostinger/domains', wrap(() => hostinger('/api/domains/v1/portfolio')));
app.get('/nexus/hostinger/dns/:domain', wrap(req => hostinger(`/api/dns/v1/zones/${encodeURIComponent(req.params.domain)}`)));
app.get('/nexus/hostinger/subscriptions', wrap(() => hostinger('/api/billing/v1/subscriptions')));
// Destructive-ish: restart requires explicit {"confirm": true}
app.post('/nexus/hostinger/vps/:id/restart', wrap(req => {
  if (req.body?.confirm !== true) { const e = new Error('send {"confirm": true} to restart'); e.status = 400; throw e; }
  return hostinger(`/api/vps/v1/virtual-machines/${encodeURIComponent(req.params.id)}/restart`, { method: 'POST' });
}));

// ── GitHub ────────────────────────────────────────────────────────────────────
const github = (path, opts = {}) =>
  call(`${GITHUB_API}${path}`, { ...opts, headers: { Authorization: `Bearer ${need('GITHUB_TOKEN')}`, Accept: 'application/vnd.github+json', 'User-Agent': 'jarvis-nexus' } });

app.get('/nexus/github/repos', wrap(async () => {
  const repos = await github('/user/repos?per_page=100&sort=updated');
  return repos.map(r => ({ name: r.full_name, private: r.private, updated: r.pushed_at, url: r.html_url, description: r.description }));
}));
app.post('/nexus/github/issue', wrap(req => {
  const { repo, title, body, labels = ['jarvis'] } = req.body || {};
  if (!repo || !title) { const e = new Error('repo and title required'); e.status = 400; throw e; }
  return github(`/repos/${repo}/issues`, { method: 'POST', body: { title, body, labels } });
}));
app.post('/nexus/github/dispatch', wrap(req => {
  const { repo, event_type = 'jarvis', client_payload = {} } = req.body || {};
  if (!repo) { const e = new Error('repo required'); e.status = 400; throw e; }
  return github(`/repos/${repo}/dispatches`, { method: 'POST', body: { event_type, client_payload } }).then(() => ({ dispatched: true, repo, event_type }));
}));

// ── ChatGPT / OpenAI (ChatGPT Business key preferred when set) ────────────────
async function chatgpt(body) {
  const key = ENV.CHATGPT_BUSINESS_API_KEY || need('OPENAI_API_KEY');
  const { prompt, system = 'You are Jarvis, the coordinator of the AI Jarvis Assistants Swarm.', model = ENV.OPENAI_MODEL || 'gpt-4o-mini' } = body || {};
  if (!prompt) { const e = new Error('prompt required'); e.status = 400; throw e; }
  const headers = { Authorization: `Bearer ${key}` };
  if (ENV.OPENAI_ORG_ID) headers['OpenAI-Organization'] = ENV.OPENAI_ORG_ID;
  const data = await call(`${OPENAI_API}/chat/completions`, {
    method: 'POST', headers, timeoutMs: 60000,
    body: { model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }
  });
  return { model: data.model, text: data.choices?.[0]?.message?.content, usage: data.usage };
}
app.post('/nexus/chatgpt', wrap(req => chatgpt(req.body)));

// ── Swarm dispatch: route a task to the right Jarvis service ──────────────────
app.post('/nexus/dispatch', wrap(async req => {
  const { target = 'hub', ...payload } = req.body || {};
  const routes = { hub: `${SWARM.hub}/hub/generate`, flow: `${SWARM.flow}/flow/create`, blast: `${SWARM.blast}/blast/post` };
  if (!routes[target]) { const e = new Error(`target must be one of ${Object.keys(routes).join(', ')}`); e.status = 400; throw e; }
  try {
    return await call(routes[target], { method: 'POST', body: payload, timeoutMs: 90000 });
  } catch (err) {
    // Redundancy: if Jarvis-Hub is unreachable, answer directly through ChatGPT/OpenAI
    if (target !== 'hub' || !payload.prompt || !(ENV.CHATGPT_BUSINESS_API_KEY || ENV.OPENAI_API_KEY)) throw err;
    const direct = await chatgpt({ prompt: payload.prompt });
    return { ...direct, failed_over: true, failover_reason: err.message };
  }
}));

// ── Status: which integrations are configured + swarm service health ─────────
async function swarmHealth() {
  const out = {};
  await Promise.all(Object.entries(SWARM).map(async ([name, base]) => {
    try { await call(`${base}/${name}/health`, { timeoutMs: 3000 }); out[name] = 'up'; }
    catch { out[name] = 'down'; }
  }));
  return out;
}

app.get('/nexus/status', wrap(async () => ({
  integrations: {
    chatgpt: Boolean(ENV.CHATGPT_BUSINESS_API_KEY || ENV.OPENAI_API_KEY),
    hostinger: Boolean(ENV.HOSTINGER_API_TOKEN),
    github: Boolean(ENV.GITHUB_TOKEN),
    anthropic: Boolean(ENV.ANTHROPIC_API_KEY),
    gemini: Boolean(ENV.GEMINI_API_KEY)
  },
  swarm: await swarmHealth()
})));

app.get('/nexus/health', (req, res) => res.json({ status: 'running', system: 'Jarvis-Nexus — Integration Bridge', version: '1.0.0' }));

if (require.main === module) {
  const PORT = ENV.JARVIS_NEXUS_PORT || 3004;
  app.listen(PORT, () => console.log(`Jarvis-Nexus running on port ${PORT}`));
}
module.exports = app;
