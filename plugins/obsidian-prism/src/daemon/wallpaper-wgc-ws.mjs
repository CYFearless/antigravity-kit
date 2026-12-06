// Obsidian Prism — 零依赖最小 RFC 6455 127.0.0.1 回环 WebSocket 客户端（仅用于本机 WGC 桥通信）
import crypto from 'node:crypto';
import http from 'node:http';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const DEFAULT_WS_CONNECT_TIMEOUT_MS = 5000;
const MAX_WS_FRAME_BYTES = 16 * 1024 * 1024;

const clampInt = (val, min, max, fb) => (Number.isFinite(Number(val)) ? Math.max(min, Math.min(max, Math.round(Number(val)))) : fb);

function encodeClientWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf || ''), 'utf8');
  const len = payload.length, mask = crypto.randomBytes(4);
  let header;
  if (len < 126) header = Buffer.from([0x80 | (opcode & 0x0f), 0x80 | len]);
  else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4); header[0] = 0x80 | (opcode & 0x0f); header[1] = 0x80 | 126; header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10); header[0] = 0x80 | (opcode & 0x0f); header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(len), 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i += 1) masked[i] = payload[i] ^ mask[i & 3];
  return Buffer.concat([header, mask, masked]);
}

/** 零依赖最小 RFC 6455 127.0.0.1 回环 WebSocket 客户端（仅用于与本机 WGC 桥通信）。 */
export function connectLoopbackWebSocket(urlStr, handlers = {}, opts = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(String(urlStr || '')); } catch { reject(new Error('invalid_ws_url')); return; }
    const port = Number(parsed.port);
    if (parsed.protocol !== 'ws:' || parsed.hostname !== '127.0.0.1' || !Number.isInteger(port) || port < 1 || port > 65535) {
      reject(new Error('non_loopback_ws_url')); return;
    }
    const wsKey = crypto.randomBytes(16).toString('base64');
    const expectedAccept = crypto.createHash('sha1').update(`${wsKey}${WS_GUID}`).digest('base64');
    const connectTimeoutMs = clampInt(opts.connectTimeoutMs, 200, 30000, DEFAULT_WS_CONNECT_TIMEOUT_MS);
    let settled = false, closed = false, socket = null, rxBuf = Buffer.alloc(0), fragOpcode = 0, fragChunks = [];

    const req = http.request({
      host: '127.0.0.1', port, method: 'GET', path: `${parsed.pathname || '/'}${parsed.search || ''}`,
      headers: {
        Host: `127.0.0.1:${port}`, Upgrade: 'websocket', Connection: 'Upgrade',
        'Sec-WebSocket-Key': wsKey, 'Sec-WebSocket-Version': '13', Origin: `http://127.0.0.1:${port}`,
      },
    });
    const timer = setTimeout(() => {
      if (settled) return; settled = true; try { req.destroy(); } catch {} reject(new Error('ws_connect_timeout'));
    }, connectTimeoutMs);
    const clearTimer = () => { try { clearTimeout(timer); } catch {} };

    const closeSocket = (code = 1000) => {
      if (closed) return; closed = true;
      if (socket && !socket.destroyed) {
        try { const p = Buffer.allocUnsafe(2); p.writeUInt16BE(code, 0); socket.write(encodeClientWsFrame(0x8, p)); } catch {}
        try { socket.end(); } catch {}
        try { socket.destroy(); } catch {}
      }
    };
    const sendRaw = (opcode, data) => {
      if (closed || !socket || socket.destroyed) return false;
      try { socket.write(encodeClientWsFrame(opcode, data)); return true; } catch { return false; }
    };
    const client = {
      send: (data) => sendRaw(0x1, typeof data === 'string' ? data : JSON.stringify(data)),
      sendJson: (obj) => sendRaw(0x1, JSON.stringify(obj)),
      close: closeSocket, isClosed: () => closed,
    };
    const dispatchPayload = (opcode, payload) => {
      if (opcode === 0x1) {
        const text = payload.toString('utf8');
        if (typeof handlers.onMessage === 'function') { try { handlers.onMessage(text); } catch {} }
        else if (typeof handlers.onJson === 'function') { try { handlers.onJson(JSON.parse(text)); } catch {} }
      } else if (opcode === 0x2) { try { handlers.onBinary?.(payload); } catch {} }
      else if (opcode === 0x9) sendRaw(0xA, payload);
      else if (opcode === 0x8) closeSocket(1000);
    };
    const drainFrames = () => {
      while (rxBuf.length >= 2) {
        const b0 = rxBuf[0], b1 = rxBuf[1], fin = (b0 & 0x80) !== 0, opcode = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f, offset = 2;
        if (payloadLen === 126) { if (rxBuf.length < 4) return; payloadLen = rxBuf.readUInt16BE(2); offset = 4; }
        else if (payloadLen === 127) {
          if (rxBuf.length < 10) return;
          const bigLen = rxBuf.readBigUInt64BE(2);
          if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) { closeSocket(1009); return; }
          payloadLen = Number(bigLen); offset = 10;
        }
        if (payloadLen > MAX_WS_FRAME_BYTES) { closeSocket(1009); return; }
        const maskLen = masked ? 4 : 0;
        if (rxBuf.length < offset + maskLen + payloadLen) return;
        let payload = rxBuf.subarray(offset + maskLen, offset + maskLen + payloadLen);
        if (masked) {
          const maskKey = rxBuf.subarray(offset, offset + 4), unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i += 1) unmasked[i] = payload[i] ^ maskKey[i & 3];
          payload = unmasked;
        } else payload = Buffer.from(payload);
        rxBuf = rxBuf.subarray(offset + maskLen + payloadLen);
        if (opcode >= 0x8) { dispatchPayload(opcode, payload); continue; }
        if (opcode !== 0x0) { if (fin) dispatchPayload(opcode, payload); else { fragOpcode = opcode; fragChunks = [payload]; } }
        else if (fragOpcode !== 0) {
          fragChunks.push(payload);
          if (fin) { const full = Buffer.concat(fragChunks), op = fragOpcode; fragOpcode = 0; fragChunks = []; dispatchPayload(op, full); }
        }
      }
    };

    req.on('upgrade', (res, sock, head) => {
      clearTimer();
      const accept = String(res.headers?.['sec-websocket-accept'] || '').trim();
      if (res.statusCode !== 101 || accept !== expectedAccept) {
        try { sock.destroy(); } catch {}
        if (!settled) { settled = true; reject(new Error('ws_handshake_failed')); }
        return;
      }
      socket = sock;
      sock.on('data', (chunk) => { if (closed) return; rxBuf = rxBuf.length > 0 ? Buffer.concat([rxBuf, chunk]) : Buffer.from(chunk); drainFrames(); });
      sock.on('error', (err) => { if (!closed) { closed = true; try { handlers.onError?.(err); } catch {} } });
      sock.on('close', () => { const wasClosed = closed; closed = true; if (!wasClosed) { try { handlers.onClose?.(); } catch {} } });
      if (head && head.length > 0) { rxBuf = Buffer.from(head); drainFrames(); }
      if (!settled) { settled = true; try { handlers.onOpen?.(client); } catch {} resolve(client); }
    });
    req.on('response', (res) => { clearTimer(); res.resume?.(); if (!settled) { settled = true; reject(new Error(`ws_unexpected_http_${res.statusCode || 0}`)); } });
    req.on('error', (err) => { clearTimer(); if (!settled) { settled = true; reject(err); } });
    req.end();
  });
}

export function sendWsMessage(ws, payload) {
  if (!ws) return false;
  if (typeof ws.sendJson === 'function') return ws.sendJson(payload) !== false;
  if (typeof ws.send === 'function') { ws.send(JSON.stringify(payload)); return true; }
  return false;
}
