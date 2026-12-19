import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (s) => createHash('sha256').update(s).digest();

export function crawlerAuth(key = process.env.CRAWLER_API_KEY) {
  if (!key) throw new Error('CRAWLER_API_KEY is not set');
  const expected = digest(key);
  return (req, res, next) => {
    const [scheme, token] = (req.get('authorization') || '').split(' ');
    if (scheme === 'Bearer' && token && timingSafeEqual(digest(token), expected)) return next();
    res.status(401).json({ error: 'Invalid or missing API key' });
  };
}
