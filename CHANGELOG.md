# Changelog

## [1.0.21] — Las API keys se guardan cifradas

### Seguridad

- **Las API keys se guardan cifradas.** DeepL, OpenAI y las keys de cada proveedor LLM ya no quedan en texto
  plano en `config.json`: se cifran con el almacén del sistema (DPAPI en Windows, Llavero en macOS, el llavero
  del escritorio en Linux). Las keys de una instalación anterior se cifran solas al abrir Tuhua.
  Si el sistema no tiene cifrado disponible, se guardan como antes y Tuhua lo avisa una vez en el registro.
- **Una key que no se puede descifrar no se pierde.** Si la configuración se copia a otra PC u otro usuario, o el
  llavero del sistema no está disponible (por ejemplo, un llavero de Linux sin desbloquear), esas keys se leen
  vacías y hay que escribirlas de nuevo para usarlas, pero el valor cifrado se conserva en el archivo aunque se
  guarde cualquier otro ajuste, y vuelve solo cuando el cifrado del sistema vuelve a estar disponible. Sólo lo
  reemplaza una key nueva que escribas.
- **Volver a una versión anterior a la 1.0.21** deja las keys ilegibles para esa versión: hay que escribirlas de
  nuevo.

### Interno

- `scripts/test-secret-settings.js` fija el formato (`enc:v1:`), la migración desde texto plano, el caso sin
  cifrado disponible, el de una key que no se puede descifrar y que ésta sobreviva a guardar otros ajustes.
- Electron 45 marca como obsoletas las funciones síncronas de `safeStorage` (`encryptString`, `decryptString`,
  `isEncryptionAvailable`) y avisa en el log. Funcionan, pero hay que migrarlas antes de que Electron las
  quite; electron-store serializa de forma síncrona, así que no es un cambio trivial.

## [1.0.20] — Política de seguridad de contenido (CSP) en las cinco ventanas

### Seguridad

- **Las cinco ventanas llevan una Content-Security-Policy.** Es una segunda barrera tras el aislamiento que ya
  tenían: si algún día se colara HTML o un script en una ventana, no podría cargar código de otro origen ni
  mandar datos a ninguna parte (`connect-src`, `object-src`, `base-uri` y `form-action` en `'none'`). La
  ventana principal, que tiene acceso a los ajustes y a las API keys, es la que más lo necesita.
- **Las portadas de VNDB siguen cargando** porque la ventana principal permite imágenes de `https://t.vndb.org`
  y de nada más. Las otras cuatro ventanas no admiten imágenes remotas.
- Se mantiene `'unsafe-inline'` en scripts y estilos, porque las páginas usan bloques y atributos en línea.
  Lo que se bloquea es todo lo que venga de afuera.

### Interno

- `scripts/test-renderer-security.js` fija la política: cada ventana tiene la etiqueta, va antes de cualquier
  script o estilo, no abre comodines ni `'unsafe-eval'`, y sólo la principal admite imágenes remotas. Otro
  chequeo vigila que el renderer no haga red por su cuenta (todo va por IPC), que es lo que hace correcto
  `connect-src 'none'`, y otro que una ventana nueva no nazca sin su etiqueta.

## [1.0.19] — Cambiar de perfil deja en pausa, líneas completas en OCR y atajos configurables

### Cambios

- **Cambiar de perfil o de método de entrada deja Tuhua en pausa**, con el método nuevo preparado. ▶ lo arranca.
- **Atajos configurables.** Se cambian con un clic en la tarjeta «Atajos», se desactivan con Supr y se restablecen
  de una vez. Vale Ctrl o Alt con una tecla, o una tecla F. Útil en juegos Ren'Py, donde Ctrl salta el texto.
- **↻ en modo OCR vuelve a leer la pantalla.** Si el texto cambió, lo traduce; si es el mismo, repite la
  traducción sin usar la memoria.

### Correcciones

- Al cargar un perfil con otro método, el anterior seguía en marcha y el nuevo no arrancaba: el portapapeles no
  traducía (o seguía traduciendo) y el servidor XUAT quedaba abierto.
- «Detener» en el panel XUAT dejaba la ventana en pausa pero no el resto, y al cambiar de método aparecía el
  overlay.
- Detener el servidor XUAT y volver a iniciarlo en menos de 3 segundos cerraba el servidor nuevo.
- OCR: una línea a la que le faltaban las últimas palabras se descartaba como repetida y quedaba traducida a
  medias.
- Los diálogos de archivo se abren sobre la ventana de Tuhua (con dos monitores podían salir en el otro).

## [1.0.18] — Electron 45 y el proceso principal deja de fiarse de las rutas de la ventana

### Seguridad

- **Electron 28 → 45.** Electron 28 ya no recibía parches y va dentro de la app. Con él se van los avisos de
  Electron (aislamiento entre ventana y sistema, memoria liberada en uso, fugas entre orígenes).
- **`electron-builder` 24 → 26 y `cross-spawn` forzado a `^7.1.1`:** la auditoría pasa de 2 avisos críticos a 0
  (eran `tar` y `cross-spawn`, ambos de la herramienta que fabrica los instaladores, no de la app). Los avisos
  «altos» que quedan son todos de herramientas de construcción.
