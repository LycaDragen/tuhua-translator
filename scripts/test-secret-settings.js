/**
 * secret-settings.js bench — v1.0.21.
 *
 * Las API keys tienen que quedar cifradas en `config.json` y el resto de la
 * app tiene que seguir viéndolas en claro con `store.get()`. Además: una
 * instalación vieja (keys en texto plano) se migra sola, una PC sin cifrado
 * disponible sigue funcionando como antes, y un valor que no se puede
 * descifrar nunca llega a una API como si fuera la key.
 *
 * `safeStorage` y electron-store se simulan acá (este bench corre con Node,
 * sin Electron). El simulacro de store imita lo que importa de conf: relee y
 * deserializa el archivo en cada lectura y serializa en cada escritura.
 *
 *   node scripts/test-secret-settings.js
 *   node scripts/test-secret-settings.js --quiet
 */
const path = require('path');
const fs = require('fs');
const {
  createSecretCodec, storeSerializers, migratePlaintextSecrets, isEncrypted
} = require(path.join('..', 'src', 'main', 'secret-settings.js'));

const { makeCheckRegistry, run } = require('./lib/bench.js');
const { check, CHECKS } = makeCheckRegistry();

/** Un safeStorage falso. `owner` imita al usuario de Windows dueño del DPAPI. */
function fakeSafeStorage({ available = true, owner = 'lyca' } = {}) {
  const calls = { encrypt: 0, decrypt: 0 };
  return {
    calls,
    setAvailable(value) { available = value; },
    isEncryptionAvailable: () => available,
    encryptString(s) {
      calls.encrypt++;
      if (!available) throw new Error('Encryption is not available.');
      return Buffer.from(`${owner}|${Buffer.from(s, 'utf-8').toString('hex')}`, 'utf-8');
    },
    decryptString(buf) {
      calls.decrypt++;
      if (!available) throw new Error('Decryption is not available.');
      const [who, hex] = buf.toString('utf-8').split('|');
      if (who !== owner) throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.');
      return Buffer.from(hex, 'hex').toString('utf-8');
    }
  };
}

/** Lo mínimo de conf/electron-store que usa la app, sobre un "archivo" en memoria. */
function fakeStore(disk, { serialize, deserialize }) {
  return {
    get store() { return disk.text === undefined ? {} : deserialize(disk.text); },
    set store(value) { disk.text = serialize(value); },
    get(key) { return key === undefined ? this.store : this.store[key]; },
    set(key, value) {
      const next = { ...this.store };
      if (typeof key === 'object') Object.assign(next, key); else next[key] = value;
      this.store = next;
    }
  };
}

const KEYS = {
  deeplKey: 'deepl-FALSA-0000:fx',
  openaiKey: 'sk-proj-FALSAFALSA-NOUSAR',
  apiKey: 'generica-FALSA',
  llmProviderKeys: { openai: 'sk-proj-FALSAFALSA-NOUSAR', anthropic: 'sk-ant-api03-FALSA' }
};
const PLAIN_SECRETS = ['deepl-FALSA', 'sk-proj-FALSAFALSA', 'generica-FALSA', 'sk-ant-api03-FALSA'];
const sinSecretos = (text) => PLAIN_SECRETS.every((s) => !text.includes(s));

function setup(opts) {
  const safe = fakeSafeStorage(opts);
  const codec = createSecretCodec(safe, { warn() {}, info() {} });
  const disk = {};
  const store = fakeStore(disk, storeSerializers(codec));
  return { safe, codec, disk, store };
}

check('en-disco-quedan-cifradas', () => {
  const { disk, store } = setup();
  store.set({ engine: 'deepl', ...KEYS });
  const onDisk = JSON.parse(disk.text);
  const pass = sinSecretos(disk.text)
    && isEncrypted(onDisk.deeplKey) && isEncrypted(onDisk.openaiKey) && isEncrypted(onDisk.apiKey)
    && isEncrypted(onDisk.llmProviderKeys.openai) && isEncrypted(onDisk.llmProviderKeys.anthropic)
    && onDisk.engine === 'deepl';
  return { pass, actual: onDisk };
});

