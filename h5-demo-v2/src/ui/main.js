/**
 * H5 Demo v2 — SPA Entry & Runtime Orchestrator
 * Connects DATA_REGISTRY, createBrowserStorageAdapter, createGameController,
 * createArenaRenderer, createAudioEngine, fixed-dt RAF loop, global keys/Esc stack,
 * blur/visibilitychange auto-pause, and pure-cosmetic theme classes.
 */

import { DEFAULT_KEYBINDINGS, GAME_CONFIG, GAME_SCREENS } from '../core/contracts.js';
import { DESIGN_TOKENS } from '../theme/design_tokens.js';
import { DATA_REGISTRY } from '../data/index.js';
import { createBrowserStorageAdapter, createGameController } from '../engine/index.js';
import { createArenaRenderer } from '../render/index.js';
import { createAudioEngine } from '../audio/index.js';

import {
  clear,
  hasOpenModal,
  closeTopModalDialog,
  renderToastLayer,
  hideTooltip,
} from './components/shared.js';
import { renderMainMenu } from './screens/main_menu.js';
import {
  renderAstrolabeScreen,
  renderGalleryScreen,
  renderCodexScreen,
  renderSettingsScreen,
} from './screens/meta_screens.js';
import { renderLobbyScreen } from './screens/lobby.js';
import { createCombatView } from './screens/combat_view.js';
import { createInterwaveView } from './screens/interwave_view.js';
import { renderSettlementScreen } from './screens/settlement_view.js';

const appEl = document.getElementById('app');
const audio = createAudioEngine();
const storage = createBrowserStorageAdapter();
const controller = createGameController({
  data: DATA_REGISTRY,
  storage,
  nowFn: () => Date.now(),
});

let currentScreen = null;
let combatView = null;
let interwaveView = null;
let renderer = null;
let rafId = 0;
let lastFrameTs = 0;
let accumDt = 0;
let hudThrottleTimer = 0;
let settingsOverlayReturn = null;

// Held movement & fresh-edge interact tracking (Doc 18 §2.1!)
const heldKeys = new Set();
let pendingInteractPress = false;

const ctx = {
  controller,
  data: DATA_REGISTRY,
  audio,
  getRenderer: () => renderer,
  triggerPortalInteract: () => { pendingInteractPress = true; },
  onOpenSettings: ({ fromMainMenu = false } = {}) => {
    const prevScreen = controller.getState().screen;
    settingsOverlayReturn = () => mountScreen(prevScreen);
    mountScreen('settings_overlay', { fromMainMenu });
  },
};

function applyCosmeticBodyClasses(metaProfile) {
  const eq = metaProfile?.unlocks?.equippedCosmetics || metaProfile?.equippedCosmetics || {};
  const gridTheme = eq.gridTheme || 'default';
  const slotFrame = eq.slotFrame || 'default';
  document.body.className = `riso-body theme-grid-${gridTheme} theme-slot-${slotFrame}`;
}

function unmountActiveViews() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (renderer) {
    renderer.destroy?.();
    renderer = null;
  }
  if (combatView) {
    combatView.destroy();
    combatView = null;
  }
  if (interwaveView) {
    interwaveView.destroy();
    interwaveView = null;
  }
  hideTooltip();
}

