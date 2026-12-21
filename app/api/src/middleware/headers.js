// What a browser may do with our answers.
const CSP = ["default-src 'self'", "img-src 'self' data: https://tile.openstreetmap.org", "style-src 'self' 'unsafe-inline'", "object-src 'none'",
  "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');

export function securityHeaders(req, res, next) {
  res.set({ 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  if (req.path.startsWith('/api/') || req.path === '/mcp') res.set('Cache-Control', 'no-store');   // health data
  next();
}

// The crawlers talk to this container directly. What comes in through a reverse proxy is from outside.
export function insideOnly(req, res, next) {
  if (req.get('x-forwarded-for') || req.get('x-forwarded-host') || req.get('forwarded')) return res.status(404).json({ error: 'Not found' });
  next();
}