check('la-app-las-sigue-leyendo-en-claro', () => {
  const { store } = setup();
  store.set({ engine: 'deepl', ...KEYS });
  const all = store.get();
  const pass = all.deeplKey === KEYS.deeplKey && all.apiKey === KEYS.apiKey
    && store.get('openaiKey') === KEYS.openaiKey
    && JSON.stringify(store.get('llmProviderKeys')) === JSON.stringify(KEYS.llmProviderKeys);
  return { pass, actual: all };
}, 'get-settings, el pipeline y llm-providers leen con store.get(): nada de eso cambia.');

check('instalacion-vieja-se-migra-sola', () => {
  const { codec, disk, store } = setup();
  disk.text = JSON.stringify({ engine: 'openai', ...KEYS }, undefined, '\t');
  const migrated = migratePlaintextSecrets(store, codec);
  const again = migratePlaintextSecrets(store, codec);
  const pass = migrated === true && again === false && sinSecretos(disk.text)
    && store.get('openaiKey') === KEYS.openaiKey && store.get('engine') === 'openai';
  return { pass, actual: { migrated, again, disk: disk.text } };
}, 'Una segunda llamada no reescribe nada: ya no quedan keys en claro.');

check('sin-cifrado-disponible-sigue-como-antes', () => {
  const { codec, disk, store } = setup({ available: false });
  disk.text = JSON.stringify({ ...KEYS }, undefined, '\t');
  const before = disk.text;
  const migrated = migratePlaintextSecrets(store, codec);
  store.set('deeplKey', 'deepl-FALSA-nueva');
  const pass = migrated === false && before.includes('sk-proj-FALSAFALSA')
    && disk.text.includes('deepl-FALSA-nueva') && store.get('openaiKey') === KEYS.openaiKey;
  return { pass, actual: disk.text };
}, 'Linux sin llavero, por ejemplo: las keys siguen en texto plano, pero nunca se pierden.');

check('otro-usuario-o-pc-queda-vacia-no-basura', () => {
  const a = setup({ owner: 'lyca' });
  a.store.set({ ...KEYS, engine: 'deepl' });
  const b = setup({ owner: 'otra-pc' });
  b.disk.text = a.disk.text;
  const all = b.store.get();
  const pass = all.deeplKey === '' && all.openaiKey === '' && all.llmProviderKeys.openai === ''
    && all.engine === 'deepl';
  return { pass, actual: all };
}, 'Config copiada a otra PC: las keys quedan vacías (hay que volver a escribirlas) y el resto de la configuración sigue.');

check('deserialize-nunca-lanza-por-cifrado', () => {
  const { store, disk } = setup();
  disk.text = JSON.stringify({ deeplKey: 'enc:v1:esto-no-es-base64-valido!!', engine: 'x' });
  let threw = false;
  let got;
  try { got = store.get(); } catch { threw = true; }
  return { pass: !threw && got.deeplKey === '' && got.engine === 'x', actual: got };
}, 'conf borra la configuración entera si deserialize lanza un SyntaxError.');

check('no-cifra-dos-veces-ni-toca-valores-vacios', () => {
  const { disk, store } = setup();
  store.set({ deeplKey: '', openaiKey: KEYS.openaiKey, llmProviderKeys: {} });
  const first = JSON.parse(disk.text);
  store.set('engine', 'openai');
  const second = JSON.parse(disk.text);
  const pass = first.deeplKey === '' && second.openaiKey.startsWith('enc:v1:')
    && !second.openaiKey.slice(7).startsWith('enc:') && store.get('openaiKey') === KEYS.openaiKey
    && JSON.stringify(second.llmProviderKeys) === '{}';
  return { pass, actual: second };
});

