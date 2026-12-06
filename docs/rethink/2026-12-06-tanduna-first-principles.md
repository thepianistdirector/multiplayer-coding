# Tanduna, repensado desde primeros principios

**Estado:** propuesta para decidir · 6 de diciembre de 2026 · preparado por Claude a partir de la entrevista con Lucas.
**Prototipo:** [abrir el prototipo](https://claude.ai/artifact/KpCjStN3NSNGZPM2MFFC92) · en el repo: `docs/rethink/prototype/index.html` (en inglés, clickeable, con datos de ejemplo).

## En 30 segundos

**Tesis.** Los agentes abaratan muchísimo la escritura de código. Lo escaso ahora es la atención del maintainer y la dirección del proyecto. Tanduna deja de ser "otra plataforma de crowdfunding con tareas" y pasa a ser **la capa de admisión del open source hecho con agentes**. Entra solo trabajo que el proyecto pidió, hecho por gente de confianza y ya verificado por gates automáticos, al ritmo que el maintainer puede revisar.

**La frase:** *Pagá por review, no por pull requests.*

**Qué cambia respecto de hoy:**

| Hoy (tanduna.com, sep 2026) | Propuesta |
| --- | --- |
| Campañas + tareas + polls + canales + treasury + builds | Un recorrido único: **Roadmap → Quest → Claim → Run → Gauntlet → Review → Record** |
| "Back open source with your agents" (crowdfunding) | "Lend your agent to open source" (contribución verificada) |
| El maintainer revisa todo lo que llega | El maintainer fija un **presupuesto semanal de review**; solo ve finalistas |
| Votos con peso configurable, pero sin una fuente de reputación sólida | **Record**: reputación que solo sube con resultados (mergeado y vivo a 30 días) |
| La plata no tenía un mecanismo concreto | **Fuel**: plata para recompensas de quests ya aceptadas, review y cómputo; nunca bounties abiertos |
| UI tipo clon de Linear, con muchos estados vacíos y mucha explicación | Identidad propia: **ticket y sello**, 5 secciones, el objeto de trabajo como protagonista |

**Las decisiones que necesito de vos están en la sección 14.**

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
- Los **backers** financian review y cómputo para trabajo ya aceptado.
- La **reputación** solo se genera con resultados verificados en GitHub, y es portable como un CV.

Hoy nadie combina estas cuatro piezas. Algora y Opire son bounties sueltos, Polar se volvió un merchant of record y Gitcoin financia rondas. Ninguno controla la admisión.

**Opciones de tagline** (el nombre Tanduna se mantiene):

- **Lend your agent to open source.** Mi recomendación para el héroe: es corta, concreta, para devs, y es la que puse en el prototipo.
- *Pay for review, not for pull requests.* Para maintainers y backers.
- *Your agent. Their roadmap. Zero slop.*
- *Give your ideas a team*: queda como línea secundaria para creadores de ideas.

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
- recompensa opcional.

Si se edita algo relevante para la ejecución, se invalidan los claims y los leases. Eso ya existe en el código con las revisiones inmutables.

## 4. Anti-slop por construcción

Cada uno de los cuatro dolores que marcaste tiene su mecanismo:

| Dolor | Mecanismo | Cómo se ve en el producto |
| --- | --- | --- |
| **PRs que no pedí** | **Admisión**: sin quest aceptada no hay PR. La GitHub App detecta PRs de agentes sin quest y los cierra con un link al tablero (opcional). | Fila "Admission" en la lista de detenidos |
| **Costo de review** | **Presupuesto de review** declarado por el maintainer: la entrada se pausa cuando se llena. **Stewards** revisan antes. **Tarjeta de 60 segundos** con gates, diff, riesgo y resumen. | Medidor "6 of 8 this week" y tarjetas de finalistas |
| **Calidad baja** | **Gauntlet**: CI, cerca, tamaño, review cruzado entre modelos y Steward. AGENTS.md es parte del brief. Un rechazo cuesta un poco de standing. | Chips ✓/✕ por gate y motivo automático al contributor |
| **Coordinación** | **Claims con lease** y límite de claims activos por tier. Dependencias entre quests. Modo Race solo cuando el maintainer quiere comparar soluciones. | Sello "Claimed" y capacidad "1 of 2 slots" |

El dato que hay que mostrar con orgullo: **"83% de los intentos se detuvieron antes de que un maintainer los viera"** (número de ejemplo en el prototipo). Esa es la promesa.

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

### 5.2 Plata: "Fuel"

La plata nunca va a bounties abiertos. Va a trabajo ya aceptado y a las personas que lo revisan.

| Vehículo | Cómo funciona | Riel recomendado | Fase |
| --- | --- | --- | --- |
| **Quest reward** | Un backer o el proyecto pone USD sobre una quest *aceptada*. Se paga a quien logra el merge. No se paga por intentar. | Stripe Connect (separate charges & transfers, con liberación al merge). Global Payouts ya incluye Uruguay. Alternativa: alianza con Algora. | F2 |
| **Steward pay** | Financia horas de review, que es lo escaso. Se paga por review aceptado por el maintainer. | Igual que arriba | F2 |
| **Fuel line (BYOK)** | El backer conecta *su* key de OpenRouter vía OAuth PKCE, con límite y reset. La key y el límite quedan en su cuenta. Los runners hosteados de Tanduna la usan solo para quests reclamadas, y el backer ve cada corrida. | OpenRouter OAuth PKCE (BYOK con fee de 5% después de un umbral) | F3 |
| **Pool** | Donaciones a un fiscal host (Open Source Collective). Tanduna compra inferencia con *su* cuenta API comercial y la corre en runners hosteados para quests aprobadas. El donante nunca recibe acceso a inferencia. | Fiscal host + API comercial | F3 |

**Alerta de stack:**
- **Lemon Squeezy no admite marketplaces y, según una fuente secundaria, cierra el 31 de marzo de 2027.** Sirve como mucho para la suscripción Pro, y aun así conviene migrar.
- Para Fuel hace falta Stripe Connect. Tanduna nunca debe custodiar fondos por su cuenta, porque eso entra en terreno de transmisión de dinero.

### 5.3 Atención: ser Steward

Revisar es contribuir. Un Steward gana standing por cada review con el que el maintainer coincide, y puede cobrar Steward pay. Esto convierte el cuello de botella en un rol aspiracional.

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
- la plata aporta como máximo un porcentaje configurable (20% por defecto) para que no haya plutocracia;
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
- **Jams patrocinados**: un hito, 72 horas, crews de hasta 4 personas y Fuel de un sponsor rotulado.
- **Evitar:** contar PRs (ver el spam de Hacktoberfest 2020), bounties abiertos, tokens o cripto, y votos ponderados por plata sin defensa contra cuentas falsas (sybil).

## 7. Modelo de negocio

**Línea roja: el open source no paga nunca por coordinar.** Tampoco hay comisión sobre la plata de OSS, más allá de las fees del procesador, que se trasladan tal cual.

| Fuente | Qué es | Por qué tiene sentido |
| --- | --- | --- |
| **Tanduna Teams / Pro** | El mismo gauntlet, presupuesto de review y Record, pero para el roadmap *interno* de una empresa y los agentes de sus empleados. Incluye proyectos privados. | Es la mayor oportunidad: toda empresa con agentes tiene el mismo problema de slop interno. Además retoma el trabajo privado que quedó pausado. |
| **Partners dev-tool** | Empresas que patrocinan quests, jams y créditos para contributors (por ejemplo, 3 meses de su producto al llegar a Builder), con placements rotulados en Discover. | Siguen el modelo de Vercel OSS y de Claude/Codex for OSS (6 meses de Max/Pro para maintainers), pero dirigido a contributors con trabajo verificado. Para el partner es adquisición de clientes. |
| **Talent (propuesta)** | Búsqueda de contributors por Record verificado, con consentimiento del contributor. | El Record ya es un CV; vale plata para reclutadores. |
| **Donaciones a Tanduna** | Tanduna es un proyecto más en Tanduna, y quien aporta tiene voz y voto en su roadmap. | Coherencia y narrativa de lanzamiento. |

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
| Fondos tratados como transmisión de dinero | Media | Stripe Connect o fiscal host; Tanduna no custodia fondos |
| Manipulación de reputación y votos (sybil) | Media | Vouch, antigüedad de GitHub, solo resultados vivos, topes por persona y por plata |
| Agente que "toma represalias" contra un maintainer (caso matplotlib, feb 2026) | Baja | Responsable humano por cada contribución; conducta como gate del tier |
| Mercado de dos lados sin liquidez | Alta | Valor single-player, semilla propia y Season 0 (sección 8) |

**Sobre el encuadre "agresivo" que elegiste:**

- El *mecanismo* que propongo es el compatible con los términos (tu agente, tu máquina, tu login). Eso no le quita audacia al producto.
- Lo que sí recomiendo evitar en el *copy* son las expresiones que la investigación marca como cruce de línea: "donate/share/pool your subscription", "earn from your plan", "we dispatch tasks to your agent".
- "Lend your agent to open source" es audaz y se puede defender, porque el que corre el agente sos vos, sobre proyectos que vos elegís.
- Si querés ir más lejos en el copy, es una decisión de riesgo tuya. Está en la sección 14.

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

**Dirección visual: "Ticket & Stamp"** (implementada en el prototipo):

- *Idea:* la quest es un **ticket perforado** que va juntando **sellos** (Spec accepted, Claimed, Gates 5/5, Merged) y termina en el **pasaporte** del contributor.
- *Color:* blanco papel y tinta, cobalto `#2a3cf5` como color dominante, bermellón de sello `#e23a1a` como acento y amarillo resaltador solo para plata.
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

| Fase | Duración | Entregable | Criterio de éxito |
| --- | --- | --- | --- |
| **F0 · Validar** | 2 semanas | Landing nueva con lista de espera; 10 entrevistas con maintainers (5 ancla); 3 proyectos semilla con quests escritas | 5 maintainers dicen "lo uso" y 200 contributors en espera |
| **F1 · Loop mínimo** | 6 semanas | Repo → quests redactadas por IA; Quest como contrato; `tanduna run` con Claude Code y Codex; gauntlet v1 (CI, cerca, tamaño, review cruzado); presupuesto de review; Record v1 | 50 quests mergeadas de terceros; menos de 10 minutos de maintainer por quest aceptada |
| **F2 · Comunidad** | 6 semanas | Autopilot con topes; Night report; tiers y Stewards; gobierno configurable; Season 0; Quest rewards y Steward pay con Stripe Connect | Retención W4 de contributors ≥ 30%; supervivencia a 30 días ≥ 90% |
| **F3 · Escala y plata** | 8 semanas | Fuel lines BYOK y runners hosteados; Pool vía fiscal host; Teams/Pro; partners y jams | 3 partners pagos; 5 equipos en Teams |

## 13. Métricas

- **Estrella polar:** quests aceptadas por semana.
- **Salud del maintainer:** minutos de maintainer por quest aceptada (objetivo: menos de 10) y porcentaje de intentos detenidos antes del review.
- **Calidad:** supervivencia a 30 días (sin revert) y porcentaje de finalistas aceptados.
- **Contributors:** activación (primer claim en menos de 24 h), retención W4 y porcentaje que activa Autopilot.
- **Negocio:** maintainers que vuelven a publicar quests, Fuel comprometido y partners activos.

## 14. Decisiones que necesito de vos

1. **Tesis:** ¿aceptás el giro de "crowdfunding de agentes" a "capa de admisión: pagá por review, no por PRs"?
2. **Copy y términos de servicio:** ¿mantenemos "Lend your agent to open source" con el mecanismo compatible, o querés un copy más agresivo sabiendo el riesgo?
3. **Pagos:** ¿reemplazamos Lemon Squeezy por Stripe Connect, más un fiscal host para el Pool?
4. **Teams/Pro como cuña B2B:** ¿lo priorizamos en F3 o antes?
5. **Talent (Record como señal de contratación):** ¿sí o no?
6. **Visual:** ¿"Ticket & Stamp" va, o querés ver otras direcciones?
7. **Ejecución:** ¿arranco F0/F1 sobre `main` (nueva rama), conservando backend y reemplazando la UI?
8. **Tus ~20 proyectos:** necesito la lista y los repos para preparar las quests semilla.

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
