/**
 * Cambiar de perfil o de método — bench de v1.0.19.
 *
 * Tres defectos vistos en pruebas reales: al cargar un perfil se marcaba el método
 * nuevo pero no se detenía ni arrancaba nada; cambiar de método no pausaba; y
 * «Detener» en el panel XUAT pausaba sólo la ventana, así que el overlay aparecía
 * estando «pausado». Ahora el proceso principal pausa, detiene todo y prepara el
 * método nuevo. Carga el IpcHandlers REAL con un `electron` simulado.
 *
 *   node scripts/test-method-switch.js
 *   node scripts/test-method-switch.js --quiet
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { makeCheckRegistry, run } = require('./lib/bench.js');
const { check, CHECKS } = makeCheckRegistry();

const handlers = {};
const fakeElectron = {
  ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; }, on: () => {}, removeHandler: () => {}, removeAllListeners: () => {} },
  dialog: {}, app: { getPath: () => '/tmp', getVersion: () => '0' }, shell: {}, desktopCapturer: {}, Menu: {}, screen: {}, clipboard: {}, nativeImage: {}, BrowserWindow: function () {}
};
const originalLoad = Module._load;
Module._load = function (request, ...rest) { return request === 'electron' ? fakeElectron : originalLoad.call(this, request, ...rest); };
const IpcHandlers = require('../src/main/ipc-handlers.js');

const nada = () => new Proxy(function () {}, { get: (t, p) => (p === 'then' ? undefined : nada()), apply: () => nada() });
const conNada = (obj) => new Proxy(obj, { get: (t, p) => (p in t ? t[p] : nada()) });

/** Una app mínima con todo "en marcha" y un registro de lo que se llama. */
function montar(settingsIniciales, perfiles = {}) {
  const log = [];
  const settings = { inputMethod: 'textractor', translationActive: true, textractorPort: 9251, textractorCliPath: 'C:\\t\\TextractorCLI.exe', ...settingsIniciales };
  let activo = 'p0';
  const store = { get: (k, d) => (k === undefined ? { ...settings } : (settings[k] === undefined ? d : settings[k])), set: (a, b) => { if (typeof a === 'string') settings[a] = b; else Object.assign(settings, a); } };
  const anota = (nombre) => (...x) => { log.push(nombre); };
  const windowManager = conNada({ showOutputOverlay: anota('overlay.mostrar'), hideOutputOverlay: anota('overlay.ocultar'), clearOverlayContent: () => {}, closeCaptureArea: anota('captura.cerrar'), sendToMainWindow: () => {}, sendToCaptureArea: () => {} });
  const textractor = conNada({ disconnect: anota('tcp.desconectar'), reconfigure: anota('tcp.conectar') });
  const launcher = conNada({ kill: anota('cli.matar'), configure: () => {} });
  const clipboard = conNada({ start: anota('portapapeles.arrancar'), stop: anota('portapapeles.parar') });
  const xuat = conNada({ stop: async () => { log.push('xuat.parar'); }, start: async () => { log.push('xuat.arrancar'); } });
  const ocr = conNada({ stopAutoCapture: anota('ocr.parar'), terminate: async () => { log.push('ocr.terminar'); } });
  const profileStore = conNada({ getById: (id) => perfiles[id], getActiveId: () => activo, setActive: (id) => { activo = id; }, update: () => {}, getActive: () => null });
  const h = new IpcHandlers(store, nada(), nada(), nada(), windowManager, textractor, clipboard, launcher, ocr, xuat, nada(), nada(), profileStore, null, null);
  h.register();
  h._translationActive = settings.translationActive;
  return { h, log, settings };
}
const detenidoTodo = (log) => ['tcp.desconectar', 'cli.matar', 'portapapeles.parar', 'xuat.parar'].filter((x) => !log.includes(x));
const enPausa = (m) => m.h._translationActive === false && m.settings.translationActive === false && m.log.includes('overlay.ocultar') && !m.log.includes('overlay.mostrar');
const perfil = (metodo) => ({ p1: { id: 'p1', inputMethod: metodo, history: [], glossary: [] } });

check('cargar-un-perfil-con-otro-metodo-detiene-el-anterior-y-queda-en-pausa', async () => {
  const m = montar({ inputMethod: 'xuat' }, perfil('textractor'));
  await handlers['load-profile']({}, 'p1');
  return { pass: detenidoTodo(m.log).length === 0 && enPausa(m) && m.log.includes('tcp.conectar'), actual: { falta: detenidoTodo(m.log), log: m.log } };
}, 'Antes: el servidor XUAT quedaba abierto y no se conectaba nada, porque el método ya estaba guardado cuando la ventana lo aplicaba.');

check('cargar-un-perfil-del-mismo-metodo-tambien-reinicia', async () => {
  const m = montar({ inputMethod: 'textractor' }, perfil('textractor'));
  await handlers['load-profile']({}, 'p1');
  return { pass: m.log.includes('cli.matar') && enPausa(m), actual: m.log };
}, 'Otro perfil es otro juego: el TextractorCLI enganchado al anterior no sirve.');

check('cambiar-de-metodo-con-los-botones-pausa', async () => {
  const m = montar({ inputMethod: 'textractor' });
  await handlers['save-settings']({}, { inputMethod: 'clipboard' });
  return { pass: enPausa(m) && !m.log.includes('portapapeles.arrancar') && m.log.includes('cli.matar'), actual: m.log };
});

