# Calculadora de Subredes ASIR

Aplicación web (PWA) para practicar subnetting IPv4 del módulo **Planificación y Administración de Redes**, Tema 9 (Nivel de red y direccionamiento).

**Úsala aquí:** <https://fredddyyy999.github.io/calculadora-subredes-asir/>

Escribes una IP con su prefijo (`192.168.12.144/27`) y la app:

- calcula la clase, los bits de red / subred / host, la máscara, la subred, la puerta de enlace, el rango útil, la difusión y la tabla de subredes;
- lo explica **paso a paso** con el método de clase (clase → reparto de bits → máscara → AND → difusión → recuento → salto);
- guarda un **historial** que se puede exportar a Markdown (para los apuntes) o JSON;
- tiene **modo examen**: oculta la solución hasta pulsar «Ver solución»;
- tiene **modo oscuro para pantallas OLED** (fondo negro puro). El botón de la cabecera cambia entre 🌓 automático (según el sistema), ☀️ claro y 🌙 oscuro;
- funciona **sin conexión** y se puede instalar en el móvil o en el PC.

Sin librerías externas: HTML, CSS y JavaScript.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | La página |
| `styles.css` | Diseño (móvil primero; red azul, subred naranja, host verde) |
| `calculo.js` | Toda la lógica de cálculo (funciones puras: `calcularClase`, `calcularMascara`, `calcularSubred`, `generarExplicacion`…) |
| `app.js` | Interfaz: pintar resultados, historial, modo examen, instalación |
| `manifest.webmanifest` | Datos de la app instalable |
| `sw.js` | Service worker: caché para usarla sin conexión |
| `icons/` | Iconos 48, 192 y 512 con fondo transparente, y el de iPhone (180). Se generan desde `herramientas/logo.png` con `node herramientas/generar-iconos.js` |
| `pruebas.js` | Comprueba los ejercicios resueltos (`node pruebas.js`) |
| `herramientas/` | Servidor local y generador de iconos (no hacen falta para publicar) |

## Probarla en local

Hace falta [Node.js](https://nodejs.org). En esta carpeta:

```powershell
node herramientas/servidor.js
```

Abre <http://localhost:8080>. (Abrir `index.html` con doble clic también calcula, pero sin modo sin conexión ni instalación: el service worker solo funciona con `localhost` o HTTPS.)

Para comprobar que los cálculos coinciden con los ejercicios resueltos:

```powershell
node pruebas.js
```

## Publicarla en GitHub Pages

1. Crea un repositorio en GitHub (por ejemplo `calculadora-subredes`) y sube todos los archivos de esta carpeta.
2. En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, rama `main`, carpeta `/ (root)` → **Save**.
3. En un par de minutos estará en `https://TU-USUARIO.github.io/calculadora-subredes/`.

GitHub Pages sirve por HTTPS, así que la app se puede instalar.

### Al cambiar el código

Sube la versión en `sw.js` (`const VERSION = 'v1'` → `'v2'`…). Quien ya tenga la app verá el aviso **«Nueva versión disponible → Recargar»**.

## Instalarla

- **Android (Chrome):** abre la web → botón **«Instalar app»** de la cabecera, o menú ⋮ → *Instalar aplicación*.
- **iPhone / iPad (Safari):** botón Compartir → *Añadir a pantalla de inicio*.
- **PC (Chrome o Edge):** botón **«Instalar app»**, o el icono de instalar en la barra de direcciones.

Una vez instalada, funciona sin Internet.

## Método de cálculo

| Clase | Primer octeto | Empieza por | Bits red | Máscara por defecto |
|---|---|---|---|---|
| A | 1 – 126 | `0` | 8 | 255.0.0.0 |
| B | 128 – 191 | `10` | 16 | 255.255.0.0 |
| C | 192 – 223 | `110` | 24 | 255.255.255.0 |

Solo se calculan las clases **A, B y C**. Si el primer octeto es 224 o más (clase D o E), la app avisa y no calcula.

- Bits de subred = prefijo − bits de red de la clase · Bits de host = 32 − prefijo
- Subred = IP AND máscara · Difusión = subred OR (NOT máscara)
- Nº subredes = 2^bits subred · Hosts = 2^bits host − 2
- Puerta de enlace = primera IP útil · Salto = 256 − octeto interesante de la máscara

Casos especiales: superred (prefijo menor que la clase), /31 y /32, 0.0.0.0, 127.x.x.x, rangos privados y APIPA (169.254.x.x).
