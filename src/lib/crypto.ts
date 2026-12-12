const CODE_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randomChars(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_CHARSET[bytes[i] % CODE_CHARSET.length];
  }
  return out;
}

export function generateConversationId(): string {
  return `MC-${randomChars(4)}-${randomChars(4)}-${randomChars(4)}`;
}

export function generateMessageId(): string {
  return `msg_${crypto.randomUUID().replace(/-/g, '')}`;
}