- **Importar y exportar (glosario e historial) abren el diálogo de archivos dentro del propio handler.** Antes la
  ventana pedía la ruta a un canal y la devolvía a otro, así que un script ajeno en la ventana podía escribir
  encima de cualquier archivo o leer cualquier JSON.
- **Lanzar o probar Textractor sólo acepta `TextractorCLI.exe` o `Textractor.exe` en un disco local.** Antes
  bastaba con que el nombre *contuviera* «textractor», y las rutas de red también valían.
- **XUAT sólo inspecciona e instala sobre el juego elegido en el diálogo**, y la ventana ya no puede cambiar
  cuál es el «juego conectado» (donde se escribe la configuración de idiomas).

### Cambios que impone Electron

- **Linux con Wayland:** Electron 45 arranca como aplicación Wayland nativa, donde los overlays no pueden
  posicionarse ni quedar encima. Tuhua se relanza una vez con `--ozone-platform=x11` (XWayland), como ha
  funcionado siempre. Si se pasa otro `--ozone-platform`, se respeta.
- **Portapapeles:** la lectura pasó a ser asíncrona. El método Portapapeles se adaptó, sin lecturas solapadas y
  sin emitir nada que se estuviera leyendo cuando se pausó.
- **macOS:** ahora requiere macOS 13 (Ventura) o posterior.
- El build de macOS en CI pasa del runner `macos-14`, que GitHub ya no ofrece, a `macos-15`.

### Interno

- Los instaladores dejan de incluir `scripts/`, `docs/`, los README y el CHANGELOG: sólo `src/`, `renderer/`,
  `package.json` y las dependencias. Las listas `files` por plataforma tenían sólo exclusiones, y
  `electron-builder` les sumaba todo el repositorio.
- Bancos nuevos `scripts/test-ipc-path-policy.js` (10 casos, ejecutan los handlers reales con un `electron`
  simulado) y casos nuevos en los de portapapeles y captura en Linux; cada defecto verificado reintroduciéndolo.
- Verificado con Electron 45 en Linux (app de desarrollo y AppImage empaquetado): arranque en pausa, overlay,
  portapapeles, XUAT, captura de pantalla, Tesseract y PaddleOCR; el banco de imágenes de OCR da resultados
  idénticos con Electron 28 y 45.

## [1.0.17] — las notificaciones abiertas ya siguen el cambio de idioma

### Arreglado

- **Con una notificación en pantalla, al cambiar el idioma de la interfaz la notificación se quedaba en el
  idioma anterior** (por ejemplo, de español a inglés). Las notificaciones no se cierran solas (desde
  v3.13.41), y su texto se armaba una sola vez al aparecer. Ahora cada una guarda *cómo* se arma y
  `changeLanguage()` la vuelve a armar en el idioma nuevo, conservando el contador «(×N)» de los repetidos.
  Lo mismo para el aviso ámbar «x64 sin resultado, probando x86…» de la barra de Textractor. Los mensajes
  crudos de un motor («HTTP 401: …») no se tocan: no hay nada nuestro que traducir ahí.
- **11 notificaciones del panel de XUAT estaban escritas en español dentro del código** (iniciar/detener el
  servidor, probarlo, copiar la URL, instalar, «no parece ser un juego Unity», limpiar la caché…): salían en
  español aunque la interfaz estuviera en inglés. Ahora son claves de traducción en los 8 idiomas.
- **Textos que seguían en español con la interfaz en otro idioma** (descubierto al sacar capturas en inglés):
  los placeholders de «Nombre del perfil…», la búsqueda del historial, los dos campos del glosario, la clave de
  API, el modelo local y la fuente personalizada (eran `placeholder="…"` escritos a mano); el estado del
  servidor XUAT («Activo (puerto …)», «Detener», «Iniciar», «Desactivado») y los mensajes del instalador de
  XUAT; y **la ventana del área de captura del OCR entera** («Escaneo pausado», «Escaneando»…), que es otra
  página con otro preload y nunca había tenido traducción. Ahora la ventana recibe sus textos del proceso
  principal (mismo `i18n.js`) y los actualiza si cambias de idioma con ella abierta.
- El ejemplo del campo «Traducción» del glosario decía «Hola» sea cual fuese el idioma; ahora es un ejemplo del
  idioma de la interfaz.
- `deepl_reset_instructions + ' ✓' || 'Reset ✓'` nunca podía llegar al `||` (concatenar con `undefined` da un
  texto, no un valor falso); ahora usa el mismo mecanismo que el resto.

- **Tuhua ya no se presenta como «código abierto».** La licencia es CC BY-NC 4.0 y su cláusula «no comercial»
  la deja fuera de la definición de código abierto de la OSI; lo exacto es «código público» (*source-available*).
  Corregido el subtítulo de la barra superior (8 idiomas), la descripción de `package.json` y el comentario de
  cabecera de `src/main/index.js`. La licencia no cambia.

### Interno

- **Documentos técnicos en inglés** (`docs/en/llm-prompting.md` y `docs/en/translation-context-support.md`), con
  enlace cruzado a los originales en español. Al traducirlos se corrigió el original: decía que el motor Bing
  estaba roto (se arregló en v3.13.102 y funciona) y remitía a una «memoria del proyecto» privada.
- **Comentarios, tests y CHANGELOG sin nombres:** ~150 comentarios del código narraban quién pidió o encontró
  cada cosa; ahora describen sólo el hecho (qué pasaba y qué se hizo). El contacto público de `README`,
  `LICENSE` y `package.json` es `help@tuhua.lyca.dev`, y los fixtures de prueba ya no llevan una ruta de
  Windows con un usuario real.
