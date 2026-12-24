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
