# Informe de handoff — AIKEN Advisors (i18n EN/PT)

Generado: 2026-06-15. Objetivo de este documento: que otra sesión de Claude
(en otra máquina, con más tokens disponibles) pueda continuar el trabajo sin
necesitar releer todo el código desde cero.

## 1. Qué es este proyecto

Demo de dashboard de inversión "AIKEN Advisors" (basada en "Invierte con
Claude"). App web estática (HTML/CSS/JS vanilla, sin build, sin
dependencias npm) servida por un pequeño servidor Node (`server.js`) que:

- Sirve los ficheros estáticos en `http://localhost:5500`.
- Hace de proxy de `/api/*` hacia `invierte.skilio.com` (datos reales de
  mercado: cotizaciones, explorador de activos, tipos de cambio, TAE cuenta
  remunerada, etc.).

Archivos clave:
- `index.html` (218 líneas) — estructura, modales, botones idioma ES/EN/PT.
- `app.js` (1524 líneas) — toda la lógica: explorador, ficha de activo,
  calculadora, portfolio, modales compra/venta/cuenta remunerada/plan,
  reset/export/import, informe "Analiza con IA".
- `styles.css` — estilos.
- `i18n.js` (1565 líneas) — **el archivo en el que hay que trabajar**.
  Contiene `DICT.en` / `DICT.pt` (diccionarios string ES → traducción) y
  `PATTERNS` (regex para strings con valores dinámicos interpolados).
- `_i18n_pending.md` — notas detalladas de trabajo de sesiones anteriores
  (es el documento fuente de este informe; consultar también).

Cómo correr la demo: doble click en `start.bat` → abre
`http://localhost:5500` en Edge (modo app). Requiere Node.js instalado.
Botones ES/EN/PT están en la interfaz para alternar idioma.

## 2. Tarea en curso

Traducir EN/PT todo el texto de la UI que aún está en español. **ES es el
idioma original — nunca modificar los strings ES en `app.js`/`index.html`**,
solo añadir entradas a `DICT.en` y `DICT.pt` en `i18n.js` (y a `PATTERNS`
cuando el string tiene valores dinámicos interpolados).

Cómo funciona el motor i18n (confirmado en sesión 2):
- `translateNode` recorre el DOM recursivamente, nodo de texto por nodo de
  texto, y busca el texto **exacto (trim)** como clave en `DICT[lang]`.
- Un `MutationObserver` re-dispara la traducción cada vez que `app.js` hace
  `innerHTML = ...` (re-renders).
- Para strings con partes variables (números, nombres de activos, etc.) se
  usan `PATTERNS` (líneas 1428+ de `i18n.js`): regex que capturan la parte
  fija y reconstruyen el string traducido con la parte variable intacta.
- **Regla de fragmentación**: si un bloque HTML tiene tags `<b>`/`<i>` *en
  medio* de una frase, el parser del navegador lo separa en varios nodos de
  texto sueltos sin tags. Una entrada DICT con el HTML completo como string
  NUNCA va a casar con esos fragmentos — hay que añadir una entrada por cada
  fragmento de texto plano que queda entre tags, o refactorizar el origen
  para que pase por `t()` antes de concatenar.

## 3. Estado actual — qué está HECHO

**Grupo A** (explorador, ficha de activo, calculadora) — **HECHO** en
sesión 2. Entradas añadidas a `DICT.en`/`DICT.pt` y a `PATTERNS`, marcadas
con el comentario `// Fase 3: Grupo A` en `i18n.js` (líneas ~710, ~1415,
~1451, ~1476). Incluye:
- "América del Norte", "Asia y Pacífico", "próximamente"
- "Valoración dil. (FDV)", "Máx. histórico", "Mín. histórico"
- "Peso de cada sector económico... (fuente Yahoo Finance)...", "tu cartera"
- PATTERNS: "Importe a ingresar (X)", "Interés compuesto a la TAE actual
  (X), reinvirtiendo...", "X años de histórico", "X año(s)" (slider
  calculadora), "histórico de carteras similares X/año (1926–2024)"

⚠️ **IMPORTANTE: Grupo A NO se ha probado todavía.** Nunca se ha corrido
`start.bat` para verificar que las traducciones de Grupo A funcionan
correctamente en EN y PT. Esto debería ser de los primeros pasos en la
máquina nueva.

