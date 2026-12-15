import express from 'express';
import { buildAuthorizationUrl, completeSignIn, getPublicOidcInfo, isLocalLoginEnabled, warnAboutDefaultAdmin, OidcError } from '../auth/oidc';

/**
 * OIDC sign-in routes, mounted at /api/auth/oidc (public: excluded from the JWT check in api.ts).
 *   GET /config    what the login page should offer
 *   GET /login     redirect to the provider
 *   GET /callback  provider redirect target; sends the browser to /login#oidc_token=<jwt>
 *                  (or /login#oidc_error=<code>). The fragment never reaches server logs.
 */
const router = express.Router();

router.get('/config', (req: express.Request, res: express.Response) => {
  warnAboutDefaultAdmin();
  res.set('Cache-Control', 'no-store');
  res.send(getPublicOidcInfo());
});

router.get('/login', async (req: express.Request, res: express.Response) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.redirect(await buildAuthorizationUrl());
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/callback', async (req: express.Request, res: express.Response) => {
  try {
    const token = await completeSignIn(req);
    res.set('Cache-Control', 'no-store');
    res.redirect('/login#oidc_token=' + encodeURIComponent(token));
  } catch (err) {
    sendError(res, err);
  }
});

function sendError(res: express.Response, err: unknown): void {
  const code = err instanceof OidcError ? err.code : 'server_error';
  console.warn(`[oidc] sign-in failed (${code}): ${(err as Error).message}`);
  res.set('Cache-Control', 'no-store');
  res.redirect('/login#oidc_error=' + encodeURIComponent(code));
}

/** Blocks the username/password login when it is disabled (mounted before the auth routes). */
export function localLoginGuard(req: express.Request, res: express.Response, next: express.NextFunction): void {
  if (isLocalLoginEnabled()) return next();
  res.status(403).send({ error: 'Password login is disabled; sign in with the identity provider.', code: 'local_login_disabled' });
}

export default router;
