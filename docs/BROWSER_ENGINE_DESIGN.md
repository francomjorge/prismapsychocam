# PRISMA Psycho Cam — Browser-first design

Status: proposed, not implemented or hardware validated. Preserve existing README and source firmware.

## Baselines
Build 006 (efebec837a2ccf3e48d1b674805dabdf4ef8f124): VGA JPEG quality 10, two PSRAM buffers, CAMERA_GRAB_LATEST, one MJPEG client on port 81. CS010 (d6b40d16c498b6e39aeb12ef184e49f9c9803f90): platform administration, networking, diagnostics; stream deferred. Verify installed firmware and board revision before flashing.

## Architecture
ESP32-S3 captures JPEG; local PC gateway reads one MJPEG connection and relays latest JPEG as binary WebSocket to browser at localhost. Gateway does not run image effects. Browser decodes frames, uses WebGL2 shaders and a separate neural analysis schedule. No cloud required. Prefer localhost to avoid cross-origin canvas and WebGPU secure-context issues. Optional direct connection after testing CORS and transport. Keep source and output in separate views without opening extra camera streams. Drop stale frames; use sequence and receive timestamp. Optional later return of rate-limited JPEG to LCD, separate from native preview. Preserve AP/STA, mDNS, OTA, logs and security.

## Engines
A. Geometric pareidolia: multiscale luminance, paired eye-like blobs, centered mouth, symmetry and contrast score; soft masks reinforce existing relief. B. Neural dream: differentiable CNN intermediate activations, gradient ascent on image, normalized gradient, 1–3 steps at reduced resolution; upsample residual and blend with original. Evaluate Waking Dream WebGL2 implementation (license and benchmarks pending) and TensorFlow.js LayersModel. C. Specialized pareidolia: evaluate FacesInThings checkpoint, export supported inference graph to ONNX Runtime Web, validate accuracy and model license. D. Temporal consistency: track candidates or warp previous residual via optical flow, exponential smoothing, reject stale results and clear on scene cuts. E. Optional organic texture, liquid displacement, symmetry and recursive feedback shaders. Distinguish neural effects from procedural effects in UI.

## UI
Studio: original/processed comparison, fullscreen output, source selector, modes, intensity, sensitivity, persistence, scale, color, presets, bypass and capture. Camera: resolution, JPEG quality, exposure, white balance, orientation. Admin: Device, Network, Camera, Engine, Storage, Security, Diagnostics, System. LCD: Home center, Admin left, Live right, short swipe, tap to show minimal controls. Remote output and standalone local lightweight effects are later independent milestones.

## Milestones
PC001: reproducible local clip + one MJPEG connection, latest-frame pipeline and diagnostics. PC002: procedural pareidolia and shaders, UI and presets. PC003: benchmark neural engine on still and live video, measure actual neural updates separately from compositor fps. PC004: temporal coherence, fullscreen and recording. PC005: LCD return and integration of administration, 16 MB full flash image plus app-only OTA artifact. PC006: optional autonomous luminance-based mode. Do not modify original repo.

## Initial acceptance targets (not measured)
Lightweight output >=10 distinct camera frames/s; camera-to-screen p95 <=350 ms; reconnect <=10 s after source returns; two-hour stability. Neural update budget adaptive, reject results older than 750 ms or from different scene. Pareidolia test 8/10 target patterns and <=1/5 negative scenes as initial calibration goals. Log capture, receive, decode, analysis, composition, dropped frames, memory and disconnects. Compare LCD off/on.

## References
- https://docs.waveshare.com/ESP32-S3-Touch-LCD-2
- https://github.com/espressif/esp32-camera
- https://www.tensorflow.org/tutorials/generative/deepdream
- https://www.tensorflow.org/js/guide/platform_environment
- https://github.com/joyhughes/waking-dream
- https://github.com/mhamilton723/FacesInThings
- https://onnxruntime.ai/docs/tutorials/web/
- https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