check('guardar-ajustes-sin-cambiar-de-metodo-no-pausa', async () => {
  const m = montar({ inputMethod: 'textractor' });
  await handlers['save-settings']({}, { inputMethod: 'textractor', outputFontSize: 30 });
  return { pass: m.h._translationActive === true && !m.log.includes('cli.matar') && m.log.includes('overlay.mostrar'), actual: m.log };
}, '«Aplicar y Guardar» manda el método siempre: no puede pausar ni matar el CLI.');

check('el-play-despues-del-cambio-arranca-el-portapapeles', async () => {
  const m = montar({ inputMethod: 'textractor' });
  await handlers['save-settings']({}, { inputMethod: 'clipboard' });
  await handlers['save-settings']({}, { translationActive: true });
  return { pass: m.log.includes('portapapeles.arrancar') && m.h._translationActive === true, actual: m.log };
});

check('Detener-en-el-panel-XUAT-pausa-tambien-el-proceso-principal', async () => {
  const m = montar({ inputMethod: 'xuat' });
  await handlers['xuat-stop-server']({});
  const pausado = m.h._translationActive === false && m.settings.translationActive === false;
  await handlers['xuat-start-server']({}, 8419);
  const activo = m.h._translationActive === true && m.settings.translationActive === true;
  return { pass: pausado && activo, actual: { pausado, activo } };
}, 'Antes la ventana mostraba PAUSADO y el principal seguía activo: al cambiar de método aparecía el overlay.');

check('el-servidor-XUAT-no-cambia-el-estado-si-el-metodo-es-otro', async () => {
  const m = montar({ inputMethod: 'textractor' });
  await handlers['xuat-stop-server']({});
  return { pass: m.h._translationActive === true, actual: m.h._translationActive };
});

check('la-sesion-de-OCR-se-cierra-al-cambiar', async () => {
  const m = montar({ inputMethod: 'ocr' }, perfil('clipboard'));
  m.h._ocrActive = true;
  await handlers['load-profile']({}, 'p1');
  return { pass: ['ocr.parar', 'ocr.terminar', 'captura.cerrar'].every((x) => m.log.includes(x)) && m.h._ocrActive === false, actual: m.log };
});

check('la-ventana-muestra-la-pausa', () => {
  const r = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'main', 'renderer.js'), 'utf8');
  const porBoton = /previousInputMethod && previousInputMethod !== method\) \{\s*translationActive = false;\s*ocrSessionActive = false;\s*updateToggleUI\(\);/.test(r);
  const porPerfil = /const result = await api\.loadProfile\(id\);\s*if \(result\.success\) \{[\s\S]{0,200}translationActive = false;/.test(r);
  return { pass: porBoton && porPerfil, actual: { porBoton, porPerfil } };
});

/** ↻ en modo OCR: `leido` es lo que hay ahora en la región. */
async function retraducir(leido, extra = {}) {
  const m = montar({ inputMethod: 'ocr', ...extra });
  const hecho = [];
  m.h._ocrActive = true;
  m.h._lastHandledText = 'linea a medias';
  m.h._lastOcrRawText = 'linea a medias';
  m.h._captureScreenRegion = async () => Buffer.alloc(1);
  m.h.ocrService = { _isReady: true, _isBusy: false, recognize: async (_i, o) => { hecho.push(`leer(emit:${o.emit})`); return { text: leido }; } };
  m.h._handleText = async (t) => { hecho.push(`normal:${t}`); };
  m.h.pipeline = { translateNow: async (t) => { hecho.push(`sin-memoria:${t}`); return 'x'; }, getHistory: () => [] };
  await m.h._retranslateCurrent();
  return hecho;
}

check('retraducir-en-OCR-lee-la-pantalla-y-traduce-lo-nuevo', async () => {
  const hecho = await retraducir('linea a medias y completa');
  return { pass: JSON.stringify(hecho) === JSON.stringify(['leer(emit:false)', 'normal:linea a medias y completa']), actual: hecho };
}, 'Antes ↻ volvía a traducir la frase cortada.');

check('retraducir-la-misma-linea-salta-la-memoria', async () => {
  const hecho = await retraducir('linea a medias');
  return { pass: hecho.includes('sin-memoria:linea a medias') && !hecho.some((x) => x.startsWith('normal:')), actual: hecho };
});

check('retraducir-en-pausa-no-captura-la-pantalla', async () => {
  const hecho = await retraducir('otra cosa', { translationActive: false });
  return { pass: !hecho.some((x) => x.startsWith('leer')), actual: hecho };
});

check('reiniciar-el-servidor-XUAT-enseguida-no-lo-mata', async () => {
  const XuatServer = require('../src/services/xuat-server.js');
  const server = new XuatServer({ port: 18439 });
  server.port = 18439;
  await server.start();
  await server.stop();
  await server.start();
  await new Promise((r) => setTimeout(r, 3400)); // más que el temporizador de forzado
  const vivo = server.getStatus().running && !!server.server && server.server.listening;
  await server.stop();
  return { pass: vivo, actual: vivo };
}, 'El temporizador del servidor anterior cerraba el nuevo.');

run('method switch bench', CHECKS);
