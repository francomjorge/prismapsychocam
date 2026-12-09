PRISMA GPU01 R2 | Windows
No flashear nada. Requiere Python 3 y Brave/Chrome.
Descomprimir, ejecutar INICIAR-GPU01.bat, abrir http://localhost:8765/gpu01.html.
Cerrar PSYCHO y otras cargas GPU, conectar la PC a corriente.
Ejecutar y exportar PRISMA-GPU01-R2.json.
Corrección: WebGL2 fence + readPixels, WebGPU onSubmittedWorkDone, GPU timestamps si válidos.
Misma convolución FP32 3x3 16->16 en todos los kernels, verificada contra CPU. Cinco lotes de ocho ejecuciones. Wall incluye sincronización; ms GPU excluye parte del overhead y puede no estar disponible. La variante tiled vec4 usa memoria compartida y procesa cuatro canales por invocación. No es DreamNet completo.
