// "Sign in with Microsoft" for Exchange Online / Microsoft 365 mailboxes.
// Uses the device-code flow: the dashboard shows a short code, you enter it at microsoft.com/devicelogin,
// and a refresh token is cached locally in data/ms_token_cache.json (never leaves this PC).
import { PublicClientApplication } from '@azure/msal-node';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.js';

export const MS_SCOPES = [
  'https://outlook.office.com/SMTP.Send',
  'https://outlook.office.com/IMAP.AccessAsUser.All',
  'offline_access',
];
const CACHE_FILE = path.join(DATA_DIR, 'ms_token_cache.json');

export const isMicrosoft = () => (process.env.MAIL_AUTH || '').toLowerCase() === 'microsoft';

let pca = null;
function client() {
  if (!process.env.MS_CLIENT_ID) throw new Error('MS_CLIENT_ID is missing in .env (see README → Microsoft 365 setup).');
  if (!pca) {
    pca = new PublicClientApplication({
      auth: {
        clientId: process.env.MS_CLIENT_ID,
        authority: `https://login.microsoftonline.com/${process.env.MS_TENANT_ID || 'organizations'}`,
      },
      cache: {
        cachePlugin: {
          beforeCacheAccess: async (ctx) => { if (existsSync(CACHE_FILE)) ctx.tokenCache.deserialize(readFileSync(CACHE_FILE, 'utf8')); },
          afterCacheAccess: async (ctx) => { if (ctx.cacheHasChanged) writeFileSync(CACHE_FILE, ctx.tokenCache.serialize()); },
        },
      },
    });
  }
  return pca;
}

// Pending sign-in shown in the dashboard.
export const login = { pending: null, error: null };

export async function startLogin() {
  login.error = null;
  return new Promise((resolve, reject) => {
    client().acquireTokenByDeviceCode({
      scopes: MS_SCOPES,
      deviceCodeCallback: (r) => {
        login.pending = { userCode: r.userCode, url: r.verificationUri, expiresAt: Date.now() + r.expiresIn * 1000 };
        resolve(login.pending);
      },
    }).then(() => { login.pending = null; })
      .catch((e) => { login.pending = null; login.error = e.errorMessage || e.message; reject(e); });
  });
}

async function account() {
  const accounts = await client().getTokenCache().getAllAccounts();
  return accounts[0] || null;
}

export async function msStatus() {
  if (!isMicrosoft()) return null;
  try {
    const a = await account();
    return { connected: !!a, username: a?.username || null, pending: login.pending, error: login.error, client_id_set: !!process.env.MS_CLIENT_ID };
  } catch (e) { return { connected: false, error: e.message, client_id_set: !!process.env.MS_CLIENT_ID }; }
}

export async function logout() {
  const a = await account();
  if (a) await client().getTokenCache().removeAccount(a);
  rmSync(CACHE_FILE, { force: true });
}

let testProvider = null;
export function setTokenProviderForTests(fn) { testProvider = fn; }

/** A fresh access token (refreshed silently). Throws if not signed in. */
export async function getAccessToken() {
  if (testProvider) return testProvider();
  const a = await account();
  if (!a) throw new Error('Not signed in to Microsoft — open Settings and click "Sign in with Microsoft".');
  try {
    return (await client().acquireTokenSilent({ account: a, scopes: MS_SCOPES })).accessToken;
  } catch (e) {
    throw new Error('Microsoft sign-in expired — sign in again in Settings. (' + (e.errorMessage || e.message) + ')');
  }
}
