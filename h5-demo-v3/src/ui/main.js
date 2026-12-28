// UI bootstrap: controller + renderer + audio, rAF loop, input, screen routing.
import { ctx, sfx, setModal } from './context.js';
import { setIconProvider, esc } from './util.js';
import { installTooltips } from './components.js';
import { renderScreen, registerScreenActions } from './screens.js';
import { currentModal, registerModalActions } from './modals.js';
import { createCombatHud, registerHudActions } from './combat_hud.js';

const app = document.getElementById('app');

function fatal(title, err) {
  console.error(title, err);
  app.innerHTML = `<div class="fatal"><h2>${esc(title)}</h2><pre>${esc(err && (err.stack || err.message || err))}</pre></div>`;
}

async function tryImport(paths) {
  let lastErr;
  for (const p of paths) {
    try { return await import(p); } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function boot() {
  let dataMod; let engineMod;
  try { dataMod = await import('../data/index.js'); } catch (e) { return fatal('无法加载数据模块 ../data/index.js', e); }
  try { engineMod = await import('../engine/index.js'); } catch (e) { return fatal('无法加载引擎模块 ../engine/index.js', e); }
  let renderMod = null; let audioMod = null; let tokens = null;
  try { renderMod = await import('../render/index.js'); } catch (e) { console.warn('render module unavailable', e); }
  try { audioMod = await tryImport(['../audio/audio.js', '../audio/index.js']); } catch (e) { console.warn('audio module unavailable', e); }
  try { tokens = (await import('../theme/design_tokens.js')).DESIGN_TOKENS; } catch (_) { tokens = {}; }

  const data = dataMod.DATA_REGISTRY || (dataMod.createDataRegistry && dataMod.createDataRegistry());
  ctx.data = data;
  if (renderMod?.getSvgIcon) setIconProvider(renderMod.getSvgIcon);

  let storage = null;
  try { storage = window.localStorage; } catch (_) { storage = null; }
  const ctl = engineMod.createGameController({ data, storage, nowFn: () => Date.now() });
  ctx.ctl = ctl;
  try { await ctl.init(); } catch (e) { return fatal('引擎初始化失败', e); }

  try { ctx.audio = audioMod?.createAudioEngine ? audioMod.createAudioEngine() : null; } catch (e) { console.warn(e); }

  // ---- DOM scaffolding ----
  app.innerHTML = `<canvas id="arena" class="arena-canvas hidden"></canvas>
    <div id="screen-root" class="screen-root"></div>
    <div id="hud-root" class="hud hidden"></div>
    <div id="modal-root" class="modal-root"></div>
    <div id="error-pill" class="error-pill hidden"></div>`;
  const canvas = document.getElementById('arena');
  const screenRoot = document.getElementById('screen-root');
  const hudRoot = document.getElementById('hud-root');
  const modalRoot = document.getElementById('modal-root');
  const errPill = document.getElementById('error-pill');

  try {
    ctx.renderer = renderMod?.createArenaRenderer ? renderMod.createArenaRenderer(canvas, { tokens, data }) : null;
  } catch (e) { console.warn('renderer failed', e); ctx.renderer = null; }

  const hud = createCombatHud(hudRoot);
  registerScreenActions(); registerModalActions(); registerHudActions();
  installTooltips();

  const st0 = ctl.getState();
  ctx.ui.muted = !!st0.settings?.muted;
  try { ctx.audio?.setMuted?.(ctx.ui.muted); } catch (_) { /* optional */ }

  // ---- resize ----
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth; const h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    try { ctx.renderer?.resize(w, h, dpr); } catch (e) { console.warn(e); }
  }
  window.addEventListener('resize', resize);
  resize();

  // ---- input ----
  const keys = new Set();
  let interactLatch = false;
  const pointer = { x: 0, y: 0 };
  const isCombat = () => ctl.getState().screen === 'combat';
  const MOVE = { KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };

  window.addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.code !== 'Escape') return;
    const st = ctl.getState();
    const m = ctx.ui.modal;
    if (e.code === 'Escape') {
      if (m) { e.preventDefault(); ctx.handlers[m.type === 'confirm' ? 'confirm-cancel' : 'modal-close']?.(document.body, e); return; }
      if (st.screen === 'combat' && !st.combat?.pendingPauseChoice) { e.preventDefault(); ctl.togglePause(); sfx('pause'); }
      return;
    }
    if (st.screen !== 'combat') return;
    const pc = st.combat?.pendingPauseChoice;
    if (pc && !m) {
      if (/^Digit[1-9]$/.test(e.code)) { const i = Number(e.code.slice(5)) - 1; if (i < (pc.options || []).length) { e.preventDefault(); ctx.handlers.choice?.({ dataset: { idx: String(i) } }); } }
      else if (e.code === 'KeyS' && pc.kind === 'card_shrine') { e.preventDefault(); ctx.handlers['choice-skip']?.(); }
      return;
    }
    if (m) return;
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) { ctl.togglePause(); sfx('pause'); } return; }
    if (e.code === 'KeyF') { e.preventDefault(); if (!e.repeat) interactLatch = true; return; }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.key === 'Shift') {
      if (!e.repeat && !st.combat?.paused && typeof ctl.triggerManualCard === 'function') {
        e.preventDefault();
        ctl.triggerManualCard();
      }
      return;
    }
    if (MOVE[e.code]) { e.preventDefault(); keys.add(MOVE[e.code]); }
  });
  window.addEventListener('keyup', (e) => { if (MOVE[e.code]) keys.delete(MOVE[e.code]); });
  window.addEventListener('blur', () => keys.clear());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && isCombat() && !ctl.getState().combat?.paused) ctl.togglePause(true);
    keys.clear();
  });

  canvas.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });
  canvas.addEventListener('pointerdown', (e) => {
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (e.button === 2) {
      const st = ctl.getState();
      if (st.screen === 'combat' && !st.combat?.paused && !st.combat?.pendingPauseChoice && !ctx.ui.modal && typeof ctl.triggerManualCard === 'function') {
        ctl.triggerManualCard();
      }
      return;
    }
    try { if (ctx.renderer?.hitTestPrompt?.(e.clientX, e.clientY)) interactLatch = true; } catch (_) { /* ignore */ }
  });
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); });

  // ---- action delegation ----
  let unlocked = false;
  document.addEventListener('pointerdown', () => {
    if (unlocked) return; unlocked = true;
    try { ctx.audio?.resume?.(); ctx.audio?.unlock?.(); } catch (_) { /* optional */ }
  }, { capture: true });
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-act]:not([data-act=""])');
    if (!el || el.disabled || el.classList.contains('disabled')) return;
    const fn = ctx.handlers[el.dataset.act];
    if (!fn) return;
    if (!/^(choice|loot-|picker-select|lobby-|manual-cast)/.test(el.dataset.act)) sfx('ui_click');
    try { fn(el, e); } catch (err) { showError(err); }
  });

  // ---- rendering ----
  let dirty = true;
  let lastScreen = null;
  let lastHtml = '';
  let lastModalSig = null;
  let lastModalType = null;
  ctl.subscribe(() => { dirty = true; });
  ctx.requestRender = () => { dirty = true; };
  ctx.requestModals = () => { lastModalSig = '__force__'; };

  let errTimer = 0;
  function showError(err) {
    console.error(err);
    errPill.textContent = `UI 错误：${err && err.message ? err.message : err}`;
    errPill.classList.remove('hidden');
    clearTimeout(errTimer);
    errTimer = setTimeout(() => errPill.classList.add('hidden'), 6000);
  }

  function renderScreenNow(st) {
    const switched = st.screen !== lastScreen;
    if (switched) {
      lastScreen = st.screen;
      document.body.dataset.screen = st.screen;
      const combat = st.screen === 'combat';
      canvas.classList.toggle('hidden', !combat);
      hudRoot.classList.toggle('hidden', !combat);
      screenRoot.classList.toggle('hidden', combat);
      if (!combat) hud.hide();
      lastHtml = '';
      keys.clear(); interactLatch = false;
      if (combat) { ctx.ui.modal = null; resize(); }
    }
    if (st.screen !== 'combat') {
      const html = renderScreen(st);
      if (html !== lastHtml) {
        const sc = screenRoot.querySelector('.screen-scroll');
        const top = sc && !switched ? sc.scrollTop : 0;
        screenRoot.innerHTML = html;
        if (switched) screenRoot.firstElementChild?.classList.add('enter');
        const sc2 = screenRoot.querySelector('.screen-scroll');
        if (sc2 && top) sc2.scrollTop = top;
        lastHtml = html;
      }
    } else if (switched) {
      screenRoot.innerHTML = '';
    }
  }

  function updateModals(st) {
    const cm = currentModal(st);
    const sig = cm ? cm.sig : null;
    if (sig === lastModalSig) return;
    const prevScroll = modalRoot.querySelector('.modal-scroll')?.scrollTop || 0;
    const sameType = cm && cm.type === lastModalType;
    lastModalSig = sig;
    lastModalType = cm ? cm.type : null;
    if (!cm) { modalRoot.innerHTML = ''; modalRoot.classList.remove('open'); return; }
    modalRoot.innerHTML = cm.html();
    modalRoot.classList.add('open');
    const sc = modalRoot.querySelector('.modal-scroll');
    if (sc && sameType) sc.scrollTop = prevScroll;
    if (!sameType) { sfx(cm.type === 'pc' ? 'pause' : 'ui_click'); }
  }

  // ---- main loop ----
  let last = performance.now();
  let errCount = 0;
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    try {
      let st = ctl.getState();
      if (dirty || st.screen !== lastScreen) { dirty = false; renderScreenNow(st); }
      if (st.screen === 'combat') {
        let mx = 0; let my = 0;
        if (keys.has('l')) mx -= 1; if (keys.has('r')) mx += 1;
        if (keys.has('u')) my -= 1; if (keys.has('d')) my += 1;
        if (mx && my) { mx *= Math.SQRT1_2; my *= Math.SQRT1_2; }
        let pw = null;
        try { pw = ctx.renderer?.screenToWorld?.(pointer.x, pointer.y) || null; } catch (_) { pw = null; }
        const input = { moveX: mx, moveY: my, interactPressed: interactLatch, pointerWorld: pw };
        interactLatch = false;
        ctl.stepFrame(dt, input);
        st = ctl.getState();
        if (st.screen !== lastScreen) { dirty = false; renderScreenNow(st); }
        if (st.screen === 'combat') {
          try { ctx.renderer?.render(st); } catch (e) { if (errCount++ < 3) showError(e); }
          hud.update(st);
        }
      }
      updateModals(st);
    } catch (e) {
      if (errCount++ < 5) showError(e);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.__game = { ctl, ctx, hud, resize, setModal };
}

boot().catch((e) => fatal('启动失败', e));