check('no-llama-a-dpapi-en-cada-lectura', () => {
  const { safe, store } = setup();
  store.set({ ...KEYS });
  const decBefore = safe.calls.decrypt;
  for (let i = 0; i < 50; i++) store.get('openaiKey');
  return { pass: safe.calls.decrypt === decBefore, actual: { decrypt: safe.calls.decrypt - decBefore } };
}, 'conf relee el archivo en cada get; el pipeline lo hace en cada línea traducida.');

check('index-js-usa-los-serializadores-y-migra', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'index.js'), 'utf-8');
  const usa = /new Store\(\{\s*\n\s*\.\.\.storeSerializers\(secretCodec\)/.test(src);
  const migra = /migratePlaintextSecrets\(store, secretCodec\)/.test(src);
  const safe = /safeStorage\s*\}\s*=\s*require\('electron'\)/.test(src);
  return { pass: usa && migra && safe, actual: { usa, migra, safe } };
});

check('un-valor-roto-avisa-una-sola-vez', () => {
  const safe = fakeSafeStorage({ owner: 'otra-pc' });
  let warns = 0;
  const codec = createSecretCodec(safe, { warn() { warns++; }, info() {} });
  const disk = { text: JSON.stringify({ deeplKey: 'enc:v1:' + Buffer.from('lyca|00').toString('base64') }) };
  const store = fakeStore(disk, storeSerializers(codec));
  for (let i = 0; i < 20; i++) store.get('deeplKey');
  return { pass: warns === 1, actual: { warns } };
}, 'Sin esto, una key ilegible llenaría main.log con un aviso por cada línea traducida.');

// ─── Una key que no se puede descifrar NO se pierde ───────────────────────
// conf lee, cambia y reescribe el archivo entero en cada store.set(). Una key
// ilegible se lee como '' y, sin protección, se escribiría de vuelta como '':
// guardar CUALQUIER ajuste borraba para siempre el valor cifrado original.
const cifradas = (text) => { const o = JSON.parse(text); return { deeplKey: o.deeplKey, openaiKey: o.openaiKey, apiKey: o.apiKey, llmProviderKeys: o.llmProviderKeys }; };

/** Un archivo con las KEYS cifradas por 'lyca', que después abre otro codec (proceso nuevo, sin caché). */
function archivoCifradoPorElDueno() {
  const a = setup({ owner: 'lyca' });
  a.store.set({ ...KEYS, engine: 'deepl' });
  return a.disk.text;
}

check('una-key-ilegible-sobrevive-a-guardar-otro-ajuste', () => {
  const original = archivoCifradoPorElDueno();
  const b = setup({ owner: 'otra-pc' });
  b.disk.text = original;
  const leida = b.store.get();
  b.store.set('theme', 'light');
  b.store.set('uiLanguage', 'en');
  const pass = leida.deeplKey === '' && leida.llmProviderKeys.anthropic === ''
    && JSON.stringify(cifradas(b.disk.text)) === JSON.stringify(cifradas(original))
    && JSON.parse(b.disk.text).theme === 'light';
  return { pass, actual: cifradas(b.disk.text) };
}, 'Llavero de Linux sin desbloquear, otro usuario de Windows, otra PC: la app lee la key vacía, pero el valor cifrado queda intacto en disco.');

check('la-key-ilegible-vuelve-cuando-el-cifrado-vuelve', () => {
  const original = archivoCifradoPorElDueno();
  const b = setup({ owner: 'otra-pc' });
  b.disk.text = original;
  b.store.set('theme', 'light');
  const c = setup({ owner: 'lyca' });
  c.disk.text = b.disk.text;
  const all = c.store.get();
  const pass = all.deeplKey === KEYS.deeplKey && all.openaiKey === KEYS.openaiKey
    && all.llmProviderKeys.anthropic === KEYS.llmProviderKeys.anthropic && all.theme === 'light';
  return { pass, actual: all };
});

