/**
 * Global Keyboard Shortcuts
 * Registers system-wide hotkeys for common actions.
 *
 * v3.11.25: Added OCR capture trigger shortcut (Ctrl+Shift+S).
 *           When OCR mode is active, pressing the hotkey performs
 *           an immediate capture without going to the UI.
 * v1.0.19: cada atajo de usuario se puede cambiar o desactivar. En juegos
 *          Ren'Py, mantener Ctrl salta el texto, así que los de fábrica
 *          (Ctrl+Shift+X) molestaban justo mientras se jugaba.
 */
const { globalShortcut } = require('electron');

/** Atajos de usuario y su combinación de fábrica. '' = desactivado. */
const DEFAULT_SHORTCUTS = Object.freeze({
  'main-window': 'CommandOrControl+Shift+L',
  overlays: 'CommandOrControl+Shift+E',
  'click-through': 'CommandOrControl+Shift+M',
  retranslate: 'CommandOrControl+Shift+R',
  opacity: 'CommandOrControl+Shift+O',
  'ocr-capture': 'CommandOrControl+Shift+S'
});
/** DevTools es de desarrollo: fijo y fuera de la interfaz. */
const DEVTOOLS_SHORTCUT = 'CommandOrControl+Shift+D';

/**
 * Sólo combinaciones que no se coman el tecleo normal: una tecla F sola, o una
 * tecla con Ctrl o Alt (Shift solo no basta: serían las mayúsculas).
 */
const ACCELERATOR = /^(CommandOrControl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F(?:[1-9]|1[0-2])|Space|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right)$/;
function isValidAccelerator(accelerator) {
  const m = typeof accelerator === 'string' && ACCELERATOR.exec(accelerator);
  if (!m) return false;
  const [, ctrl, alt, , key] = m;
  return !!(ctrl || alt) || /^F\d/.test(key);
}

class ShortcutManager {
  constructor(windowManager, pipeline, textractor, clipboardWatcher, ocrService) {
    this.windowManager = windowManager;
    this.pipeline = pipeline;
    this.textractor = textractor;
    this.clipboardWatcher = clipboardWatcher;
    // v3.11.25: OCR service reference for hotkey-triggered capture
    this.ocrService = ocrService;
    this.registered = false;
    // v3.11.25: OCR capture callback — set by ipc-handlers when OCR starts
    this._ocrCaptureCallback = null;
    this.bindings = { ...DEFAULT_SHORTCUTS };
  }

  /** Aplica lo guardado por el usuario; lo que no sirva queda de fábrica. */
  setBindings(saved) {
    this.bindings = { ...DEFAULT_SHORTCUTS };
    for (const id of Object.keys(DEFAULT_SHORTCUTS)) {
      const accel = saved ? saved[id] : undefined;
      if (accel === '' || isValidAccelerator(accel)) this.bindings[id] = accel;
    }
  }

  getBindings() {
    return { ...this.bindings };
  }

  /** false si el sistema no lo entrega (lo usa otro programa, o falla). */
  _bind(accelerator, action) {
    try {
      const ok = globalShortcut.register(accelerator, action) !== false;
      if (!ok) console.warn(`[Shortcuts] ${accelerator} is taken by another application`);
      return ok;
    } catch (e) {
      console.warn(`Failed to register ${accelerator}:`, e.message);
      return false;
    }
  }

