import { ADMIN_EMAIL } from './firebase';

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function toBase64UrlUtf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function sendGmailAlert(params: {
  accessToken: string;
  subject: string;
  bodyText: string;
  to?: string;
}): Promise<{ id: string }> {
  const recipient = sanitizeHeaderValue(params.to || ADMIN_EMAIL);
  const subject = sanitizeHeaderValue(params.subject);

  const mimeMessage = [
    `To: ${recipient}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.bodyText,
  ].join('\r\n');

  const raw = toBase64UrlUtf8(mimeMessage);

  const response = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    },
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Gmail send failed (${response.status}): ${errorText.slice(0, 200)}`,
    );
  }

  return (await response.json()) as { id: string };
}
