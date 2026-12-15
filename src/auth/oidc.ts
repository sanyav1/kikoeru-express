/**
 * OpenID Connect sign-in (Authorization Code flow + PKCE).
 *
 * Configured in config.json under "oidc" (see OidcSettings). The client secret can be given in
 * the environment variable KIKOERU_OIDC_CLIENT_SECRET instead of config.json.
 *
 * After a successful sign-in the user gets kikoeru's normal JWT, so the rest of the app
 * (API, media streaming with ?token=, socket.io) works unchanged.
 *
 * Accounts: an OIDC identity (issuer + subject) is linked to a kikoeru user in t_oidc_identity.
 * On first sign-in the user is created from the username claim (if autoCreateUsers). An existing
 * kikoeru user that is not linked to this identity is never taken over: sign-in is refused.
 * The role is synchronised on every sign-in: members of adminGroups get "administrator",
 * everyone else "user".
 */
import crypto from 'crypto';
import type { IncomingMessage } from 'http';
import jwt from 'jsonwebtoken';
import { Issuer, generators, Client } from 'openid-client';
import { config } from '../config';
import { knex } from '../database/db';
import { issuer as jwtIssuer, audience as jwtAudience, md5 } from './utils';

export interface OidcSettings {
  enabled: boolean;
  /** Label of the sign-in button, e.g. "SSO". */
  providerName: string;
  /** Issuer URL; discovery document at <issuer>/.well-known/openid-configuration */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Must match the provider's registered redirect URI: https://<host>/api/auth/oidc/callback */
  redirectUri: string;
  scopes: string;
  usernameClaim: string;
  groupsClaim: string;
  /** Members of any of these groups become administrators. */
  adminGroups: string[];
  /** If not empty, only members of these groups may sign in. */
  allowedGroups: string[];
  autoCreateUsers: boolean;
  /** Keep the username/password form available. Always true when OIDC is disabled. */
  localLogin: boolean;
  /** Lifetime (seconds) of the kikoeru token issued after an OIDC sign-in. */
  tokenExpiresIn: number;
}

const DEFAULTS: OidcSettings = {
  enabled: false,
  providerName: 'SSO',
  issuer: '',
  clientId: '',
  clientSecret: '',
  redirectUri: '',
  scopes: 'openid profile email',
  usernameClaim: 'preferred_username',
  groupsClaim: 'groups',
  adminGroups: [],
  allowedGroups: [],
  autoCreateUsers: true,
  localLogin: false,
  tokenExpiresIn: 24 * 60 * 60
};

export function getOidcSettings(): OidcSettings {
  const raw = (config.oidc || {}) as Partial<OidcSettings>;
  const s: OidcSettings = { ...DEFAULTS, ...raw };
  s.clientSecret = process.env.KIKOERU_OIDC_CLIENT_SECRET || s.clientSecret;
  s.adminGroups = Array.isArray(s.adminGroups) ? s.adminGroups.map(String) : [];
  s.allowedGroups = Array.isArray(s.allowedGroups) ? s.allowedGroups.map(String) : [];
  s.enabled = Boolean(s.enabled) && Boolean(config.auth);
  return s;
}

/** Whether the username/password login (POST /api/auth/me) is available. */
export function isLocalLoginEnabled(): boolean {
  const s = getOidcSettings();
  return !s.enabled || Boolean(s.localLogin);
}

/** Public information for the login page. */
export function getPublicOidcInfo(): { enabled: boolean; providerName: string; localLogin: boolean } {
  const s = getOidcSettings();
  return { enabled: s.enabled, providerName: s.providerName, localLogin: isLocalLoginEnabled() };
}

// ---- provider client (discovered lazily, rebuilt when the settings change) ----

let cachedClient: { key: string; client: Client } | null = null;

async function getClient(s: OidcSettings): Promise<Client> {
  const key = [s.issuer, s.clientId, s.clientSecret, s.redirectUri].join('\n');
  if (cachedClient && cachedClient.key === key) return cachedClient.client;
  if (!s.issuer || !s.clientId || !s.redirectUri) {
    throw new OidcError('not_configured', 'oidc.issuer, oidc.clientId and oidc.redirectUri are required');
  }
  const discovered = await Issuer.discover(s.issuer);
  const client = new discovered.Client({
    client_id: s.clientId,
    client_secret: s.clientSecret || undefined,
    redirect_uris: [s.redirectUri],
    response_types: ['code'],
    token_endpoint_auth_method: s.clientSecret ? 'client_secret_basic' : 'none'
  });
  cachedClient = { key, client };
  return client;
}

// ---- pending authorisations (state -> PKCE verifier + nonce), kept in memory ----

const PENDING_TTL_MS = 10 * 60 * 1000;
const PENDING_MAX = 1000;
const pending = new Map<string, { verifier: string; nonce: string; created: number }>();

function prunePending(): void {
  const now = Date.now();
  for (const [state, p] of pending) {
    if (now - p.created > PENDING_TTL_MS) pending.delete(state);
  }
  while (pending.size >= PENDING_MAX) {
    const oldest = pending.keys().next().value as string;
    pending.delete(oldest);
  }
}

export class OidcError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export async function buildAuthorizationUrl(): Promise<string> {
  const s = getOidcSettings();
  if (!s.enabled) throw new OidcError('not_enabled', 'OIDC sign-in is not enabled');
  const client = await getClient(s);
  prunePending();
  const state = generators.state();
  const nonce = generators.nonce();
  const verifier = generators.codeVerifier();
  pending.set(state, { verifier, nonce, created: Date.now() });
  return client.authorizationUrl({
    scope: s.scopes,
    state,
    nonce,
    code_challenge: generators.codeChallenge(verifier),
    code_challenge_method: 'S256'
  });
}

