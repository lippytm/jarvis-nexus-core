/**
 * JARVIS-BLAST — Social Publishing Queue
 * Receives posts from Jarvis-Flow, queues them on disk, and forwards to a
 * publishing webhook (Zapier / Make / ManyChat / Buffer) when configured.
 * Part of: AI Jarvis Assistants Swarms Systems — Intergalactic Corporate Services LLC
 * Port: 3005
 */

const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(express.json({ limit: '2mb' }));

const QUEUE_DIR = path.join(process.env.HOME || '/root', '.jarvis-blast', 'queue');
const WEBHOOK = process.env.BLAST_WEBHOOK_URL || process.env.ZAPIER_WEBHOOK_URL;
const PLATFORMS = ['twitter', 'linkedin', 'facebook', 'instagram', 'threads', 'tiktok', 'youtube', 'pinterest', 'reddit'];

async function save(post) {
  await fs.mkdir(QUEUE_DIR, { recursive: true });
  await fs.writeFile(path.join(QUEUE_DIR, `${post.id}.json`), JSON.stringify(post, null, 2));
}

app.post('/blast/post', async (req, res) => {
  const { content, platforms = ['twitter', 'linkedin'], persona = 'lippytmai', media_urls = [], schedule_at = null } = req.body || {};
  if (!content) return res.status(400).json({ error: 'content required' });
  const bad = platforms.filter(p => !PLATFORMS.includes(p));
  if (bad.length) return res.status(400).json({ error: `unsupported platforms: ${bad.join(', ')}` });

  const post = { id: uuidv4(), content, platforms, persona, media_urls, schedule_at, status: 'queued', created_at: new Date().toISOString() };
  try {
    if (WEBHOOK && !schedule_at) {
      const r = await fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(post) });
      post.status = r.ok ? 'sent' : `webhook_error_${r.status}`;
    }
    await save(post);
    res.json({ success: true, id: post.id, status: post.status });
  } catch (err) {
    post.status = 'error'; post.error = err.message; await save(post).catch(() => {});
    res.status(500).json({ error: err.message, id: post.id });
  }
});

app.get('/blast/queue', async (req, res) => {
  await fs.mkdir(QUEUE_DIR, { recursive: true });
  const files = (await fs.readdir(QUEUE_DIR)).filter(f => f.endsWith('.json'));
  const posts = await Promise.all(files.map(async f => JSON.parse(await fs.readFile(path.join(QUEUE_DIR, f), 'utf8'))));
  res.json({ total: posts.length, posts: posts.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100) });
});

app.get('/blast/health', (req, res) => res.json({ status: 'running', system: 'Jarvis-Blast — Social Publishing Queue', webhook_configured: Boolean(WEBHOOK), platforms: PLATFORMS }));

const PORT = process.env.JARVIS_BLAST_PORT || 3005;
app.listen(PORT, () => console.log(`Jarvis-Blast running on port ${PORT}`));
