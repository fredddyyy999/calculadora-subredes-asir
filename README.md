# Calculadora

Calculadora con la interfaz del modo **Programador** (bases, panel de bits, operaciones bit a bit) que además calcula **subredes IPv4** para el módulo **Planificación y Administración de Redes**, Tema 9 (ASIR).

**Úsala aquí:** <https://fredddyyy999.github.io/calculadora-subredes-asir/>

HTML, CSS y JavaScript puros: sin frameworks, sin librerías y sin compilación. Es una PWA: se instala y funciona sin conexión.

## Cómo calcular una subred

1. Escribe la IP con su prefijo, por ejemplo `192.168.12.144/27`. Con el teclado de la pantalla, la tecla `,` escribe el punto y `÷`, después de una IP completa, escribe la barra `/`.
2. Pulsa **=** (o Intro).

Verás:

- en la línea de la derecha del selector de base, **qué tipo de dirección es** (host, dirección de subred, difusión…), su clase y si es privada, pública, loopback o APIPA;
- en el historial: máscara, subred, puerta de enlace, rango útil, difusión, bits de red/subred/host, nº de subredes y hosts y la siguiente red;
- en el panel de bits, los 32 bits de la IP (los de host en gris).

En el menú **☰**:

- **Tabla de subredes**, con tu subred resaltada;
- **Proceso en binario**: IP, máscara y NOT máscara, el AND para la subred, el OR para la difusión, la puerta de enlace y el salto entre subredes, coloreado en red / subred / host.

Si lo que escribes no es una IP, funciona como una calculadora de programador normal.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html`, `styles.css` | La interfaz (calcada de la calculadora de GNOME en modo Programador) |
| `calculo.js` | Lógica de subredes (funciones puras: `calcularDireccionamiento`, `generarTablaSubredes`, `generarExplicacion`…) |
| `engine.js` | Motor de la calculadora de programador (expresiones, bases, BigInt) |
| `app.js` | Interfaz: teclado, panel de bits, historial, menús y conexión con `calculo.js` |
| `manifest.webmanifest`, `sw.js` | PWA: datos de la app y caché sin conexión |
| `icons/` | `icono.svg` (el original) y los PNG generados desde él (48, 192, 512, maskable 512 y iPhone 180) |
| `fonts/` | Fuente Ubuntu (Ubuntu Font Licence, ver `fonts/UFL-LICENSE.txt`) |
| `pruebas.js` | Comprueba los ejercicios resueltos (`node pruebas.js`) |
| `herramientas/servidor.js` | Servidor local para probarla |

## Probarla en local

Hace falta [Node.js](https://nodejs.org). En esta carpeta:

```powershell
node herramientas/servidor.js
```

Abre <http://localhost:8080>. Para comprobar los cálculos: `node pruebas.js`.

## Publicar

GitHub Pages: **Settings → Pages → Deploy from a branch**, rama `main`, carpeta `/ (root)`.

Cada vez que cambies un archivo, sube la versión en `sw.js` (`const VERSION = 'v14'` → `'v15'`…) para que quien la tenga instalada reciba la nueva.

## Método de cálculo

| Clase | Primer octeto | Empieza por | Bits red | Máscara por defecto |
|---|---|---|---|---|
| A | 1 – 126 | `0` | 8 | 255.0.0.0 |
| B | 128 – 191 | `10` | 16 | 255.255.0.0 |
| C | 192 – 223 | `110` | 24 | 255.255.255.0 |

Solo se calculan las clases **A, B y C**; con 224 o más (clase D o E) la app avisa y no calcula.

- Subred = IP AND máscara · Difusión = subred OR (NOT máscara)
- Nº subredes = 2^bits subred · Hosts = 2^bits host − 2
- Puerta de enlace = primera IP útil · Salto = 256 − octeto interesante de la máscara

Casos especiales: superred (prefijo menor que la clase), /31 y /32, 0.0.0.0, 127.x.x.x, rangos privados y APIPA (169.254.x.x).
