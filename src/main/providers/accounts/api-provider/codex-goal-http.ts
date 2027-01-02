import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse
} from 'node:http'
import { request as httpsRequest } from 'node:https'
import { pipeline } from 'node:stream/promises'
import { isPlainRecord } from '#shared/validation/plain-record'

const limit = 64 * 1024 * 1024

// Codex persists goal reminders as tool outputs even though no tool called them.
function responsesBody(body: Buffer): Buffer {
  if (!body.includes('goal_objective')) {
    return body
  }
  const data: unknown = JSON.parse(body.toString('utf8'))
  if (!isPlainRecord(data) || !Array.isArray(data.input)) {
    return body
  }
  let changed = false
  for (const [index, item] of data.input.entries()) {
    if (
      isPlainRecord(item) &&
      item.type === 'function_call_output' &&
      item.name === 'goal_objective' &&
      (item.call_id == null || item.call_id === '') &&
      typeof item.output === 'string'
    ) {
      data.input[index] = {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: `Current goal objective:\n${item.output}` }]
      }
      changed = true
    }
  }
  return changed ? Buffer.from(JSON.stringify(data)) : body
}

type Route = { baseUrl: string; readKey: () => Promise<string | null> }

export async function startCodexGoalHttp(route: Route) {
  const token = randomBytes(32).toString('hex')
  const upstream = new URL(route.baseUrl)
  const send = upstream.protocol === 'https:' ? httpsRequest : httpRequest
  let host = ''
  let stopped = false
  async function forward(req: IncomingMessage, res: ServerResponse) {
    if (
      stopped ||
      req.headers.host !== host ||
      req.headers.origin !== undefined ||
      req.headers['x-orca-local'] !== token ||
      req.method !== 'POST' ||
      (req.url !== '/responses' && req.url !== '/responses/compact')
    ) {
      res.writeHead(403).end()
      return
    }
    if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') {
      res.writeHead(415).end()
      return
    }
    let size = 0
    const parts: Buffer[] = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > limit) {
        res.writeHead(413).end()
        return
      }
      parts.push(chunk)
    }
    const body = responsesBody(Buffer.concat(parts))
    if (res.destroyed || stopped) {
      return
    }
    const key = await route.readKey()
    if (res.destroyed || stopped) {
      return
    }
    if (!key) {
      res.writeHead(401).end()
      return
    }
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'content-length': String(body.length),
      authorization: `Bearer ${key}`
    }
    for (const [name, value] of Object.entries(req.headers)) {
      if (
        typeof value === 'string' &&
        ([
          'accept',
          'user-agent',
          'session_id',
          'conversation_id',
          'originator',
          'openai-beta',
          'x-client-request-id'
        ].includes(name) ||
          name.startsWith('x-codex-'))
      ) {
        headers[name] = value
      }
    }
    const dest = new URL(upstream)
    dest.pathname = dest.pathname.replace(/\/$/, '') + req.url
    const out = send(dest, { method: 'POST', headers })
    res.once('close', () => out.destroy())
    out.setTimeout(300_000, () => out.destroy(new Error('Provider timeout')))
    const reply = await new Promise<IncomingMessage>((resolve, reject) => {
      out.once('response', resolve)
      out.on('error', reject)
      out.end(body)
    })
    res.statusCode = reply.statusCode ?? 502
    for (const [name, value] of Object.entries(reply.headers)) {
      if (
        value !== undefined &&
        ![
          'connection',
          'transfer-encoding',
          'keep-alive',
          'location',
          'set-cookie',
          'upgrade',
          'proxy-authenticate',
          'trailer'
        ].includes(name)
      ) {
        res.setHeader(name, value)
      }
    }
    await pipeline(reply, res)
  }
  const server = createServer((req, res) => {
    void forward(req, res).catch(() => {
      if (res.headersSent) {
        res.destroy()
      } else if (!res.destroyed) {
        res.writeHead(502).end()
      }
    })
  })
  server.maxConnections = 16
  server.requestTimeout = 60_000
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  server.unref()
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('Could not start the Codex HTTP adapter')
  }
  host = `127.0.0.1:${address.port}`
  return {
    config: {
      'model_providers.orca_api.base_url': `http://${host}`,
      'model_providers.orca_api.auth.command': '/usr/bin/printf',
      'model_providers.orca_api.auth.args': ['local'],
      'model_providers.orca_api.http_headers': { 'X-Orca-Local': token }
    },
    close() {
      if (stopped) {
        return
      }
      stopped = true
      server.close()
      server.closeAllConnections()
    }
  }
}
