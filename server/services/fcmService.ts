import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';

interface ServiceAccountCreds {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

export function parseFirebaseServiceAccount(): ServiceAccountCreds | null {
  if (!env.firebaseServiceAccountJson) return null;
  try {
    const parsed = JSON.parse(env.firebaseServiceAccountJson) as Partial<ServiceAccountCreds>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      return null;
    }
    return {
      project_id: parsed.project_id,
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
      token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
    };
  } catch {
    return null;
  }
}

export function isFcmConfigured(): boolean {
  return Boolean(parseFirebaseServiceAccount());
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getFirebaseAccessToken(creds: ServiceAccountCreds): Promise<string> {
  if (cachedAccessToken && cachedAccessToken.expiresAtMs > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: creds.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  const signature = base64UrlEncode(signer.sign(creds.private_key));
  const assertion = `${unsignedJwt}.${signature}`;

  const tokenResp = await fetch(creds.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenResp.ok) {
    const errText = await tokenResp.text();
    throw new Error(`FCM OAuth2 token failed (${tokenResp.status}): ${errText}`);
  }

  const json = (await tokenResp.json()) as { access_token: string; expires_in?: number };
  cachedAccessToken = {
    token: json.access_token,
    expiresAtMs: Date.now() + (json.expires_in || 3600) * 1000,
  };
  return json.access_token;
}

export async function sendFcmToUser(
  userId: string,
  payload: { title: string; body: string; url: string; tag?: string },
  fcmEndpointBase = 'https://fcm.googleapis.com',
): Promise<{ sent: number; failed: number }> {
  const creds = parseFirebaseServiceAccount();
  if (!creds) {
    return { sent: 0, failed: 0 };
  }

  const tokenRes = await query<{ id: string; token: string }>(
    'SELECT id, token FROM fcm_tokens WHERE user_id = $1',
    [userId],
  );
  if (tokenRes.rowCount === 0) {
    return { sent: 0, failed: 0 };
  }

  const accessToken = await getFirebaseAccessToken(creds);
  const endpoint = `${fcmEndpointBase.replace(/\/$/, '')}/v1/projects/${creds.project_id}/messages:send`;

  let sent = 0;
  let failed = 0;

  for (const row of tokenRes.rows) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: row.token,
            notification: {
              title: payload.title,
              body: payload.body,
            },
            data: {
              url: payload.url,
              tag: payload.tag || 'vitaltrack-reminder',
            },
            android: {
              priority: 'high',
              notification: {
                channel_id: 'vitaltrack_reminders',
                click_action: 'FCM_PLUGIN_ACTIVITY',
                sound: 'default',
              },
            },
          },
        }),
      });

      if (resp.ok) {
        sent++;
      } else {
        failed++;
        const errBody = await resp.text();
        if (resp.status === 404 || errBody.includes('UNREGISTERED')) {
          await query('DELETE FROM fcm_tokens WHERE id = $1', [row.id]);
        } else {
          console.error('[fcm] Delivery error:', resp.status, errBody);
        }
      }
    } catch (err) {
      failed++;
      console.error('[fcm] Request error:', err);
    }
  }

  return { sent, failed };
}

export function resetFcmTokenCacheForTest(): void {
  cachedAccessToken = null;
}
