// Standalone loopback CDP /json/version probe helper (eliminates inline node -e AV heuristics).
'use strict';

const http = require('node:http');

function isAntigravityCdpVersionInfo(info, port) {
  if (!info || typeof info !== 'object') return false;
  const browserSig = `${String(info.Browser || '')} ${String(info['User-Agent'] || '')}`;
  if (/\bEdg\//i.test(browserSig) && !/\bAntigravity\b/i.test(browserSig)) {
    return false;
  }
  const wsUrl = typeof info.webSocketDebuggerUrl === 'string' ? info.webSocketDebuggerUrl.trim() : '';
  if (!wsUrl) return false;
  try {
    const parsed = new URL(wsUrl);
    const hostOk = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
    const portNum = parsed.port ? Number(parsed.port) : 80;
    return parsed.protocol === 'ws:' && hostOk && portNum === port && parsed.pathname.startsWith('/devtools/browser/');
  } catch {
    return false;
  }
}

function probeCdpPort(port, timeoutMs = 1000) {
  const p = Number(port);
  if (!Number.isInteger(p) || p < 1 || p > 65535) return Promise.resolve(false);
  const clampedTimeout = Math.max(200, Math.min(4000, Number(timeoutMs) || 1000));
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      resolve(Boolean(ok));
    };
    let req;
    try {
      req = http.get(
        { host: '127.0.0.1', port: p, path: '/json/version', timeout: clampedTimeout },
        (res) => {
          if (res.statusCode !== 200) {
            try { res.resume(); } catch {}
            finish(false);
            return;
          }
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            body += chunk;
            if (body.length > 65536) {
              try { req.destroy(); } catch {}
              finish(false);
            }
          });
          res.on('end', () => {
            try {
              finish(isAntigravityCdpVersionInfo(JSON.parse(body), p));
            } catch {
              finish(false);
            }
          });
          res.on('error', () => finish(false));
        }
      );
      req.on('timeout', () => {
        try { req.destroy(); } catch {}
        finish(false);
      });
      req.on('error', () => finish(false));
    } catch {
      finish(false);
    }
  });
}

if (require.main === module) {
  const portArg = Number(process.argv[2]);
  const timeoutArg = Number(process.argv[3]) || 1000;
  probeCdpPort(portArg, timeoutArg).then((ok) => {
    process.exit(ok ? 0 : 1);
  });
}

module.exports = {
  isAntigravityCdpVersionInfo,
  probeCdpPort,
};
