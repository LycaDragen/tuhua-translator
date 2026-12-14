/**
 * Qué rutas y ajustes puede decidir la ventana (v1.0.18).
 *
 * La regla: el proceso principal no escribe, lee ni ejecuta en una ruta que le
 * dicte el renderer. Si la ventana llegara a ejecutar código ajeno (un XSS),
 * antes podía exportar encima de cualquier archivo, leer cualquier JSON,
 * instalar plugins en cualquier carpeta o lanzar cualquier programa.
 *
 *  - Importar/exportar: el diálogo de archivos se abre DENTRO del handler.
 *  - XUAT: sólo se inspecciona e instala sobre el ejecutable elegido en el
 *    diálogo de «seleccionar juego».
 *  - Textractor: la ruta se puede escribir a mano, así que se valida el
 *    ejecutable (TextractorLauncher#validatePath: nombre exacto y disco local).
 *  - Ajustes: los de MAIN_OWNED_SETTINGS los fija sólo el proceso principal
 *    (XUAT escribe dentro de la carpeta del juego conectado).
 */
const MAIN_OWNED_SETTINGS = ['xuatConnectedPath', 'xuatConnectedGame', 'shortcuts'];

/** Copia de `data` sin las claves que la ventana no puede escribir. */
function sinAjustesDelMain(data) {
  const out = { ...data };
  for (const key of MAIN_OWNED_SETTINGS) delete out[key];
  return out;
}

/** ¿Es una ruta de red (\\servidor\… o //servidor/…)? Abrirla ya manda credenciales en Windows. */
function esRutaDeRed(p) {
  return typeof p === 'string' && /^\s*"*(\\\\|\/\/)/.test(p);
}

module.exports = { MAIN_OWNED_SETTINGS, sinAjustesDelMain, esRutaDeRed };
