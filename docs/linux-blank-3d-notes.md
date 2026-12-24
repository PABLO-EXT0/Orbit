# Linux blank window: work in progress

## Symptom and evidence
Orbit opens as a flat dark teal window: the WebKit web process has died.
WebKitWebProcess gets SIGFPE (FPE_INTDIV) inside `libnvidia-eglcore`, reached
from a JavaScript property assignment (`JSObject::putInlineSlow`) through
`libwebkit2gtk`. Seen on an NVIDIA hybrid laptop, driver 620.85.02, system
webkit2gtk 2.54.5, Wayland (Hyprland). Mesa, webkit2gtk and nvidia-utils were
all updated in the days before.

## Reproduction (done)
- Both the 0.1.2 and 0.1.3 release AppImages crash, so the new 3D planets are
  not the trigger. Extract with `--appimage-extract`, run `AppRun` with a
  temporary HOME and XDG dirs and `HTTPS_PROXY` pointed at a dead port (no
  self update), then check `coredumpctl list`.
- A minimal WebKitGTK 4.1 host (Python gi) loading `ui/index.html` over a local
  HTTP server (demo mode) also crashes, 2 of 2 runs.
- The same host does NOT crash with: a WebGL2 context alone, clear, clear
  without antialias, canvas resize then clear (with and without antialias), a
  large 2D canvas, or one trivial triangle.

## Found since (no code changed yet)
- origin/main (GPL-3.0) is merged into this branch.
- pacman.log (correlation only, cause not proven): nvidia-utils 620.85.02 and
  webkit2gtk 2.54.4 on 2026-12-12, webkit2gtk 2.54.5 and egl-wayland2 on 12-18,
  nvidia-utils 620.85.02-2 on 12-22, mesa 26.3.3 on 12-23.
- In `scene.js`, `measure()` resizes the GL canvas twice (`setPixelRatio`, then
  `setSize`) and also runs from the ResizeObserver, `turn()` and the slow-frame
  ratio drop, so a resize fix must cover those paths too.
- Part of the JS fallback exists already (`fail`, context lost and restored,
  stills until the module loads): force each case before adding code.

## Bisect method
- Name the call first: symbols from a core, or a scratch copy of `ui/` that logs
  canvas size setters and WebGL2 calls by synchronous XHR before running them.
- Require about 5 of 5 crashes on and 0 of 5 off, with frames actually rendered.
  Also try without the `__GL_*`, `__GLX_*` and `LIBVA_*` variables.
- Verify the root fix in a real build before adding the fallback.

## Next
1. Bisect `ui/scene` in that host. First suspect: canvas width/height set by
   `setPixelRatio`/`setSize` in `measure()` (scene.js), unproven. Then MSAA,
   alpha, powerPreference, textures, instancing, shaders. Fix only once one
   variable reliably turns the crash on and off.
2. Native fallback: on `web-process-terminated`, persist "3D off" (with the app
   version), reload once, never loop. JS side: renderer throw, module load
   failure, `webglcontextlost`, hang (native deadline, not while hidden or with
   reduced motion). Test each in a real build.
3. No manual version bump: the release workflow computes the next version.
4. Commit the real fix; nothing is pushed or released.

## AppImageLauncher (partly checked)
- The bundled desktop file has an empty `Categories=`; `bundle.category` in
  `tauri.conf.json` is the likely fix (not built or verified).
- `StartupWMClass=orbit` matches the observed window class `orbit`: no gap.
- Not checked: path, filename, exec bit, desktop entry, icon and duplicates
  after a self update; the 0.1.1 moved-app handling and its tests; whether the
  user's other AppImages share the problem.
