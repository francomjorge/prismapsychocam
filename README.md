# PrismaPsychocam

Instrumento de video en vivo para la Waveshare ESP32-S3-Touch-LCD-2 con cámara OV5640. El efecto busca disposiciones que recuerdan a ojos y bocas en madera, paredes, telas y sombras. Cuando encuentra una, realza el relieve y el color de esa zona durante un instante. La escena sigue moviéndose en vivo y las formas desaparecen al cambiar el encuadre. El mismo instrumento puede resaltar texturas y contornos orgánicos.

El primer prototipo procesa en una PC el video que la placa ya puede emitir y muestra el resultado en un navegador a pantalla completa. Eso permite probar la estética y medir latencia antes de modificar el firmware. El segundo objetivo es llevar una versión liviana del efecto a la LCD de la Waveshare para usarla como visor autónomo.

## Qué se reutiliza del kit

| Referencia | Evidencia en el repositorio | Uso en PrismaPsychocam |
| --- | --- | --- |
| [Build 006, rama `build008-stream-first`](https://github.com/francomjorge/prisma-pi-kit-Esp32-s3-Lcd-2-Ips-T-ctil-C-mara-Ov5640-Wifi-Ble/tree/efebec837a2ccf3e48d1b674805dabdf4ef8f124) | JPEG VGA 640×480, calidad 10, dos buffers en PSRAM, `CAMERA_GRAB_LATEST`, un cliente de `:81/stream` y preview LCD 320×240. El kit registra esta versión como referencia física. | Fuente inicial de video y referencia para portar captura, escalado y manejo del táctil. Medir primero con el preview LCD cerrado. |
| [CS010, `main` del kit](https://github.com/francomjorge/prisma-pi-kit-Esp32-s3-Lcd-2-Ips-T-ctil-C-mara-Ov5640-Wifi-Ble/tree/d6b40d16c498b6e39aeb12ef184e49f9c9803f90) | Plataforma de administración, NVS, AP/STA con recuperación, mDNS y diagnóstico. El arranque sondea la OV5640 y la API declara el stream diferido. | Referencia para la futura administración del firmware. Comprobar qué versión está instalada antes de elegir la vía de captura. |

Inicio de banco. Conectar la placa por USB-C y consultar su versión en la pantalla, el registro USB o el panel. En Build 006, conectar la PC a la red de la placa y comprobar `http://<IP>:81/stream`. Cerrar esa pestaña al usar la aplicación porque la cámara admite un solo lector. Si arranca en CS010, desarrollar primero con el clip de prueba y conservar una copia recuperable del firmware y la configuración antes de preparar una compilación de captura. [Procedimiento de Waveshare](https://docs.waveshare.com/ESP32-S3-Touch-LCD-2/Resources-And-Documents) · [Lectura de flash con esptool](https://docs.espressif.com/projects/esptool/en/latest/esp32s3/esptool/basic-commands.html#read-flash-contents-read-flash)

## Hardware y montaje

- **Placa y alimentación.** El kit de la foto coincide con la variante Waveshare `ESP32-S3-Touch-LCD-2-C` con OV5640. La familia usa ESP32-S3R8, 8 MB de PSRAM, 16 MB de flash, LCD IPS de 240×320 con ST7789 y táctil CST816D. Usar el puerto USB-C para alimentación y desarrollo. Confirmar la revisión serigrafiada antes de intervenir el conector de cámara o asignar GPIO. [Ficha de Waveshare](https://docs.waveshare.com/ESP32-S3-Touch-LCD-2) · [Esquemas V1 y V2](https://docs.waveshare.com/ESP32-S3-Touch-LCD-2/Resources-And-Documents)
- **Montaje.** Fijar la placa en un soporte que deje libres el lente, el táctil y el acceso a USB-C. Orientarla horizontal para conservar el encuadre 4:3. Iluminar los objetos con luz lateral difusa para que las superficies tengan relieve. En proyección, orientar el lente fuera de la pantalla para evitar realimentación visual.
- **Equipo de sala.** Usar una PC disponible como único lector del stream por Wi-Fi de 2,4 GHz y conectar monitor o proyector a la PC por HDMI. El montaje de banco puede usar la pantalla de la propia PC. Una red local protegida alcanza para el circuito completo. [Ficha de Waveshare](https://docs.waveshare.com/ESP32-S3-Touch-LCD-2)

## Video en vivo y pareidolia

```mermaid
flowchart LR
    Camera[OV5640] --> ESP[Waveshare ESP32-S3]
    ESP -->|JPEG por Wi-Fi| Capture[Captura en la PC]
    Capture --> Compose[Compositor]
    Capture --> Analyze[Análisis de formas y texturas]
    Analyze -->|Máscaras y residuo visual| Compose
    Compose --> Show[Pantalla completa por HDMI]
    Panel[Panel de operación] --> Analyze
    Panel --> Compose
    ESP -.->|Modo autónomo en segunda etapa| LCD[LCD táctil]
```

1. **Captura y transporte.** Un proceso Python toma el MJPEG y OpenCV decodifica el cuadro más reciente. Asociar un número de cuadro y una marca de tiempo monotónica. Dar a captura, análisis y salida su propio ritmo, con un solo cuadro pendiente en cada paso. Una única conexión llega a la placa y la aplicación distribuye el resultado a la vista de sala y al panel. Medir cadencia y pérdidas con la LCD cerrada, luego con el preview abierto. [Driver de cámara de Espressif](https://github.com/espressif/esp32-camera) · [Código de streaming de Build 006](https://github.com/francomjorge/prisma-pi-kit-Esp32-s3-Lcd-2-Ips-T-ctil-C-mara-Ov5640-Wifi-Ble/blob/efebec837a2ccf3e48d1b674805dabdf4ef8f124/main/main.c)
2. **Pareidolia.** En una imagen de luminancia reducida, buscar a varias escalas dos regiones de contraste arriba y una región centrada más abajo. Puntuar simetría, proporciones y contraste local, exigir persistencia y conservar hasta dos regiones por cuadro. Usar máscaras suaves para oscurecer lo que parece un ojo y levantar el relieve alrededor. Calibrar con texturas, objetos que sugieren una cara y superficies lisas. El trabajo *Faces in Things* documenta la diferencia entre detectar caras humanas y encontrar pareidolia. Su conjunto anotado sirve de referencia para evaluar casos difíciles. [Estudio ECCV 2024](https://www.ecva.net/papers/eccv_2024/papers_ECCV/html/8266_ECCV_2024_paper.php) · [OpenCV y correlación de plantillas](https://docs.opencv.org/4.x/de/da9/tutorial_template_matching.html)
3. **Texturas.** Realzar bordes curvos, vetas y repeticiones mediante contraste local a dos escalas, una deformación leve y una mezcla de color. Mantener luminancia y saturación acotadas para que el efecto se lea en una LCD de dos pulgadas y en proyección.
4. **DeepDream neuronal.** En la PC, comparar primero imágenes fijas con el tutorial de TensorFlow e InceptionV3. Luego probar una escala y 1–3 pasos de ascenso de gradiente por actualización en recortes de la escena. Usar las regiones de pareidolia como máscara de mezcla. Ejecutar el modelo en un proceso separado y aceptar el resultado según su antigüedad y su coincidencia con la escena actual. Evaluar GPU si la PC y el entorno son compatibles. [DeepDream de TensorFlow](https://www.tensorflow.org/tutorials/generative/deepdream) · [Compatibilidad de instalación](https://www.tensorflow.org/install/pip)
5. **Estabilidad temporal.** Suavizar la entrada y salida de las máscaras, seguir su posición entre análisis y desvanecerlas ante cortes, oclusiones o cambios bruscos de encuadre. En la PC, probar flujo óptico si el seguimiento por posición produce saltos. Si el proceso neuronal se atrasa, el compositor vuelve gradualmente al efecto liviano con el video actual. [Flujo óptico de OpenCV](https://docs.opencv.org/4.x/d4/dee/tutorial_optical_flow.html)

## Pantallas y administración

| Superficie | Qué muestra | Qué se puede hacer |
| --- | --- | --- |
| **Sala** · `/show` en la PC | Imagen procesada a pantalla completa. Encaje 4:3 centrado sobre fondo negro. Una escena neutra aparece si se corta el video. | El operador abre la vista en el monitor o proyector y activa pantalla completa. |
| **Operación** · `/admin` en la PC | Imagen original y procesada, estado de fuente, FPS real, edad del último cuadro y tiempo de procesamiento. | Elegir fuente de cámara o clip, modo `Pareidolia`, `Texturas`, `DeepDream` cuando esté disponible, u `Original`. Ajustar intensidad, sensibilidad y persistencia en vivo. Guardar preset y pausar la salida. |
| **Placa** · LCD táctil | En banco, encuadre y estado de conexión según el firmware instalado. En modo autónomo, imagen procesada 320×240 con los controles ocultos durante la exhibición. | Un toque muestra `Modo`, `Intensidad` y `Original`. El táctil espera a que el dedo se levante antes de aceptar una segunda acción. |
| **Mantenimiento** · admin del firmware | Sensor, conexión, memoria mínima, fallos de captura y versión. | Configurar red, brillo y orientación. Exportar ajustes y recuperar por USB. El admin del equipo y el control artístico de la PC tienen funciones propias. |

La aplicación de la PC sirve ambas vistas en `localhost` con FastAPI y video por WebSocket binario al Canvas. Mantiene como máximo una imagen pendiente por cliente. Usar una cuenta de exhibición, arranque al iniciar sesión y selección fija del monitor de salida. Los cuadros de cámara viven en memoria. Se guardan parámetros y métricas de operación, y el acceso a la cámara queda en la red local protegida. [WebSockets en FastAPI](https://fastapi.tiangolo.com/advanced/websockets/) · [Modo quiosco de Edge para Windows](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-configure-kiosk-mode)

## Firmware autónomo

- Partir de la ruta probada del kit: JPEG del sensor, decodificación a RGB565 para LCD y transferencia por franjas. Reservar dueño y vida útil de cada buffer hasta completar su consumo. El cuadro LCD pesa 150 KiB y un mapa de luminancia de 80×60 pesa unos 4,7 KiB. Alojar imágenes grandes en PSRAM y reservar la memoria interna para las franjas DMA y los controladores que la necesitan. [Preview de Build 006](https://github.com/francomjorge/prisma-pi-kit-Esp32-s3-Lcd-2-Ips-T-ctil-C-mara-Ov5640-Wifi-Ble/blob/efebec837a2ccf3e48d1b674805dabdf4ef8f124/main/display.c) · [LCD SPI de ESP-IDF](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/lcd/spi_lcd.html)
- Portar el análisis a luminancia de 80×60 con sumas por rectángulo en tres tamaños y una máscara de bajo costo. Actualizar la detección a menor cadencia que el LCD. Persistir el preset al confirmar cambios y mantener el pinout y la configuración de compilación del kit fijados a una revisión. Validar cámara, color RGB565, orientación táctil y estabilidad conjunta antes de reactivar el stream a la vez que el efecto. [Revisión del kit y de los ejemplos de Waveshare](https://github.com/francomjorge/prisma-pi-kit-Esp32-s3-Lcd-2-Ips-T-ctil-C-mara-Ov5640-Wifi-Ble/blob/d6b40d16c498b6e39aeb12ef184e49f9c9803f90/docs/REVISION_OFICIAL.md) · [NVS de ESP-IDF](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/storage/nvs_flash.html)
- Si se decide añadir un modo para rostros humanos, evaluar el detector cuantizado `human_face_detect` de Espressif por separado. Sus tiempos publicados corresponden al detector en condiciones específicas. Medir el ciclo completo con captura, procesamiento y LCD en esta unidad. [Componente y benchmark de Espressif](https://components.espressif.com/components/espressif/human_face_detect/versions/0.5.2/readme)

## Entregas y criterios de aceptación

| Etapa | Entregable | Criterio de salida |
| --- | --- | --- |
| 1. Banco de video | Identificar firmware, comprobar MJPEG y preparar un clip propio reproducible con objetos y texturas. | El clip y la cámara usan la misma entrada del programa. El único lector MJPEG libera la cámara al desconectarse. |
| 2. Primera pieza | Pareidolia y Texturas en la PC con salida de sala y los controles de imagen. | En un pase fijo, realzar al menos 8 de 10 regiones acordadas y activar a lo sumo 1 de 5 escenas de control sin motivos marcados. Revisar paneos y cambios de luz para detectar saltos o formaciones persistentes. |
| 3. Prueba de sala | Pantalla HDMI, reconexión automática, presets y telemetría. | Metas iniciales del modo liviano: al menos 10 cuadros distintos/s y latencia cámara a pantalla p95 de hasta 350 ms. Medir filmando un cronómetro y la pantalla juntos. Recuperar imagen dentro de 10 s desde que vuelve el stream y sostener dos horas con el Wi-Fi de la sala. |
| 4. DeepDream neuronal | Operador de gradiente con mezcla temporal en la PC. | Medir cuántas actualizaciones útiles produce sin perjudicar la salida. Caducar una actualización al superar 750 ms desde la recepción del cuadro fuente o al cambiar de escena. Evaluar intensidad y coherencia lado a lado con el efecto liviano. |
| 5. Visor autónomo | Pareidolia y Texturas en la LCD con control táctil local. | Meta de banco de al menos 8 cuadros distintos/s, respuesta táctil estable, 30 min de uso continuo y arranque correcto después de un corte de energía. Registrar memoria interna y PSRAM mínimas. |

La decisión pendiente para el primer banco es qué firmware corre hoy en la placa. Con el stream de Build 006 disponible, la primera prueba de imagen usa el hardware tal como está. Con CS010, el clip permite avanzar en paralelo mientras se prepara una ruta de captura compatible.