- Bancos nuevos `scripts/test-public-hygiene.js` (4 casos: falla si vuelven nombres de personas, el correo
  personal o una ruta con usuario real) y `scripts/test-license-wording.js` (4 casos): falla si «open source» vuelve al subtítulo, a
  `package.json` o al arranque del README.
- **README en inglés.** `README.md` pasa a ser la versión en inglés y el español se mueve a `README.es.md`
  (cada uno enlaza al otro arriba). Además: nota de que macOS está sin probar, y la licencia explicada como
  «código público» (CC BY-NC no es una licencia de código abierto en sentido estricto).
- `showToast()` acepta un texto o una función; helper `tt(clave, respaldo, vars)` que lee el idioma al momento
  de llamar. `scripts/test-toast-notices.js` pasa de 10 a 18 casos (cada defecto verificado reintroduciéndolo),
  incluida una guardia que falla si alguien vuelve a pasar un texto ya traducido a `showToast()`.
- Bancos nuevos `scripts/test-i18n-placeholders.js` (2 casos: falla si aparece otro placeholder escrito a mano)
  y `scripts/test-capture-area-i18n.js` (5 casos), con mutaciones verificadas.
- Verificado con la app real recorriendo los 8 idiomas con notificaciones abiertas.

## [1.0.16] — Tuhua abre siempre en pausa (también en XUAT), y un icono de Ko-fi

### Arreglado

- **En modo XUAT, Tuhua se abría «Activo» con el servidor ya levantado.** La app está pensada para abrir
  siempre en pausa, pero el arranque pausado dejaba a XUAT como excepción (el razonamiento era que
  `translationActive` no afecta a XUAT, y eso era sólo a medias cierto: el ▶/⏸ del panel en modo XUAT sí
  enciende y apaga el servidor). Ahora XUAT arranca como los demás: pausado, servidor sin levantar, puerto
  8419 cerrado hasta tocar ▶ Activo. Verificado con la app real: arranque con `translationActive: true`
  guardado → PAUSADO y puerto cerrado; ▶ → ACTIVO y puerto abierto; ⏸ → vuelve a cerrarse. Textractor,
  Portapapeles y OCR siguen igual.
- **Contrapartida, a propósito:** un juego con XUnity ya abierto no recibe traducción hasta que se toque
  ▶ Activo en Tuhua.

### Añadido

- **Icono de Ko-fi** (una taza, gris) en la barra superior, entre el tema y la guía: abre
  `https://ko-fi.com/lycadragen`. Sólo se tiñe de rojo al pasar el mouse. El destino es fijo en el
  proceso principal (el renderer no puede pedir abrir otra URL). Tooltip en los 8 idiomas.
- Por debajo de 860 px de ancho se oculta el subtítulo «Traductor VN de Código Abierto» de la barra:
  con el icono nuevo ya no cabía a 800 px (el mínimo de la ventana) y se partía en dos líneas.

### Interno

- Banco nuevo `scripts/test-startup-paused-kofi.js` (8 casos; cada defecto verificado reintroduciéndolo —
  y uno de ellos mostró que el primer check no detectaba la excepción de XUAT, así que se corrigió).

## [1.0.15] — en Linux con Wayland, el OCR ya no pide elegir pantalla en cada captura

### Arreglado

- **En Linux con una sesión Wayland (KDE Plasma, GNOME…), el OCR abría el diálogo «compartir pantalla» en
  cada captura.** La causa, verificada ejecutando Electron 28: bajo
  Wayland, Chromium captura la pantalla por el portal del sistema (xdg-desktop-portal, PipeWire) y cada
  llamada a `desktopCapturer.getSources()` abre una sesión nueva del portal; con tres llamadas seguidas
  hubo tres contactos al portal. El OCR automático captura cada 3,5 s, de ahí un diálogo por captura (y
  el aviso `La captura de pantalla no respondió en 8000ms` del log mientras nadie lo contestaba).
  Ahora Tuhua apaga la captura por PipeWire (`--disable-features=WebRTCPipeWireCapturer`) y captura por
  X11/XWayland, sin diálogo. Con la app real y una sesión Wayland simulada: antes 3 capturas fallidas y 6
  contactos al portal; después 3 capturas correctas y 0.
- **Límite conocido, a propósito:** por XWayland sólo se ven las ventanas X11, que es lo que usan los
  juegos que corren con Proton o Wine. Un juego con ventana Wayland *nativa* saldría en negro; para ese caso
  `TUHUA_CAPTURA_PORTAL=1 ./tuhua-translator-*.AppImage` deja el comportamiento anterior. En Windows, macOS
  y sesiones X11 no cambia nada.
- La solución de fondo —un solo flujo de PipeWire, un solo diálogo por sesión— no se hizo: no se puede
  verificar sin un escritorio Wayland real.

### Interno

- Banco nuevo `scripts/test-linux-capture.js` (10 casos; cada defecto verificado reintroduciéndolo).

## [1.0.14] — el idioma de origen de XUAT ya no se pierde al cambiar de perfil

### Arreglado

