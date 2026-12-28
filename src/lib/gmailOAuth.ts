import { GoogleAuthProvider, signInWithPopup, type User } from 'firebase/auth';
import {
  auth,
  getInMemoryAccessToken,
  isFirebaseConfigured,
  setInMemoryAccessToken,
} from './firebase.ts';
import { GMAIL_SEND_SCOPE } from './syncConfig.ts';

// Strictly in-memory Gmail OAuth authorization (never written to localStorage/sessionStorage).
export function createGmailSendProvider(loginHint?: string): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SEND_SCOPE);
  const params: Record<string, string> = {
    prompt: 'select_account',
  };
  if (loginHint) {
    params.login_hint = loginHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

export function hasInMemoryGmailToken(): boolean {
  return Boolean(getInMemoryAccessToken().token);
}

export function getGmailConnectionInfo(): { connected: boolean; email: string | null } {
  const { token, email } = getInMemoryAccessToken();
  return {
    connected: Boolean(token),
    email,
  };
}

export function clearInMemoryGmailToken(): void {
  setInMemoryAccessToken(null, null);
}

export async function connectGmailForSend(
  loginHint?: string
): Promise<{ user: User; accessToken: string }> {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Firebase is not configured. Add Firebase environment variables to connect Gmail.');
  }
  const provider = createGmailSendProvider(loginHint);
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Google sign-in completed, but Gmail send permission was not granted.');
  }
  setInMemoryAccessToken(accessToken, result.user.email || null);
  return { user: result.user, accessToken };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function utf8ToBase64Url(input: string): string {
  const encoded = new TextEncoder().encode(input);
  return uint8ToBase64(encoded).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function foldBase64(b64: string, width = 76): string {
  const parts: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    parts.push(b64.slice(i, i + width));
  }
  return parts.join('\r\n');
}

export interface SendPdfEmailOptions {
  to: string;
  subject: string;
  bodyText: string;
  attachmentFilename: string;
  pdfBytes: Uint8Array;
}

export async function sendPdfEmailViaGmail(options: SendPdfEmailOptions): Promise<{ messageId: string }> {
  const { token, email: fromEmail } = getInMemoryAccessToken();
  if (!token) {
    throw new Error('GMAIL_TOKEN_MISSING');
  }
  const recipient = options.to.trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error('Please enter a valid recipient email address.');
  }

  const boundary = `aegis_cmms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const safeFilename = options.attachmentFilename.replace(/["\r\n]/g, '_');
  const safeSubject = options.subject.replace(/[\r\n]/g, ' ');
  const pdfBase64 = foldBase64(uint8ToBase64(options.pdfBytes));

  const mimeLines = [
    ...(fromEmail ? [`From: ${fromEmail}`] : []),
    `To: ${recipient}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    options.bodyText,
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${safeFilename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${safeFilename}"`,
    '',
    pdfBase64,
    '',
    `--${boundary}--`,
  ];

  const raw = utf8ToBase64Url(mimeLines.join('\r\n'));

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (response.status === 401 || response.status === 403) {
    clearInMemoryGmailToken();
    throw new Error('GMAIL_TOKEN_EXPIRED');
  }

  if (!response.ok) {
    let errText = `Gmail API error (${response.status})`;
    try {
      const parsed = await response.json();
      if (parsed?.error?.message) {
        errText = parsed.error.message;
      }
    } catch {
      // ignore non-json error response
    }
    throw new Error(errText);
  }

  const data = (await response.json()) as { id?: string };
  return { messageId: data.id || 'sent' };
}
