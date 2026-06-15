# Pendiente: traducción EN/PT (i18n.js)

Contexto: i18n.js tiene DICT.en / DICT.pt casi completos (Fase 1 index.html +
Fase 2 app.js antiguo). Falta agregar entradas para texto añadido después
(modales cuenta remunerada, plan de compra, reset/export, y TODO el informe
markdown de "Analiza con IA"). ES es el original — no tocar.

Cómo trabajar: para cada string ES de abajo, añadir clave en DICT.en y
DICT.pt (mismo string ES exacto como key, valor = traducción). Las que son
fragmentos de HTML/markdown deben traducirse preservando tags/markdown/
placeholders intactos (<b>, <br>, **, %, variables interpoladas via + en
app.js). Buscar el string literal en app.js para ver el contexto completo
(muchos están partidos por concatenación con variables).

IGNORAR (falsos positivos, no traducir):
- "AIKEN", "Advisors", "AIKEN Advisors", "AIKEN Advisors · Dashboard de inversión" (marca)
- "ES","EN","PT" (códigos de botón de idioma)
- "$","—","©" (símbolos sueltos)
- "0 / 15 respondidas" (ya cubierto por PATTERNS regex /^(\d+) \/ 15 respondidas$/)
- "invierte-con-claude", "invierte-con-claude-cartera.json",
  "analisis-portfolio-invierte-con-claude.md", "empezar-de-cero" (IDs/nombres
  de archivo internos, no UI)

## Grupo A — UI: explorador, ficha de activo, calculadora — HECHO (sesión 2)
DICT.en/DICT.pt + PATTERNS (en/pt) añadidos en i18n.js bajo comentario
"Fase 3: Grupo A". Resumen de lo añadido:
- Literales: "América del Norte", "Asia y Pacífico", "próximamente",
  "Valoración dil. (FDV)", "Máx. histórico", "Mín. histórico",
  "Peso de cada sector económico...(fuente Yahoo Finance)...", "tu cartera"
- PATTERNS nuevos: "Importe a ingresar (X)", "Interés compuesto a la TAE
  actual (X), reinvirtiendo...", "X años de histórico", "X año(s)" (slider
  calculadora), "histórico de carteras similares X/año (1926–2024)"
  (la excepción de ex-Grupo E), "rentab. real histórica de tu cartera ·
  aportando X/mes" + "aportando X/mes", "En miles de millones (X) · cuentas
  anuales." [+ variante con "· BPA último: Y"]
- "Importe a invertir (€)" → ya cubierto por PATTERN existente, descartado.
- "· se ejecutan solos al abrir tu portfolio" y title="Ver en el explorador"
  → falsos positivos ya cubiertos, descartados.
PENDIENTE DE PROBAR (no se ha corrido start.bat todavía).

NUEVOS ítems para el addendum de Grupo D (innerHTML con <b> inline + valor
dinámico en medio — misma complejidad, encontrados durante Grupo A):
- runCalc 'pf' tip.innerHTML: '<b>Cómo se calcula</b>Tomamos tu cartera tal
  y como está hoy...por defecto es el total de tus recurrentes de ahora
  ('+mFmt(recurringTotal())+'/mes), ajustable...' (app.js ~línea 644)
- runCalc warn.innerHTML BLEND_EXCLUDED: 'No tenemos histórico suficiente de
  <b>'+lista+'</b>, así que esa parte de tu cartera no entra...' (app.js
  ~línea 654)
- renderPotential .info span (app.js ~línea 701): 'A 20 años · <b>Prudente</b>
  (X%): Y€ · <b>Esperado</b> (X%): Y€ · <b>Optimista</b> (X%): Y€ · aportas
  Z€/mes [· histórico W% (no esperable a futuro)]' — múltiples <b> inline +
  múltiples valores dinámicos por fragmento.

## Grupo A-original (referencia, ya resuelto arriba) — UI: explorador, ficha de activo, calculadora
- "Importe a invertir (€)" / "Importe a vender (€)" / "Importe por compra (€)"
  (variante con € fijo — revisar si coexiste con versión con símbolo dinámico
  ya en PATTERNS: "Importe a invertir (...)")