- **Al pasar de un perfil con origen «Auto-detectar» a uno de XUAT, el idioma de origen aparecía como
  «Auto-detectar».** XUAT necesita un idioma de origen concreto (el juego traduce *desde* algo, y `auto` no
  existe para él), así que ese valor no era válido y la opción ni siquiera se puede elegir a mano. La causa:
  al cambiar de perfil, la interfaz ponía primero el idioma del perfil nuevo en el selector y *después*
  guardaba «el idioma de XUAT» leyendo ese mismo selector. Salir de un perfil XUAT hacia uno con origen
  `auto` guardaba `auto` como idioma de XUAT, y al volver aparecía ahí. Ahora el cambio de perfil no toca
  el idioma de XUAT, y cada perfil recupera el suyo.
- **Si tu configuración ya tenía `auto` guardado para XUAT** (porque te pasó con la versión anterior), se
  corrige sola al abrir la app: pasa a Inglés, que es el valor por defecto de XUAT, y puedes cambiarlo.
- **Volver desde XUAT a otro método podía dejar en el selector el idioma de origen de un perfil
  anterior** y no el del perfil cargado. Mismo origen que el punto anterior, mismo arreglo.

### Mejorado

- **Cada texto nuevo tarda bastante menos en traducirse con motores en la nube.** Tuhua abría una conexión
  HTTPS nueva en cada llamada (Electron 28 trae Node 18, que no reutiliza conexiones) y repetía el saludo
  TLS completo antes de enviar nada. Ahora las conexiones se reutilizan. Medido contra DeepL desde el Node
  de Electron, con 8 pedidos seguidos: ~780 ms por pedido antes, ~263 ms después. Se nota sobre todo con
  XUAT, que manda los textos de uno en uno: en un juego con mucho texto en pantalla, cada línea nueva
  esperaba más de un segundo. Aplica a todos los motores, no sólo a DeepL.

### Interno

- Banco nuevo `scripts/test-http-keepalive.js` (8 casos). Para ver el defecto original hay que correrlo con
  el Node 18 de Electron (`ELECTRON_RUN_AS_NODE=1 <electron> scripts/test-http-keepalive.js`): el Node de
  desarrollo (22) ya reutiliza conexiones y no lo reproduce.
- Banco nuevo `scripts/test-xuat-source-lang.js` (7 casos; cada defecto se verificó reintroduciéndolo). La
  reproducción del error se hizo en Electron real: perfil OCR con `auto` → perfil XUAT → de vuelta, y con
  un `config.json` ya corrompido.

## [1.0.13] — revisión de seguridad

Salió de una auditoría de seguridad del código. Cada hallazgo se verificó contra el programa real antes de
tocar nada: varios eran ciertos, uno resultó más serio de lo que decía el informe, y otros se dejaron como
están a propósito.

### Arreglado

- **La ventana principal descargaba y ejecutaba un script de internet en cada arranque.** Era Tailwind, que
  se cargaba desde `cdn.tailwindcss.com`, y esa es justo la ventana que tiene acceso a los ajustes y a tus
  claves de API. Un compromiso de ese servidor habría sido código ajeno corriendo ahí. Además, **sin
  internet** —o con la caché de Electron borrada— la interfaz salía **sin un solo estilo** y quedaba
  inutilizable (se reprodujo con un perfil limpio); sólo funcionaba porque Electron guardaba el script en
  caché. Ahora va incluido en la aplicación, con la misma versión exacta que servía el CDN: se comparó
  la interfaz completa en 24 estados, en tema claro y oscuro, y es idéntica.

- **El servidor de XUAT atendía a cualquiera.** Escuchaba en todas las interfaces y respondía con
  `Access-Control-Allow-Origin: *`, de modo que otro equipo de tu red, o cualquier página web abierta en tu
  navegador, podía pedirle traducciones y gastar la cuota de tu motor (DeepL, OpenAI…). Ahora sólo atiende
  al propio equipo y rechaza lo que venga de un navegador. No cambió ni el puerto ni la dirección que XUAT
  ya tiene escrita en tus juegos, así que **no hay que reinstalar nada**. Los rechazos quedan en el log.

- **No se podía instalar XUAT con un nombre de usuario de Windows con comilla tipográfica (`D’Angelo`).**
  El comando de extracción armaba las rutas dentro de un texto que PowerShell interpretaba, y esa comilla lo
  cortaba antes de tiempo (en las pruebas, PowerShell llegó a ejecutar como comando lo que seguía). Ahora las
  rutas viajan aparte del comando.

- **Las ventanas de la aplicación ya no pueden navegar a otra página ni abrir ventanas nuevas.** Nada de la
  aplicación lo hace, así que no cambia nada visible; es una barrera por si algún día algo lo intentara
  dentro de una ventana con acceso a los ajustes.

- **Cinco dependencias con avisos de seguridad se actualizaron** dentro de su rango (`axios`, `js-yaml`,
  `fast-uri`, `form-data`, `follow-redirects`), más `adm-zip`, que sólo usa el instalador de onnxruntime. Los
  avisos de producción pasaron de 46 a 0. La traducción por red, el guardado de ajustes entre reinicios y el
  `latest.yml` real del release se probaron con las versiones nuevas.

### Cambiado

- Una cadena de prueba en el código fuente era el comienzo de una clave de API real (ya expirada y
  truncada). Se reemplazó por una falsa de la misma forma.

## [1.0.12] — el OCR mide el cambio por zonas, no sobre todo el recuadro

