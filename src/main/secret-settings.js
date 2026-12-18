/**
 * Cifrado en reposo de las API keys — v1.0.21.
 *
 * Hasta acá las keys (DeepL, OpenAI, la key genérica y el mapa
 * `llmProviderKeys`) quedaban en texto plano en `config.json`, dentro de la
 * carpeta de usuario. Cualquiera que copiara ese archivo (un backup, una
 * carpeta sincronizada, un zip mandado para reportar un problema) se llevaba
 * las keys usables.
 *
 * El enganche es uno solo: las opciones `serialize`/`deserialize` de
 * electron-store. Todo el resto de la app sigue leyendo y escribiendo con
 * `store.get()`/`store.set()` y ve las keys en claro, igual que antes; sólo
 * cambia lo que queda escrito en disco. Así no hay que tocar ningún handler
 * de IPC ni el pipeline.
 *
 * Reglas:
 * - Se cifra con `safeStorage` de Electron (DPAPI en Windows, Keychain en
 *   macOS, el llavero del escritorio en Linux). Un valor cifrado se guarda
 *   como `enc:v1:<base64>`.
 * - Si `safeStorage` no está disponible, se guarda en texto plano como antes
 *   y se avisa una vez en el log. Nunca se pierde una key por esto.
 * - Si un valor cifrado no se puede descifrar (otro usuario de Windows, otra
 *   PC, llavero de Linux bloqueado o cambiado), se lee vacío y se avisa en el
 *   log. Nunca se manda el blob cifrado a una API como si fuera la key.
 *   Esa key NO se pierde: mientras no se pueda leer, el valor cifrado original
 *   se conserva en disco aunque se guarde cualquier otro ajuste, así que
 *   vuelve sola cuando el cifrado vuelve a estar disponible. Sólo la
 *   reemplaza una key nueva que el usuario escriba.
 * - `deserialize` nunca lanza por un problema de cifrado: electron-store
 *   (conf) borra la configuración entera si `deserialize` lanza un
 *   SyntaxError, y no queremos acercarnos a eso.
 * - Las keys en texto plano de una instalación anterior se migran solas: el
 *   primer `deserialize` las marca y `migratePlaintextSecrets(store)` fuerza
 *   una escritura al arrancar.
 */

const PREFIX = 'enc:v1:';

/** Campos de primer nivel que son una key en sí mismos. */
const SECRET_KEYS = ['deeplKey', 'openaiKey', 'apiKey'];
/** Campos de primer nivel que son un mapa `{ proveedor: key }`. */
const SECRET_MAPS = ['llmProviderKeys'];

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

/**
 * @param {object} safeStorage - el `safeStorage` de Electron, o uno falso en
 *   los tests. Se inyecta para que este módulo no dependa de Electron.
 * @param {object} [log] - algo con `warn`/`info`; por defecto, nada.
 */
function createSecretCodec(safeStorage, log) {
  const logger = log || { warn() {}, info() {} };
  // Caché por texto cifrado: conf relee y deserializa el archivo en cada
  // `store.get()`, y el pipeline lo llama en cada traducción. Sin esto serían
  // varias llamadas a DPAPI por línea de diálogo.
  const plainByCipher = new Map();
  let warnedUnavailable = false;
  let sawPlaintext = false;
  // Valores cifrados que no se pudieron descifrar, por campo ('deeplKey',
  // 'llmProviderKeys.openai'). conf lee, cambia y reescribe el archivo entero
  // en cada `store.set()`; sin esto, una key ilegible (leída como '') se
  // escribiría de vuelta como '' y el valor cifrado original se perdería.
  const unreadable = new Map();

  function available() {
    try {
      return !!(safeStorage && safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  function encryptValue(value, field) {
    if (value === '' && unreadable.has(field)) return unreadable.get(field);
    if (typeof value !== 'string' || value === '' || isEncrypted(value)) return value;
    if (!available()) {
      if (!warnedUnavailable) {
        warnedUnavailable = true;
        logger.warn('safeStorage no está disponible: las API keys se guardan sin cifrar.');
      }
      return value;
    }
    try {
      const cipher = PREFIX + safeStorage.encryptString(value).toString('base64');
      plainByCipher.set(cipher, value);
      unreadable.delete(field); // una key nueva reemplaza a la ilegible
      return cipher;
    } catch (error) {
      logger.warn('No se pudo cifrar una API key; se guarda sin cifrar.', { error: error && error.message });
      return value;
    }
  }

  function decryptValue(value, field) {
    if (typeof value !== 'string' || value === '') {
      unreadable.delete(field);
      return value;
    }
    if (!isEncrypted(value)) {
      sawPlaintext = true;
      unreadable.delete(field);
      return value;
    }
    if (plainByCipher.has(value)) {
      const cached = plainByCipher.get(value);
      if (cached === '') unreadable.set(field, value);
      else unreadable.delete(field);
      return cached;
    }
    try {
      const plain = safeStorage.decryptString(Buffer.from(value.slice(PREFIX.length), 'base64'));
      plainByCipher.set(value, plain);
      unreadable.delete(field);
      return plain;
    } catch (error) {
      // También se guarda en la caché: si no, este aviso saldría en el log
      // en cada lectura (o sea, en cada línea traducida).
      plainByCipher.set(value, '');
      unreadable.set(field, value);
      logger.warn('No se pudo descifrar una API key guardada: se lee vacía, pero el valor cifrado se conserva en disco (vuelve cuando el cifrado del sistema esté disponible, o escribe la key de nuevo).', { error: error && error.message, field });
      return '';
    }
  }

  function mapSecrets(settings, fn) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return settings;
    const out = { ...settings };
    for (const key of SECRET_KEYS) {
      if (key in out) out[key] = fn(out[key], key);
    }
    for (const key of SECRET_MAPS) {
      const map = out[key];
      if (map && typeof map === 'object' && !Array.isArray(map)) {
        const copy = {};
        for (const [provider, value] of Object.entries(map)) copy[provider] = fn(value, `${key}.${provider}`);
        out[key] = copy;
      }
    }
    return out;
  }

  return {
    encryptSettings: (settings) => mapSecrets(settings, encryptValue),
    decryptSettings: (settings) => mapSecrets(settings, decryptValue),
    /** ¿El último archivo leído tenía alguna key sin cifrar? */
    sawPlaintext: () => sawPlaintext,
    resetPlaintextFlag: () => { sawPlaintext = false; },
    available
  };
}

/**
 * Las dos opciones para `new Store({...})`. El formato del archivo queda
 * igual que el de electron-store por defecto (JSON con tabulaciones).
 */
function storeSerializers(codec) {
  return {
    serialize: (value) => JSON.stringify(codec.encryptSettings(value), undefined, '\t'),
    deserialize: (text) => codec.decryptSettings(JSON.parse(text))
  };
}

/**
 * Reescribe el archivo una vez si quedaban keys en texto plano y ahora se
 * pueden cifrar. Devuelve true si escribió.
 */
function migratePlaintextSecrets(store, codec) {
  codec.resetPlaintextFlag();
  const current = store.store; // fuerza una lectura (y un deserialize)
  if (!codec.sawPlaintext() || !codec.available()) return false;
  store.store = current;
  codec.resetPlaintextFlag();
  return true;
}

module.exports = { createSecretCodec, storeSerializers, migratePlaintextSecrets, isEncrypted, PREFIX, SECRET_KEYS, SECRET_MAPS };
