/**
 * El proceso principal no escribe, lee ni ejecuta donde diga la ventana — bench de v1.0.18.
 *
 * Carga el IpcHandlers REAL con un `electron` simulado y llama a los canales como lo
 * haría una ventana comprometida: mandando rutas propias. Ver src/main/ipc-path-policy.js.
 *
 *   node scripts/test-ipc-path-policy.js
 *   node scripts/test-ipc-path-policy.js --quiet
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { makeCheckRegistry, run } = require('./lib/bench.js');
const { check, CHECKS } = makeCheckRegistry();

const handlers = {};
const dialogo = { abrir: null, guardar: null };
const fakeElectron = {
  ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; }, on: () => {}, removeHandler: () => {}, removeAllListeners: () => {} },
  dialog: {
    // v1.0.19: con ventana principal llegan (padre, opciones); sin ella, (opciones)
    showOpenDialog: async (a, b) => { dialogo.padre = b ? a : null; return dialogo.abrir ? { canceled: false, filePaths: [dialogo.abrir] } : { canceled: true, filePaths: [] }; },
    showSaveDialog: async (a, b) => { dialogo.padre = b ? a : null; return dialogo.guardar ? { canceled: false, filePath: dialogo.guardar } : { canceled: true }; }
  },
  app: { getPath: () => os.tmpdir(), getVersion: () => '0', getFileIcon: async () => null },
  shell: {}, desktopCapturer: {}, Menu: {}, screen: {}, clipboard: {}, nativeImage: {}, BrowserWindow: function () {}
};
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? fakeElectron : originalLoad.call(this, request, ...rest);
};
const IpcHandlers = require('../src/main/ipc-handlers.js');
const TextractorLauncher = require('../src/services/textractor-launcher.js');

/** Colaborador que acepta cualquier cosa sin hacer nada. */
const nada = () => new Proxy(function () {}, { get: (t, p) => (p === 'then' ? undefined : nada()), apply: () => nada() });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tuhua-ipc-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const en = (n) => path.join(tmp, n);
const settings = { xuatConnectedPath: 'C:\\Juegos\\real\\juego.exe' };
const llamadas = [];
const store = {
  get: (k) => (k === undefined ? { ...settings } : settings[k]),
  set: (a, b) => { if (typeof a === 'string') settings[a] = b; else Object.assign(settings, a); }
};
const glossary = new Proxy({ importFromFile: (p) => { llamadas.push(['importar', p]); return 1; }, exportToFile: (p) => { llamadas.push(['exportar', p]); fs.writeFileSync(p, '[]'); return 0; } }, { get: (t, p) => t[p] || nada() });
const pipeline = new Proxy({ getHistory: () => [{ original: 'a', translated: 'b' }] }, { get: (t, p) => t[p] || nada() });
const profileStore = new Proxy({ getActive: () => ({ id: 'p1', glossary: [] }) }, { get: (t, p) => t[p] || nada() });
const h = new IpcHandlers(store, pipeline, glossary, nada(), nada(), nada(), nada(), nada(), nada(), nada(), nada(), nada(), profileStore, null, null);
h.register();

check('los-canales-para-pedir-una-ruta-ya-no-existen', () => {
  const quedan = ['browse-save-json', 'browse-open-json'].filter((c) => handlers[c]);
  return { pass: quedan.length === 0 && !!handlers['import-glossary'], actual: quedan };
}, 'Pedir la ruta en un canal y devolverla en otro dejaba que la ventana mandara cualquiera.');

check('importar-lee-lo-elegido-en-el-dialogo-no-lo-que-diga-la-ventana', async () => {
  llamadas.length = 0; dialogo.abrir = en('elegido.json');
  await handlers['import-glossary']({}, { filePath: '/etc/passwd', scope: 'global' });
  return { pass: llamadas.length === 1 && llamadas[0][1] === en('elegido.json'), actual: llamadas };
});

check('exportar-escribe-solo-donde-se-eligio', async () => {
  dialogo.guardar = en('destino.json');
  const atacante = en('pisado-por-la-ventana.json');
  await handlers['export-glossary']({}, { filePath: atacante, scope: 'profile' });
  await handlers['export-history']({}, atacante);
  return { pass: fs.existsSync(en('destino.json')) && !fs.existsSync(atacante), actual: fs.readdirSync(tmp) };
});

check('cancelar-el-dialogo-no-toca-el-disco', async () => {
  llamadas.length = 0; dialogo.guardar = null; dialogo.abrir = null;
  const antes = fs.readdirSync(tmp).length;
  const r = [await handlers['export-glossary']({}, { scope: 'global' }), await handlers['export-history']({}), await handlers['import-glossary']({}, { scope: 'global' })];
  return { pass: r.every((x) => x.canceled === true) && llamadas.length === 0 && fs.readdirSync(tmp).length === antes, actual: r };
});