check('cifrado-que-deja-de-estar-disponible-no-pierde-las-keys', () => {
  const safe = fakeSafeStorage({ available: true });
  const disk = {};
  const crear = () => fakeStore(disk, storeSerializers(createSecretCodec(safe, { warn() {}, info() {} })));
  crear().set({ ...KEYS, engine: 'deepl' });
  const cifradasAntes = JSON.stringify(cifradas(disk.text));
  safe.setAvailable(false);
  const sinCifrado = crear(); // arranque nuevo: isEncryptionAvailable() da false
  const leida = sinCifrado.get();
  sinCifrado.set('theme', 'light');
  const intactas = JSON.stringify(cifradas(disk.text)) === cifradasAntes;
  safe.setAvailable(true);
  const despues = crear().get();
  const pass = leida.deeplKey === '' && leida.engine === 'deepl' && intactas && despues.deeplKey === KEYS.deeplKey
    && despues.llmProviderKeys.openai === KEYS.llmProviderKeys.openai;
  return { pass, actual: { leida: leida.deeplKey, intactas, despues: despues.deeplKey } };
}, 'La app no se cierra, sigue con el resto de la configuración, y las keys no se pierden.');

check('una-key-nueva-reemplaza-a-la-ilegible-y-las-demas-se-conservan', () => {
  const original = archivoCifradoPorElDueno();
  const b = setup({ owner: 'otra-pc' });
  b.disk.text = original;
  b.store.set('deeplKey', 'deepl-FALSA-nueva:fx');
  const ahora = JSON.parse(b.disk.text);
  const pass = b.store.get('deeplKey') === 'deepl-FALSA-nueva:fx' && isEncrypted(ahora.deeplKey)
    && ahora.deeplKey !== JSON.parse(original).deeplKey
    && ahora.llmProviderKeys.openai === JSON.parse(original).llmProviderKeys.openai
    && ahora.apiKey === JSON.parse(original).apiKey;
  return { pass, actual: cifradas(b.disk.text) };
}, 'Escribir una key nueva siempre gana; las demás siguen ilegibles pero intactas.');

check('borrar-una-key-legible-sigue-borrandola', () => {
  const { store, disk } = setup();
  store.set({ ...KEYS });
  store.set('deeplKey', '');
  store.set('llmProviderKeys', { openai: '', anthropic: KEYS.llmProviderKeys.anthropic });
  const o = JSON.parse(disk.text);
  const pass = o.deeplKey === '' && o.llmProviderKeys.openai === '' && isEncrypted(o.llmProviderKeys.anthropic)
    && store.get('deeplKey') === '' && store.get('llmProviderKeys').anthropic === KEYS.llmProviderKeys.anthropic;
  return { pass, actual: o };
}, 'La protección de las ilegibles no puede volver imborrable una key que sí se lee.');

check('la-ilegible-se-conserva-aunque-la-lean-muchas-veces-antes-de-guardar', () => {
  const original = archivoCifradoPorElDueno();
  const b = setup({ owner: 'otra-pc' });
  b.disk.text = original;
  for (let i = 0; i < 25; i++) b.store.get('deeplKey'); // el pipeline lee en cada línea (caché)
  b.store.set('theme', 'light');
  return { pass: JSON.stringify(cifradas(b.disk.text)) === JSON.stringify(cifradas(original)), actual: cifradas(b.disk.text) };
});

check('un-valor-roto-avisa-que-se-conserva', () => {
  const safe = fakeSafeStorage({ owner: 'otra-pc' });
  const msgs = [];
  const codec = createSecretCodec(safe, { warn: (m) => msgs.push(m), info() {} });
  const disk = { text: JSON.stringify({ deeplKey: 'enc:v1:' + Buffer.from('lyca|00').toString('base64') }) };
  fakeStore(disk, storeSerializers(codec)).get('deeplKey');
  return { pass: msgs.length === 1 && /se conserva/.test(msgs[0]), actual: msgs };
}, 'El aviso del log tiene que decir la verdad: la key se lee vacía pero el valor cifrado se conserva.');

run('secret-settings.js bench', CHECKS);
