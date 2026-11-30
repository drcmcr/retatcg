# Movimiento en Reta

Cómo se mueve la app y por qué. Va con los tokens de color y tipografía del CLAUDE.md.

## Lenguaje

- **Lo funcional se mueve suave y corto**: pantallas, hojas, avisos y respuesta al toque. Entre 90 y 300 ms, distancias de 6 a 40 px.
- **Los momentos de marca caen "en pixeles"**: con pasos (`steps`), como una consola portátil. Van con la muesca pixel, la tipografía Jersey y el patrón de cuadros.
- **Solo se anima `transform`/`translate`/`scale` y `opacity`.** Nunca sombras, tamaños, desenfoques, filtros ni `backdrop-filter`: obligan al teléfono a repintar cada cuadro.
- **El "wow" se concentra en pocos momentos**: llegar a tu mesa, ganar, el lugar final, los PR y las medallas. El resto es discreto.

## Niveles (`<html data-motion>`)

| Nivel | Cuándo | Qué se ve |
|---|---|---|
| `full` | Equipos capaces | Todo: transiciones, microinteracciones, celebraciones, anillo animado. |
| `lite` | 3 GB de memoria o menos (Android), ahorro de datos, o si la app mide menos de ~25 cuadros por segundo al abrir | Fundidos de pantalla más cortos; las tarjetas entran en cascada más rápida; sin ráfagas, sin brillo, sin animaciones infinitas. |
| `off` | "Reducir movimiento" del sistema o de Ajustes | Cambios instantáneos. |

- Un script en `<head>` pone el nivel antes de pintar (`MOTION_BOOT` en `lib/motion.ts`).
- `MotionTier` mide 40 cuadros al abrir y baja a `lite` el resto de la sesión si el teléfono no da.
- Ajustes: "Reducir movimiento" (se guarda en la cuenta) y "Animaciones en este teléfono" (Automático, Completas o Ligeras).

## Tokens (`globals.css`)

| Token | Valor | Uso |
|---|---|---|
| `--t-press` | 90 ms | Respuesta al toque |
| `--t-fast` | 160 ms | Fundidos, salidas, casillas |
| `--t-base` | 220 ms (160 en lite) | Aparecer, avisos |
| `--t-slow` | 300 ms (200 en lite) | Hojas, pantalla que entra |
| `--t-show` | 560 ms | Momentos de marca |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | Casi todo lo que entra |
| `--ease-in` | `cubic-bezier(.5,0,.75,0)` | Lo que sale |
| `--ease-pop` | `cubic-bezier(.34,1.45,.64,1)` | Rebote corto: avisos, palomitas, íconos |
| `--steps` | `steps(5, jump-end)` | Caer "en pixeles" |

## Piezas

- **Pantallas** (`ScreenTransition` en cada `template.tsx`, `<ViewTransition name="pantalla">` de React):
  - Fundido de paso: la pantalla vieja se va en 110 ms y la nueva llega en 200 ms casi sin traslape (no se ven dos pantallas encimadas).
  - El encabezado (`.tb`), la barra inferior y los avisos no se funden: se quedan firmes.
  - Las tarjetas de la pantalla nueva entran en cascada.
  - Los refrescos en vivo no animan.
- **Pestañas y filtros** (tipo `tab`): no hay transición de pantalla. El encabezado y las pestañas se quedan; las tarjetas nuevas entran en cascada (`.list`, `.cascade`).
- **Tarjetas al entrar** (`m-card`, full y lite): los hijos de `.screen`, `.list`, `.cascade`, `.medals`, `.grid3` y `.grid4` suben 12 px en cascada, 40 ms entre una y otra (25 ms en lite), máximo 8 pasos. No se usa el número de núcleos para decidir el nivel: Safari en iPhone reporta pocos aunque el equipo sea potente.
- **Desplegables** (`details`): en full la tarjeta crece suave (`::details-content`, en navegadores que lo soportan) y el contenido aparece subiendo; la flecha gira.
- **Jalar para recargar** (`PullToRefresh`): solo con la app instalada. Una ficha baja desde arriba, se pone lima al pasar la marca (70 px) y al soltar recarga la app completa.
- **Link de la app** (`components/Link.tsx`): marca cada navegación como "hacia adelante". Volver usa `nav-back`, la barra `nav-tab` y las pestañas y filtros `tab` (con `scroll={false}`).
- **Clases de entrada:**
  - `m-rise`: aparece subiendo (escalonable con `--i`).
  - `m-land`: una tarjeta aterriza.
  - `m-stamp`: número o título que cae en pixeles.
- **Componentes** (`components/Motion.tsx`):
  - `Decode`: contraseña que se descifra.
  - `CountUp`: números que cuentan.
  - `Burst`: ráfaga pixel, solo en full.
  - `Reveal`: entrada de marca, solo al llegar dentro de la app.
  - `FlipList`: la tabla se reacomoda deslizando.
- **Reglas de "solo una vez":** las celebraciones no se repiten al refrescar en vivo (sessionStorage). Las llegadas no corren en la primera carga desde el servidor, porque eso ya se vio.

## Probar

- `/laboratorio`: cada animación con botón para repetir, selector de nivel y medidor de cuadros. Ábrelo en un teléfono de gama alta y en uno barato.
- `e2e/fluidez.spec.ts`: corre el laboratorio con el procesador 6 veces más lento en cada vista previa.
