import { fromJsonSchema, McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { helperText, type Helper, type HelperOutcome } from './helper.js';
import { readJson } from './requests.js';

const fail = (status: number, message: string, more: Record<string, string> = {}) =>
  Response.json({ jsonrpc: '2.0', error: { code: -32600, message }, id: null }, { status, headers: { 'Cache-Control': 'no-store', ...more } });

/** The staff helper for an assistant outside the site, over the Model Context Protocol. Each request stands alone.
 * It can look things up. A change comes back as a plan with a link, and only a person signed in there can confirm it.
 * Needs @modelcontextprotocol/server, which the rest of this package does not. */
export function agentEndpoint<C>(options: {
  name: string; title: string; version?: string;
  helper: Helper<C>;
  /** Whose key this is and what they may do. Null refuses it. Look the key up by its hash. */
  open(key: string, request: Request): Promise<{ id: string; context: C } | null>;
  /** Whether this key may ask again now. */
  allow?(id: string): Promise<boolean>;
  /** Where a person can look at a planned change and confirm it. */
  confirmAt(outcome: Extract<HelperOutcome, { state: 'confirm' }>, request: Request): string | Promise<string>;
  maxBytes?: number;
}): (request: Request) => Promise<Response> {
  const max = options.maxBytes ?? 32_000;
  return async request => {
    const key = /^Bearer (\S{1,200})$/i.exec(request.headers.get('authorization') ?? '')?.[1], opened = key ? await options.open(key, request) : null;
    if (!opened) return fail(401, 'This needs a key.', { 'WWW-Authenticate': 'Bearer' });
    if (await options.allow?.(opened.id) === false) return fail(429, 'Too many requests. Wait a minute.', { 'Retry-After': '60' });
    const sent = await readJson(request, max);
    if (!sent.ok) return fail(sent.status, sent.message);
    if (!sent.body || typeof sent.body !== 'object' || Array.isArray(sent.body)) return fail(400, 'Send one JSON-RPC message.');

    const { helper } = options, { context } = opened, server = new McpServer({ name: options.name, title: options.title, version: options.version ?? '1.0.0' });
    for (const tool of helper.list(context)) server.registerTool(tool.name, {
      title: tool.label, inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema),
      description: tool.kind === 'change' ? `${tool.about} This only prepares it. The answer has a link where a person confirms it.` : tool.about,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async input => {
      const outcome = await helper.call(context, tool.name, input), link = outcome.state === 'confirm' ? await options.confirmAt(outcome, request) : '';
      return { content: [{ type: 'text' as const, text: helperText(outcome, () => link) }], ...(outcome.state === 'refused' ? { isError: true } : {}) };
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: max });
    try {
      await server.connect(transport);
      const answer = await transport.handleRequest(request, { parsedBody: sent.body }), headers = new Headers(answer.headers);
      headers.set('Cache-Control', 'no-store'); headers.delete('mcp-session-id');
      return new Response(answer.status === 202 || answer.status === 204 ? null : await answer.text(), { status: answer.status, headers });
    } finally { await server.close().catch(() => undefined); }
  };
}
