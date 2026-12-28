// Shared UI context: controller, data, audio, renderer, modal state, action registry.
export const ctx = {
  ctl: null,
  data: null,
  audio: null,
  renderer: null,
  ui: { modal: null, rev: 0, toastSeq: 0 },
  handlers: Object.create(null),
  requestRender: () => {},
  requestModals: () => {},
};

export function on(name, fn) {
  ctx.handlers[name] = fn;
}

export function sfx(name, opts) {
  try {
    ctx.audio && ctx.audio.play && ctx.audio.play(name, opts);
  } catch (_) { /* audio is optional */ }
}

export function state() {
  return ctx.ctl.getState();
}

export function setModal(m) {
  ctx.ui.modal = m;
  ctx.ui.rev++;
  ctx.requestModals();
}

export function closeModal() {
  setModal(null);
}

export function patchModal(patch) {
  if (!ctx.ui.modal) return;
  ctx.ui.modal = { ...ctx.ui.modal, ...patch };
  ctx.ui.rev++;
  ctx.requestModals();
}

export function confirmDialog(text, onOk, opts = {}) {
  const back = ctx.ui.modal;
  setModal({
    type: 'confirm',
    text,
    okLabel: opts.okLabel || '确认',
    cancelLabel: opts.cancelLabel || '取消',
    onOk,
    back,
    danger: !!opts.danger,
  });
}