// ---- account linking ----

const IDENTITY_TABLE = 't_oidc_identity';
let identityTableReady: Promise<void> | null = null;

function ensureIdentityTable(): Promise<void> {
  if (!identityTableReady) {
    identityTableReady = (async () => {
      if (await knex.schema.hasTable(IDENTITY_TABLE)) return;
      await knex.schema.createTable(IDENTITY_TABLE, (table) => {
        table.string('issuer').notNullable();
        table.string('subject').notNullable();
        table.string('user_name').notNullable();
        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
        table.timestamp('last_login_at');
        table.primary(['issuer', 'subject']);
        table.foreign('user_name').references('name').inTable('t_user').onDelete('CASCADE');
      });
    })().catch((err) => {
      identityTableReady = null;
      throw err;
    });
  }
  return identityTableReady;
}

const USERNAME_RE = /^[A-Za-z0-9._@-]{1,64}$/;
const RESERVED_NAMES = new Set(['admin']);

function claimList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string' && value) return [value];
  return [];
}

async function resolveUser(s: OidcSettings, claims: Record<string, unknown>): Promise<{ name: string; group: string }> {
  await ensureIdentityTable();
  const iss = String(claims.iss || s.issuer);
  const sub = String(claims.sub || '');
  if (!sub) throw new OidcError('provider_error', 'ID token has no subject');

  const groups = claimList(claims[s.groupsClaim]);
  if (s.allowedGroups.length && !groups.some((g) => s.allowedGroups.includes(g))) {
    throw new OidcError('not_allowed', `user ${sub} is not in any of oidc.allowedGroups`);
  }
  const group = groups.some((g) => s.adminGroups.includes(g)) ? 'administrator' : 'user';

  const link = await knex(IDENTITY_TABLE).where({ issuer: iss, subject: sub }).first();
  if (link) {
    const user = await knex('t_user').where('name', link.user_name).first();
    if (user) {
      if (user.group !== group) await knex('t_user').where('name', user.name).update({ group });
      await knex(IDENTITY_TABLE).where({ issuer: iss, subject: sub }).update({ last_login_at: knex.fn.now() });
      return { name: user.name, group };
    }
    // the kikoeru user was deleted: drop the stale link and provision again
    await knex(IDENTITY_TABLE).where({ issuer: iss, subject: sub }).del();
  }

  const name = String(claims[s.usernameClaim] || '').trim();
  if (!name) throw new OidcError('username_missing', `claim "${s.usernameClaim}" is missing`);
  if (!USERNAME_RE.test(name)) throw new OidcError('username_invalid', `username "${name}" is not allowed`);
  if (RESERVED_NAMES.has(name.toLowerCase())) throw new OidcError('username_taken', `username "${name}" is reserved`);
  const existing = await knex('t_user').whereRaw('lower(name) = ?', [name.toLowerCase()]).first();
  if (existing) throw new OidcError('username_taken', `kikoeru user "${name}" exists and is not linked to this identity`);
  if (!s.autoCreateUsers) throw new OidcError('signup_disabled', `no kikoeru user for "${name}" and autoCreateUsers is off`);

  await knex.transaction(async (trx) => {
    // random, never-revealed password: the account can only be used through OIDC
    await trx('t_user').insert({ name, password: md5(crypto.randomBytes(32).toString('hex')), group });
    await trx(IDENTITY_TABLE).insert({ issuer: iss, subject: sub, user_name: name, last_login_at: knex.fn.now() });
  });
  console.log(`[oidc] created user "${name}" (${group}) for ${iss} ${sub}`);
  return { name, group };
}

/** Handles the provider's redirect; returns a kikoeru JWT. */
export async function completeSignIn(req: IncomingMessage): Promise<string> {
  const s = getOidcSettings();
  if (!s.enabled) throw new OidcError('not_enabled', 'OIDC sign-in is not enabled');
  const client = await getClient(s);
  const params = client.callbackParams(req);
  if (params.error) throw new OidcError('provider_error', `${params.error}: ${params.error_description || ''}`);

  const state = String(params.state || '');
  const p = pending.get(state);
  pending.delete(state);
  if (!p || Date.now() - p.created > PENDING_TTL_MS) throw new OidcError('state_invalid', 'unknown or expired state');

  const tokenSet = await client.callback(s.redirectUri, params, {
    state,
    nonce: p.nonce,
    code_verifier: p.verifier
  });
  let claims: Record<string, unknown> = { ...tokenSet.claims() };
  // groups/username are often only in userinfo; ID token claims win on conflict
  if (tokenSet.access_token && (!claims[s.usernameClaim] || !claims[s.groupsClaim])) {
    try {
      claims = { ...(await client.userinfo(tokenSet)), ...claims };
    } catch (err) {
      console.warn(`[oidc] userinfo request failed: ${(err as Error).message}`);
    }
  }

  const user = await resolveUser(s, claims);
  return jwt.sign(
    { iss: jwtIssuer, sub: user.name, aud: jwtAudience, name: user.name, group: user.group },
    config.jwtsecret,
    { expiresIn: s.tokenExpiresIn }
  );
}

let warnedDefaultAdmin = false;

/** Warn once if password login is on while the built-in admin still has its default password. */
export async function warnAboutDefaultAdmin(): Promise<void> {
  if (warnedDefaultAdmin || !config.auth || !isLocalLoginEnabled()) return;
  warnedDefaultAdmin = true;
  try {
    const admin = await knex('t_user').where({ name: 'admin', password: md5('admin') }).first();
    if (admin) console.warn('[security] password login is enabled and the built-in "admin" account still uses the default password "admin". Change it in the user management page.');
  } catch (err) {
    console.warn(`[security] could not check the admin password: ${(err as Error).message}`);
  }
}