La v1.0.10 mejoró mucho la detección de texto nuevo, pero seguía perdiendo casos. Éste es el
motivo, encontrado en un log donde el bucle **estaba vivo** y aun así pasó trece segundos
decidiendo "no cambió nada" sobre texto que sí había cambiado.

### Arreglado

- **Un renglón que cambia dentro de un área de captura grande podía pasar desapercibido.** El
  cambio se medía sobre **todo el recorte**: si el área que elegiste es bastante más grande que el
  renglón de diálogo, cambiar una frase entera mueve un porcentaje minúsculo del total y quedaba
  por debajo del umbral. Ahora la imagen se divide en zonas y alcanza con que **una** cambie, así
  que la detección ya no depende de cuánto espacio vacío rodea al texto.

  Efecto secundario aceptado a propósito: un cursor parpadeando o una animación chica ahora
  disparan una pasada de OCR. Es barato —el texto repetido se descarta después— y es preferible a
  perder líneas en silencio.

### Cambiado

- **El log registra cada captura descartada, con los números medidos.** Antes se resumía por
  rachas para no llenar el archivo, y eso dejó una ventana de trece segundos sin una sola línea en
  la que era imposible saber si el OCR estaba descartando o directamente se había colgado. Son
  unas pocas líneas por minuto y ahora se ve exactamente qué midió y contra qué umbral.

- **La captura manual (Ctrl+Shift+S) actualiza la referencia del escaneo automático.** Antes, tras
  forzar una captura, el bucle seguía comparando contra la imagen vieja y repetía el OCR sobre la
  línea que acababas de traducir a mano.

- **La captura de pantalla tiene un límite de 8 segundos.** Si el sistema operativo no responde,
  se saltea ese ciclo y queda registrado, en vez de dejar el escaneo automático colgado para
  siempre y en silencio.

## [1.0.11] — un kanji de basura ya no vuelve japonés a un texto en inglés

### Arreglado

- **Con OCR, casi todas las traducciones de un juego en inglés empezaban con "Que".** La causa no
  era el traductor: PaddleOCR leía el ícono de viñeta del juego como el kanji `其`, y **un solo
  caracter japonés entre sesenta letras latinas** alcanzaba para que Tuhua declarara la línea
  entera japonesa. Google traducía inglés *como si fuera japonés* y devolvía esas frases raras. En
  el log del usuario está el A/B con la misma oración: con el `其` daba *"Que te desempeñas mal
  cuando…"*, y doce minutos después, sin él, *"Tu desempeño es deficiente cuando…"*.

  Ahora la detección distingue el ruido del texto real por cómo aparece: la basura del OCR son
  caracteres **sueltos**, mientras que el texto bilingüe de verdad viene en rachas (`設定` son dos
  kanji pegados formando una palabra). Una barra de menú japonesa con etiquetas en inglés sigue
  detectándose como japonés, sin importar cuánto texto latino la rodee.

  El mismo arreglo cubre un caso hermano que nadie había reportado: una letra cirílica suelta (el
  OCR leyendo `В` donde va una `B`) también mandaba la línea a traducirse como japonés.

### Cambiado

- La función que decide el idioma origen de **toda** traducción con auto-detectar —en todos los
  motores— pasa a tener pruebas propias. Llevaba ocho rondas de ajustes acumulados y ninguna.

## [1.0.10] — el OCR ahora sí ve cuando cambia el texto

Continuación de la v1.0.9, que arregló la compuerta equivocada. Esto es lo que faltaba.

### Arreglado

- **La detección de cambios entre capturas se perdía la mitad de los cambios de texto.** Antes de
  correr el OCR, Tuhua compara la captura nueva con la anterior para no reconocer mil veces lo
  mismo. Esa comparación miraba **200 bytes sueltos** repartidos por la imagen y exigía que 10
  difirieran: en un área de captura normal eso es mirar 200 píxeles de unos 90.000 —el 0,2% de la
  imagen, y siempre los mismos—. Como el texto son trazos finos sobre un fondo casi uniforme, la
  cantidad esperada de muestras alteradas caía justo en el umbral: **cara o cruz**. De ahí el "a
  veces escanea solo, otras hay que forzarlo con Ctrl+Shift+S" (el atajo va por otro camino y ni
  consulta esa comparación). Ahora se muestrean unos 4.000 píxeles comparando luminancia, con
  tolerancia para no confundir el antialiasing con texto nuevo.

- **Descartar una captura no dejaba ningún rastro.** Era la decisión más silenciosa de todo el
  proceso: el bucle recibía "no cambió nada" y seguía de largo sin escribir una línea. Por eso
  este problema tardó tres rondas en encontrarse. Ahora el log dice cuántas capturas seguidas se
  descartaron.

### Nuevo

- **Válvula de escape en el OCR automático.** Si se descartan ocho capturas seguidas (unos 28
  segundos), la novena corre igual. Si alguna vez la comparación vuelve a quedar ciega a un juego
  que dibuja el texto de una forma que no previmos, el peor caso pasa a ser "tarda hasta medio
  minuto" en vez de "no lo detecta nunca".

## [1.0.9] — el OCR descartaba la línea que terminaba de aparecer

### Arreglado

