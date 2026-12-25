/**
 * H5 Demo v2 — Live Chromium E2E & Visual Verification Harness (Zero External Dependencies)
 * Launches local static HTTP server + Playwright's bundled Chromium via raw CDP over node:net WebSocket.
 * Usage: node h5-demo-v2/tests/browser_e2e.mjs [screenshotDir]
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SCREENSHOT_DIR = process.argv[2] || path.join(__dirname, 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function findChromiumExe() {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  const pwRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    for (const dir of fs.readdirSync(pwRoot)) {
      const exe = path.join(pwRoot, dir, 'chrome-win', 'chrome.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  throw new Error('No Chromium/Chrome/Edge executable found');
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const safeRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
      let fullPath = path.join(rootDir, safeRel);
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()) {
        fullPath = path.join(fullPath, 'index.html');
      }
      if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found: ' + urlPath);
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

/**
 * Minimal zero-dependency RFC 6455 WebSocket client for localhost Chrome DevTools Protocol.
 */
class MiniCdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.socket = null;
    this.buf = Buffer.alloc(0);
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const u = new URL(this.wsUrl);
      const key = crypto.randomBytes(16).toString('base64');
      const socket = net.createConnection({ host: u.hostname, port: Number(u.port) }, () => {
        const req = [
          `GET ${u.pathname}${u.search} HTTP/1.1`,
          `Host: ${u.host}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          '\r\n',
        ].join('\r\n');
        socket.write(req);
      });
      this.socket = socket;
      let upgraded = false;

      socket.on('data', (chunk) => {
        this.buf = Buffer.concat([this.buf, chunk]);
        if (!upgraded) {
          const idx = this.buf.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const headerStr = this.buf.subarray(0, idx).toString('utf8');
          if (!headerStr.includes('101')) {
            reject(new Error('WebSocket upgrade failed: ' + headerStr));
            return;
          }
          this.buf = this.buf.subarray(idx + 4);
          upgraded = true;
          resolve();
        }
        this._drainFrames();
      });
      socket.on('error', reject);
      socket.on('close', () => {
        for (const [, p] of this.pending) p.reject(new Error('CDP socket closed'));
        this.pending.clear();
      });
    });
  }

  _drainFrames() {
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = Number(this.buf.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < offset + maskLen + len) return;
      const payload = Buffer.from(this.buf.subarray(offset + maskLen, offset + maskLen + len));
      if (masked) {
        const mask = this.buf.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = this.buf.subarray(offset + maskLen + len);

      if (opcode === 0x08) {
        this.close();
        return;
      }
      if (opcode === 0x09) {
        this._sendRawFrame(0x0a, payload);
        continue;
      }
      if (opcode === 0x01) {
        const msg = JSON.parse(payload.toString('utf8'));
        if (msg.id && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
          else p.resolve(msg.result);
        } else if (msg.method) {
          const list = this.eventHandlers.get(msg.method) || [];
          for (const fn of list) fn(msg.params);
        }
      }
    }
  }

  _sendRawFrame(opcode, dataBuf) {
    const mask = crypto.randomBytes(4);
    const len = dataBuf.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(6);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | len;
      mask.copy(header, 2);
    } else if (len < 65536) {
      header = Buffer.alloc(8);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
      mask.copy(header, 4);
    } else {
      header = Buffer.alloc(14);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(len), 2);
      mask.copy(header, 10);
    }
    const masked = Buffer.alloc(len);
    for (let i = 0; i < len; i++) masked[i] = dataBuf[i] ^ mask[i & 3];
    this.socket.write(Buffer.concat([header, masked]));
  }

  send(method, params = {}) {
    const id = this.nextId++;
    const payload = Buffer.from(JSON.stringify({ id, method, params }), 'utf8');
    this._sendRawFrame(0x01, payload);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  on(method, fn) {
    if (!this.eventHandlers.has(method)) this.eventHandlers.set(method, []);
    this.eventHandlers.get(method).push(fn);
  }

  close() {
    try { this.socket?.end(); } catch {}
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function httpGetJson(urlStr) {
  return new Promise((resolve, reject) => {
    http.get(urlStr, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

async function run() {
  const { server, port } = await startStaticServer(REPO_ROOT);
  const targetUrl = `http://127.0.0.1:${port}/h5-demo-v2/index.html`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astral-e2e-'));
  const chromeExe = findChromiumExe();

  const chrome = spawn(
    chromeExe,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--window-size=1280,820',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let cdp = null;
  const report = {
    url: targetUrl,
    consoleErrors: [],
    consoleWarnings: [],
    uncaughtExceptions: [],
    failedNetwork: [],
    steps: {},
    screenshots: [],
  };

  try {
    // Wait for DevTools listening port on stderr
    const debugPort = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for Chromium DevTools port')), 12000);
      let stderrBuf = '';
      chrome.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
        const m = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) {
          clearTimeout(timer);
          resolve(Number(m[1]));
        }
      });
      chrome.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited early with code ${code}: ${stderrBuf}`));
      });
    });

    const pages = await httpGetJson(`http://127.0.0.1:${debugPort}/json/list`);
    const pageTarget = pages.find((p) => p.type === 'page') || pages[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('No page target found in Chromium');
    }

    cdp = new MiniCdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 820,
      deviceScaleFactor: 1,
      mobile: false,
    });

    cdp.on('Runtime.consoleAPICalled', (p) => {
      const txt = (p.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ');
      if (p.type === 'error') report.consoleErrors.push(txt);
      else if (p.type === 'warning') report.consoleWarnings.push(txt);
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      const desc = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Unknown exception';
      report.uncaughtExceptions.push(desc);
    });
    cdp.on('Network.responseReceived', (p) => {
      if (p.response.status >= 400) {
        report.failedNetwork.push(`${p.response.status} ${p.response.url}`);
      }
    });

    async function evalJs(expr) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: expr,
        awaitPromise: true,
        returnByValue: true,
      });
      if (res.exceptionDetails) {
        throw new Error('evalJs exception: ' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
      }
      return res.result?.value;
    }

    async function snap(filename, caption) {
      const out = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const filePath = path.join(SCREENSHOT_DIR, filename);
      fs.writeFileSync(filePath, Buffer.from(out.data, 'base64'));
      report.screenshots.push({ path: filePath, caption });
      return filePath;
    }

    async function pressKey(code, key) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0 });
      await sleep(60);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0 });
    }

    async function clickMouse(x, y, button = 'left') {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
      await sleep(50);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
    }

    // ==================== STEP 1: MAIN MENU (FRESH LOAD) ====================
    await cdp.send('Page.navigate', { url: targetUrl });
    await sleep(1200);

    const step1 = await evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button')).map(b => ({ text: b.textContent.trim(), disabled: b.disabled }));
      const title = document.querySelector('.menu-title')?.textContent?.trim() || '';
      const bg = getComputedStyle(document.body).backgroundColor;
      const stats = Array.from(document.querySelectorAll('.menu-stats-strip .riso-badge')).map(e => e.textContent.trim());
      return { title, bg, stats, buttons: btns };
    })()`);
    report.steps.step1_main_menu = step1;
    await snap('e2e_r2_01_main_menu.png', 'Fresh Main Menu sunlit risograph poster screen');

    // ==================== STEP 2A: ASTROLABE SCREEN (20 DISTINCT NODES) ====================
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('秘仪星盘'))?.click()`);
    await sleep(500);
    const step2a = await evalJs(`(() => {
      const nodeGroups = document.querySelectorAll('.astro-node').length;
      const uniqueCircles = new Set(Array.from(document.querySelectorAll('.astro-node circle')).map(c => c.getAttribute('cx') + ',' + c.getAttribute('cy'))).size;
      const sideText = document.querySelector('.astrolabe-side')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      return { nodeGroups, uniqueCircles, sideSnippet: sideText.slice(0, 220) };
    })()`);
    report.steps.step2a_astrolabe = step2a;
    await snap('e2e_r2_02_astrolabe.png', 'Astrolabe 20 distinct radial nodes and inspector panel');

    // ==================== STEP 2B: CODEX, GEM RECIPES & HISTORY (0 CRASH) ====================
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('主菜单'))?.click()`);
    await sleep(300);
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('图鉴与战报'))?.click()`);
    await sleep(350);
    await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('晶石配方谱'))?.click()`);
    await sleep(250);
    const gemRecipeCount = await evalJs(`document.querySelectorAll('.codex-card').length`);
    await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('历史战报'))?.click()`);
    await sleep(350);
    const step2b = await evalJs(`(() => {
      const tabText = Array.from(document.querySelectorAll('.tab-btn')).map(b => b.textContent.trim());
      const codexHtmlLen = document.querySelector('.codex-scroll')?.innerHTML?.length || 0;
      const codexSnippet = document.querySelector('.codex-scroll')?.textContent?.replace(/\\s+/g, ' ').trim().slice(0, 120) || '';
      return { tabText, gemRecipeCount: ${gemRecipeCount}, codexHtmlLen, codexSnippet };
    })()`);
    report.steps.step2b_codex_history = step2b;

    // ==================== STEP 2C: LOBBY SCREEN (HERO SELECT & MERGED PREVIEW) ====================
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('主菜单'))?.click()`);
    await sleep(300);
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('新游戏'))?.click()`);
    await sleep(500);

    // Click second hero (Vick) and verify highlight + live stats + starter deck + mini-grid update!
    await evalJs(`document.querySelectorAll('.hero-card')[1]?.click()`);
    await sleep(350);
    const step2c = await evalJs(`(() => {
      const selectedCards = Array.from(document.querySelectorAll('.hero-card.is-selected')).map(c => c.textContent.replace(/\\s+/g, ' ').trim().slice(0, 26));
      const statRows = Array.from(document.querySelectorAll('.stat-mini-row')).map(r => r.textContent.replace(/\\s+/g, ' ').trim());
      const deckRows = Array.from(document.querySelectorAll('.deck-preview-row')).map(r => r.textContent.replace(/\\s+/g, ' ').trim());
      const hasMiniGrid = Boolean(document.querySelector('.lobby-col svg'));
      const soulSectionText = document.querySelector('.soul-slots-row')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const startBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('确认出战'));
      return { selectedCards, statRows, deckRows, hasMiniGrid, soulSectionText: soulSectionText.slice(0, 120), startDisabled: startBtn?.disabled };
    })()`);
    report.steps.step2c_lobby = step2c;
    await snap('e2e_r2_03_lobby.png', 'Lobby with Vick selected, merged stats, mini-grid, starter deck');

    // Switch back to Astra and start Wave 1!
    await evalJs(`document.querySelectorAll('.hero-card')[0]?.click()`);
    await sleep(250);
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('确认出战'))?.click()`);
    await sleep(2500);

    // ==================== STEP 3: COMBAT VIEW ====================
    const step3 = await evalJs(`(() => {
      const canvas = document.getElementById('field');
      let nonBgPixels = 0;
      if (canvas) {
        const c2 = canvas.getContext('2d');
        const img = c2.getImageData(0, 0, Math.min(canvas.width, 400), Math.min(canvas.height, 300)).data;
        const r0 = img[0], g0 = img[1], b0 = img[2];
        for (let i = 0; i < img.length; i += 16) {
          if (Math.abs(img[i] - r0) + Math.abs(img[i+1] - g0) + Math.abs(img[i+2] - b0) > 25) nonBgPixels++;
        }
      }
      const hudTop = document.querySelector('.combat-hud-top')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const slotCards = Array.from(document.querySelectorAll('.slot-card')).map(s => s.textContent.replace(/\\s+/g, ' ').trim());
      const hasBottomReady = Boolean(document.querySelector('.slot-card.is-bottom-fire, .slot-card.is-bottom'));
      const waiting = document.querySelector('.queue-strip')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const bagSummary = document.querySelector('.combat-bag-section')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const miniBagSvgRects = document.querySelectorAll('.combat-bag-section svg rect').length;
      const stackHeader = document.querySelector('.combat-stack-section .side-card-head')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      return { canvasW: canvas?.width, canvasH: canvas?.height, nonBgPixels, hudTop, stackHeader, slotCardsCount: slotCards.length, hasBottomReady, slotCards, waiting, bagSummary, miniBagSvgRects };
    })()`);
    report.steps.step3_combat = step3;
    await snap('e2e_r2_04_combat.png', 'Live Combat canvas, read-only bag, and Bottom-First charge slots');

    // ==================== STEP 4: PLAY WAVE 1 AT 2x UNTIL PORTAL OPEN -> INTERWAVE ====================
    await evalJs(`Array.from(document.querySelectorAll('.combat-controls button')).find(b => b.textContent.includes('×'))?.click()`);
    await sleep(100);
    await evalJs(`Array.from(document.querySelectorAll('.combat-controls button')).find(b => b.textContent.includes('×'))?.click()`);

    let enteredInterwave = false;
    let portalOpenedSeen = false;
    for (let sec = 0; sec < 60; sec++) {
      await sleep(1000);
      const check = await evalJs(`(() => {
        if (document.querySelector('.iw-screen')) return { screen: 'interwave' };
        if (document.querySelector('.settlement-scroll')) return { screen: 'settlement' };
        const goal = document.querySelector('.hud-wave-block')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
        return { screen: 'combat', goal };
      })()`);
      if (check.screen === 'interwave') {
        enteredInterwave = true;
        break;
      }
      if (check.screen === 'settlement') {
        report.steps.step4_note = 'Died or settled during Wave 1 auto-play';
        break;
      }
      if (check.goal.includes('传送门已开启')) {
        portalOpenedSeen = true;
        await pressKey('KeyF', 'f');
      }
    }

    report.steps.step4_wave1_transition = { portalOpenedSeen, enteredInterwave };

    if (enteredInterwave) {
      await sleep(500);
      const step4b = await evalJs(`(() => {
        const topbar = document.querySelector('.iw-topbar')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
        const bpBoard = document.querySelector('.grid-board[data-loc="backpack"]');
        const stashBoard = document.querySelector('.grid-board[data-loc="stash"]');
        const shopBoard = document.querySelector('.grid-board[data-loc="merchant"]');
        const gridMetrics = {
          bp: bpBoard ? { cols: getComputedStyle(bpBoard).gridTemplateColumns.split(' ').length, rows: getComputedStyle(bpBoard).gridTemplateRows.split(' ').length, items: bpBoard.querySelectorAll('.grid-item-piece').length, locked: bpBoard.querySelectorAll('.grid-cell.is-locked').length } : null,
          stash: stashBoard ? { cols: getComputedStyle(stashBoard).gridTemplateColumns.split(' ').length, rows: getComputedStyle(stashBoard).gridTemplateRows.split(' ').length, items: stashBoard.querySelectorAll('.grid-item-piece').length } : null,
          shop: shopBoard ? { cols: getComputedStyle(shopBoard).gridTemplateColumns.split(' ').length, rows: getComputedStyle(shopBoard).gridTemplateRows.split(' ').length, items: shopBoard.querySelectorAll('.grid-item-piece').length } : null,
        };
        const lootRows = Array.from(document.querySelectorAll('.loot-row')).map(r => r.textContent.replace(/\\s+/g, ' ').trim());
        const lootOverlayVisible = Boolean(document.querySelector('.loot-overlay'));
        const nextWaveBtnText = Array.from(document.querySelectorAll('.iw-bottom-bar button')).find(b => b.textContent.includes('开始第'))?.textContent?.trim() || '';
        const toastTop = document.querySelector('.toast-layer') ? parseFloat(getComputedStyle(document.querySelector('.toast-layer')).top) : null;
        return { topbar, gridMetrics, lootOverlayVisible, lootRows, nextWaveBtnText, toastTop };
      })()`);
      report.steps.step4b_interwave_initial = step4b;
      await snap('e2e_r2_05_interwave.png', 'Wave 1 Interwave Workbench grids, merchant offers, and loot overlay');

      // Test Tab toggle hide/show loot overlay
      await pressKey('Tab', 'Tab');
      await sleep(250);
      const lootVisibleAfterTabHide = await evalJs(`Boolean(document.querySelector('.loot-overlay'))`);
      await pressKey('Tab', 'Tab');
      await sleep(250);
      const lootVisibleAfterTabShow = await evalJs(`Boolean(document.querySelector('.loot-overlay'))`);

      // Claim the free skill 3-pick-1 card from loot overlay!
      await evalJs(`Array.from(document.querySelectorAll('.loot-row button')).find(b => b.textContent.includes('展开选卡'))?.click()`);
      await sleep(300);
      const freePickCardsCount = await evalJs(`document.querySelectorAll('.pick-card').length`);
      await evalJs(`document.querySelector('.pick-card')?.click()`);
      await sleep(300);

      // Hide any remaining loot overlay so we can interact with backpack & stash
      if (await evalJs(`Boolean(document.querySelector('.loot-overlay'))`)) {
        await pressKey('Tab', 'Tab');
        await sleep(250);
      }

      // Test drag + rotate (KeyR) of first backpack item into stash (or another unlocked cell)
      const dragInfo = await evalJs(`(() => {
        const piece = document.querySelector('.grid-board[data-loc="backpack"] .grid-item-piece');
        const stashCell = document.querySelector('.grid-board[data-loc="stash"] .grid-cell[data-x="0"][data-y="0"]');
        if (!piece || !stashCell) return null;
        const pr = piece.getBoundingClientRect();
        const sr = stashCell.getBoundingClientRect();
        return {
          itemId: piece.dataset.itemId,
          px: Math.round(pr.left + pr.width / 2),
          py: Math.round(pr.top + pr.height / 2),
          sx: Math.round(sr.left + sr.width / 2),
          sy: Math.round(sr.top + sr.height / 2),
        };
      })()`);

      let dragRotateResult = { attempted: false };
      if (dragInfo) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragInfo.px, y: dragInfo.py });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragInfo.px, y: dragInfo.py, button: 'left', clickCount: 1 });
        await sleep(80);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragInfo.sx, y: dragInfo.sy, buttons: 1 });
        await sleep(80);
        await pressKey('KeyR', 'r');
        await sleep(80);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragInfo.sx, y: dragInfo.sy, button: 'left', clickCount: 1 });
        await sleep(300);
        const afterDrag = await evalJs(`(() => ({
          bpItems: document.querySelectorAll('.grid-board[data-loc="backpack"] .grid-item-piece').length,
          stashItems: document.querySelectorAll('.grid-board[data-loc="stash"] .grid-item-piece').length,
          undoEnabled: !Array.from(document.querySelectorAll('.iw-bag-toolbar button')).find(b => b.textContent.includes('撤销'))?.disabled,
        }))()`);
        dragRotateResult = { attempted: true, ...afterDrag };
        // Undo move so hero keeps weapon equipped for Wave 2!
        await evalJs(`Array.from(document.querySelectorAll('.iw-bag-toolbar button')).find(b => b.textContent.includes('撤销'))?.click()`);
        await sleep(250);
      }

      // Open Book Shelf tab, buy white-tier skill book (if affordable), pick a card!
      await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('五阶书架'))?.click()`);
      await sleep(300);
      const bookShelfBefore = await evalJs(`Array.from(document.querySelectorAll('.book-row')).map(r => r.textContent.replace(/\\s+/g, ' ').trim())`);
      await snap('e2e_r2_05b_interwave_books.png', 'Interwave 8x6 backpack, 4x2 stash, and active 5-tier Book Shelf');

      const boughtBook = await evalJs(`(() => {
        const buyBtn = document.querySelector('.book-row button:not([disabled])');
        if (!buyBtn) return false;
        buyBtn.click();
        return true;
      })()`);
      await sleep(350);
      const bookPickCards = await evalJs(`document.querySelectorAll('.pick-card').length`);
      if (bookPickCards > 0) {
        await evalJs(`document.querySelector('.pick-card')?.click()`);
        await sleep(300);
      }

      // Check gem sockets panel presence & attempt gem inlay if any gem exists in merchant shop
      const gemSocketInfo = await evalJs(`(() => {
        const sockets = Array.from(document.querySelectorAll('.gem-slot-card')).map(s => s.textContent.replace(/\\s+/g, ' ').trim());
        const skillsBtnText = Array.from(document.querySelectorAll('.iw-bottom-bar button')).find(b => b.textContent.includes('技能与统计'))?.textContent?.trim() || '';
        return { socketsCount: sockets.length, sockets, skillsBtnText };
      })()`);

      report.steps.step4c_interwave_actions = {
        lootVisibleAfterTabHide,
        lootVisibleAfterTabShow,
        freePickCardsCount,
        dragRotateResult,
        bookShelfBefore,
        boughtBook,
        bookPickCards,
        gemSocketInfo,
      };

      // Start Wave 2!
      await evalJs(`Array.from(document.querySelectorAll('.iw-bottom-bar button')).find(b => b.textContent.includes('开始第'))?.click()`);
      await sleep(300);
      // Confirm unclaimed loot dialog if any remaining loot entry triggered modal
      await evalJs(`Array.from(document.querySelectorAll('.modal-dialog button')).find(b => b.textContent.includes('直接开战') || b.textContent.includes('继续开战') || b.textContent.includes('确认'))?.click()`);
      await sleep(1500);
      const wave2Hud = await evalJs(`document.querySelector('.combat-hud-top')?.textContent?.replace(/\\s+/g, ' ').trim() || ''`);
      report.steps.step4d_wave2_started = {
        inCombat: await evalJs(`Boolean(document.querySelector('.combat-screen'))`),
        wave2Hud,
      };
      await snap('e2e_r2_05c_wave2_combat.png', 'Wave 2 combat started with updated HUD and skills');

      // ==================== STEP 5: RELOAD PAGE -> CHECK CONTINUE CHECKPOINT & RESUME ====================
      await cdp.send('Page.reload', { ignoreCache: true });
      await sleep(1200);
      const step5 = await evalJs(`(() => {
        const continueBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('继续游戏'));
        const hint = document.querySelector('.menu-continue-hint')?.textContent?.trim() || '';
        const stats = Array.from(document.querySelectorAll('.menu-stats-strip .riso-badge')).map(e => e.textContent.trim());
        const lsKeys = Object.keys(localStorage).filter(k => k.includes('astral'));
        return { continueText: continueBtn?.textContent?.trim(), continueDisabled: continueBtn?.disabled, hint, stats, lsKeys };
      })()`);
      report.steps.step5_reload_checkpoint = step5;
      await snap('e2e_r2_06_reload_main_menu.png', 'Reloaded Main Menu showing enabled Continue Wave 1 checkpoint');

      // Click Continue to verify checkpoint resume into Wave 1 Interwave!
      await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('继续游戏'))?.click()`);
      await sleep(600);
      const resumedCheck = await evalJs(`(() => ({
        inInterwave: Boolean(document.querySelector('.iw-screen')),
        topbar: document.querySelector('.iw-topbar')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
      }))()`);
      report.steps.step5b_resumed_interwave = resumedCheck;
    }

    // ==================== STEP 6: ABANDON RESUMED WAVE 1 RUN -> VERIFY SETTLEMENT & TOMBSTONE ====================
    if (await evalJs(`Boolean(document.querySelector('.iw-screen'))`)) {
      await evalJs(`Array.from(document.querySelectorAll('.iw-topbar button')).find(b => b.textContent.trim() === '菜单')?.click()`);
      await sleep(300);
      await evalJs(`Array.from(document.querySelectorAll('.modal-dialog button')).find(b => b.textContent.includes('放弃本局'))?.click()`);
      await sleep(300);
      await evalJs(`Array.from(document.querySelectorAll('.modal-dialog button')).find(b => b.textContent.includes('确认放弃'))?.click()`);
      await sleep(600);
    }

    const step6 = await evalJs(`(() => {
      const settlementText = document.querySelector('.settlement-card')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const dustFormula = document.querySelector('.dust-formula-box')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const btns = Array.from(document.querySelectorAll('.settlement-actions button')).map(b => b.textContent.trim());
      return { settlementSnippet: settlementText.slice(0, 380), dustFormula, btns };
    })()`);
    report.steps.step6_settlement = step6;
    await snap('e2e_r2_07_settlement.png', 'Settlement report with hero name, Wave 1 kills, and Stardust');

    // Return to Main Menu -> confirm Continue disabled (tombstone cleared) & Stardust updated!
    await evalJs(`Array.from(document.querySelectorAll('.settlement-actions button')).find(b => b.textContent.includes('返回主菜单'))?.click()`);
    await sleep(500);
    const afterReturn = await evalJs(`(() => {
      const continueBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('继续游戏'));
      const stats = Array.from(document.querySelectorAll('.menu-stats-strip .riso-badge')).map(e => e.textContent.trim());
      return { continueText: continueBtn?.textContent?.trim(), continueDisabled: continueBtn?.disabled, stats };
    })()`);
    report.steps.step6_after_return_menu = afterReturn;

    // ==================== STEP 7: ASTROLABE LIVE UPGRADE + CODEX HISTORY RECORD ====================
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('秘仪星盘'))?.click()`);
    await sleep(400);
    const astroBefore = await evalJs(`document.querySelector('.topbar .riso-badge-dust')?.textContent?.trim() || ''`);
    await evalJs(`Array.from(document.querySelectorAll('.astrolabe-side button')).find(b => b.textContent.includes('升级') && !b.disabled)?.click()`);
    await sleep(350);
    const astroAfter = await evalJs(`(() => ({
      dustText: document.querySelector('.topbar .riso-badge-dust')?.textContent?.trim() || '',
      sideText: document.querySelector('.astrolabe-side')?.textContent?.replace(/\\s+/g, ' ').trim().slice(0, 220) || '',
    }))()`);
    report.steps.step7_astrolabe_upgrade = { astroBefore, ...astroAfter };
    await snap('e2e_r2_08_astrolabe_upgraded.png', 'Astrolabe after upgrading Ring-1 node with earned Stardust');

    // Check Codex History now shows 1 settled run cleanly!
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('主菜单'))?.click()`);
    await sleep(300);
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('图鉴与战报'))?.click()`);
    await sleep(300);
    await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('历史战报'))?.click()`);
    await sleep(350);
    const historyCheck = await evalJs(`(() => ({
      tabLabel: Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('历史战报'))?.textContent?.trim() || '',
      rowsCount: document.querySelectorAll('.history-row').length,
      firstRow: document.querySelector('.history-row')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
    }))()`);
    report.steps.step7b_codex_history_populated = historyCheck;
  } finally {
    cdp?.close();
    try { chrome.kill('SIGKILL'); } catch {}
    server.close();
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  console.log(JSON.stringify(report, null, 2));
}

run().catch((err) => {
  console.error('E2E_FATAL:', err);
  process.exit(1);
});