## 4. Qué FALTA hacer (pendiente)

### Grupo B — Modales compra/venta/cuenta remunerada/plan de compra
Sin empezar. Lista completa de strings ES pendientes en
`_i18n_pending.md` sección "Grupo B" (≈20 strings/fragmentos), por ejemplo:
- "Se descontará de tu cuenta remunerada (saldo: <b>"
- "Dinero nuevo que ingresas desde tu banco; no toca tu cuenta remunerada."
- "Indica cuánto quieres vender", "Plan de compra ·", etc.
- Caso especial: "de" (palabra muy corta y genérica) — revisar contexto
  exacto en `app.js` antes de traducir, riesgo de colisión con otros usos
  de "de" que no deberían traducirse igual.

### Grupo C — Reset / export / import
Sin empezar. 4 strings, ej.:
- "No se pudo leer el archivo. ¿Es un export de Invierte con Claude?"
- "Todo borrado: empieza de cero"
- "Pulsa otra vez para confirmar"
- "Se borrará TODO: tu cartera, tu perfil y el resultado del test..."

### Grupo D — Metodología (`methodHTML()`, app.js:813-852) — APLAZADO
El más complejo. Confirmado en sesión 2: las entradas DICT que ya existen
(líneas 638-672, string completo CON tags como texto literal) **no casan
nunca** porque el HTML de `methodHTML()` tiene `<b>`/`<i>` inline que el
parser fragmenta en varios nodos de texto. Hace falta decidir entre:
- (a) Añadir a `DICT` una entrada por cada fragmento de texto que el parser
  genera (los trozos entre tags), o
- (b) Refactorizar `methodHTML()` para envolver cada bloque con `t('<p>...
  <b>...</b>...</p>')` ANTES de concatenar, aprovechando las entradas
  638-672 que ya tienen tags embebidos.

Bloques afectados (todos en `methodHTML()`, app.js ~813-852):
- párrafo "El test separa..."
- fbox "Ponderado = 0,45·Capacidad..."
- párrafo "El núcleo aplica la regla..."
- párrafo "Puertas de seguridad..."
- párrafo "Bandas: 0-20..."
- párrafo "Tu cartera no es una de cinco..."
- los 4 `<li>` de "Por qué esas proporciones"
- párrafo "Rentabilidad histórica de carteras..."
- párrafo "De cara al futuro, sé prudente..."
- `<div class="src">` de Fuentes

Los `<h4>` y `<table><td>` SIN tags inline (headers, celdas simples) **ya
están cubiertos** por DICT como texto plano — no tocar, son falsos
positivos.

Además, durante Grupo A se encontraron 3 casos NUEVOS del mismo tipo
(misma complejidad — `<b>` inline + valor dinámico en medio) que se suman
al trabajo de Grupo D:
- `runCalc 'pf'` → `tip.innerHTML`: "**Cómo se calcula** Tomamos tu cartera
  tal y como está hoy...por defecto es el total de tus recurrentes de ahora
  (" + `mFmt(recurringTotal())` + ")/mes, ajustable..." (app.js ~línea 644)
- `runCalc warn.innerHTML` (caso `BLEND_EXCLUDED`): "No tenemos histórico
  suficiente de **" + lista + "**, así que esa parte de tu cartera no
  entra..." (app.js ~línea 654)
- `renderPotential .info` span (app.js ~línea 701): "A 20 años ·
  **Prudente** (X%): Y€ · **Esperado** (X%): Y€ · **Optimista** (X%): Y€ ·
  aportas Z€/mes [· histórico W% (no esperable a futuro)]" — múltiples
  `<b>` inline + múltiples valores dinámicos por fragmento.

