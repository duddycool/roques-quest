# Roque's Quest · Port escritorio (Tauri 2)

Base: web V20 aprobada, tomada de la copia local el 1 de enero de 2027.
Se conserva la lógica de niveles, sprites de personajes, nueve pistas OGG CC0,
sonidos, diálogos y mecánicas. No requiere servidor, conexión a Internet ni claves.
Esta carpeta no modifica la versión web o Android.

## Controles
| Acción | Teclado | Mando SNES estándar |
|---|---|---|
| Mover / menú | flechas o WASD | cruceta |
| Saltar | espacio o Z | B |
| Nugget / confirmar | Enter o C | A |
| Ataque / mantener y correr | X | Y |
| Compañero | V | X |
| Selección de compañero | arriba/abajo | cruceta |
| Pausa | Escape o botón en el juego | botón en pantalla |
| Mostrar controles táctiles | F1 o botón ⌨ F1 | — |
| Pantalla completa | F11 | — |

El mapa de mando es el mapeo estándar de Gamepad API; modelos no estándar pueden
necesitar remapeo. El Konami original no se altera.

## Datos y privacidad
Los recursos web se embeben en el binario Tauri. Sin service worker, sin URLs
remotas en ejecución. Se permite IPC únicamente para cargar/guardar el progreso
del juego y manejar pantalla completa, sin shell, acceso general a archivos ni
plugins de red. Se conserva una copia localStorage de recuperación. Guardado
nativo en app_data_dir de la aplicación; récords asistidos y normales separados.

## Compilación multisistema

Desde la raíz del repositorio, ejecuta `python desktop/scripts/prepare_frontend.py` y luego, en `desktop`, `npx --yes --package @tauri-apps/cli@2 tauri icon frontend/assets/ui/icon-roque-512.png` y `npx --yes --package @tauri-apps/cli@2 tauri build -- --locked`. Requiere Rust estable y las dependencias nativas de Tauri. El workflow de esta rama compila EXE/MSI, AppImage/DEB y DMG en runners estándar; los artefactos conservan el juego offline. No modifica el despliegue web de `main`.

## Verificación
```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -v
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m tests/desktop-smoke.mjs
```
Pruebas de 6 niveles/18 cofres, estructura de assets, guardado/recuperación,
mapeo de controles, código Konami y fallos de API de gamepad.
