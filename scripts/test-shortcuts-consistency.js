/**
 * Shortcut consistency bench — v1.0.2.
 *
 * Existe porque el MISMO defecto apareció dos veces: un atajo global que se
 * registra en shortcuts.js, emite su evento, y el renderer no tiene ninguna
 * rama que lo maneje. Falla en silencio — el atajo simplemente "no hace nada",
 * que es imposible de distinguir de un conflicto de teclas con otra app de
 * Windows.
 *
 *   - Ctrl+Shift+R: registrado desde su primer commit, sin rama en
 *     handleShortcut(). Nunca funcionó hasta que se detectó en la Fase 9
 *     (v3.13.6x); hay un comentario en renderer.js contándolo.
 *   - Ctrl+Shift+O: exactamente lo mismo, encontrado probando los
 *     atajos que habíamos documentado (v1.0.2).
 *
 * Que pase dos veces no es mala suerte: nada ata las dos listas. El main
 * decide qué acciones emite y el renderer decide cuáles entiende, en archivos
 * distintos, sin ningún punto de contacto que se rompa cuando divergen.
 *
 * Y un tercer eje de deriva, del mismo reporte: la lista de atajos que la app
 * le MUESTRA al usuario en index.html tenía 4 entradas mientras shortcuts.js
 * registraba 7 — la app mentía sobre sus propios atajos.
 *
 * Análisis estático puro sobre el texto de los tres archivos. Sin Electron,
 * sin DOM.
 *
 *   node scripts/test-shortcuts-consistency.js
 *   node scripts/test-shortcuts-consistency.js --quiet
 */
const fs = require('fs');
const path = require('path');

const { makeEagerCheckRegistry } = require('./lib/bench.js');
const { check, report } = makeEagerCheckRegistry();

const root = path.join(__dirname, '..');
const shortcutsSrc = fs.readFileSync(path.join(root, 'src', 'main', 'shortcuts.js'), 'utf8');
const rendererSrc = fs.readFileSync(path.join(root, 'renderer', 'main', 'renderer.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(root, 'renderer', 'main', 'index.html'), 'utf8');

// ─── Extracción ────────────────────────────────────────────────────────────

/** El módulo real, con un globalShortcut simulado que anota lo registrado. */
const Module = require('module');
const sistema = new Map();
const ocupados = new Set();
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request !== 'electron') return originalLoad.call(this, request, ...rest);
  return { globalShortcut: {
    register: (a, fn) => { if (ocupados.has(a) || sistema.has(a)) return false; sistema.set(a, fn); return true; },
    unregister: (a) => { sistema.delete(a); },
    unregisterAll: () => { sistema.clear(); }
  } };
};
const ShortcutManager = require('../src/main/shortcuts.js');
const { DEFAULT_SHORTCUTS, isValidAccelerator } = ShortcutManager;

/** Aceleradores que se registran de fábrica. */
const registered = (() => {
  const m = new ShortcutManager({});
  m.register();
  const list = [...sistema.keys()].map((a) => a.replace('CommandOrControl', 'Ctrl'));
  m.unregister();
  return list;
})();

/** Acciones que el main manda al renderer dentro del payload shortcut-pressed. */
const emittedActions = [...shortcutsSrc.matchAll(/action:\s*'([^']+)'/g)].map((m) => m[1]);

/** Acciones que el renderer sabe manejar: data.action === 'xxx' en handleShortcut(). */
const handlerBody = (() => {
  const start = rendererSrc.indexOf('function handleShortcut');
  if (start === -1) return '';
  // Corta en la próxima declaración de función de nivel superior; alcanza
  // porque handleShortcut() no anida funciones con esa indentación.
  const rest = rendererSrc.slice(start + 1);
  const end = rest.search(/\n        function /);
  return end === -1 ? rest : rest.slice(0, end);
})();
const handledActions = [...handlerBody.matchAll(/data\.action\s*===\s*'([^']+)'/g)].map((m) => m[1]);

/** Aceleradores que la app le muestra al usuario en la referencia de atajos. */
const shownInUi = (() => {
  const grid = htmlSrc.match(/id="shortcuts-grid"[\s\S]*?<\/div>\s*<\/div>/);
  if (!grid) return [];
  return [...grid[0].matchAll(/<kbd[^>]*>([^<]+)<\/kbd>/g)].map((m) => m[1].trim());
})();

/**
 * Atajos deliberadamente fuera de la referencia de la UI. Cualquier cosa acá
 * necesita un motivo escrito: la lista existe para que omitir un atajo sea una
 * decisión, no un olvido.
 */
const UI_EXEMPT = new Map([
  ['Ctrl+Shift+D', 'DevTools — herramienta de desarrollo, no le sirve al usuario final'],
]);

// ─── Checks ────────────────────────────────────────────────────────────────

check('every-emitted-action-is-handled', () => {
  const orphans = emittedActions.filter((a) => !handledActions.includes(a));
  return { pass: orphans.length === 0, actual: orphans };
}, 'El defecto que este archivo existe para atrapar: el main emite una acción que el renderer ignora, así que el atajo no hace nada y falla en silencio. Pasó con Ctrl+Shift+R y después con Ctrl+Shift+O.');

check('every-handled-action-is-emitted', () => {
  const dead = handledActions.filter((a) => !emittedActions.includes(a));
  return { pass: dead.length === 0, actual: dead };
}, 'La dirección inversa: una rama en handleShortcut() para una acción que ya nadie emite es código muerto que aparenta cobertura.');

check('registered-shortcuts-are-shown-in-ui', () => {
  const missing = registered.filter((k) => !shownInUi.includes(k) && !UI_EXEMPT.has(k));
  return { pass: missing.length === 0, actual: missing };
}, 'La app tiene que mostrar los atajos que realmente registra. Llegó a mostrar 4 de 7; el usuario no puede descubrir lo que no está listado.');

