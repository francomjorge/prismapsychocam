# PC001 modular architecture

Status: incremental migration; do not claim firmware refactor complete until compiled and tested. Preserve Build 006 camera runtime and original repository.

## Boundaries
- Firmware: ESP-IDF hardware, capture, LCD, touch, network, settings, HTTP transport. No browser effect code.
- Device web: HTML structure, CSS styling, JS API client and independent page modules. Embed static files at build time; never generate HTML in C except protocol responses.
- Browser engine: independently hosted local application. Source adapters, compositor, engine registry, optional engines, models and dictionaries. No changes to capture required to add effects.
- Shared contracts: versioned JSON capabilities, frame metadata, settings, commands and error codes. No fake capabilities.
- Assets: separate UI logos/fonts from models, shader sources and pattern dictionaries. No heavy models embedded in ESP32 image.

## Target tree
main/core/ (boot, configuration, events)
main/drivers/ (camera, lcd, touch)
main/services/ (network, discovery, capture, stream, logs, ota)
main/ui/ (home, live, admin, navigation, assets)
main/http/ (routes and API adapters)
main/web/ (device admin HTML CSS JS)
browser/core/ (registry, frame scheduler, compositor)
browser/engines/<id>/ (manifest, implementation, shaders)
browser/assets/ (logos, textures)
browser/dictionaries/ (versioned pattern descriptions)
browser/models/ (model manifests and licenses)
browser/presets/
shared/contracts/
tests/

Current main/camera.c, main/display.c and main/main.c remain legacy baseline until safe extraction. Current device admin HTML is still monolithic. Migrate one subsystem at a time; no simultaneous rewrite. First separate HTTP handlers from boot and network; then split LCD renderer, gestures and screen views. Keep board timing and JPEG ownership unchanged.

## Extension contract
Each engine exports id, apiVersion, parameter metadata, create(context). Instance provides process(frame, params), reset(), dispose(). Registry validates descriptors, prevents duplicate ids and requires explicit registration. Engine selection is a browser operation; firmware has no engine imports. Async outputs must carry frame sequence, reject stale results, and release resources. A failed engine falls back to original; runtime supervisor is a later implementation.

Dictionary JSON is data only, with version, id, entries and provenance. Never execute dictionary content. Model weights separate with license, hash and input/output specification. New engines may add a module, own assets and one registry connector; core edits require contract changes only.

## Acceptance
1. Baseline compiles and capture still works before and after each extraction.
2. UI assets and web files have distinct ownership.
3. Browser registry can load original without neural dependencies.
4. No firmware recompilation required for adding browser-only engines.
5. Full flash 16 MB and app-only artifacts remain CI deliverables.
