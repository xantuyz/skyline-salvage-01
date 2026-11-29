// Input: mouse placement on the canvas plus the keyboard shortcuts.
// Mouse coordinates are converted into the fixed 1280x720 arena space, so
// placement works the same at any window size. The canvas itself never
// listens for keys — the window does, and the game decides what each key
// means for the current screen.
import { FIELD } from './config.js';

export const ACTION_TEST = 1;
export const ACTION_PAUSE = 2;
export const ACTION_UNDO = 4;
export const ACTION_ROTATE = 8;
export const ACTION_SNAP = 16;
export const ACTION_MUTE = 32;
export const ACTION_DELETE = 64;
export const ACTION_CONFIRM = 128;

export function createInput(canvas, renderer) {
  const input = {
    mouseX: FIELD.width / 2,
    mouseY: FIELD.height / 2,
    mouseDown: false,
    mouseDownAt: null,
    actions: 0,
    keys: new Set(),
  };
  // Convert a mouse event into arena coordinates using the renderer's
  // view (its scale and offsets are in device pixels; the event is in
  // CSS pixels, so divide both by the device pixel ratio).
  function toArena(event) {
    const rect = canvas.getBoundingClientRect();
    const view = renderer.view;
    const dpr = canvas.width / rect.width || 1;
    const scaleCss = view.scale / dpr;
    const offsetXCss = view.offsetX / dpr;
    const offsetYCss = view.offsetY / dpr;
    return {
      x: (event.clientX - rect.left - offsetXCss) / scaleCss,
      y: (event.clientY - rect.top - offsetYCss) / scaleCss,
    };
  }
  canvas.addEventListener('mousemove', (event) => {
    const p = toArena(event);
    input.mouseX = p.x;
    input.mouseY = p.y;
  });
  canvas.addEventListener('mousedown', (event) => {
    const p = toArena(event);
    input.mouseX = p.x;
    input.mouseY = p.y;
    input.mouseDown = true;
    input.mouseDownAt = { x: p.x, y: p.y, button: event.button };
    if (event.button === 2) input.actions |= ACTION_DELETE;
  });
  canvas.addEventListener('mouseup', (event) => {
    const p = toArena(event);
    input.mouseX = p.x;
    input.mouseY = p.y;
    input.mouseDown = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    const key = event.key.toLowerCase();
    input.keys.add(key);
    if (key === ' ') {
      input.actions |= ACTION_TEST;
      event.preventDefault();
    } else if (key === 'p' || key === 'escape') input.actions |= ACTION_PAUSE;
    else if (key === 'r') input.actions |= ACTION_ROTATE;
    else if (key === 'g') input.actions |= ACTION_SNAP;
    else if (key === 'm') input.actions |= ACTION_MUTE;
    else if (key === 'enter') input.actions |= ACTION_CONFIRM;
    else if ((event.ctrlKey || event.metaKey) && key === 'z') {
      input.actions |= ACTION_UNDO;
      event.preventDefault();
    } else if (key === 'delete' || key === 'backspace') input.actions |= ACTION_DELETE;
    else if (/^[1-9]$/.test(key)) input.actions |= 0; // Handled by the game via input.keys.
  });
  window.addEventListener('keyup', (event) => {
    input.keys.delete(event.key.toLowerCase());
  });
  return input;
}

/** Take and clear the queued one-shot actions. */
export function takeActions(input) {
  const actions = input.actions;
  input.actions = 0;
  return actions;
}