check('XUAT-sin-juego-elegido-no-inspecciona-ni-instala', async () => {
  const d = await handlers['xuat-detect-game']({}, en('juego.exe'));
  const i = await handlers['xuat-install-in-game']({}, { exePath: en('juego.exe'), port: 8419 });
  return { pass: d.error === 'No game selected' && i.success === false && i.error === 'No game selected', actual: { d, i } };
}, 'Instalar copia plugins junto al ejecutable: con la ruta libre era escribir en cualquier carpeta.');

check('XUAT-actua-sobre-el-juego-elegido-e-ignora-la-ruta-que-llegue', async () => {
  dialogo.abrir = en('elegido.exe');
  await handlers['xuat-select-game']({});
  const d = await handlers['xuat-detect-game']({}, '/otra/carpeta/otro.exe');
  return { pass: h._xuatSelectedExe === en('elegido.exe') && d.error !== 'No game selected', actual: { sel: h._xuatSelectedExe, d } };
});

check('la-ventana-no-puede-cambiar-el-juego-conectado', async () => {
  await handlers['save-settings']({}, { xuatConnectedPath: '/carpeta/ajena/x.exe', xuatConnectedGame: 'x', outputFontSize: 30 });
  return { pass: settings.xuatConnectedPath === 'C:\\Juegos\\real\\juego.exe' && settings.outputFontSize === 30, actual: { path: settings.xuatConnectedPath, font: settings.outputFontSize } };
}, 'xuat-update-language escribe AutoTranslatorConfig.ini dentro de esa carpeta.');

// ─── Ejecutable de Textractor ─────────────────────────────────────────────
function comoWindows(fn) {
  const real = process.platform;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  try { return fn(); } finally { Object.defineProperty(process, 'platform', { value: real }); }
}
const launcher = new TextractorLauncher();
for (const n of ['TextractorCLI.exe', 'Textractor.exe', 'textractor-cualquiera.exe', 'calc.exe']) fs.writeFileSync(en(n), 'MZ');
const validar = (p) => comoWindows(() => launcher.validatePath(p));

check('los-ejecutables-de-Textractor-se-aceptan', () => {
  const r = ['TextractorCLI.exe', 'Textractor.exe'].map((n) => validar(en(n)).valid);
  return { pass: r.every(Boolean), actual: r };
});

check('cualquier-otro-programa-se-rechaza-aunque-lleve-textractor-en-el-nombre', () => {
  const r = ['textractor-cualquiera.exe', 'calc.exe'].map((n) => validar(en(n)));
  return { pass: r.every((x) => !x.valid && x.messageKey === 'val_not_textractor'), actual: r.map((x) => x.messageKey) };
}, 'Antes bastaba con que el nombre CONTUVIERA «textractor».');

check('una-ruta-de-red-se-rechaza-antes-de-abrirla', () => {
  const r = ['\\\\servidor\\recurso\\TextractorCLI.exe', '//servidor/recurso/TextractorCLI.exe', '"\\\\servidor\\x\\TextractorCLI.exe"'].map(validar);
  return { pass: r.every((x) => !x.valid && x.messageKey === 'val_network_path'), actual: r.map((x) => x.messageKey) };
});

check('los-dialogos-salen-con-la-ventana-principal-como-padre', async () => {
  const ventana = { isDestroyed: () => false, isVisible: () => true };
  const antes = h.windowManager;
  h.windowManager = new Proxy({ mainWindow: ventana }, { get: (t, p) => (p in t ? t[p] : nada()) });
  dialogo.abrir = null; dialogo.guardar = null;
  const padres = [];
  for (const [canal, arg] of [['import-glossary', { scope: 'global' }], ['export-glossary', { scope: 'global' }], ['export-history'], ['xuat-select-game'], ['textractor-browse-cli']]) {
    dialogo.padre = undefined;
    await handlers[canal]({}, arg);
    padres.push([canal, dialogo.padre === ventana]);
  }
  ventana.isVisible = () => false; // oculta en la bandeja: sin padre, o el diálogo no se vería
  dialogo.padre = undefined;
  await handlers['export-history']({});
  const oculta = dialogo.padre === null;
  h.windowManager = antes;
  return { pass: padres.every((p) => p[1]) && oculta, actual: { padres, oculta } };
}, 'Sin padre, en un equipo con dos monitores el diálogo podía abrirse en el otro.');

run('ipc path policy bench', CHECKS);
