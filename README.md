# Asteroids

Clon del clásico arcade **Asteroids** implementado en canvas HTML5 puro, sin dependencias ni bundler.

## Demo:

[Asteroids demo](https://klerith.github.io/claude-asteroids/)

## Descripción del juego

Nave espacial en un campo de asteroides con envolvimiento de bordes (el espacio es toroidal). Destruye asteroides para sumar puntos: los grandes se parten en medianos, los medianos en pequeños. Algunos asteroides sueltan power-ups al ser destruidos.

## Tecnologías

- **HTML5 Canvas** — renderizado 2D
- **JavaScript (ES6+)** — lógica del juego en un solo archivo `game.js`
- Sin frameworks, sin bundler, sin dependencias

## Cómo correr

Abre `index.html` directamente en el navegador (doble clic), o usa un servidor local:

```bash
npx serve .
```

Luego visita `http://localhost:3000`.

## Controles

| Tecla     | Acción     |
| --------- | ---------- |
| `←` `→`   | Rotar nave |
| `↑`       | Propulsar  |
| `Espacio` | Disparar (mantener para ráfaga), empezar y reiniciar |
| `B`       | Detonar bomba nova |
| `P` / `Esc` | Pausa (automática al cambiar de ventana) |
| `M`       | Silenciar o activar el sonido |

## Puntuación

| Objetivo  | Puntos |
| --------- | ------ |
| Grande    | 20     |
| Mediano   | 50     |
| Pequeño   | 100    |
| OVNI grande  | 200  |
| OVNI pequeño | 1000 |

Cada 10 000 puntos se gana una vida extra. El récord se guarda en el navegador.

## Power-ups

Aparecen a veces al destruir un asteroide y se recogen tocándolos con la nave. Desaparecen a los 10 segundos. Los efectos activos se pierden al morir; las bombas guardadas, no.

| Ítem            | Efecto                                | Duración |
| --------------- | ------------------------------------- | -------- |
| `T` (triángulo) | Triple tiro: dispara 3 balas en abanico | 10 s     |
| `E` (hexágono)  | Escudo: absorbe un impacto de asteroide | 5 s o un golpe |
| `L` (rombo)     | Slow motion: asteroides a la mitad de velocidad | 6 s |
| `H` (pentágono) | Hiperpropulsión: mucha más aceleración y velocidad máxima | 8 s |
| `N` (octágono)  | Bomba nova (escasa): se guarda y, con `B`, destruye todos los asteroides en pantalla | Un uso |

## OVNI

Cruza la pantalla cada cierto tiempo. El grande dispara al azar; el pequeño, que aparece desde el nivel 3, apunta a la nave. Al derribarlo a tiros siempre suelta un power-up.

## Características

- 3 vidas con invencibilidad temporal al reaparecer (parpadeo)
- Asteroides se parten en fragmentos más pequeños al ser destruidos
- Los asteroides son más rápidos en cada nivel
- Partículas de explosión, puntos flotantes y sacudida de pantalla
- Sonido sintetizado con Web Audio, sin archivos
- El lienzo se adapta al tamaño de la ventana