- **Con OCR, el texto que se revela de a poco no se traducía una vez completo.** Síntoma:
  "a veces no detecta el cambio de texto", con Tesseract y con PaddleOCR. No es que no lo leyera:
  lo leía y lo descartaba por parecido al anterior. El filtro que evita retraducir la misma línea
  medía, entre otras cosas, cuánto del texto más corto coincide con el principio del más largo —
  y esa medida es ciega a la dirección: daba 100% tanto si el OCR había vuelto a leer la misma
  línea peor y más corta (descartarla está bien) como si la línea había **terminado** de aparecer
  y ahora traía más texto. En un log real la misma frase se descartó tres veces seguidas hasta
  que el usuario forzó la captura a mano. Ahora, si el texto nuevo conserva entero el anterior y
  creció al menos un 20%, se traduce. Por debajo de eso sigue tratándose como la misma línea, que
  es para lo que el filtro existía: una relectura con un caracter de ruido pegado al final no
  dispara una traducción nueva.

## [1.0.8] — dos cosas que salieron de probar la 1.0.7 en Windows

### Arreglado

- **Estando en pausa, cambiar un ajuste igual mandaba la última línea al motor de traducción.**
  La v1.0.7 arregló que no se *recordara* el texto que llegaba en pausa; faltaba la otra mitad:
  el texto recordado de antes seguía retraduciéndose al cambiar motor, idioma o plantilla. Y el
  resultado no lo veía nadie — la pausa oculta y vacía el overlay —, así que era una llamada a la
  red y nada más. Ahora en pausa no se retraduce.

- **Los botones de abajo a la derecha (Logs, Carpeta, Reportar) se salían de su recuadro** al
  angostar esa columna con el divisor arrastrable: el indicador de estado se encimaba con el
  primer botón en vez de reacomodarse. Ahora la fila baja los botones a un segundo renglón. El
  defecto existía desde que eran dos botones; con el tercero apareció antes.

## [1.0.7] — el log ya no puede filtrar tu API key

Un log de diagnóstico contenía una clave de API, copiada al portapapeles un rato antes. El flujo que
Tuhua recomienda para reportar un problema era, tal como estaba, un flujo que filtraba credenciales.

### Arreglado

- **El archivo de log podía contener tus credenciales.** En modo Portapapeles, todo lo que
  copiás pasa por el log — y ese archivo es justamente el que los botones **Logs** y **Carpeta**
  existen para compartir. Ahora las credenciales que Tuhua reconoce (claves de OpenAI, Anthropic,
  DeepL, Google, Groq, GitHub y compañía, más cualquier cadena opaca larga) se tapan antes de
  escribirse: quedan como `sk-ant-api03-[REDACTADO]`. La consola de desarrollo no cambia, y lo
  que se manda a los motores de traducción tampoco: sólo se toca lo que se escribe al archivo.

- **Pausar no pausaba del todo.** Con la traducción en pausa, el texto entrante igual quedaba
  guardado como "lo último recibido", y el retraducir-automático que se dispara al cambiar de
  motor/idioma/plantilla lo mandaba a traducir. En el caso real, eso llevó la clave de API del
  usuario a Google Translate estando la app en pausa. Ahora, en pausa, no se guarda nada.

- **Anthropic devolvía error 400 con una plantilla de prompt personalizada.** Si la plantilla usa
  `{sentence}`, la línea a traducir viaja dentro de las instrucciones y el pedido sale sin ningún
  mensaje de usuario. OpenAI y los servidores locales lo aceptan; Anthropic lo rechaza con *"At
  least one non-system, non-developer message is required"*. Como el fallo caía al motor de
  respaldo sin decir nada, el síntoma no era un error sino "mi plantilla no hace nada". Ninguno de
  los 4 presets que vienen con Tuhua usa `{sentence}`, así que sólo afectaba a plantillas propias.

### Nuevo

- **Se pueden mandar reportes por correo a `help@tuhua.lyca.dev`.** Hasta ahora la única vía era
  abrir un Issue en GitHub, que deja afuera a quien no tiene cuenta o prefiere no reportar en
  público. La dirección está en la app en dos lugares: un botón **Reportar** al lado de Logs y
  Carpeta — donde ya está parado quien junta material para un reporte — y en el pie de la Guía de
  Inicio. Aparece escrita entera en los dos, no escondida detrás de un enlace: si la máquina no
  tiene cliente de correo configurado, el click no hace nada y hay que poder leerla igual.

### Cambiado

- **Validar una API key ahora completa la lista de modelos.** El botón ya consultaba los modelos
  del proveedor para decirte cuántos encontró, pero después tiraba la lista: el campo **Modelo**
  seguía sugiriendo sólo los 3 recomendados. Ahora se suman todos los que devuelve la API, con los
  recomendados arriba. (El campo siempre aceptó cualquier ID escrito a mano; lo que faltaba era
  poder verlos.)

## [1.0.6] — cinco cosas que un archivo de log dejó a la vista

Ronda nacida de leer una sesión real de traducción de punta a punta: los cinco problemas estaban en
el mismo log.

### Arreglado

- **Activar el Portapapeles traducía lo que ya estaba copiado.** El vigilante reseteaba su
  memoria al arrancar, así que la primera lectura —medio segundo después— siempre daba por
  "nuevo" lo que hubiera en el portapapeles desde antes. Se disparaba de tres formas: al tocar
  ▶/⏸, al cambiar el intervalo de revisión en configuración (que reinicia el vigilante por
  dentro) y al abrir Tuhua en modo Portapapeles, que traducía lo último que el usuario hubiera
  copiado antes de abrir la app. En el log se ve la misma línea vieja traducida tres veces en
  tres minutos. Ahora sólo cuenta lo que se copia **después** de activar.