check('ui-shows-no-unregistered-shortcuts', () => {
  const phantom = shownInUi.filter((k) => !registered.includes(k));
  return { pass: phantom.length === 0, actual: phantom };
}, 'Peor que omitir uno: prometer un atajo que no existe. El README y el sitio llegaron a documentar Ctrl+Shift+T y Ctrl+Shift+C, que nunca se registraron.');

check('ui-shortcut-labels-are-translatable', () => {
  const grid = htmlSrc.match(/id="shortcuts-grid"[\s\S]*?<\/div>\s*<\/div>/);
  if (!grid) return { pass: false, actual: 'no se encontró #shortcuts-grid' };
  // Cada fila es <span>etiqueta</span><kbd>tecla</kbd>; el span necesita
  // data-i18n o queda clavado en un idioma.
  const rows = [...grid[0].matchAll(/<span([^>]*)>([^<]+)<\/span>\s*<kbd/g)];
  const untranslated = rows.filter(([, attrs]) => !attrs.includes('data-i18n')).map(([, , label]) => label.trim());
  return { pass: untranslated.length === 0, actual: untranslated };
}, 'Las 4 etiquetas originales estaban hardcodeadas en inglés y no seguían el idioma de la interfaz — reportado.');

check('exempt-shortcuts-are-actually-registered', () => {
  const stale = [...UI_EXEMPT.keys()].filter((k) => !registered.includes(k));
  return { pass: stale.length === 0, actual: stale };
}, 'Si un atajo exento deja de registrarse, su excepción queda huérfana y silenciaría un atajo futuro que reusara esa tecla.');

// ─── v1.0.19: atajos configurables ─────────────────────────────────────────

/** Un gestor recién registrado sobre un sistema limpio. */
function gestor(guardado) {
  sistema.clear(); ocupados.clear();
  const m = new ShortcutManager({});
  if (guardado !== undefined) m.setBindings(guardado);
  m.register();
  return m;
}

check('lo-que-muestra-la-ventana-es-editable', () => {
  const ids = [...htmlSrc.matchAll(/<kbd data-shortcut="([^"]+)"/g)].map((x) => x[1]).sort();
  const esperado = Object.keys(DEFAULT_SHORTCUTS).sort();
  return { pass: JSON.stringify(ids) === JSON.stringify(esperado), actual: ids };
});

check('solo-combinaciones-que-no-se-comen-el-tecleo', () => {
  const si = ['CommandOrControl+Shift+L', 'Alt+R', 'F8', 'Alt+Shift+F2', 'CommandOrControl+Space'];
  const no = ['R', 'Shift+R', 'Space', '', 'Ctrl+R', 'CommandOrControl+', 'F13', 'Shift+CommandOrControl+R'];
  const mal = [...si.filter((a) => !isValidAccelerator(a)), ...no.filter((a) => isValidAccelerator(a))];
  return { pass: mal.length === 0, actual: mal };
});

check('cambiar-un-atajo-suelta-el-anterior-y-registra-el-nuevo', () => {
  const m = gestor();
  const r = m.rebind('retranslate', 'Alt+R');
  return { pass: r.success && sistema.has('Alt+R') && !sistema.has('CommandOrControl+Shift+R'), actual: { r, claves: [...sistema.keys()] } };
});

check('desactivar-un-atajo-lo-suelta', () => {
  const m = gestor();
  const r = m.rebind('opacity', '');
  m.suspend(); m.resume();
  return { pass: r.success && !sistema.has('CommandOrControl+Shift+O') && m.getBindings().opacity === '', actual: [...sistema.keys()] };
});

check('una-combinacion-repetida-se-rechaza-y-dice-con-cual', () => {
  const m = gestor();
  const r = m.rebind('opacity', 'CommandOrControl+Shift+E');
  return { pass: !r.success && r.error === 'duplicate' && r.conflictWith === 'overlays' && sistema.has('CommandOrControl+Shift+O'), actual: r };
});

check('si-otro-programa-la-usa-se-conserva-la-anterior', () => {
  const m = gestor();
  ocupados.add('F9');
  const r = m.rebind('overlays', 'F9');
  return { pass: !r.success && r.error === 'taken' && sistema.has('CommandOrControl+Shift+E') && m.getBindings().overlays === 'CommandOrControl+Shift+E', actual: r };
});

check('lo-guardado-invalido-queda-de-fabrica', () => {
  const m = gestor({ overlays: 'Q', retranslate: 'F6', desconocido: 'F7', opacity: '' });
  const b = m.getBindings();
  return { pass: b.overlays === 'CommandOrControl+Shift+E' && b.retranslate === 'F6' && b.opacity === '' && !('desconocido' in b) && sistema.has('F6'), actual: b };
});

check('mientras-se-elige-no-actua-ninguno', () => {
  const m = gestor();
  m.suspend();
  const vacio = sistema.size === 0;
  m.rebind('retranslate', 'F6'); // cambiar suspendido no registra todavía
  const sigueVacio = sistema.size === 0;
  m.resume();
  return { pass: vacio && sigueVacio && sistema.has('F6'), actual: [...sistema.keys()] };
});

check('el-atajo-reasignado-hace-lo-mismo', () => {
  sistema.clear(); ocupados.clear();
  const enviados = [];
  const m = new ShortcutManager({ sendToMainWindow: (c, d) => enviados.push(d.action) });
  m.register();
  m.rebind('retranslate', 'F6');
  sistema.get('F6')();
  return { pass: enviados[0] === 'retranslate', actual: enviados };
});

report();
