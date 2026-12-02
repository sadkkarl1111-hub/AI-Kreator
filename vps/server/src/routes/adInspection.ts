import { Router } from 'express';
import { env } from '../config/env.js';
import { inspectAd } from '../lib/adInspection.js';
import { createMeteredAdClient } from '../lib/adUsage.js';
import { hasLocalUserRole } from '../lib/localUserData.js';
import { requireAuthenticatedUser } from '../middleware/requireAuthenticatedUser.js';
import { createRateLimitMiddleware } from '../middleware/rateLimit.js';

export const adInspectionRouter = Router();
const rate = createRateLimitMiddleware({ scope: 'ad-inspection', max: 12, windowMs: 15 * 60 * 1000, keyResolver: req => [req.authUser!.id], message: 'Sprawdzono wiele reklam. Spróbuj ponownie za kilka minut.' });
adInspectionRouter.post('/ad-generator/inspect', requireAuthenticatedUser, async (req, res, next) => {
  try { if (await hasLocalUserRole(req.authUser!.id, 'admin')) next(); else rate(req, res, next); }
  catch (error) { next(error); }
}, async (req, res) => {
  const controller = new AbortController();
  const close = () => { if (!res.writableEnded) controller.abort(); };
  res.on('close', close);
  const timeout = setTimeout(() => controller.abort(), 65000);
  try {
    if (!env.openAiApiKey) return res.status(503).json({ error: 'Kontrola AI jest chwilowo niedostępna.' });
    const result = await inspectAd(createMeteredAdClient(env.openAiApiKey, req.authUser!.id, 'research'), req.body || {}, controller.signal);
    return res.set('Cache-Control', 'no-store').json({ ok: true, ...result });
  } catch {
    if (!res.destroyed) return res.status(502).json({ error: 'Nie udało się sprawdzić reklamy. Projekt pozostał w edytorze. Spróbuj ponownie.' });
  } finally { clearTimeout(timeout); res.off('close', close); }
});