- **El botón "Logs" hacía que Tuhua se tradujera a sí misma.** Copiar los logs para reportar un
  problema, con el Portapapeles activo, metía el archivo de log entero en el traductor — y de
  paso en la memoria de contexto, en la memoria de traducción y en el historial. El proceso
  principal ahora avisa al vigilante que ese texto lo escribió Tuhua.
- **Google Translate devolvía comillas rotas.** `"I don't know what's going on right now."`
  llegaba al overlay como `&quot;No sé qué está pasando ahora&quot;.`: la respuesta viene
  escapada como HTML y nadie la desescapaba. Afectaba a todos los usuarios, no sólo a quienes
  eligen Google — es el motor de respaldo de todos los demás.
- **Un aviso repetido tapaba la ventana.** Los avisos se quedan en pantalla hasta que uno los
  cierra (a propósito, desde v3.13.41), y el de "falló el motor principal" salta una vez por
  línea traducida: con una clave de API inválida eso son ocho avisos idénticos en cinco
  minutos. Ahora el repetido se agrupa en uno solo con un contador (×2, ×3…).

### Cambiado

- **El aviso de motor caído ahora dice por qué.** Antes decía sólo "falló el motor principal,
  usando alternativo"; el motivo real (`HTTP 401: Invalid Anthropic API Key`) existía únicamente
  dentro del archivo de log. Por eso una clave mal puesta se sentía como "Tuhua traduce mal": la
  traducción seguía llegando, en silencio, degradada a Google Translate.
- **El log contaba mal los filtros de texto.** `Regex filter: 7 applied` era en realidad "hay 7
  filtros activos" — el mismo número en todas las líneas, incluyendo aquellas cuyo texto salía
  idéntico a como entró. Ahora es `3/7 changed the text`, que es la pregunta que uno le hace al
  log: *¿algún filtro se comió mi texto?*

## [1.0.5] — el error 400 de Anthropic era un header

### Arreglado

- **Usar Anthropic con el motor GPT daba error 400 al validar.** La capa de compatibilidad con
  OpenAI de Anthropic cubre `/chat/completions`, pero **no** `/v1/models`, que es el endpoint que
  usa el botón **Validar** — y los endpoints nativos exigen el header `anthropic-version`. Ahora
  cada proveedor puede declarar sus headers propios, con reconocimiento por dirección para quien
  llegue a Anthropic por la opción "Personalizado".
- **La lista de modelos de Anthropic estaba dos generaciones atrasada.** Elegir uno de esos
  modelos daba 404, el pipeline se lo tragaba y caía a Google Translate sin decir nada.
- Los tres avisos del botón **Logs** estaban escritos a mano en español; ahora están traducidos
  en los 8 idiomas.

## [1.0.4] — los servidores LLM locales preconfigurados no funcionaban

### Arreglado

- **Elegir Ollama (o LM Studio, llama.cpp o KoboldCpp) dejaba la dirección en `undefined`.** El
  proceso principal enviaba la lista de servidores al panel de configuración **sin la dirección
  de cada uno**, así que el campo se rellenaba con la palabra literal `undefined` y el botón
  Validar respondía `Error 0: Invalid URL`. Afectaba a los cuatro servidores por igual.
  La traducción en sí seguía funcionando —la dirección real se resolvía por otro camino, del lado
  del proceso principal— pero no había forma de comprobarlo desde la interfaz.

- **Los servidores locales fallaban con `ECONNREFUSED` estando levantados.** Los preajustes usaban
  `localhost`, que en versiones recientes de Node se resuelve primero a IPv6 (`::1`) — pero Ollama
  y compañía escuchan sólo en IPv4 por defecto. El error no daba ninguna pista de que el problema
  fuera ése; ahora los preajustes usan `127.0.0.1` directamente.
- **El modelo colaba frases suyas antes de la traducción.** Salidas como *"Aquí tienes la
  traducción al español:"* llegaban al overlay junto con el texto. El limpiador sólo reconocía
  esas frases en inglés y japonés, pero el modelo las escribe en el idioma **destino** — el mismo
  agujero que ya había tenido la detección de respuestas rechazadas. Ahora se detectan por su
  forma, sin depender del idioma, y sin tocar los diálogos que empiezan con el nombre de un
  personaje.

### Cambiado

- El campo de dirección ahora aclara debajo **"Dirección de Ollama (:11434), configurada
  automáticamente"** cuando hay un servidor elegido. Antes el campo quedaba bloqueado y en gris
  sin explicación, y se leía como "no puedo escribir acá" en vez de "esto ya está resuelto".
- El texto de ejemplo del campo, para el modo Personalizado, sugería el puerto de LM Studio sin
  importar qué servidor tuvieras elegido.

## [1.0.3] — logs útiles para reportar problemas

### Arreglado

- **Más de la mitad del diagnóstico no llegaba al archivo de log.** El código usa dos sistemas en
  paralelo: uno escribe a disco y el otro sólo a la terminal — que un usuario final no tiene. Y
  estaban repartidos justo al revés de lo conveniente: el módulo de Textractor tenía 63 líneas
  invisibles contra 1 guardada. Un reporte de "Textractor no engancha" llegaba, literalmente, sin
  una sola línea sobre Textractor. Ahora todo queda en el archivo.

