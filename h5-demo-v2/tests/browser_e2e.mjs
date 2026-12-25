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
    await snap('e2e_01_main_menu.png', 'Fresh Main Menu sunlit risograph poster screen');

    // ==================== STEP 2A: ASTROLABE SCREEN ====================
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('秘仪星盘'))?.click()`);
    await sleep(500);
    const step2a = await evalJs(`(() => {
      const nodeTexts = Array.from(document.querySelectorAll('.astrolabe-svg text')).map(t => t.textContent.trim());
      const nodeGroups = document.querySelectorAll('.astro-node').length;
      const sideText = document.querySelector('.astrolabe-side')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const uniqueCircles = new Set(Array.from(document.querySelectorAll('.astro-node circle')).map(c => c.getAttribute('cx') + ',' + c.getAttribute('cy'))).size;
      return { nodeGroups, uniqueCircles, sampleTexts: nodeTexts.slice(0, 12), sideSnippet: sideText.slice(0, 200) };
    })()`);
    report.steps.step2a_astrolabe = step2a;
    await snap('e2e_02_astrolabe.png', 'Astrolabe screen showing collapsed undefined node coordinates');

    // ==================== STEP 2B: CODEX & HISTORY SCREEN ====================
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('主菜单'))?.click()`);
    await sleep(300);
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('图鉴与战报'))?.click()`);
    await sleep(350);
    // Test clicking History tab to see if history.filter throws!
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('历史战报'))?.click()`);
    await sleep(350);
    const step2b = await evalJs(`(() => {
      const tabText = Array.from(document.querySelectorAll('.tab-btn')).map(b => b.textContent.trim());
      const codexHtmlLen = document.querySelector('.codex-scroll')?.innerHTML?.length || 0;
      return { tabText, codexHtmlLen };
    })()`);
    report.steps.step2b_codex_history = step2b;

    // ==================== STEP 2C: LOBBY SCREEN ====================
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('主菜单'))?.click()`);
    await sleep(300);
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('新游戏'))?.click()`);
    await sleep(500);

    // Click second hero (Vick) to test whether hero selection visual highlight updates!
    await evalJs(`document.querySelectorAll('.hero-card')[1]?.click()`);
    await sleep(300);
    const step2c = await evalJs(`(() => {
      const selectedCards = Array.from(document.querySelectorAll('.hero-card.is-selected')).map(c => c.textContent.trim().slice(0, 20));
      const statRows = Array.from(document.querySelectorAll('.stat-mini-row')).map(r => r.textContent.trim());
      const deckRows = Array.from(document.querySelectorAll('.deck-preview-row')).map(r => r.textContent.trim());
      const hasMiniGrid = Boolean(document.querySelector('.lobby-col svg'));
      const startBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('确认出战'));
      return { selectedCards, statRows, deckRows, hasMiniGrid, startDisabled: startBtn?.disabled };
    })()`);
    report.steps.step2c_lobby = step2c;
    await snap('e2e_03_lobby.png', 'Lobby screen after clicking hero Vick showing selection/grid state');

    // Select Astra back and start run!
    await evalJs(`document.querySelectorAll('.hero-card')[0]?.click()`);
    await sleep(200);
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
      const waiting = document.querySelector('.queue-strip')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const bagSummary = document.querySelector('.combat-bag-section')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const stackHeader = document.querySelector('.combat-stack-section .side-card-head')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      return { canvasW: canvas?.width, canvasH: canvas?.height, nonBgPixels, hudTop, stackHeader, slotCardsCount: slotCards.length, slotCards, waiting, bagSummary };
    })()`);
    report.steps.step3_combat = step3;
    await snap('e2e_04_combat.png', 'Live Combat canvas and right-hand read-only HUD state');

    // ==================== STEP 4: PLAY WAVE 1 AT 2x UNTIL PORTAL OPEN -> INTERWAVE ====================
    // Click speed button twice to reach 2x (actually 4x due to speed^2 bug!) to clear Wave 1 quickly
    await evalJs(`Array.from(document.querySelectorAll('.combat-controls button')).find(b => b.textContent.includes('×'))?.click()`);
    await sleep(100);
    await evalJs(`Array.from(document.querySelectorAll('.combat-controls button')).find(b => b.textContent.includes('×'))?.click()`);

    let enteredInterwave = false;
    let portalOpenedSeen = false;
    for (let sec = 0; sec < 35; sec++) {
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
        // Move/press F repeatedly until auto-move brings player into central 64px portal circle
        await pressKey('KeyF', 'f');
      }
    }

    report.steps.step4_wave1_transition = { portalOpenedSeen, enteredInterwave };

    if (enteredInterwave) {
      await sleep(500);
      const step4b = await evalJs(`(() => {
        const topbar = document.querySelector('.iw-topbar')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
        const bpItems = document.querySelectorAll('.grid-board[data-loc="backpack"] .grid-item-piece').length;
        const bpLocked = document.querySelectorAll('.grid-board[data-loc="backpack"] .grid-cell.is-locked').length;
        const shopItems = document.querySelectorAll('.grid-board[data-loc="merchant"] .grid-item-piece').length;
        const lootRows = Array.from(document.querySelectorAll('.loot-row')).map(r => r.textContent.replace(/\\s+/g, ' ').trim());
        const lootOverlayVisible = Boolean(document.querySelector('.loot-overlay'));
        const bookTabBtn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('五阶书架'));
        return { topbar, bpItems, bpLocked, shopItems, lootOverlayVisible, lootRows, hasBookTab: Boolean(bookTabBtn) };
      })()`);
      report.steps.step4b_interwave_initial = step4b;
      await snap('e2e_05_interwave.png', 'Wave 1 Interwave Workbench and Loot Overlay state');

      // Test Tab toggle loot overlay & inspect book shelf tab
      await pressKey('Tab', 'Tab');
      await sleep(300);
      const lootVisibleAfterTab = await evalJs(`Boolean(document.querySelector('.loot-overlay'))`);
      await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('五阶书架'))?.click()`);
      await sleep(300);
      const bookShelfSummary = await evalJs(`Array.from(document.querySelectorAll('.book-row')).map(r => r.textContent.replace(/\\s+/g, ' ').trim())`);
      report.steps.step4c_interwave_controls = { lootVisibleAfterTab, bookShelfSummary };
      await snap('e2e_05b_interwave_books.png', 'Interwave Workbench after hiding loot overlay and opening Book Shelf');

      // ==================== STEP 5: RELOAD PAGE -> CHECK CONTINUE CHECKPOINT ====================
      await cdp.send('Page.reload', { ignoreCache: true });
      await sleep(1200);
      const step5 = await evalJs(`(() => {
        const continueBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('继续游戏'));
        const hint = document.querySelector('.menu-continue-hint')?.textContent?.trim() || '';
        const lsKeys = Object.keys(localStorage).filter(k => k.includes('astral'));
        return { continueText: continueBtn?.textContent?.trim(), continueDisabled: continueBtn?.disabled, hint, lsKeys };
      })()`);
      report.steps.step5_reload_checkpoint = step5;
      await snap('e2e_06_reload_main_menu.png', 'Main Menu after reload checking Wave 1 checkpoint Continue button');
    }

    // ==================== STEP 6: ABANDON / SETTLEMENT FLOW ====================
    // Start a run, open Pause menu (Escape), click Abandon, verify Settlement screen & Main Menu
    const onMenu = await evalJs(`Boolean(document.querySelector('.menu-screen'))`);
    if (!onMenu) {
      await cdp.send('Page.reload', { ignoreCache: true });
      await sleep(1000);
    }
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('新游戏'))?.click()`);
    await sleep(400);
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('确认出战'))?.click()`);
    await sleep(600);
    await pressKey('Escape', 'Escape');
    await sleep(300);
    await evalJs(`Array.from(document.querySelectorAll('.modal-dialog button')).find(b => b.textContent.includes('放弃本局'))?.click()`);
    await sleep(300);
    await evalJs(`Array.from(document.querySelectorAll('.modal-dialog button')).find(b => b.textContent.includes('确认放弃'))?.click()`);
    await sleep(500);

    const step6 = await evalJs(`(() => {
      const settlementText = document.querySelector('.settlement-card')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const dustFormula = document.querySelector('.dust-formula-box')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const btns = Array.from(document.querySelectorAll('.settlement-actions button')).map(b => b.textContent.trim());
      return { settlementSnippet: settlementText.slice(0, 320), dustFormula, btns };
    })()`);
    report.steps.step6_settlement = step6;
    await snap('e2e_07_settlement.png', 'Settlement report after abandoning run');

    // Return to Main Menu and check Continue button is disabled
    await evalJs(`Array.from(document.querySelectorAll('.settlement-actions button')).find(b => b.textContent.includes('返回主菜单'))?.click()`);
    await sleep(400);
    const afterReturn = await evalJs(`(() => {
      const continueBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('继续游戏'));
      return { continueText: continueBtn?.textContent?.trim(), continueDisabled: continueBtn?.disabled };
    })()`);
    report.steps.step6_after_return_menu = afterReturn;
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
