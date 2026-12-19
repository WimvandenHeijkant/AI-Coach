// Requiring a custom header stops other websites from posting on behalf of a
// signed-in user: a browser only sends one cross-site after a CORS check, which
// we never approve.
export function sameOrigin(req, res, next) {
  if (req.method === 'GET' || req.get('x-requested-with') === 'ai-coach') return next();
  res.status(403).json({ error: 'Missing X-Requested-With header' });
}
