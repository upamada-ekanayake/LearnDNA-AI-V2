import "@testing-library/jest-dom/vitest";

// Node 25+ defines its own `localStorage`/`sessionStorage` globals (undefined without
// --localstorage-file). They shadow jsdom's, so point the globals at jsdom's real storage.
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom;
if (dom) {
  for (const key of ["localStorage", "sessionStorage"] as const) {
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    });
  }
}
