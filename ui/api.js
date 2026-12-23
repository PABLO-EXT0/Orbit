/* The only place where the interface talks to Rust; the commands and events are listed in PLAN.md.
   Without Tauri (an ordinary browser) Api is null and demo.js stands in. */
const Api = window.__TAURI__ ? {
  call: (command, args) => window.__TAURI__.core.invoke(command, args),
  on: (event, handler) => window.__TAURI__.event.listen(event, e => handler(e.payload)),
} : null;
