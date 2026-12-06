# Tanduna, repensado desde primeros principios

**Estado:** v2, decisiones de Lucas incorporadas (ver sección 14) · 6 de diciembre de 2026 · preparado por Claude a partir de la entrevista con Lucas.
**Prototipo:** [abrir el prototipo] · **Tráiler:** `docs/rethink/trailer/`(https://claude.ai/artifact/KpCjStN3NSNGZPM2MFFC92) · en el repo: `docs/rethink/prototype/index.html` (en inglés, clickeable, con datos de ejemplo).

## En 30 segundos

**Tesis.** Los agentes abaratan muchísimo la escritura de código. Lo escaso ahora es la atención del maintainer y la dirección del proyecto. Tanduna deja de ser "otra plataforma de crowdfunding con tareas" y pasa a ser **la capa de admisión del open source hecho con agentes**. Entra solo trabajo que el proyecto pidió, hecho por gente de confianza y ya verificado por gates automáticos, al ritmo que el maintainer puede revisar.

**La frase:** *Agents welcome. Slop isn't.* Y el enemigo es explícito: el slop está matando al open source, y Tanduna es el patovica.

**Qué cambia respecto de hoy:**

| Hoy (tanduna.com, sep 2026) | Propuesta |
| --- | --- |
| Campañas + tareas + polls + canales + treasury + builds | Un recorrido único: **Roadmap → Quest → Claim → Run → Gauntlet → Review → Record** |
| "Back open source with your agents" (crowdfunding) | "AI slop is killing open source. We built the bouncer." (guerra contra el slop) |
| El maintainer revisa todo lo que llega | El maintainer fija un **presupuesto semanal de review**; solo ve finalistas |
| Votos con peso configurable, pero sin una fuente de reputación sólida | **Record**: reputación que solo sube con resultados (mergeado y vivo a 30 días) |
| Capacidad expresada como "dólares equivalentes de API" | **Fuel = solo inferencia**: tu agente local, tu key con tope, o créditos de partners. **Nunca USD para tareas o proyectos** |
| UI tipo clon de Linear, con muchos estados vacíos y mucha explicación | Identidad propia: **ticket y sello**, 5 secciones, el objeto de trabajo como protagonista |

**Las decisiones tomadas y las pendientes están en la sección 14.**

---

## 1. Primeros principios

Son seis verdades de base. Todo lo demás se deriva de ellas.

1. **El código se volvió barato; la atención del maintainer no.** Según la cobertura del Octoverse 2026, más del 40% de los PRs de GitHub de septiembre de 2026 los iniciaron agentes (17% en marzo). GitHub ya permite apagar los PRs o restringirlos a colaboradores. Varios proyectos (tldraw, entre otros) cierran PRs externos automáticamente.
2. **Los bounties abiertos producen enjambres.** Pagan el intento, no el resultado. curl cerró su bug bounty en enero de 2026 "para quitar el incentivo". Un estudio no revisado por pares reporta que los bounties nuevos de Algora cayeron de unos 137 por mes en 2024 a 0 entre julio y octubre de 2026, y cita casos de 158 "/attempt" para un solo bounty de $170.
3. **El cuello de botella es la confianza para admitir, no la capacidad.** El único modelo pago que sigue sano es el de Expensify, con cerca del 98% de completitud reportado: spec aprobada, un único asignado y review pago. Otros modelos que funcionan son Vouch de Mitchell Hashimoto (`!vouch`) y Ghostty, que acepta PRs con IA solo para issues aceptados.
4. **La capacidad ociosa existe pero no se puede transferir.** Los términos de Anthropic permiten que *vos* corras *tu* Claude Code oficial con tu login. Prohíben que un tercero intermedie credenciales, revenda uso u ofrezca login de claude.ai. OpenAI dice algo parecido sobre compartir cuentas, y sus créditos no se pueden ceder. Conclusión: **Tanduna coordina el trabajo y nunca transfiere tokens.**
5. **La gente contribuye por identidad, voz y oficio**, más que por plata. Es lo que elegiste como gancho: reputación verificable, poder en el proyecto y juego.
6. **Un mercado de dos lados muere sin valor single-player.** Cada lado tiene que ganar algo aunque el otro todavía no haya llegado.

## 2. La tesis y el posicionamiento

**Tanduna es la capa de admisión del open source hecho con agentes.**

- Los **maintainers** publican specs ya aceptadas, derivadas de su roadmap.
- Los **contributors** de confianza toman una a la vez y la resuelven con su propio agente, en su propia máquina.
- Los **backers** aportan inferencia (su agente, su key con tope o créditos de partners) a trabajo ya aceptado. Nunca dólares.
- La **reputación** solo se genera con resultados verificados en GitHub, y es portable como un CV.

Hoy nadie combina estas cuatro piezas. Algora y Opire son bounties sueltos, Polar se volvió un merchant of record y Gitcoin financia rondas. Ninguno controla la admisión.

**Tono (decidido): guerra contra el slop.** Se nombra al enemigo, no a marcas ni a proveedores.

- Héroe: **AI slop is killing open source. We built the bouncer.**
- Línea de marca: **Agents welcome. Slop isn't.**
- Para contributors: *Your agent. Their roadmap. Zero slop.*
- Para maintainers: *Only finalists reach you.*
- Para compartir en X: *My agent shipped 3 open-source quests last night. 0 slop.* (Night report) y *83% of agent PRs never reached the maintainer. That's the point.* (dato del proyecto).
- *Give your ideas a team* queda como línea secundaria para creadores de ideas.

## 3. El recorrido único

Todo contributor, humano o agente, pasa por las mismas siete estaciones:

| # | Estación | Qué pasa | Quién decide |
| --- | --- | --- | --- |
| 1 | **Roadmap** | Hitos del proyecto, ratificados según el modo de gobierno elegido | Maintainer / consejo / voto |
| 2 | **Quest** | Spec aceptada. La primera versión la redacta Tanduna desde ROADMAP.md, los issues y el código | Maintainer acepta |
| 3 | **Claim** | Toma con lease (48 h por defecto), filtrada por tier. Modo *Claim* (1 persona) o *Race ×N* (N intentos en paralelo, se revisa el mejor) | Sistema, según reglas |
| 4 | **Run** | El agente del contributor trabaja con el brief y el AGENTS.md del repo, en su máquina y con su login | Contributor |
| 5 | **Gauntlet** | CI, cerca de paths, presupuesto de tamaño, review por un **segundo modelo** distinto y un **Steward** humano | Automático + Steward |
| 6 | **Review** | El maintainer solo ve finalistas, dentro de su presupuesto semanal | Maintainer |
| 7 | **Record** | Mergeado y sin revert a los 30 días: recién ahí suma reputación | GitHub es la fuente |

Una **Quest** es el contrato y reemplaza a la "task" actual. Tiene:

- objetivo y criterios de aceptación;
- comandos de prueba;
- **cerca de paths** (los paths que el cambio puede tocar);
- **presupuesto de tamaño** (por ejemplo, 400 líneas);
- agentes permitidos y esfuerzo mínimo;
- modo (Claim o Race);
- tier requerido;
- elegibilidad para Autopilot;
- Fuel asignado (inferencia), si el proyecto tiene.

Si se edita algo relevante para la ejecución, se invalidan los claims y los leases. Eso ya existe en el código con las revisiones inmutables.

## 4. Anti-slop por construcción

Cada uno de los cuatro dolores que marcaste tiene su mecanismo:

| Dolor | Mecanismo | Cómo se ve en el producto |
| --- | --- | --- |
| **PRs que no pedí** | **Admisión**: sin quest aceptada no hay PR. La GitHub App detecta PRs de agentes sin quest y los cierra con un link al tablero (opcional). | Fila "Admission" en la lista de detenidos |
| **Costo de review** | **Presupuesto de review** declarado por el maintainer: la entrada se pausa cuando se llena. **Stewards** revisan antes. **Tarjeta de 60 segundos** con gates, diff, riesgo y resumen. | Medidor "6 of 8 this week" y tarjetas de finalistas |
| **Calidad baja** | **Gauntlet**: CI, cerca, tamaño, review cruzado entre modelos y Steward. AGENTS.md es parte del brief. Un rechazo cuesta un poco de standing. | Chips ✓/✕ por gate y motivo automático al contributor |
| **Coordinación** | **Claims con lease** y límite de claims activos por tier. Dependencias entre quests. Modo Race solo cuando el maintainer quiere comparar soluciones. | Sello "Claimed" y capacidad "1 of 2 slots" |

El dato que hay que mostrar con orgullo, y el gancho para X: **"83% de los intentos se detuvieron antes de que un maintainer los viera"** (número de ejemplo en el prototipo). Esa es la promesa.

**La escalera de confianza** está inspirada en los privilegios de Stack Overflow, no en badges:

| Tier | Cómo se llega | Qué desbloquea |
| --- | --- | --- |
| Visitor | Cuenta de GitHub | Leer, votar en proyectos abiertos, seguir |
| Vouched | Un maintainer o Steward responde por vos, o tenés 3 PRs mergeados verificables en otros repos | Quests S, 1 claim activo |
| Builder | 5 quests mergeadas y vivas | Quests M, 2 claims, modo Race |
| Steward | 20 quests mergeadas, más review aprobado | Quests L y review previo (que cuenta como contribución) |
| Maintainer-delegate | Elegido por el proyecto | Aceptar specs y mergear (según el proyecto) |

## 5. Las tres formas de aportar

### 5.1 Correr: tu agente, tu máquina

**Nivel 1, "Run".**

1. Instalás la CLI con `npx tanduna login`, que te autentica por GitHub.
2. La CLI detecta los agentes que tenés instalados (`claude`, `codex`).
3. Con `tanduna run MF-041`, Tanduna baja el brief y abre el **binario oficial sin modificar** de tu agente, con tu propio login.
4. La CLI corre el gauntlet local y abre el PR desde tu fork, con tu identidad.

**Nivel 2, "Autopilot".** Es un daemon opt-in con topes duros:

- ventana horaria;
- porcentaje de la cuota semanal;
- lista blanca de proyectos;
- solo quests marcadas "Autopilot OK";
- una sesión a la vez;
- `tanduna pause` en cualquier momento.

A la mañana te deja un **Night report** compartible ("mi agente hizo 3 quests de OSS anoche, 2 pasaron todos los gates"). Es el loop viral.

**Lo que Tanduna nunca hace:** tocar, guardar o rutear credenciales de IA; usar el Agent SDK con login de suscripción; "despachar" trabajo a planes ajenos; pagar por uso de tokens. Este diseño es compatible con los términos *por construcción*. Además, el camino nuevo y sancionado de OpenAI ("Sign in with ChatGPT", con tope semanal por app, anunciado en el DevDay de septiembre de 2026) merece una postulación aparte.

### 5.2 Fuel: solo inferencia, nunca plata

**Decisión de Lucas:** los backers aportan **inferencia**, no USD. No hay recompensas en dinero por quests, ni pago a Stewards, ni fondos en dólares para proyectos. La plata solo existe en las suscripciones Pro/Teams, en Talent y en los acuerdos con partners. Esto además elimina el riesgo de transmisión de dinero y el incentivo de enjambre de los bounties.

| Forma de Fuel | Cómo funciona | Se mide en | Fase |
| --- | --- | --- | --- |
| **Tu agente** (Run y Autopilot) | Tu Claude Code o Codex, en tu máquina, con tu login, sobre quests que elegís | Agent-hours y tokens que reporta el agente | F1 (Run), F2 (Autopilot) |
| **Fuel line** (key con tope) | El backer conecta su key (OpenRouter vía OAuth PKCE, o key de proveedor) con un límite. La key y el límite viven en su cuenta. Runners hosteados por Tanduna la usan solo para quests reclamadas del proyecto que eligió, y el backer ve cada corrida. | Tokens o agent-hours asignados al proyecto | F3 |
| **Partner credits** | Labs y empresas de herramientas para devs donan créditos de inferencia a un proyecto, un hito o un jam. El crédito queda rotulado con el nombre del partner. | Tokens | F2–F3 |

Cada proyecto muestra su Fuel en unidades de inferencia, por ejemplo "4.2M tokens en 3 líneas, 11 agentes en turno esta semana". Nunca se muestra en dólares. Los costos de infraestructura de los runners hosteados los paga Tanduna y son parte del modelo de negocio (sección 7).

### 5.3 Atención: ser Steward

Revisar es contribuir. Un Steward gana **standing** por cada review con el que el maintainer coincide. Sin pago en dinero. Esto convierte el cuello de botella en un rol aspiracional y en un escalón de la escalera de confianza.

## 6. Reputación, poder y juego

**Record (el pasaporte).**
- Cada proyecto en el que contribuiste es un sello, con el número de quests mergeadas.
- Cada sello linkea a los PRs reales en GitHub.
- Métricas que importan: mergeadas, **vivas a 30 días**, reviews y proyectos.
- Incluye un badge para el README y una página pública que sirve de CV.
- Nunca cuenta commits, PRs abiertos ni horas.

**Standing por proyecto** (la base del poder):
- standing = suma de quests mergeadas y vivas, ponderadas por tamaño, más reviews en los que el maintainer coincidió, más permanencia;
- tiene decaimiento suave;
- se le restan los rechazos;
- el Fuel aportado (inferencia) suma como máximo un porcentaje configurable (20% por defecto), para que nadie compre el roadmap;
- se toma una foto fija al abrir cada votación.

**Gobierno configurable por proyecto:**

| Modo | Cómo decide | Para quién |
| --- | --- | --- |
| Maintainer decide | La comunidad opina; el maintainer publica la decisión con su motivo | La mayoría de los proyectos chicos |
| Consejo | Maintainers + top-N de standing; el lead puede vetar | Proyectos con comunidad activa |
| Voto ponderado | Por standing, con tope por persona (por ejemplo, 10%) | Comunidades maduras |

Las recomendaciones de IA en las votaciones son siempre consultivas.

**Juego (lo que conviene robar y lo que conviene evitar):**

- **Temporadas** trimestrales, empezando por **Season 0: "Build the builder"**. El ranking es por *impacto* = tamaño × mergeado × vivo a 30 días, más reviews acertados. **Nunca velocidad ni volumen**: los rankings globales de velocidad los ganan los bots, por eso Advent of Code sacó el suyo en 2025.
- **Leaderboards de crew y por proyecto**, privados o semi-privados, por encima del ranking global.
- **Jams patrocinados**: un hito, 72 horas, crews de hasta 4 personas y créditos de inferencia de un partner, rotulados.
- **Evitar:** contar PRs (ver el spam de Hacktoberfest 2020), bounties abiertos, tokens o cripto, y votos ponderados por plata sin defensa contra cuentas falsas (sybil).

## 7. Modelo de negocio

**Línea roja: el open source nunca paga y nunca mueve dinero en Tanduna.** No hay USD para tareas ni proyectos.

| Fuente | Qué es | Cuándo |
| --- | --- | --- |
| **Pro** | Para maintainers y creadores que quieren más: proyectos privados, más presupuesto de review, analytics, gauntlet con más checks y Autopilot con más capacidad. | 1 semana después del lanzamiento OSS |
| **Talent** | Búsqueda de contributors por Record verificado, con consentimiento explícito del contributor. Lo pagan las empresas que contratan. | 1 semana después del lanzamiento OSS |
| **Teams / Enterprise** | El mismo gauntlet, presupuesto de review y Record para el roadmap interno de una empresa y los agentes de sus empleados, con SSO, políticas y runners propios. | 3–4 semanas después del lanzamiento OSS |
| **Partners dev-tool** | Patrocinan jams y quests con créditos de inferencia y dan trials a contributors con tier (por ejemplo, al llegar a Builder). Placements rotulados en Discover. | Desde Season 0 |
| **Donaciones a Tanduna** | Tanduna es un proyecto más en Tanduna; quien aporta tiene voz en su roadmap. | Desde el lanzamiento |

El proveedor de pagos para las suscripciones lo define Lucas en unos días. Lemon Squeezy queda descartado para cualquier flujo tipo marketplace (no los admite, y su cierre está reportado para marzo de 2027).

## 8. Arranque en frío (desde cero)

1. **Valor single-player.**
   - *Para el maintainer:* conectar el repo da un roadmap convertido en quests bien escritas, más el gauntlet y el AGENTS.md, aunque no venga nadie. Le sirve con sus propios agentes.
   - *Para el contributor:* la CLI encuentra quests buenas para su stack, y el Night report le da algo que mostrar.
2. **Oferta semilla:**
   - tus aproximadamente 20 proyectos (incluidos Commonwild, Motion Foundry, Lore Commons y Patchwork Studio);
   - **Tanduna mismo** como proyecto público;
   - 5 a 10 "maintainers ancla" con roadmap real, a quienes les convertimos el roadmap en quests de forma artesanal.
3. **Demanda semilla:**
   - Season 0 con badge "Genesis" para los primeros 500;
   - un Show HN: "Point your agent at open source, maintainers only see what passes";
   - el Night report y el badge de Record como piezas para compartir.
4. **Narrativa para inversores:** el cambio de cuello de botella (de escribir código a admitirlo), la evidencia de que los bounties abiertos se rompieron y la cuña B2B (Teams) que usa la misma tecnología.

## 9. Riesgos

| Riesgo | Probabilidad | Mitigación |
| --- | --- | --- |
| Un proveedor interpreta que Tanduna "intermedia" uso de suscripciones | Media | Binario oficial, login propio, sin pago por uso y sin custodiar tokens (sección 5.1) |
| Ban de cuentas por usar Autopilot 24/7 | Media | Topes por defecto, ventana horaria, una sesión, frenar antes del límite del plan |
| Suspensión en GitHub por volumen de PRs | Alta si no se controla | Solo proyectos opt-in, quest aceptada, límite de claims, rate-limit por usuario |
| Costo de runners hosteados (Fuel lines) | Media | Límite de corridas por proyecto; Fuel lines recién en F3; precio de Pro y Teams cubre infraestructura |
| Manipulación de reputación y votos (sybil) | Media | Vouch, antigüedad de GitHub, solo resultados vivos, topes por persona y por Fuel |
| Agente que "toma represalias" contra un maintainer (caso matplotlib, feb 2026) | Baja | Responsable humano por cada contribución; conducta como gate del tier |
| Mercado de dos lados sin liquidez | Alta | Valor single-player, semilla propia y Season 0 (sección 8) |

**Sobre el tono agresivo (decidido: guerra contra el slop):**

- El enemigo es el slop, no las marcas ni los proveedores. El copy no nombra a Anthropic, OpenAI ni a competidores.
- El mecanismo sigue siendo compatible con los términos: tu agente, tu máquina, tu login. Tanduna nunca toca credenciales de IA ni "despacha" trabajo a suscripciones.
- Se evitan frases que la investigación marca como cruce de línea: "donate/share/pool your subscription", "earn from your plan".

## 10. UI: diagnóstico y nueva dirección

**Diagnóstico** (lo audité corriendo `main` en local):

- Parece un clon oscuro de Linear: verde menta sobre negro, eyebrows monoespaciados, numeración "01/02/03". Es justo lo que hace que una UI se vea "hecha por máquina".
- Domina el estado vacío: "No current tasks", "0", "Not recorded", "Nothing available to claim". La primera impresión es de proyecto muerto.
- Tiene demasiadas secciones sin una historia que las una: overview, proposals, tasks, needs, members, pulls, releases, builds, runs, treasury, channels, story, roadmap.
- No se ve el valor central: no hay gente, no hay trabajo moviéndose, no hay reputación.
- Sobra texto legal y explicativo, y faltan objetos con los que interactuar.

**Nueva arquitectura de información:**

- *Global:* Quests, Projects, Review (si sos maintainer), Season, You.
- *Proyecto:* Roadmap, Quests, Review, Crew, Fuel y Reglas.
- Canales, treasury y builds desaparecen como secciones. La conversación vive en cada quest y en GitHub o Discord.

**Dirección visual: "Ticket & Stamp"** (aprobada por Lucas, con la consigna de reducir texto):

- *Idea:* la quest es un **ticket perforado** que va juntando **sellos** (Spec accepted, Claimed, Gates 5/5, Merged) y termina en el **pasaporte** del contributor.
- *Color:* blanco papel y tinta, cobalto `#2a3cf5` como color dominante, bermellón de sello `#e23a1a` como acento y amarillo resaltador solo para Fuel (inferencia).
- *Tipografía:* Archivo expandida 800 para títulos y números de ticket, Inter para la UI y JetBrains Mono para comandos.
- *Tema oscuro:* la misma idea de noche.
- Direcciones descartadas:
  - "Night shift": consola oscura con ámbar. Es el cliché de las UIs de IA.
  - "Field guide": editorial cálido. Es lindo pero menos de dev.

**Pantallas del prototipo:** landing, tablero de quests (con filtros funcionales), detalle de quest (claim y release), proyecto (roadmap, decisión abierta, budget, Fuel, crew), cola de review (finalistas y detenidos), Night report (con topes editables), Record/pasaporte, Season 0 y alta de proyecto (quests redactadas por Tanduna para aceptar o descartar).

## 11. Qué se reutiliza del código actual

Mucho de lo que ya existe en `main` encaja. El rethink es más de producto y UI que de backend.

| Pieza existente | Nuevo rol |
| --- | --- |
| Revisiones inmutables de tareas, criterios, comandos, política de modelo | Contrato de la **Quest** |
| Brief en Markdown de la tarea | Brief que consume `tanduna run` |
| Task claims | Claim con lease y límite por tier |
| Polls, poder de voto con foto fija y pesos configurables | **Gobierno** por proyecto |
| MCP con 42 tools, login helper | Interfaz del agente con Tanduna (la CLI la usa) |
| GitHub App y conexión de repos | Admisión, sincronización de merges, Record |
| Protocolo de leases (edge) y crates de runner en Rust | Base de **Autopilot** |
| Next.js + Supabase + Vercel | Se mantienen |

**Se archiva o se pausa:** canales propios, treasury, build slots, páginas de campaña tipo crowdfunding, pricing privado viejo y Lemon Squeezy para marketplace.

**Dato de contexto:** el último trabajo en `main` es del 8 de septiembre. Esta rama de sesión (`ccr-606d4fc3-hikzu8`) está 215 commits atrás de `main`, y el checkout "sucio" de tu Mac no está en el remoto. Antes de implementar hay que partir de `main` y reconciliar.

## 12. Plan de ejecución

Orden decidido: **primero todo lo OSS**, después Pro y Talent, después lo empresarial.

| Fase | Cuándo | Entregable | Criterio de éxito |
| --- | --- | --- | --- |
| **F1 · OSS** | Ya (semana 0) | Nueva UI Ticket & Stamp en la app real; tablero de quests; los 20 proyectos semilla con quests desde sus repos; Quest como contrato; `tanduna run` con Claude Code y Codex; gauntlet v1; presupuesto de review; Record v1; tráiler de lanzamiento | 50 quests mergeadas de terceros; menos de 10 minutos de maintainer por quest aceptada |
| **F2 · Pro + Talent + comunidad** | Semana 1 | Plan Pro (proveedor de pagos a definir); Talent con consentimiento; Autopilot con topes; Night report; tiers y Stewards; gobierno configurable; Season 0; partner credits | Primeros pagos Pro; retención W4 de contributors ≥ 30% |
| **F3 · Teams / Enterprise** | Semanas 3–4 | Teams con SSO, políticas y runners propios; Fuel lines con runners hosteados | 5 equipos en Teams; 3 partners activos |

## 13. Métricas

- **Estrella polar:** quests aceptadas por semana.
- **Salud del maintainer:** minutos de maintainer por quest aceptada (objetivo: menos de 10) y porcentaje de intentos detenidos antes del review.
- **Calidad:** supervivencia a 30 días (sin revert) y porcentaje de finalistas aceptados.
- **Contributors:** activación (primer claim en menos de 24 h), retención W4 y porcentaje que activa Autopilot.
- **Negocio:** maintainers que vuelven a publicar quests, Fuel comprometido y partners activos.

## 14. Decisiones

**Tomadas por Lucas (6/12/2026):**

1. Tesis de capa de admisión: **aprobada**.
2. Tono: **más agresivo y viral, guerra contra el slop**, sin nombrar marcas. Se suma un **tráiler de lanzamiento** (motion de 30–45 s, 16:9 y 9:16).
3. Proveedor de pagos para Pro: **lo define Lucas en unos días**.
4. Orden: **OSS primero; Pro en 1 semana; Teams y lo empresarial en 3–4 semanas**.
5. Talent: **sí, en 1 semana**.
6. Visual Ticket & Stamp: **aprobado, con menos texto** y aplicando buenas prácticas de diseño de UI.
7. Ejecución: **proceder** sobre `main`.
8. Proyectos semilla: los **20 repos públicos** de `thepianistdirector` de septiembre de 2026.
9. Backers: **solo inferencia** (agente local, key con tope, créditos de partners). **Nada de USD** para tareas ni proyectos.

**Pendientes:**

- Proveedor de pagos para Pro, Talent y Teams.
- Precio de Pro y qué incluye exactamente.
- Qué labs o partners contactar para los créditos de inferencia de Season 0.

## Fuentes

Las marcas indican el nivel de confianza: **[P]** fuente primaria, **[S]** fuente secundaria o solo fragmento, **[U]** sin verificar. Las fuentes [S] y [U] hay que confirmarlas antes de usarlas en público.

- Anthropic: términos de Claude Code (*legal and compliance*) [P] <https://code.claude.com/docs/en/legal-and-compliance>; *consumer terms* [P] <https://www.anthropic.com/legal/consumer-terms>; uso del Agent SDK con suscripción [P] <https://support.claude.com/en/articles/15036540>.
- Límites semanales de Claude Code por uso 24/7 [S] <https://techcrunch.com/2025/07/28/anthropic-unveils-new-rate-limits-to-curb-claude-code-power-users/>.
- OpenAI: Codex auth y uso no interactivo [S] <https://developers.openai.com/codex/auth>; términos de service credits [S] <https://openai.com/policies/service-credit-terms/>; "Sign in with ChatGPT" [S] <https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites>.
- Google: Gemini CLI sin planes individuales desde el 18/6/2026 [S] <https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals>.
- OpenRouter: keys con límite y OAuth PKCE [S] <https://openrouter.ai/docs/guides/overview/auth/provisioning-api-keys>, <https://openrouter.ai/docs/oauth>.
- Stripe Connect: balances [S] <https://docs.stripe.com/connect/account-balances>; Global Payouts a Uruguay [S] <https://docs.stripe.com/changelog/clover/2025-12-15/cross-border-payouts-new-countries.md>.
- Lemon Squeezy: productos prohibidos [S] <https://docs.lemonsqueezy.com/help/getting-started/prohibited-products>; cierre [S] <https://checkoutpage.com/blog/lemon-squeezy-shutting-down>.
- curl cierra su bug bounty [S] <https://www.theregister.com/2026/01/21/curl_ends_bug_bounty/>.
- Octoverse 2026, PRs iniciados por agentes [S] (vía Visual Studio Magazine).
- Estudio sobre la caída de bounties de Algora y Expensify [U] <https://github.com/munimtechnologies/bounty-flood>.
- Vouch [P] <https://github.com/mitchellh/vouch>; Advent of Code sin leaderboard global [P] <https://adventofcode.com/about>.
- SWE-Lancer [P] <https://openai.com/index/swe-lancer>.
