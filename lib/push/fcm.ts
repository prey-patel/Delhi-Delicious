import crypto from 'node:crypto';

export type FcmConfig = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

export type FcmSendResult = {
  ok: boolean;
  messageId?: string;
  statusCode?: number;
  errorCode?: string;
  errorMessage?: string;
  unregistered?: boolean;
};

let cachedToken: { token: string; expiresAtMs: number } | null = null;
let inflightTokenPromise: Promise<string> | null = null;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Reads Firebase Admin credentials strictly from server environment variables.
 * Never expose these variables via NEXT_PUBLIC_.
 */
export function getFcmConfig(): FcmConfig | null {
  const jsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (jsonEnv) {
    try {
      const decoded = jsonEnv.startsWith('{')
        ? jsonEnv
        : Buffer.from(jsonEnv, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id.trim(),
          clientEmail: parsed.client_email.trim(),
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      console.error('[FCM] Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON');
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();

  if (!projectId || !clientEmail || !rawPrivateKey) {
    return null;
  }

  return {
    projectId,
    clientEmail,
    privateKey: rawPrivateKey.replace(/\\n/g, '\n'),
  };
}

export function isFcmConfigured(): boolean {
  return getFcmConfig() !== null;
}

async function fetchGoogleAccessToken(config: FcmConfig): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAtMs - Date.now() > 60_000) {
    return cachedToken.token;
  }

  if (inflightTokenPromise) {
    return inflightTokenPromise;
  }

  inflightTokenPromise = (async () => {
    try {
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(
        JSON.stringify({
          iss: config.clientEmail,
          scope: 'https://www.googleapis.com/auth/firebase.messaging',
          aud: 'https://oauth2.googleapis.com/token',
          iat: nowSec,
          exp: nowSec + 3600,
        })
      );

      const signingInput = `${header}.${payload}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(config.privateKey));
      const assertion = `${signingInput}.${signature}`;

      const body = new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      });

      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(8000),
      });

      const json = (await res.json().catch(() => null)) as {
        access_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      } | null;

      if (!res.ok || !json?.access_token) {
        throw new Error(
          json?.error_description || json?.error || `OAuth2 token request failed (${res.status})`
        );
      }

      const expiresInMs = Math.max(120, Number(json.expires_in ?? 3600)) * 1000;
      cachedToken = {
        token: json.access_token,
        expiresAtMs: Date.now() + expiresInMs,
      };
      return cachedToken.token;
    } finally {
      inflightTokenPromise = null;
    }
  })();

  return inflightTokenPromise;
}

/**
 * Coerces all FCM data payload entries to strings (required by FCM HTTP v1).
 */
export function stringifyFcmData(
  data: Record<string, string | number | boolean | null | undefined>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined || v === null) continue;
    out[k] = typeof v === 'string' ? v : String(v);
  }
  return out;
}

/**
 * Sends a high-priority data-only FCM message via Google FCM HTTP v1 API.
 * Data-only payloads ensure MyFirebaseMessagingService.onMessageReceived runs
 * consistently across foreground, background, and locked-screen states.
 */
export async function sendFcmDataMessage(options: {
  token: string;
  data: Record<string, string | number | boolean | null | undefined>;
  ttlSeconds?: number;
  collapseKey?: string;
}): Promise<FcmSendResult> {
  const config = getFcmConfig();
  if (!config) {
    return {
      ok: false,
      errorCode: 'FCM_NOT_CONFIGURED',
      errorMessage: 'Firebase service account credentials are not configured.',
    };
  }

  try {
    const accessToken = await fetchGoogleAccessToken(config);
    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/messages:send`;

    const ttlSec = Math.max(30, Math.min(2419200, Math.round(options.ttlSeconds ?? 300)));
    const payload: Record<string, unknown> = {
      message: {
        token: options.token,
        data: stringifyFcmData(options.data),
        android: {
          priority: 'HIGH',
          ttl: `${ttlSec}s`,
          ...(options.collapseKey ? { collapse_key: options.collapseKey } : {}),
        },
      },
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    const json = (await res.json().catch(() => null)) as {
      name?: string;
      error?: {
        code?: number;
        message?: string;
        status?: string;
        details?: Array<{ errorCode?: string }>;
      };
    } | null;

    if (res.ok && json?.name) {
      return { ok: true, statusCode: res.status, messageId: json.name };
    }

    const detailCode = json?.error?.details?.find((d) => typeof d.errorCode === 'string')?.errorCode;
    const errorCode = detailCode || json?.error?.status || `HTTP_${res.status}`;
    const unregistered =
      res.status === 404 ||
      errorCode === 'UNREGISTERED' ||
      (errorCode === 'INVALID_ARGUMENT' && /registration token/i.test(json?.error?.message || ''));

    return {
      ok: false,
      statusCode: res.status,
      errorCode,
      errorMessage: json?.error?.message || `FCM HTTP ${res.status}`,
      unregistered,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'FCM_NETWORK_ERROR',
      errorMessage: err instanceof Error ? err.message : 'FCM request failed',
    };
  }
}

export function clearFcmTokenCacheForTests() {
  cachedToken = null;
  inflightTokenPromise = null;
}