function mountScreen(screen, opts = {}) {
  unmountActiveViews();
  currentScreen = screen;
  const state = controller.getState();
  applyCosmeticBodyClasses(state.metaProfile);

  if (screen === 'settings_overlay') {
    clear(appEl);
    renderSettingsScreen(appEl, ctx, {
      fromMainMenu: opts.fromMainMenu ?? false,
      onBack: () => {
        const ret = settingsOverlayReturn;
        settingsOverlayReturn = null;
        if (ret) ret();
        else mountScreen(controller.getState().screen);
      },
    });
    return;
  }

  if (screen === GAME_SCREENS.COMBAT) {
    combatView = createCombatView(ctx);
    combatView.mount(appEl);
    const canvas = combatView.getCanvas();
    if (canvas) {
      renderer = createArenaRenderer(canvas, { tokens: DESIGN_TOKENS, data: DATA_REGISTRY });
      resizeArena();
    }
    startCombatLoop();
    return;
  }

  if (screen === GAME_SCREENS.INTERWAVE) {
    interwaveView = createInterwaveView(ctx);
    interwaveView.mount(appEl);
    return;
  }

  clear(appEl);
  switch (screen) {
    case GAME_SCREENS.MAIN_MENU:
      renderMainMenu(appEl, ctx);
      break;
    case GAME_SCREENS.ASTROLABE:
      renderAstrolabeScreen(appEl, ctx);
      break;
    case GAME_SCREENS.GALLERY:
      renderGalleryScreen(appEl, ctx);
      break;
    case GAME_SCREENS.CODEX:
      renderCodexScreen(appEl, ctx);
      break;
    case GAME_SCREENS.SETTINGS:
      renderSettingsScreen(appEl, ctx, { fromMainMenu: true });
      break;
    case GAME_SCREENS.LOBBY:
      renderLobbyScreen(appEl, ctx);
      break;
    case GAME_SCREENS.SETTLEMENT:
      renderSettlementScreen(appEl, ctx);
      break;
    default:
      renderMainMenu(appEl, ctx);
  }
}

function resizeArena() {
  if (!renderer || !combatView) return;
  const canvas = combatView.getCanvas();
  if (!canvas || !canvas.parentElement) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.resize(Math.max(1, rect.width), Math.max(1, rect.height), dpr);
}

function startCombatLoop() {
  lastFrameTs = performance.now();
  accumDt = 0;
  hudThrottleTimer = 0;

  const frame = (ts) => {
    rafId = requestAnimationFrame(frame);
    const rawDt = Math.min(GAME_CONFIG.MAX_FRAME_DT, Math.max(0, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;

    const st = controller.getState();
    if (st.screen !== GAME_SCREENS.COMBAT) return;

    const combat = st.combat || {};
    const speed = combat.speed || 1;

    if (!combat.paused) {
      const binds = { ...DEFAULT_KEYBINDINGS, ...(st.settings?.keybindings || {}) };
      let mx = 0;
      let my = 0;
      if (heldKeys.has(binds.moveLeft) || heldKeys.has('ArrowLeft')) mx -= 1;
      if (heldKeys.has(binds.moveRight) || heldKeys.has('ArrowRight')) mx += 1;
      if (heldKeys.has(binds.moveUp) || heldKeys.has('ArrowUp')) my -= 1;
      if (heldKeys.has(binds.moveDown) || heldKeys.has('ArrowDown')) my += 1;
      const joy = combatView?.getJoyVector() || { x: 0, y: 0 };
      if (Math.hypot(joy.x, joy.y) > 0.05) { mx = joy.x; my = joy.y; }
      const len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }

      accumDt += rawDt * speed;
      const fixed = GAME_CONFIG.FIXED_DT;
      while (accumDt >= fixed) {
        const interact = pendingInteractPress;
        pendingInteractPress = false;
        controller.stepFrame(fixed, { moveX: mx, moveY: my, interactPressed: interact });
        accumDt -= fixed;
        // Stop stepping immediately if screen transitioned!
        if (controller.getState().screen !== GAME_SCREENS.COMBAT) break;
      }

      // Play emitted audio events
      const sndEvents = controller.getState().combat?.soundEvents;
      if (Array.isArray(sndEvents) && sndEvents.length) {
        for (const ev of sndEvents) audio.play(ev.name || ev.type || ev, ev.payload || ev);
        sndEvents.length = 0;
      }
    } else {
      pendingInteractPress = false;
    }

    const latest = controller.getState();
    if (latest.screen !== GAME_SCREENS.COMBAT) return;

    renderer?.render(latest, { nowSec: ts / 1000 });

    hudThrottleTimer += rawDt;
    if (hudThrottleTimer >= 0.066) {
      hudThrottleTimer = 0;
      combatView?.update(latest);
    }
  };

  rafId = requestAnimationFrame(frame);
}

// Global Keyboard Handler (Strict Esc Layering Stack per Doc 18 §4.1)
function onGlobalKeyDown(e) {
  audio.unlock?.();
  const st = controller.getState();
  const binds = { ...DEFAULT_KEYBINDINGS, ...(st.settings?.keybindings || {}) };

  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
    if (e.code === 'Escape') e.target.blur();
    return;
  }

  // Track held keys for combat movement
  heldKeys.add(e.code);

  if (e.code === 'Escape') {
    e.preventDefault();
    if (interwaveView?.isDragging()) {
      interwaveView.cancelDrag();
      interwaveView.render();
      return;
    }
    if (hasOpenModal()) {
      closeTopModalDialog();
      return;
    }
    if (currentScreen === 'settings_overlay') {
      const ret = settingsOverlayReturn;
      settingsOverlayReturn = null;
      if (ret) ret();
      else mountScreen(st.screen);
      return;
    }
    if (st.screen === GAME_SCREENS.COMBAT) {
      combatView?.openPauseMenu();
    } else if (st.screen === GAME_SCREENS.INTERWAVE) {
      interwaveView?.handleEsc();
    } else if ([GAME_SCREENS.ASTROLABE, GAME_SCREENS.GALLERY, GAME_SCREENS.CODEX, GAME_SCREENS.SETTINGS, GAME_SCREENS.LOBBY].includes(st.screen)) {
      controller.goToScreen(GAME_SCREENS.MAIN_MENU);
    }
    return;
  }

  if (st.screen === GAME_SCREENS.COMBAT) {
    if (e.code === binds.pauseToggle && !e.repeat) {
      e.preventDefault();
      if (hasOpenModal()) return;
      if (st.combat?.paused) controller.togglePause(false);
      else combatView?.openPauseMenu();
    } else if (e.code === binds.interactPortal && !e.repeat) {
      // Fresh press only! Holding F outside portal never triggers on entry.
      if (!st.combat?.paused && !hasOpenModal()) {
        pendingInteractPress = true;
      }
    }
  } else if (st.screen === GAME_SCREENS.INTERWAVE) {
    if (e.code === binds.toggleLootList && !e.repeat) {
      e.preventDefault();
      interwaveView?.toggleLootList();
    }
  }
}