### Grupo E — DESCARTADO (resuelto, no requiere acción)
Verificado caso por caso en sesión 2: ya cubierto por DICT existente. Única
excepción real ya migrada a Grupo A (PATTERN "histórico de carteras
similares X/año (1926–2024)").

### Grupo F — Informe "Analiza con IA" (markdown completo, app.js ~1280-1480)
Sin empezar. Es el bloque más grande: TODO el informe markdown generado
para el usuario (puede llegar a leerlo el cliente final). Incluye, entre
otros:
- Prompt inicial para la IA, título del informe, cabecera "Generado el /
  Datos:..."
- Sección "Instrucciones para la IA que analice este informe" (reglas 1-7)
- Secciones 1-7 completas: perfil de riesgo, comparación ideal vs actual,
  resumen de cartera, rendimiento/riesgo histórico, evolución del
  patrimonio, posiciones detalladas, metodología completa (test, 15
  preguntas, puntuación, 5 carteras modelo, retorno esperado/CMA, fuentes)
- Disclaimers finales (herramienta educativa, proyecciones CMA, dividendos
  no incluidos en histórico)

Lista exhaustiva de strings en `_i18n_pending.md` sección "Grupo F".

### Grupo G — UI panel "Analiza con IA" (modal `aiModal`)
Sin empezar. ~7 strings/bloques HTML, ej.:
- "Tu informe está listo. Llévalo a cualquier chat de IA (ChatGPT, Claude,
  Gemini…)..."
- "Informe en memoria (recién generado). Se regenera solo si cambia tu
  cartera o pasa 1 hora."
- Tarjetas "1 · Descarga tu informe" / "2 · Copia este mensaje"
- Aviso de rate-limit ("Has generado el informe muchas veces seguidas...")
- Estados de carga / error del informe

## 5. Falsos positivos a IGNORAR (no traducir)
- "AIKEN", "Advisors", "AIKEN Advisors", "AIKEN Advisors · Dashboard de
  inversión" (marca)
- "ES", "EN", "PT" (códigos de botón de idioma)
- "$", "—", "©" (símbolos sueltos)
- "0 / 15 respondidas" (ya cubierto por PATTERN regex
  `/^(\d+) \/ 15 respondidas$/`)
- "invierte-con-claude", "invierte-con-claude-cartera.json",
  "analisis-portfolio-invierte-con-claude.md", "empezar-de-cero" (IDs/
  nombres de archivo internos, no UI)

## 6. Plan de trabajo sugerido para la máquina nueva

1. **Probar Grupo A primero**: correr `start.bat`, alternar ES/EN/PT en
   explorador, ficha de activo y calculadora. Corregir cualquier entrada
   DICT/PATTERN que no case.
2. Grupo B (modales compra/venta/cuenta remunerada/plan): para cada string
   ES, buscar el contexto completo en `app.js` (muchos van partidos por
   concatenación con variables `+`), añadir entradas a `DICT.en`/`DICT.pt`
   (y `PATTERNS` si hay variables interpoladas), agrupar bajo comentario
   `// Fase 3: Grupo B`.
3. Grupo C (reset/export/import) — igual procedimiento, comentario
   `// Fase 3: Grupo C`.
4. Grupo F (informe IA) — el más largo pero mecánico (mayoría son strings
   planos o con `+variable+` simple → PATTERNS). Comentario
   `// Fase 3: Grupo F`.
5. Grupo G (modal "Analiza con IA") — comentario `// Fase 3: Grupo G`.
6. Grupo D (metodología) — dejar para el final, decidir opción (a) vs (b)
   antes de empezar (afecta cuánto código de `app.js` hay que tocar).
7. Tras cada grupo, probar con `start.bat` alternando ES/EN/PT en las
   pantallas afectadas (explorador, ficha, portfolio, modales
   compra/venta/plan, reset, informe IA).

## 7. Notas de empaquetado

Este paquete (`AIKEN-Invierte-PARA-CONTINUAR.zip`) incluye todo el código
fuente y assets necesarios para correr y editar la demo. Se excluyeron del
zip (no son necesarios para continuar el trabajo, son artefactos
desactualizados):
- `AIKEN-Advisors-Demo.zip` / `AIKEN-Advisors-Demo-Android.zip` (snapshots
  antiguos del 2026-06-13, anteriores al trabajo de i18n — no contienen
  `i18n.js`)
- `AIKEN Advisors.lnk` (acceso directo local, no portable)

No hay `node_modules` ni `package.json` — `server.js` usa solo módulos
nativos de Node (`http`, `https`, `fs`, `path`), no requiere `npm install`.
