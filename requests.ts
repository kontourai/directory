/** Whether a browser sent this from a page of ours. A cookie alone does not show that. Browsers without fetch metadata
 * must name a matching origin. Pass `host` when a proxy changes the Host header. */
export function fromOwnPage(request: Request, host: string | null = request.headers.get('host')): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  return !!origin && !!host && URL.canParse(origin) && new URL(origin).host === host;
}
/** Read at most `max` bytes, whatever the request says its length is. Null when there is more. */
export async function readLimited(request: Request, max: number): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader(), parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => undefined); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size); let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}
export type JsonRequest = { ok: true; body: unknown } | { ok: false; status: 400 | 413 | 415; message: string };
/** Read a JSON body within a limit. Another website cannot send this type without asking first, so it is required. */
export async function readJson(request: Request, max: number): Promise<JsonRequest> {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return { ok: false, status: 415, message: 'Send JSON.' };
  const raw = await readLimited(request, max).catch(() => undefined);
  if (raw === null) return { ok: false, status: 413, message: 'That is too long.' };
  try { if (raw !== undefined) return { ok: true, body: JSON.parse(raw) as unknown }; } catch { /* Answered below. */ }
  return { ok: false, status: 400, message: 'That could not be read.' };
}