function onGlobalKeyUp(e) {
  heldKeys.delete(e.code);
}

function onBlurOrHide() {
  heldKeys.clear();
  pendingInteractPress = false;
  combatView?.clearJoystick();
  const st = controller.getState();
  if (st.screen === GAME_SCREENS.COMBAT && !st.combat?.paused) {
    controller.togglePause(true);
    combatView?.update(controller.getState());
  } else if (st.screen === GAME_SCREENS.INTERWAVE && interwaveView?.isDragging()) {
    interwaveView.cancelDrag();
    interwaveView.render();
  }
}

window.addEventListener('keydown', onGlobalKeyDown);
window.addEventListener('keyup', onGlobalKeyUp);
window.addEventListener('blur', onBlurOrHide);
window.addEventListener('resize', resizeArena);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) onBlurOrHide();
});
window.addEventListener('pointerdown', () => audio.unlock?.(), { once: true });

// Bootstrap
async function boot() {
  try {
    await controller.init();
  } catch (err) {
    console.error('[UI Boot] controller.init error:', err);
  }

  const initState = controller.getState();
  audio.setVolumes?.({
    master: initState.settings?.masterVolume ?? 0.8,
    sfx: initState.settings?.sfxVolume ?? 0.8,
    ui: initState.settings?.uiVolume ?? 0.7,
  });
  audio.setMuted?.(Boolean(initState.settings?.muted));

  renderToastLayer(initState.toastQueue || [], (id) => controller.dismissToast?.(id));
  mountScreen(initState.screen || GAME_SCREENS.MAIN_MENU);

  controller.subscribe((next) => {
    renderToastLayer(next.toastQueue || [], (id) => controller.dismissToast?.(id));
    applyCosmeticBodyClasses(next.metaProfile);

    // Avoid blowing away live canvas during combat ticks
    if (next.screen !== currentScreen && currentScreen !== 'settings_overlay') {
      mountScreen(next.screen);
    }
  });
}

boot();
