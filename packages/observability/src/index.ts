export function logEvent(name: string, fields: Record<string, unknown> = {}): void {
  const redacted = { ...fields };
  for (const key of Object.keys(redacted)) {
    if (/secret|token|password|cookie|key/i.test(key)) redacted[key] = '[redacted]';
  }
  console.info(JSON.stringify({ name, ...redacted }));
}
