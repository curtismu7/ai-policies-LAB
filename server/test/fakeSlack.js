// A FAKE Slack for tests: the Web API subset the lab uses (apps.connections.open, auth.test, chat.postMessage, chat.update) over HTTP, and a minimal RFC 6455 websocket
// server for Socket Mode, both on 127.0.0.1. It proves the lab's Real code path end to end WITHOUT Slack; it proves nothing about the real service. The tokens here are
// obviously fake strings that cannot match a real token pattern.
import http from 'node:http';
import crypto from 'node:crypto';

export const FAKE_BOT = 'xoxb-FAKE-TEST-ONLY-not-a-token';
export const FAKE_APP = 'xapp-FAKE-TEST-ONLY-not-a-token';
export const FAKE_CHANNEL = 'CFAKETEST01';
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(text) {
  const p = Buffer.from(text, 'utf8'); const n = p.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x81, 127]), Buffer.alloc(8)]);
  if (n >= 65536) head.writeBigUInt64BE(BigInt(n), 2);
  return Buffer.concat([head, p]);
}

// Parses client frames (always masked). Returns decoded text messages and leaves the remainder in `rest`.
function parseFrames(buf) {
  const out = []; let o = 0;
  while (buf.length - o >= 2) {
    const b0 = buf[o]; const b1 = buf[o + 1]; const op = b0 & 15; let len = b1 & 127; let p = o + 2;
    if (len === 126) { if (buf.length - p < 2) break; len = buf.readUInt16BE(p); p += 2; } else if (len === 127) { if (buf.length - p < 8) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    const masked = (b1 & 128) !== 0; if (buf.length - p < len + (masked ? 4 : 0)) break;
    const mask = masked ? buf.subarray(p, p + 4) : null; if (masked) p += 4;
    const data = Buffer.from(buf.subarray(p, p + len)); if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
    out.push({ op, text: op === 1 ? data.toString('utf8') : '' }); o = p + len;
  }
  return { out, rest: buf.subarray(o) };
}

export async function startFakeSlack({ botToken = FAKE_BOT, appToken = FAKE_APP, channel = FAKE_CHANNEL, hello = true, closeAfterHello = false } = {}) {
  const state = { calls: [], messages: [], acks: [], sockets: new Set(), fail: new Map(), wsUrlOverride: null, helloOn: hello, ticket: 'FAKE-TICKET-TEST' };
  let ts = 0;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const method = new URL(req.url, 'http://x').pathname.replace(/^\/api\//, '');
      const auth = req.headers.authorization === `Bearer ${botToken}` ? 'bot' : req.headers.authorization === `Bearer ${appToken}` ? 'app' : 'bad';
      let body = {}; try { body = raw && req.headers['content-type']?.includes('json') ? JSON.parse(raw) : {}; } catch { body = {}; }
      state.calls.push({ method, auth, body, contentType: req.headers['content-type'] });
      const json = (obj, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
      const failure = state.fail.get(method);
      if (failure) { if (failure.once) state.fail.delete(method); if (failure.status) return json(failure.body ?? {}, failure.status, failure.headers); if (failure.hang) return undefined; if (failure.error) return json({ ok: false, error: failure.error }); }
      if (failure?.delayMs) return setTimeout(respond, failure.delayMs);
      return respond();
      function respond() {
      const needs = method === 'apps.connections.open' ? 'app' : 'bot';
      if (auth !== needs) return json({ ok: false, error: 'invalid_auth' });
      if (method === 'apps.connections.open') return json({ ok: true, url: state.wsUrlOverride ?? `ws://127.0.0.1:${server.address().port}/link?ticket=${state.ticket}` });
      if (method === 'auth.test') return json({ ok: true });
      if (method === 'chat.postMessage') {
        if (body.channel !== channel) return json({ ok: false, error: 'channel_not_found' });
        const m = { channel, ts: `1780000001.${String(++ts).padStart(6, '0')}`, text: body.text, blocks: body.blocks, edits: 0 };
        state.messages.push(m); return json({ ok: true, channel: m.channel, ts: m.ts });
      }
      if (method === 'chat.update') {
        const m = state.messages.find((x) => x.channel === body.channel && x.ts === body.ts);
        if (!m) return json({ ok: false, error: 'message_not_found' });
        m.text = body.text; m.blocks = body.blocks; m.edits += 1; return json({ ok: true });
      }
      return json({ ok: false, error: 'unknown_method' });
      }
    });
  });
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://x');
    if (url.searchParams.get('ticket') !== state.ticket) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    state.sockets.add(socket);
    let buf = Buffer.alloc(0);
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]); const { out, rest } = parseFrames(buf); buf = Buffer.from(rest);
      for (const f of out) {
        if (f.op === 8) { try { socket.end(Buffer.from([0x88, 0])); } catch { /* closed */ } } else if (f.op === 1) { try { state.acks.push(JSON.parse(f.text)); } catch { /* not json */ } }
      }
    });
    socket.on('close', () => state.sockets.delete(socket));
    socket.on('error', () => state.sockets.delete(socket));
    if (state.helloOn) socket.write(frame(JSON.stringify({ type: 'hello', num_connections: 1 })));
    if (closeAfterHello) setTimeout(() => socket.destroy(), 20);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  let n = 0;
  return {
    port, state, apiBase: `http://127.0.0.1:${port}/api/`, channel,
    // push a Socket Mode envelope to every connected socket
    sendRaw(text) { for (const s of state.sockets) s.write(frame(text)); },
    interactive(payload, envelopeId) { const id = envelopeId ?? `env-${++n}`; this.sendRaw(JSON.stringify({ type: 'interactive', envelope_id: id, payload, accepts_response_payload: false })); return id; },
    // the button click Slack would send for a message the lab posted
    click(msg, { user, action = 'aip_approve', mutateValue } = {}) {
      const btn = msg.blocks.find((b) => b.type === 'actions').elements.find((e) => e.action_id === action);
      return this.interactive({ type: 'block_actions', user: { id: user }, channel: { id: msg.channel }, container: { message_ts: msg.ts }, actions: [{ action_id: action, value: mutateValue ? mutateValue(btn.value) : btn.value }] });
    },
    dropSockets() { for (const s of state.sockets) s.destroy(); },
    async close() { for (const s of state.sockets) s.destroy(); server.closeAllConnections(); await new Promise((r) => server.close(r)); },
  };
}
