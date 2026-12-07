# Engine infrastructure roadmap
PC001: registry, parameter validation, latest-frame queue, single-stage supervisor, original engine, unit tests. No neural engines enabled. Firmware remains independent.
PC002: source adapters (ESP32 MJPEG via localhost relay, webcam, file), frame decode, output canvas, real diagnostics.
PC003: one Waking Dream integration after license and benchmark review; WebGL2 capability and error handling.
PC004: residual composition and bicubic baseline, then FSR comparison. Separate native capture, analysis and output dimensions.
PC005: geometric pareidolia and optional specialized model; dictionary assets independent.
Later: temporal tracking, DeepDream gradient engine, neural SR, pipeline chaining. Order provisional; do not advertise unimplemented engines as available.
Each engine has own folder, descriptor, parameters, tests, assets and documentation. Add registration connector only; core changes require explicit contract revision. Benchmarks use fixed test clips and same resolution; report distinct frame rate, processing time, drops and GPU/CPU backend. Hardware validation separate.