- "América del Norte"
- "Asia y Pacífico"
- "próximamente"
- "Interés compuesto a la TAE actual (" ... "), reinvirtiendo los intereses cada año. El tipo es variable: si Trade Republic lo cambia, cambiarán estas cifras."
- "Valoración dil. (FDV)"
- "Máx. histórico"
- "Mín. histórico"
- "· BPA último:"
- "Peso de cada sector económico dentro de la cartera del fondo (fuente Yahoo Finance). Suma aproximadamente el 100%." (variante con "fuente Yahoo Finance" — ya existe versión sin esa coletilla)
- "año"
- "<b>Cómo se calcula</b>Tomamos tu cartera tal y como está hoy —cada activo pesa según su valor de mercado actual— y la recorremos hacia atrás con el precio real mes a mes. La aportación mensual se reparte entre <b style=\"display:inline;color:inherit\">todos</b> tus activos según esos pesos (estén o no marcados como recurrentes); por defecto es el total de tus recurrentes de ahora (" ... "/mes), ajustable. Compara aportar cada mes vs todo de golpe. Histórico, no previsión."
- "No tenemos histórico suficiente de <b>" ... "</b>, así que esa parte de tu cartera no entra en esta simulación y la cifra real podría variar."
- "· histórico"
- "tu cartera"
- "· se ejecutan solos al abrir tu portfolio"
- "\" title=\"Ver en el explorador\"><span class=\"dot\" style=\"background:" (atributo title="Ver en el explorador" ya en DICT — esta es la concatenación literal, revisar si falta o es solo el fragmento HTML)
- "/5</span><span class=\"prof-sep\"> · </span><span class=\"prof-hist\">histórico de carteras similares"
- "/año (1926–2024)</span></div>"
- "rentab. real histórica de tu cartera ·"

## Grupo B — Modales: compra/venta/cuenta remunerada/plan
- "Se descontará de tu cuenta remunerada (saldo: <b>"
- "Cada compra se descontará de tu cuenta remunerada (saldo: <b>"
- "Dinero nuevo que ingresas desde tu banco; no toca tu cuenta remunerada."
- "Cada compra entra como dinero nuevo desde tu banco; no toca tu cuenta remunerada."
- "(las que ya hayan tocado se registran solas, al precio de cada fecha)"
- "Se ingresará ahora y se repetirá"
- "Se registrará esta compra ahora y se repetirá"
- "con el mismo importe"
- "Ingresa dinero en tu cuenta remunerada de Trade Republic. Disponible al instante y rindiendo desde el primer día."
- "· se añadirá a tu cartera"
- "Saldo insuficiente en tu cuenta remunerada ("
- "Aportación añadida:"
- "a tu cuenta remunerada"
- "· desde tu cuenta remunerada"
- "El importe de la venta se ingresa en tu cuenta remunerada (queda rindiendo)."
- "Retiras el dinero a tu banco; no toca tu cuenta remunerada."
- "Indica cuánto quieres vender"
- "de" (genérico, revisar contexto exacto antes de traducir — palabra muy corta, riesgo de colisión)
- "· ingresado en tu cuenta remunerada"
- "Plan de compra ·"
- ": plan de compra desactivado"

## Grupo C — Reset / export / import
- "No se pudo leer el archivo. ¿Es un export de Invierte con Claude?"
- "Todo borrado: empieza de cero"
- "Pulsa otra vez para confirmar"
- "Se borrará TODO: tu cartera, tu perfil y el resultado del test. Empezarás desde el test."

