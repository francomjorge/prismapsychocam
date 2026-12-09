PRISMA GPU01 | Windows
=====================
No flashear nada. No necesita cámara, red PSYCHO ni internet.
1. Descomprimir esta carpeta.
2. Ejecutar INICIAR-GPU01.bat (requiere Python 3).
3. Si no abre, ir a http://localhost:8765/gpu01.html en Brave.
4. Cerrar pestañas PSYCHO y otras cargas gráficas. Conectar la PC a corriente.
5. Ejecutar benchmark y descargar PRISMA-GPU01.json.
6. Enviar ese JSON para comparar.
7. Ctrl+C en la consola para cerrar el servidor local.
CPU reference / WebGL2 / WebGPU all use the same FP32 3x3 convolution with 16 input and 16 output channels, ReLU and zero padding. Report median of seven batches of three kernels; compilation and validation readback excluded. Includes submission and GPU synchronization. Not a full DreamNet performance estimate. MRT test intentionally limited to 1/2/4 for four output groups. FP16 and tiled kernels are subsequent experiments. Localhost is required for WebGPU.
