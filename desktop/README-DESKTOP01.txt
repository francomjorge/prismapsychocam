PRISMA PSYCHO CAM / DESKTOP01 (Windows x64)
============================================
Aplicación de escritorio, sin navegador y sin modificar el firmware.
Descomprimir TODA la carpeta en una ubicación local. No mover solo PRISMA.exe:
las DLL, modelos ONNX y runtime forman parte de la distribución.

1. Mantener Estable Debug 2 en el ESP32 y conectarse a su AP PSYCHO.
2. Cerrar pestañas web PSYCHO para no competir por el único stream.
3. Abrir PRISMA.exe. URL predeterminada: http://192.168.4.1:81/stream.
4. CONECTAR. Arranca en ORIGINAL; comprobar RX y estabilidad.
5. Seleccionar DNET, Eyeballs, DirectML, 128 px, 3 inferencias/s.
   Si el backend no inicializa, probar CPU manualmente y enviar el log.
6. Aumentar límite a 30 para medir el máximo de inferencia real.
   Comparar 96, 128, 160 y 192 px. Mismo modelo y parámetros en las pruebas.
   0 HOLD = una inferencia y conservar resultado hasta RECALCULAR o cambio neuronal.
7. Mix regula la mezcla de video y salida, Feedback y Zoom afectan la entrada de inferencia.
8. F11 o doble clic = pantalla completa; Escape o F11 para volver.
9. EXPORTAR LOG: enviar JSON. RX = JPEG recibidos; DNET = Run completados;
   PAINT = eventos de dibujo de la interfaz, no FPS físicos de pantalla.
   Run incluye preparación/sincronización/copia de salida ONNX Runtime; Total incluye decodificación.
10. DESCONECTAR antes de cerrar; reconexión manual.

Módulos: Prisma.Camera.dll, Prisma.DreamNet.dll, Prisma.Effects.dll, PRISMA.exe + PRISMA.dll.
Backend inicial ORT DirectML D3D12 con fallback por operador permitido y CPU de referencia.
No afirma que toda operación esté ejecutándose en GPU. Pendiente perfilado por nodo y benchmark en Iris Xe.
Compositor GDI+ inicial (no zero-copy, ni animación STATIC2, ni octavas/color preservation todavía).
Modelos convertidos sin reentrenamiento desde DNW fijado bbc1049, comparados contra referencia NumPy.
Uso personal/experimental; verificar licencia de pesos antes de distribuir públicamente.
El runtime .NET se incluye. En caso de error de DLL de Visual C++, revisar runtime x64 de Microsoft.
