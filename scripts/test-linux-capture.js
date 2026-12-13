/**
 * Captura de pantalla en Linux/Wayland — bench de v1.0.15.
 *
 * Fija la decisión de src/main/linux-capture.js y que se aplique ANTES de que la
 * app esté lista. La mecánica real (que con XDG_SESSION_TYPE=wayland Electron 28
 * contacta al portal en cada getSources(), y que con el interruptor vuelve a
 * capturar por X11) se verificó ejecutando Electron: sin el interruptor, 3
 * llamadas = 3 contactos al portal; con él, 2 fuentes de 1920x1080 en ~33 ms.
 *
 *   node scripts/test-linux-capture.js
 *   node scripts/test-linux-capture.js --quiet
 */
const fs = require('fs');
const path = require('path');
const { decidirCapturaLinux, aplicarCapturaX11, relanzarEnX11SiHaceFalta, FEATURE } = require('../src/main/linux-capture.js');
const { makeCheckRegistry, run } = require('./lib/bench.js');
const { check, CHECKS } = makeCheckRegistry();

const dec = (platform, env) => decidirCapturaLinux({ platform, env });

check('Linux-con-sesion-Wayland-apaga-PipeWire', () => {
  const r = dec('linux', { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' });
  return { pass: r.aplicar === true && r.motivo === 'wayland', actual: r };
}, 'El caso del reporte: un diálogo de selección de pantalla en cada captura del OCR.');

check('no-importa-si-falta-WAYLAND_DISPLAY-o-viene-en-mayusculas', () => {
  const a = dec('linux', { XDG_SESSION_TYPE: 'wayland' });
  const b = dec('linux', { XDG_SESSION_TYPE: 'Wayland' });
  return { pass: a.aplicar && b.aplicar, actual: { a, b } };
});

check('Linux-con-X11-no-cambia-nada', () => {
  const casos = [{ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' }, { DISPLAY: ':0' }, {}].map((env) => dec('linux', env));
  return { pass: casos.every((c) => c.aplicar === false), actual: casos };
});

check('Windows-y-macOS-nunca-se-tocan-aunque-el-entorno-diga-wayland', () => {
  const env = { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' };
  const casos = ['win32', 'darwin'].map((p) => dec(p, env));
  return { pass: casos.every((c) => c.aplicar === false && c.motivo === 'no-linux'), actual: casos };
}, 'El cambio es de Linux: en las otras plataformas tiene que ser un no-op.');

check('TUHUA_CAPTURA_PORTAL=1-deja-el-comportamiento-anterior', () => {
  const r = dec('linux', { XDG_SESSION_TYPE: 'wayland', TUHUA_CAPTURA_PORTAL: '1' });
  return { pass: r.aplicar === false && r.motivo === 'portal-por-pedido', actual: r };
}, 'Salida para quien juegue con una ventana Wayland NATIVA (por XWayland saldría en negro).');

check('aplicar-agrega-la-caracteristica', () => {
  const sw = {}; const app = { commandLine: { getSwitchValue: (k) => sw[k] || '', appendSwitch: (k, v) => { sw[k] = v; } } };
  aplicarCapturaX11(app);
  return { pass: sw['disable-features'] === FEATURE, actual: sw };
});

check('aplicar-NO-pisa-lo-que-ya-habia-en-disable-features', () => {
  const sw = { 'disable-features': 'OtraCosa,Mas' };
  const app = { commandLine: { getSwitchValue: (k) => sw[k] || '', appendSwitch: (k, v) => { sw[k] = v; } } };
  aplicarCapturaX11(app);
  return { pass: sw['disable-features'] === `OtraCosa,Mas,${FEATURE}`, actual: sw };
}, 'appendSwitch REEMPLAZA el valor: sin la fusión se perderían las características que el usuario ya apagó.');

check('aplicar-dos-veces-no-duplica', () => {
  const sw = {}; const app = { commandLine: { getSwitchValue: (k) => sw[k] || '', appendSwitch: (k, v) => { sw[k] = v; } } };
  aplicarCapturaX11(app); aplicarCapturaX11(app);
  return { pass: sw['disable-features'] === FEATURE, actual: sw };
});

check('el-nombre-de-la-caracteristica-es-el-de-Chromium', () => {
  return { pass: FEATURE === 'WebRTCPipeWireCapturer', actual: FEATURE };
}, 'Verificado ejecutando Electron 28: con este nombre, getSources() deja de contactar al portal. Un nombre mal escrito no da error: simplemente no hace nada.');

check('index.js-lo-aplica-ANTES-de-app-ready', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'index.js'), 'utf8');
  // Una llamada REAL: línea que empieza con la llamada (no un comentario que la cite).
  const m = /^[ \t]*aplicarCapturaX11\(app\);/m.exec(src);
  const usa = m ? m.index : -1;
  const ready = src.indexOf('app.whenReady()');
  return { pass: usa !== -1 && ready !== -1 && usa < ready, actual: { usa, ready } };
}, 'Chromium lee --disable-features al iniciar: después de ready no hace nada, y sin ningún error que lo diga.');

// ─── XWayland (v1.0.18, Electron 38+ usa Wayland nativo) ─────────────────
function relanzar({ platform = 'linux', env = { XDG_SESSION_TYPE: 'wayland' }, argv = ['/opt/tuhua'] } = {}) {
  const llamadas = [];
  const app = { relaunch: (o) => llamadas.push(['relaunch', o]), exit: (c) => llamadas.push(['exit', c]) };
  const r = relanzarEnX11SiHaceFalta(app, { platform, env, argv, execPath: '/opt/tuhua' });
  return { r, llamadas };
}

check('en-Wayland-sin-argumento-se-relanza-una-vez-en-x11-y-sale', () => {
  const { r, llamadas } = relanzar({ argv: ['/opt/tuhua', '--algo'] });
  const [rl, ex] = llamadas;
  return { pass: r === true && rl[0] === 'relaunch' && rl[1].args.join(' ') === '--algo --ozone-platform=x11' && ex[0] === 'exit' && ex[1] === 0, actual: llamadas };
}, 'appendSwitch llega tarde: con Electron 45 los procesos seguían en wayland. Sin XWayland los overlays no se posicionan ni quedan encima.');

check('ya-relanzado-o-con-otro-ozone-del-usuario-no-vuelve-a-relanzar', () => {
  const casos = [['/opt/tuhua', '--ozone-platform=x11'], ['/opt/tuhua', '--ozone-platform=wayland'], ['/opt/tuhua', '--ozone-platform', 'x11']].map((argv) => relanzar({ argv }));
  return { pass: casos.every((c) => c.r === false && c.llamadas.length === 0), actual: casos };
}, 'Sin esta guarda la app se relanzaría para siempre.');

check('fuera-de-Wayland-nunca-se-relanza', () => {
  const casos = [relanzar({ platform: 'win32' }), relanzar({ platform: 'darwin' }), relanzar({ env: { XDG_SESSION_TYPE: 'x11' } }), relanzar({ env: {} })];
  return { pass: casos.every((c) => c.r === false && c.llamadas.length === 0), actual: casos.map((c) => c.r) };
});

check('un-AppImage-relanza-el-archivo-no-el-binario-montado', () => {
  const { llamadas } = relanzar({ env: { XDG_SESSION_TYPE: 'wayland', APPIMAGE: '/home/u/Tuhua.AppImage' }, argv: ['/tmp/.mount_x/tuhua'] });
  return { pass: llamadas[0][1].execPath === '/home/u/Tuhua.AppImage', actual: llamadas[0][1] };
}, 'El punto de montaje desaparece al salir el proceso: relanzar el binario de ahí no arranca nada.');

check('index.js-relanza-antes-del-candado-de-instancia-unica', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'index.js'), 'utf8');
  const m = /^if \(relanzarEnX11SiHaceFalta\(app\)\) return;/m.exec(src);
  const lock = src.indexOf('app.requestSingleInstanceLock()');
  return { pass: !!m && lock !== -1 && m.index < lock, actual: { relanza: m ? m.index : -1, lock } };
}, 'Si el proceso que sale toma el candado, el relanzado cree que ya hay otra instancia y se cierra.');

run('linux capture bench', CHECKS);
