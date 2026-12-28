/**
 * H5 Demo v3 — Live Headless Browser E2E & Visual Verification Harness (Zero External Dependencies)
 * Serves h5-demo-v3/ locally, drives Chromium/Chrome/Edge at 1280x720 via raw CDP over node:net WebSocket.
 * Usage: node h5-demo-v3/tests/browser_e2e.mjs [screenshotDir]
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const SCREENSHOT_DIR = process.argv[2] || path.join(__dirname, 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const VIEWPORT_W = 1280;
const VIEWPORT_H = 720;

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
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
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

/** Minimal zero-dependency RFC 6455 WebSocket client for localhost Chrome DevTools Protocol. */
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
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i & 3];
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
    for (let i = 0; i < len; i += 1) masked[i] = dataBuf[i] ^ mask[i & 3];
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
  const { server, port } = await startStaticServer(APP_ROOT);
  const targetUrl = `http://127.0.0.1:${port}/index.html`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astral-v3-e2e-'));
  const chromeExe = findChromiumExe();

  const chrome = spawn(
    chromeExe,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--window-size=${VIEWPORT_W},${VIEWPORT_H}`,
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let cdp = null;
  const report = {
    url: targetUrl,
    viewport: `${VIEWPORT_W}x${VIEWPORT_H}`,
    consoleErrors: [],
    consoleWarnings: [],
    uncaughtExceptions: [],
    failedNetwork: [],
    assertions: [],
    steps: {},
    screenshots: [],
  };

  function check(label, cond, detail = '') {
    assert.ok(cond, `Assertion failed [${label}]: ${detail}`);
    report.assertions.push(`PASS: ${label}`);
  }

  try {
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
      width: VIEWPORT_W,
      height: VIEWPORT_H,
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
      const vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0;
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk });
      await sleep(60);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk });
    }

    async function assertCleanDom(stageName) {
      const res = await evalJs(`(() => {
        const html = document.documentElement.innerHTML;
        const text = document.body.innerText || '';
        const hasIgnition = html.includes('点火') || text.includes('点火');
        const errPill = document.getElementById('error-pill');
        const errVisible = errPill ? !errPill.classList.contains('hidden') : false;
        const svgs = Array.from(document.querySelectorAll('svg'));
        const emptySvgs = svgs.filter((s) => s.children.length === 0).length;
        return { hasIgnition, errVisible, svgCount: svgs.length, emptySvgs, screen: document.body.dataset.screen };
      })()`);
      check(`${stageName}: zero "点火" in DOM`, !res.hasIgnition, `Found "点火" on ${stageName}`);
      check(`${stageName}: no UI error pill`, !res.errVisible, `Error pill visible on ${stageName}`);
      check(`${stageName}: no empty/broken SVGs`, res.emptySvgs === 0, `Found ${res.emptySvgs} empty SVGs`);
      return res;
    }

    // ==================== 1. MENU & CODEX 【蓄势】 CHECK ====================
    await cdp.send('Page.navigate', { url: targetUrl });
    await sleep(1000);
    const menuCheck = await evalJs(`(() => ({
      title: document.querySelector('.game-title')?.textContent?.trim() || '',
      hasNewBtn: Boolean(document.querySelector('[data-act="menu-new"]')),
      hasGameGlobal: Boolean(window.__game && window.__game.ctl),
    }))()`);
    report.steps.menu = menuCheck;
    check('Menu loaded with V2 title', menuCheck.title.includes('星界秘匣') && menuCheck.hasNewBtn && menuCheck.hasGameGlobal);
    await assertCleanDom('menu');

    // Open Codex and verify exact 9 【蓄势】 manual pills, 5 ⚔ skillKillGrowth chips & SYNERGY_TAG_META tag pills render cleanly
    await evalJs(`document.querySelector('[data-act="codex-open"]')?.click()`);
    await sleep(300);
    const codexCheck = await evalJs(`(() => {
      const manualPills = Array.from(document.querySelectorAll('.kw-manual')).map((e) => e.textContent.trim());
      const skgChips = Array.from(document.querySelectorAll('.skg-chip')).map((e) => e.textContent.trim());
      const tagPills = document.querySelectorAll('.tag-pill').length;
      return { manualPillCount: manualPills.length, skgCount: skgChips.length, tagPills, sample: manualPills.slice(0, 3) };
    })()`);
    report.steps.codex = codexCheck;
    check('Codex displays exact 9 【蓄势】 pills, 5 ⚔ 杀敌成长 chips & synergy tag pills', codexCheck.manualPillCount === 9 && codexCheck.skgCount === 5 && codexCheck.tagPills >= 60);
    await assertCleanDom('codex');
    await evalJs(`document.querySelector('[data-act="modal-close"]')?.click()`);
    await sleep(200);

    // ==================== 2. LOBBY (SCREENSHOT 1) ====================
    await evalJs(`document.querySelector('[data-act="menu-new"]')?.click()`);
    await sleep(450);

    // Pick Astra as main hero and link Vick as Soul Link
    await evalJs(`document.querySelector('[data-act="lobby-hero"][data-id="hero_astra"]')?.click()`);
    await sleep(150);
    await evalJs(`document.querySelector('[data-act="lobby-soul"][data-id="hero_vick"]')?.click()`);
    await sleep(250);

    const lobbyCheck = await evalJs(`(() => {
      const heroes = document.querySelectorAll('.hero-pick').length;
      const selectedHero = document.querySelector('.hero-pick.on .hero-sum-name')?.textContent?.trim() || '';
      const linkedSouls = Array.from(document.querySelectorAll('.soul-chip.on b')).map((e) => e.textContent.trim());
      const starterChips = Array.from(document.querySelectorAll('.hero-pick.on .starter-chips .chip-card')).map((e) => e.textContent.trim());
      const talentLines = document.querySelectorAll('.talent-box .talent-line').length;
      const lobbyStatsText = document.querySelector('.lobby-stats')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      return { heroes, selectedHero, linkedSouls, starterChips, talentLines, lobbyStatsText };
    })()`);
    report.steps.lobby = lobbyCheck;
    check('Lobby shows 3 heroes', lobbyCheck.heroes === 3);
    check('Lobby selects Astra + Soul Link Vick', lobbyCheck.selectedHero === '艾拉' && lobbyCheck.linkedSouls.includes('维克'));
    check('Lobby shows revamped starter deck, combined talents & 力量/敏捷 preview', lobbyCheck.starterChips.some((c) => c.includes('星火燃料')) && lobbyCheck.starterChips.some((c) => c.includes('净焰焚毁')) && lobbyCheck.talentLines === 2 && lobbyCheck.lobbyStatsText.includes('力量') && lobbyCheck.lobbyStatsText.includes('敏捷'));
    await assertCleanDom('lobby');
    await snap('v3_01_lobby.png', 'Lobby hero selection, Dual Soul-Link, and 7-card starter deck');

    // ==================== 3. LIVE COMBAT HUD (SCREENSHOT 2) ====================
    await evalJs(`document.querySelector('[data-act="lobby-launch"]')?.click()`);
    await sleep(700);

    // Position chests nicely around the player & open 2 chests so top RoR item bar shows real items while unopened chests with price tags remain visible on screen!
    await evalJs(`(() => {
      const { ctl } = window.__game;
      const st = ctl.getState();
      const c = st.combat;
      const p = c.player;
      ctl.debug.addGold(220);
      // Place unopened chests, Multishop Terminal & Chance Shrine nicely in the upper-mid arena so none are covered by bottom hand bar
      const chests = c.interactables.filter((i) => i.kind === 'chest_white');
      if (chests[0]) { chests[0].x = c.portal.x - 270; chests[0].y = c.portal.y + 40; }
      if (chests[1]) { chests[1].x = c.portal.x - 190; chests[1].y = c.portal.y - 65; }
      if (chests[2]) { chests[2].x = c.portal.x + 210; chests[2].y = c.portal.y - 55; }
      const shop = c.interactables.find((i) => i.kind === 'multishop');
      if (shop) { shop.x = c.portal.x + 280; shop.y = c.portal.y + 45; }
      const shrine = c.interactables.find((i) => i.kind === 'shrine_chance');
      if (shrine) { shrine.x = c.portal.x - 95; shrine.y = c.portal.y - 135; }
      // Open first white chest via real interact step (zero pause!)
      if (chests[0]) {
        ctl.debug.teleportPlayer(chests[0].x, chests[0].y);
        ctl.stepFrame(1 / 60, { interactPressed: true });
      }
      // Grant pure ×N RoR items (whetstone x2 -> +4 strength, steel_plate x2 -> +4 dexterity, ukulele x1)
      ctl.debug.grantItem('item_whetstone', 2);
      ctl.debug.grantItem('item_steel_plate', 2);
      ctl.debug.grantItem('item_ukulele_arc', 1);
      // Move player to center-ish so all nearby unopened chests + price tags + portal are framed cleanly above the 4-pile bar
      ctl.debug.teleportPlayer(c.portal.x, c.portal.y + 55);
      // Spawn a few enemies at medium distance for lively combat visuals
      ctl.debug.spawnEnemy('melee_grunt', { x: c.portal.x - 150, y: c.portal.y + 15 });
      ctl.debug.spawnEnemy('ranged_acolyte', { x: c.portal.x + 170, y: c.portal.y - 25 });
      ctl.debug.spawnEnemy('melee_grunt', { x: c.portal.x + 85, y: c.portal.y - 110 });
    })()`);

    // Let live rAF loop run ~1.3 seconds so weapons fire, cards charge & cast, and HUD animates cleanly
    await sleep(1300);

    // Stage V2.3 live state: cast card_flex_surge (triggers Live Temporary Buff Bar 星脉力量 +6力量 6s!), put card_blade_temper w/ live killGrowth progress in slot 0, 2 manual_ready cards in slots 1-2, and recoverable card in exhaustPile!
    await evalJs(`(() => {
      const { ctl } = window.__game;
      const st = ctl.getState();
      const c = st.combat;
      const ds = c.deckState;
      // Trigger card_flex_surge for real so combat.activeBuffs gets 星脉力量 (+6 strength, 6s)
      ds.handSlots[0] = {
        uid: 'e2e_flex_1',
        cardId: 'card_flex_surge',
        upgraded: false,
        name: '星脉爆发',
        cardType: 'skill',
        archetype: 'shiv',
        energy: 100,
        cost: 100,
        manual: false,
        readyState: null,
        readySince: null,
      };
      ctl.stepFrame(1 / 60, {});
      // Also record real per-skill kill growth on card_blade_temper (uid: e2e_skg_1) in run.cardKillGrowth
      st.run.deck.push({ uid: 'e2e_skg_1', cardId: 'card_blade_temper', upgraded: false });
      st.run.cardKillGrowth['e2e_skg_1'] = {
        progress: 3,
        procs: 2,
        totalBonus: 2,
        selfBonusPct: 0,
        stat: 'strength',
        op: 'flat',
        killsPerStack: 5,
        value: 1,
        cardId: 'card_blade_temper',
        name: '锋刃磨砺',
      };
      ctl.debug.world().rt.statsDirty = true;
      ds.exhaustPile.push({
        uid: 'e2e_ex_1',
        cardId: 'card_ember_fuel',
        upgraded: false,
        recoverTotal: 18,
        recoverRemaining: 12.4,
      });
      ds.counters.exhausts = Math.max(ds.counters.exhausts || 0, 3);
      ds.counters.attacksThisCycle = Math.max(ds.counters.attacksThisCycle || 0, 2);
      ds.handSlots[0] = {
        uid: 'e2e_skg_1',
        cardId: 'card_blade_temper',
        upgraded: false,
        name: '锋刃磨砺',
        cardType: 'attack',
        archetype: 'shiv',
        energy: 40,
        cost: 150,
        manual: false,
        readyState: null,
        readySince: null,
      };
      ds.handSlots[1] = {
        uid: 'e2e_manual_1',
        cardId: 'card_celestial_verdict',
        upgraded: false,
        name: '天衡裁决',
        cardType: 'attack',
        archetype: 'aegis',
        energy: 250,
        cost: 250,
        manual: true,
        readyState: 'manual_ready',
        readySince: 1,
      };
      ds.handSlots[2] = {
        uid: 'e2e_manual_2',
        cardId: 'card_molten_burst',
        upgraded: false,
        name: '熔盾爆破',
        cardType: 'attack',
        archetype: 'aegis',
        energy: 200,
        cost: 200,
        manual: true,
        readyState: 'manual_ready',
        readySince: 2,
      };
    })()`);
    await sleep(300);

    const combatCheck = await evalJs(`(() => {
      const canvas = document.getElementById('arena');
      let nonBgPixels = 0;
      if (canvas) {
        const g = canvas.getContext('2d');
        const img = g.getImageData(0, 0, Math.min(canvas.width, 640), Math.min(canvas.height, 360)).data;
        const r0 = img[0], g0 = img[1], b0 = img[2];
        for (let i = 0; i < img.length; i += 24) {
          if (Math.abs(img[i] - r0) + Math.abs(img[i + 1] - g0) + Math.abs(img[i + 2] - b0) > 20) nonBgPixels += 1;
        }
      }
      const itemBadges = document.querySelectorAll('.hud-itembar .item-badge').length;
      const kgPills = document.querySelectorAll('.hud-itembar .kg-pill').length;
      const strText = document.querySelector('[data-r="strVal"]')?.textContent?.trim() || '';
      const dexText = document.querySelector('[data-r="dexVal"]')?.textContent?.trim() || '';
      const buffBarHidden = document.querySelector('[data-r="buffBar"]')?.classList.contains('hidden');
      const buffBarText = document.querySelector('[data-r="buffBar"]')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const synPanelHidden = document.querySelector('[data-r="synPanel"]')?.classList.contains('hidden');
      const synCountersText = document.querySelector('[data-r="synCounters"]')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const exhaustCdText = document.querySelector('[data-r="exhaustCd"]')?.textContent?.trim() || '';
      const exhaustCdHidden = document.querySelector('[data-r="exhaustCd"]')?.classList.contains('hidden');
      const skgHandChips = Array.from(document.querySelectorAll('.hand-slots .skg-chip')).map((e) => e.textContent.trim());
      const handCards = document.querySelectorAll('.hand-slots .card').length;
      const costBadges = Array.from(document.querySelectorAll('.hand-slots .card-cost')).map((el) => {
        const b = el.getBoundingClientRect();
        return {
          text: el.textContent.trim(),
          clipped: el.scrollWidth > el.clientWidth + 1,
          wrapped: b.height > 36,
        };
      });
      const drawText = document.querySelector('[data-r="drawN"]')?.textContent?.trim() || '';
      const discardText = document.querySelector('[data-r="discardN"]')?.textContent?.trim() || '';
      const exhaustText = document.querySelector('[data-r="exhaustN"]')?.textContent?.trim() || '';
      const goldText = document.querySelector('[data-r="gold"]')?.textContent?.trim() || '';
      const chargeTxts = Array.from(document.querySelectorAll('.hand-slots .charge-txt')).map((e) => e.textContent.trim());
      const manualAutoBtn = document.querySelector('[data-act="toggle-manual-auto"]')?.textContent?.trim() || '';
      const keyHint = document.querySelector('.key-hint')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const manualReadyCount = document.querySelectorAll('.hand-slots .card.is-manual-ready').length;
      const readyPills = Array.from(document.querySelectorAll('.hand-slots .card.is-manual-ready [data-ready-pill]')).map((e) => e.textContent.trim());
      const st = window.__game.ctl.getState();
      // Check HUD bounding box non-overlap
      const rects = {
        topLeft: document.querySelector('.hud-top-left')?.getBoundingClientRect(),
        topCenter: document.querySelector('.hud-top-center')?.getBoundingClientRect(),
        topRight: document.querySelector('.hud-top-right')?.getBoundingClientRect(),
        itemBar: document.querySelector('.hud-itembar')?.getBoundingClientRect(),
        buffBar: document.querySelector('[data-r="buffBar"]')?.getBoundingClientRect(),
        handBar: document.querySelector('.hand-bar')?.getBoundingClientRect(),
      };
      const overlaps = (a, b) => a && b && !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);
      const hudOverlap = overlaps(rects.topLeft, rects.topCenter)
        || overlaps(rects.topCenter, rects.topRight)
        || overlaps(rects.topLeft, rects.handBar)
        || overlaps(rects.itemBar, rects.handBar)
        || overlaps(rects.buffBar, rects.handBar);
      return {
        canvasW: canvas?.width,
        canvasH: canvas?.height,
        nonBgPixels,
        itemBadges,
        kgPills,
        strText,
        dexText,
        buffBarHidden,
        buffBarText,
        synPanelHidden,
        synCountersText,
        exhaustCdText,
        exhaustCdHidden,
        skgHandChips,
        handCards,
        costBadges,
        drawText,
        discardText,
        exhaustText,
        goldText,
        chargeTxts,
        manualAutoBtn,
        keyHint,
        manualReadyCount,
        readyPills,
        cardsCast: st.run.report.cardsCast,
        chestsOpened: st.run.report.chestsOpened,
        hudOverlap,
      };
    })()`);
    report.steps.combat = combatCheck;
    check('Combat canvas renders live arena', combatCheck.canvasW === VIEWPORT_W && combatCheck.canvasH === VIEWPORT_H && combatCheck.nonBgPixels > 50);
    check('Top-Left Hero Card shows live 💪 力量 & 🪶 敏捷 pills', Number(combatCheck.strText) >= 10 && Number(combatCheck.dexText) >= 4);
    check('Live Temporary Buff Bar (hud-buffs) displays 星脉力量 with countdown', !combatCheck.buffBarHidden && combatCheck.buffBarText.includes('星脉力量') && combatCheck.buffBarText.includes('s'));
    check('Top RoR item bar shows pure ×N items with 0 item killGrowth pills', combatCheck.itemBadges >= 3 && combatCheck.kgPills === 0 && combatCheck.chestsOpened >= 1);
    check('Combat Synergy Meter shows live counters & Exhaust Pile shows recovery countdown', !combatCheck.synPanelHidden && combatCheck.synCountersText.includes('已消耗') && !combatCheck.exhaustCdHidden && combatCheck.exhaustCdText.includes('s'));
    check('Hand card displays live ⚔ 杀敌成长 progress chip', combatCheck.skgHandChips.some((t) => t.includes('3/5') && t.includes('+2')));
    check('3-digit .card-cost pills (150/200/250) render cleanly with zero clipping or wrapping', combatCheck.costBadges.length >= 3 && combatCheck.costBadges.every((b) => Number(b.text) % 50 === 0 && !b.clipped && !b.wrapped));
    check('Top-Right 蓄势托管 toggle & bottom-left Shift/右键 释蓄势 hint visible', combatCheck.manualAutoBtn.includes('蓄势托管') && combatCheck.keyHint.includes('Shift/右键') && combatCheck.keyHint.includes('释蓄势'));
    check('Bottom 4-pile HUD shows manual_ready amber glow & Shift/右键 badge', combatCheck.handCards >= 3 && combatCheck.manualReadyCount === 2 && combatCheck.readyPills.every((p) => p.includes('Shift')));
    check('Zero HUD box overlaps at 1280x720', !combatCheck.hudOverlap);
    await assertCleanDom('combat');
    await snap('v3_v24_combat_hud.png', 'V2.4 Combat HUD with 150/200/250 costs, Buff Bar, skill growth');

    // Open Exhaust Pile modal and verify live 恢复中 badge renders cleanly
    await evalJs(`document.querySelector('[data-act="pile-open"][data-pile="exhaust"]')?.click()`);
    await sleep(250);
    const exhaustModalCheck = await evalJs(`(() => {
      const badges = Array.from(document.querySelectorAll('.recover-badge')).map((e) => e.textContent.trim());
      return { badges };
    })()`);
    report.steps.v22_exhaust_modal = exhaustModalCheck;
    check('Exhaust Pile modal lists live 恢复中 recovery countdown badge', exhaustModalCheck.badges.some((b) => b.includes('恢复中')));
    await assertCleanDom('exhaust_modal');
    await evalJs(`document.querySelector('[data-act="modal-close"]')?.click()`);
    await sleep(200);

    // Test V2.1 Shift hotkey cast (fires oldest readySince: card_celestial_verdict in slot 1)
    const castsBeforeShift = await evalJs(`window.__game.ctl.getState().run.report.cardsCast`);
    await pressKey('ShiftLeft', 'Shift');
    await sleep(250);
    const afterShift = await evalJs(`(() => {
      const st = window.__game.ctl.getState();
      return {
        cardsCast: st.run.report.cardsCast,
        verdictExhausted: st.combat.deckState.exhaustPile.some((c) => c.cardId === 'card_celestial_verdict'),
        remainingManualReady: st.combat.deckState.handSlots.filter((s) => s && s.readyState === 'manual_ready').length,
      };
    })()`);
    report.steps.v21_shift_cast = afterShift;
    check('Shift hotkey triggers oldest manual_ready card', afterShift.cardsCast > castsBeforeShift && afterShift.verdictExhausted && afterShift.remainingManualReady === 1);

    // Test direct left-click on remaining manual_ready card in slot 2
    const castsBeforeClick = afterShift.cardsCast;
    await evalJs(`document.querySelector('.hand-slots .card.is-manual-ready')?.click()`);
    await sleep(250);
    const afterClick = await evalJs(`(() => {
      const st = window.__game.ctl.getState();
      return {
        cardsCast: st.run.report.cardsCast,
        remainingManualReady: st.combat.deckState.handSlots.filter((s) => s && s.readyState === 'manual_ready').length,
      };
    })()`);
    report.steps.v21_click_cast = afterClick;
    check('Left-clicking manual_ready card casts it directly', afterClick.cardsCast > castsBeforeClick && afterClick.remainingManualReady === 0);

    // Test Top-Right 蓄势托管 toggle on & off
    await evalJs(`document.querySelector('[data-act="toggle-manual-auto"]')?.click()`);
    await sleep(150);
    const autoOn = await evalJs(`({ flag: window.__game.ctl.getState().settings.autoCastManual, activeCls: document.querySelector('[data-act="toggle-manual-auto"]')?.classList.contains('on') })`);
    await evalJs(`document.querySelector('[data-act="toggle-manual-auto"]')?.click()`);
    await sleep(150);
    const autoOff = await evalJs(`({ flag: window.__game.ctl.getState().settings.autoCastManual, activeCls: document.querySelector('[data-act="toggle-manual-auto"]')?.classList.contains('on') })`);
    report.steps.v21_manual_auto_toggle = { autoOn, autoOff };
    check('蓄势托管 toggle updates settings.autoCastManual & HUD active state', autoOn.flag === true && autoOn.activeCls === true && autoOff.flag === false && autoOff.activeCls === false);

    // ==================== 4. STAGE CLEAR -> POST-STAGE LOOT LIST (SCREENSHOT 3) ====================
    await evalJs(`(() => {
      const { ctl } = window.__game;
      const st = ctl.getState();
      st.run.gold = Math.max(st.run.gold, 85);
      ctl.debug.openPortal();
      ctl.debug.teleportPlayer(st.combat.portal.x, st.combat.portal.y);
    })()`);
    await sleep(200);
    await pressKey('KeyF', 'f');
    await sleep(500);

    const lootCheck = await evalJs(`(() => {
      const screen = document.body.dataset.screen;
      const bannerText = document.querySelector('.xp-banner')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const hasLvUp = Boolean(document.querySelector('.lvup-chip'));
      const pickCards = document.querySelectorAll('.loot-options .card.pickable').length;
      const tagPills = document.querySelectorAll('.loot-options .tag-pill').length;
      const synMatches = Array.from(document.querySelectorAll('.loot-options .syn-match')).map((e) => e.textContent.trim());
      const hasSkipBtn = Boolean(document.querySelector('[data-act="loot-skip"]'));
      return { screen, bannerText, hasLvUp, pickCards, tagPills, synMatches, hasSkipBtn };
    })()`);
    report.steps.loot = lootCheck;
    check('Entered Post-Stage Loot screen via [F] at portal', lootCheck.screen === 'loot');
    check('Gold -> XP conversion banner & LV UP! visible', lootCheck.bannerText.includes('经验') && lootCheck.hasLvUp);
    check('3-choice Card Draft shows Synergy Tags, gold ✦ 联动 match line & Skip -> White Item', lootCheck.pickCards === 3 && lootCheck.tagPills >= 3 && lootCheck.synMatches.some((m) => m.includes('✦ 联动')) && lootCheck.hasSkipBtn);
    await assertCleanDom('loot');
    await snap('v3_v22_loot_list.png', 'V2.2 Loot List with Synergy Tags and gold match line');

    // Click Skip -> Random White Item and verify loot resolves
    await evalJs(`document.querySelector('[data-act="loot-skip"]')?.click()`);
    await sleep(300);
    const lootAfterSkip = await evalJs(`document.querySelector('.loot-done')?.textContent?.replace(/\\s+/g, ' ').trim() || ''`);
    report.steps.loot_after_skip = lootAfterSkip;
    check('Skip Card Draft grants random White Item', lootAfterSkip.includes('已跳过') && lootAfterSkip.includes('白色道具'));

    // ==================== 5. STARFIRE CAMPFIRE (SCREENSHOT 4) & UPGRADE (+) DIFF VIEW ====================
    await evalJs(`document.querySelector('[data-act="loot-proceed"]')?.click()`);
    await sleep(450);

    const campCheck = await evalJs(`(() => {
      const screen = document.body.dataset.screen;
      const campCards = Array.from(document.querySelectorAll('.camp-card .camp-title')).map((e) => e.textContent.replace(/\\s+/g, ' ').trim());
      return { screen, campCards };
    })()`);
    report.steps.campfire = campCheck;
    check('Entered Starfire Campfire screen', campCheck.screen === 'campfire');
    check('Campfire shows Upgrade +, Remove, and Rest 35%', campCheck.campCards.length === 3 && campCheck.campCards[0].includes('锻造升级') && campCheck.campCards[1].includes('净化删牌') && campCheck.campCards[2].includes('星火休整'));
    await assertCleanDom('campfire');
    await snap('v3_04_campfire.png', 'Starfire Campfire with Upgrade, Remove, and Rest options');

    // Open Upgrade (+) picker modal & select first card to verify side-by-side diff view!
    await evalJs(`document.querySelector('.camp-card[data-mode="upgrade"]')?.click()`);
    await sleep(300);
    await evalJs(`document.querySelector('.picker-grid .card:not(.disabled)')?.click()`);
    await sleep(300);

    const diffCheck = await evalJs(`(() => {
      const cols = document.querySelectorAll('.picker-side .diff-col').length;
      const arrow = Boolean(document.querySelector('.picker-side .diff-arrow'));
      const notes = Array.from(document.querySelectorAll('.picker-side .diff-notes li')).map((e) => e.textContent.trim());
      const confirmDisabled = document.querySelector('[data-act="picker-confirm"]')?.disabled;
      return { cols, arrow, notes, confirmDisabled };
    })()`);
    report.steps.campfire_upgrade_diff = diffCheck;
    check('Upgrade (+) side-by-side diff view opens cleanly', diffCheck.cols === 2 && diffCheck.arrow && !diffCheck.confirmDisabled);
    await assertCleanDom('campfire_upgrade_diff');

    // Confirm upgrade and verify deck card upgraded!
    await evalJs(`document.querySelector('[data-act="picker-confirm"]')?.click()`);
    await sleep(300);
    const afterUpgrade = await evalJs(`(() => {
      const st = window.__game.ctl.getState();
      return {
        upgradedCount: st.run.deck.filter((c) => c.upgraded).length,
        campfireUsed: st.interwave.campfireUsed,
        modalOpen: document.getElementById('modal-root')?.classList.contains('open'),
      };
    })()`);
    report.steps.after_upgrade = afterUpgrade;
    check('Confirming Upgrade (+) upgrades card and locks campfire', afterUpgrade.upgradedCount === 1 && afterUpgrade.campfireUsed && !afterUpgrade.modalOpen);

    // Final error checks
    check('Zero console errors', report.consoleErrors.length === 0, report.consoleErrors.join('; '));
    check('Zero uncaught exceptions', report.uncaughtExceptions.length === 0, report.uncaughtExceptions.join('; '));
    check('Zero failed network requests', report.failedNetwork.length === 0, report.failedNetwork.join('; '));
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