### Nuevo

- **Botón "Carpeta"** junto al de Logs: abre el explorador con el archivo de log ya seleccionado,
  para adjuntarlo a un reporte. El botón Logs sigue copiando las últimas 100 líneas al
  portapapeles, que sirve para un vistazo rápido pero se queda corto en un problema real.
- La [documentación](https://tuhua.lyca.dev/referencia/reportar-bug/) ahora incluye la ruta del
  archivo en cada sistema operativo.

### Cambiado

- El log rota a los 5 MB en vez de 1 MB. Con todo el diagnóstico yendo al archivo, 1 MB se llenaba
  en pocas sesiones y la rotación se llevaba justo el arranque, que es donde está el contexto de
  qué motor y qué método estaban activos.

## [1.0.2] — arreglos de atajos

### Arreglado

- **`Ctrl+Shift+O` no hacía nada.** El atajo estaba registrado y emitía su evento, pero el
  renderer nunca tuvo una rama para manejarlo, así que ciclar la opacidad del overlay jamás
  funcionó. Ahora sí: la opacidad cicla entre 100/85/70/55/40 y el slider de Configuración se
  mueve con ella. (Mismo defecto que le pasó antes a `Ctrl+Shift+R`.)

### Cambiado

- **Las listas de atajos ahora coinciden.** La Guía de Inicio de la app mostraba 4 atajos, el
  código registraba 7 y la documentación mostraba otra cosa. Las tres muestran los mismos 6
  atajos de usuario; `Ctrl+Shift+D` (DevTools) queda fuera por ser de desarrollo.
- Se aclaró qué hace `Ctrl+Shift+R` frente a `Ctrl+Shift+S`: el primero vuelve a traducir el
  texto que ya está en pantalla, el segundo toma una captura de OCR nueva (y sólo aplica en modo
  OCR). Se veían iguales al probarlos si la pantalla no había cambiado.
- El atajo de opacidad ya no muestra un aviso en pantalla: el overlay cambiando de opacidad es
  el feedback, y los avisos se apilaban al ciclar varias veces.

### Interno

- Nuevo bench `test:shortcuts-consistency`. El defecto de `Ctrl+Shift+O` era el mismo que ya
  había pasado con `Ctrl+Shift+R`: un atajo que se registra, emite su evento y no tiene quién lo
  maneje falla en silencio, indistinguible de un conflicto de teclas. El bench ata las tres
  listas que antes derivaban por separado — lo que el main emite, lo que el renderer maneja, y lo
  que la app le muestra al usuario — y verifica además que las etiquetas sean traducibles.

## [1.0.1] — buscador de actualizaciones

### Nuevo

- **Aviso de versión nueva.** Tuhua consulta GitHub 30 segundos después de abrir (o cuando
  apretás **Configuración → Avanzado → Buscar actualizaciones**) y, si hay una versión más
  nueva, muestra un aviso. Nada se descarga ni se instala sin que hagas clic: se puede
  descargar, ver los cambios, o ignorar esa versión concreta — si ignorás la 1.0.2 y sale la
  1.0.3, te vuelve a avisar.
- En **Windows y Linux** la actualización se descarga e instala desde la propia app. En
  **macOS** sólo avisa y abre la página de descarga: Apple exige una firma de código de pago
  para permitir auto-actualización, y Tuhua no la tiene.
- El chequeo automático se puede apagar en Configuración → Avanzado.

### Arreglado

- **Los instaladores de `v3.13.120` no abrían** (`Cannot find module 'conf'`). El empaquetador
  no incluía las dependencias transitivas por cómo pnpm arma `node_modules`; se corrigió con
  `nodeLinker: hoisted`. Los assets de ese release ya fueron reemplazados por versiones
  funcionales.

### Nota para quien venga de la 3.13.x

Si instalaste Tuhua antes de este release y tu versión aparece como `3.13.120`, el buscador de
actualizaciones **no** te va a ofrecer la 1.0.1, porque `1.0.1` es un número menor que
`3.13.120` (ver la entrada de 1.0.0 sobre el reinicio del versionado). Hay que reinstalar a
mano una vez desde [Releases](https://github.com/LycaDragen/Tuhua_Translator/releases); a
partir de ahí las actualizaciones funcionan solas.

## [1.0.0] — reinicio del esquema de versionado

A partir de esta versión, Tuhua Translator usa [Semantic Versioning](https://semver.org/lang/es/)
real: `patch` para arreglos, `minor` para funcionalidades nuevas, `major` sólo si rompe
compatibilidad de perfiles o configuración guardada.

Los números `3.9.x`–`3.13.122` que preceden a este release fueron iteración interna de
desarrollo — nunca correspondieron a una versión pública equivalente (no seguían semver, eran
un contador de build incrementado en cada sesión de trabajo). El primer release público real
del proyecto, con instaladores para Windows/Linux/macOS, se publicó bajo el tag
[`v3.13.120`](https://github.com/LycaDragen/Tuhua_Translator/releases/tag/v3.13.120); esta
entrada de `1.0.0` marca el reinicio formal del esquema de versionado a partir de acá, no
necesariamente un release nuevo por sí solo.