  /**
   * Cambia (o desactiva, con '') un atajo. Si el nuevo no se puede registrar,
   * se conserva el anterior.
   * @returns {{success: boolean, error?: 'unknown'|'invalid'|'duplicate'|'taken', conflictWith?: string}}
   */
  rebind(id, accelerator) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SHORTCUTS, id)) return { success: false, error: 'unknown' };
    if (accelerator !== '' && !isValidAccelerator(accelerator)) return { success: false, error: 'invalid' };
    if (accelerator) {
      if (accelerator === DEVTOOLS_SHORTCUT) return { success: false, error: 'taken' };
      const other = Object.keys(this.bindings).find((k) => k !== id && this.bindings[k] === accelerator);
      if (other) return { success: false, error: 'duplicate', conflictWith: other };
    }
    const previous = this.bindings[id];
    if (this.registered) {
      if (previous) globalShortcut.unregister(previous);
      if (accelerator && !this._bind(accelerator, this._actions()[id])) {
        if (previous) this._bind(previous, this._actions()[id]);
        return { success: false, error: 'taken' };
      }
    }
    this.bindings[id] = accelerator;
    return { success: true };
  }

  /** Mientras el usuario está eligiendo una combinación, que ninguna actúe. */
  suspend() {
    this.unregister();
  }

  resume() {
    this.register();
  }

  /**
   * v3.11.25: Set the OCR capture callback function.
   * Called by ipc-handlers when OCR mode starts to provide a
   * function that captures the screen region and runs OCR.
   * @param {Function} callback - async () => void
   */
  setOcrCaptureCallback(callback) {
    this._ocrCaptureCallback = callback;
  }

  _actions() {
    return {
      // Toggle main window visibility
      'main-window': () => {
        const { main } = this.windowManager.getAllWindows();
        if (!main) return;
        if (main.isVisible()) {
          main.hide();
        } else {
          main.show();
          main.focus();
        }
      },

      // Toggle overlay visibility
      overlays: () => {
        const { outputOverlay } = this.windowManager.getAllWindows();
        const visible = outputOverlay && outputOverlay.isVisible();
        this.windowManager.toggleOverlays(!visible);
      },

      // Toggle click-through mode
      'click-through': () => {
        this.windowManager.toggleClickThrough();
        // Notify overlays
        this.windowManager.sendToMainWindow('shortcut-pressed', {
          action: 'toggle-clickthrough',
          state: this.windowManager.clickThrough
        });
      },

      // Manual re-translate (useful for clipboard mode)
      retranslate: () => {
        this.windowManager.sendToMainWindow('shortcut-pressed', {
          action: 'retranslate'
        });
      },

      // Cycle overlay opacity
      opacity: () => {
        this.windowManager.sendToMainWindow('shortcut-pressed', {
          action: 'cycle-opacity'
        });
      },

      // v3.11.25: OCR capture trigger — press to capture and translate now.
      // Only fires when OCR mode is active and a capture callback is set.
      // This is the equivalent of LunaTranslator's "click to capture" feature,
      // but implemented as a global hotkey for reliability.
      'ocr-capture': async () => {
        if (!this._ocrCaptureCallback) {
          console.log('[Shortcuts] OCR capture hotkey pressed, but no OCR callback set');
          return;
        }
        try {
          console.log('[Shortcuts] OCR capture hotkey triggered');
          await this._ocrCaptureCallback();
        } catch (err) {
          console.error('[Shortcuts] OCR capture error:', err.message);
        }
      }
    };
  }

  register() {
    if (this.registered) return;
    this.registered = true;

    const actions = this._actions();
    for (const id of Object.keys(DEFAULT_SHORTCUTS)) {
      if (this.bindings[id]) this._bind(this.bindings[id], actions[id]);
    }

    // v3.13.40-fix: Menu.setApplicationMenu(null) (src/main/index.js)
    // removed Electron's default File/Edit/View/Window/Help bar — the
    // F12/Ctrl+Shift+I DevTools shortcut was wired through that menu's
    // "Toggle Developer Tools" accelerator, so it silently died with it.
    // First attempt at rebinding it was a `before-input-event` listener on
    // webContents (fires on every keystroke) — pulled after real testing
    // showed typing in text inputs stopped working until DevTools was
    // opened once. globalShortcut only fires for this exact combo, same
    // mechanism as the shortcuts above, so it can't intercept normal
    // typing the way a per-keystroke hook can.
    this._bind(DEVTOOLS_SHORTCUT, () => {
      const { main } = this.windowManager.getAllWindows();
      if (main) main.webContents.toggleDevTools();
    });
  }

  unregister() {
    if (!this.registered) return;
    globalShortcut.unregisterAll();
    this.registered = false;
  }
}

module.exports = ShortcutManager;
module.exports.DEFAULT_SHORTCUTS = DEFAULT_SHORTCUTS;
module.exports.isValidAccelerator = isValidAccelerator;