## Grupo D — Metodología (methodHTML(), app.js:813-852) — APLAZADO, rework
CONFIRMADO (sesión 2): translateNode SÍ recorre hijos recursivamente y el
MutationObserver redispara en cada innerHTML=. PERO el lookup es por texto
EXACTO del nodo (trim), y methodHTML() es HTML plano sin t() — el parser
rompe cada <p>/<li>/<div class="fbox"> que tiene <b>/<i> INLINE en medio de
la frase en varios text nodes SIN tags ("El test separa... la ", "objetiva
de asumir pérdidas, la ", etc.). Las entradas DICT líneas 638-672 (string
completa CON tags como texto literal) NUNCA casan con esos fragmentos — son
entradas muertas para el uso actual vía innerHTML.
Para arreglar de verdad: trabajo de fragmentación, NO simple traducción en
lote. Dos opciones:
  (a) Añadir a DICT una entrada por cada FRAGMENTO de texto que el parser
      genera (los trozos entre <b>/<i>), o
  (b) Refactorizar methodHTML() para envolver cada bloque con t('<p>...<b>
      ...</b>...</p>') ANTES de concatenar — así se aprovechan las entradas
      638-672 que ya tienen tags embebidos.
Los <h4> y <table><td> SIN tags inline (headers, celdas simples) YA están
cubiertos por DICT como texto plano — esos son falsos positivos, no tocar.
Bloques con <b>/<i> inline que sí necesitan trabajo: párrafo "El test
separa...", fbox "Ponderado = 0,45·Capacidad...", párrafo "El núcleo aplica
la regla...", párrafo "Puertas de seguridad...", párrafo "Bandas: 0-20...",
párrafo "Tu cartera no es una de cinco...", los 4 <li> de "Por qué esas
proporciones", párrafo "Rentabilidad histórica de carteras...", párrafo "De
cara al futuro, sé prudente...", <div class="src"> de Fuentes.

## Grupo E — renderPositions/renderBanner/renderComparison — DESCARTADO (mayoría)
CONFIRMADO (sesión 2) caso por caso: estos bloques son <div>/<span>/<th>/
<button>/<h3>/<p> con UN SOLO text node sin tags inline y sin valor dinámico
en medio — translateNode los traduce solo porque el texto plano YA existe en
DICT. Verificado:
- "Aún no tienes posiciones" + "Explora el catálogo..." + "Explorar activos →"
  (renderPositions, sin posiciones) → cubiertos (líneas 674-676)
- "Aportas <b>X/mes</b> · N plan(es) automático(s) · se ejecutan solos..."
  → "Aportas " cubierto (682) + PATTERNS para "· N plan(es) automático(s)..."
  (1429-1430) → cubierto
- cmp-cta "Aún no conoces tu cartera ideal" / párrafo / "Empezar test →"
  → cubiertos (701-703)
- cmp-tbl headers Categoría/Actual/Ideal/Diferencia/Para equilibrar
  → cubiertos (692,693,698-700)
- renderBanner "Tu perfil" + separador " · " + "Riesgo X/5"
  → cubiertos (704, PATTERNS 1422 y 1428)
ÚNICA EXCEPCIÓN real (ya es Grupo A, no E): renderBanner
  "histórico de carteras similares "+p.hist+"/año (1926–2024)" es UN nodo
  con valor dinámico EN MEDIO — no casa con DICT 705/706 (textos sueltos) ni
  con ningún PATTERN. Necesita PATTERN regex nuevo tipo
  /^histórico de carteras similares (.+)\/año \(1926–2024\)$/
El resto de items listados originalmente en Grupo E (loadmore, note ficha,
muted sin datos/histórico/riesgo, tr posiciones, cmp-cta, h3 descubre) —
mismo patrón: contenedores con texto plano simple ya cubierto. Descartar.

## Grupo F — Informe "Analiza con IA" (markdown completo, app.js ~líneas 1280-1480)
TODO el informe markdown debe traducirse (cliente final puede leerlo). Incluye:
- Prompt inicial: "Eres un asesor de inversion experto y didactico. Te adjunto un informe completo..."
- Título: "# Informe completo de mi cartera — Invierte con Claude"
- "> Generado el" / "> Datos: catálogo de Trade Republic + mercado..."
- "## ⚙️ Instrucciones para la IA que analice este informe" + reglas 1-7
  ("Actúa como asesor de inversión riguroso y didáctico. Reglas:", "1. **Adapta el nivel**..." ... "7. Estructura: (a) diagnóstico breve...")
- Sección 1 perfil: "- **Perfil de riesgo:**", "- **Puntuación del test de idoneidad:**",
  "- ⚠️ **Tope Conservador**: horizonte corto (<3 años) o sin fondo de emergencia.",
  "- **Rentabilidad histórica** de carteras con reparto similar (Vanguard 1926–2024):",
  "/año (pasada, no garantiza el futuro).", "/año."
- Sección 2: "La **ideal** sale de tu perfil; la **actual** es lo que tienes hoy. \"Para equilibrar\" = importe a mover para acercarte al ideal."
  "| Clase de activo | Ideal | Actual | Diferencia | Para equilibrar |"
- Sección 3: "## 3. Resumen de la cartera", "· **Ganancia/pérdida:**",
  "- **Primera inversión:**", "años** invirtiendo.",
  "- **Aportación recurrente (plan):**", "- **Nº de posiciones:**"
- Sección 4: "## 4. Rendimiento y riesgo histórico de tu cartera",
  "Calculado con el **índice mensual real de tu cartera**...", "años):",
  "- **Rentabilidad anualizada histórica (CAGR):**", "(realizada, no es previsión).",
  "- **Peor caída registrada (máx. drawdown):**",
  "- **Ratio rentabilidad/riesgo (CAGR ÷ volatilidad):**", "/año. Banda prudente",
  "- **Proyección** (aportando", "/mes): 10 años ≈", ", 20 años ≈",
  "- ⚠️ Sin histórico suficiente (no entran en estos cálculos):",
  "Aún no hay histórico suficiente de tus posiciones para calcular el rendimiento/riesgo de la cartera."
- Sección 5: "## 5. Evolución de tu patrimonio (histórico real, reconstruido de tus compras)",
  "Valor total de tu cartera mes a mes (EUR)...", "Aún no hay movimientos suficientes para reconstruir la evolución."
- Sección 6: "## 6. Posiciones detalladas (datos de mercado en tiempo real)",
  "- **Clase en tu cartera:**", ", compras a mediados de mes", ", compras a principios de mes",
  ", desde el", "- Cuenta remunerada de Trade Republic a **", "% TAE** (sigue la facilidad de depósito del BCE; intereses mensuales, incluidos en el valor).",
  "- El BCE ya ha aprobado un cambio del tipo: la cuenta pasará al **", "% TAE** el",
  "- **Sector / País:**", "- **Capitalización:**", "/año", "(no entran en la proyección).",
  "- **Histórico (", ". (Más métricas de riesgo en el JSON.)",
  "<details><summary>TODOS los datos del activo (catálogo, mercado, fundamentales, dividendos, estadísticas e histórico de precios — JSON)</summary>"
- Sección 7: "## 7. Cómo se calcula tu perfil y tu cartera ideal (metodología, test y fuentes)" +
  "El perfil y la cartera ideal se calculan con un enfoque de idoneidad (MiFID II/ESMA)..." +
  "### Las 4 dimensiones (y su peso)" + bullets de capacidad/tolerancia/conocimiento/objetivo +
  "### Las 15 preguntas del test (con su dimensión)" +
  "### Cómo se convierte en puntuación (0-100)" + bullets +
  "### Las 5 carteras modelo (anclas de interpolación)" + texto +
  "### Retorno esperado de una cartera" + texto CMA +
  fuentes: "Catálogo y precios: Trade Republic (neonSearch)..."
- Disclaimers finales: "- Herramienta **educativa**, no asesoramiento financiero. Invertir conlleva riesgo de pérdida."
  "- Las proyecciones usan supuestos de retorno a largo plazo por clase (CMA); no extrapolan el pasado."
  "- Los dividendos no se incluyen en el histórico de 10 años (es de precio, no retorno total)."

## Grupo G — UI panel "Analiza con IA" (modal aiModal)
- "<p class=\"muted\"...>Tu informe está listo. Llévalo a cualquier chat de IA (ChatGPT, Claude, Gemini…)...</p>"
- "<div class=\"ai-note\">✓ Informe en memoria (recién generado). Se regenera solo si cambia tu cartera o pasa 1 hora.</div>"
- "<div class=\"card\"...><h3...>1 · Descarga tu informe</h3>...</div>"
- "<div class=\"card\"><div class=\"card-title\"><h3...>2 · Copia este mensaje</h3><button...>Copiar</button></div>"
- "<div class=\"note ai-note-block\">Has generado el informe muchas veces seguidas. Para no saturar el servidor, espera <b>" ... "min</b> y vuelve a intentarlo. Mientras, puedes seguir usando la app con total normalidad.</div>"
- "<div class=\"ai-loading\"><p>Preparando tu informe — reunimos los datos de mercado de cada activo en tiempo real.</p>..."
- "<div class=\"note\">No se pudo generar el informe. Inténtalo de nuevo en un momento.</div>"

## Siguiente paso sugerido
ESTADO (sesión 2): Punto 2 resuelto (ver Grupos D/E arriba). Grupo E
descartado casi entero (1 excepción → Grupo A: PATTERN ya añadido para
"histórico de carteras similares X/año (1926–2024)"). Grupo A HECHO (ver
arriba). Grupo D aplazado y ampliado con 3 nuevos casos encontrados.
Trabajo restante: Grupos B/C/F/G (siguen sin tocar) + probar con start.bat
(incluyendo lo de Grupo A, que aún no se probó).
1. Para cada string ES, buscar en app.js el contexto completo (muchos
   partidos por concatenación con variables).
2. Añadir entradas a DICT.en y DICT.pt en i18n.js, agrupadas con comentarios
   "// Fase 3: ..." como el resto del archivo.
3. Probar con start.bat y alternar ES/EN/PT en cada pantalla (explorador,
   ficha, portfolio, modales compra/venta/plan, reset, informe IA).
4. Grupo D queda para sesión aparte (decidir opción (a) fragmentar DICT o
   (b) refactor methodHTML con t()).
