# JavaScript Execution Visualizer

An interactive browser-based tool that animates how JavaScript code runs — step by step — showing the call stack, heap, microtask queue, macrotask queue, event loop, and console output in real time.

---

## Features

- **Step-by-step execution** — move forward or backward through each phase of a script's lifetime, one step at a time
- **Play / Pause / Reset** — watch the full execution play out automatically, pause at any point, or restart from scratch
- **Adjustable speed** — a slider controls how fast auto-play advances; the chosen speed persists across sessions via `localStorage`
- **Call stack panel** — every function call pushes a named frame; returns pop it back off with an exit animation (frame floats up and fades)
- **Heap panel** — variable declarations (`let`, `const`) are shown as typed entries with their current value
- **Microtask queue** — `Promise.resolve().then(...)` callbacks appear here; drained completely before any macrotask runs
- **Macrotask queue** — `setTimeout` callbacks are placed here by the Web API after their timer fires
- **Event loop panel** — lights up when the loop is checking queues; flying-task animations travel through it on their way to the call stack
- **Flying task animations** — tasks animate in two legs: queue → event loop → call stack, with a brief glow flash on the event loop indicator as each task passes through
- **Console output panel** — `console.log` calls append output exactly as they would in DevTools
- **Per-step explanations** — a persistent info bar above the panels shows a plain-English description of every step, including the step counter (`Step N / total`)
- **Syntax highlighting** — the code panel highlights keywords, strings, numbers, function calls, and operators with a dark-theme color scheme
- **HTML-safe rendering** — all dynamic content is HTML-escaped before insertion, preventing XSS from step descriptions or variable names

---

## How to run

No build step. Open `index.html` directly in a browser:

```
open index.html          # macOS
xdg-open index.html      # Linux
start index.html         # Windows
```

Or serve it with any static file server:

```
npx serve .
python3 -m http.server
```

---

## File structure

```
execution-visualizer/
├── index.html    — markup: toolbar, panels, console
├── styles.css    — dark theme, animations, panel layout
└── script.js     — JavaScriptExecutionVisualizer class, all logic
```

The entire application is a single vanilla-JS class (`JavaScriptExecutionVisualizer`) with no dependencies and no build toolchain.

---

## The example script

The built-in example covers every major event-loop concept in 21 annotated steps:

```javascript
console.log("start");

let num = 42;
let obj = { name: "Alice" };
let arr = [1, 2, 3];

function foo() {
  console.log("foo");
}

function bar() {
  foo();
  console.log("bar");
}

bar();

setTimeout(() => {
  console.log("timeout");
}, 0);

Promise.resolve().then(() => {
  console.log("promise");
});

console.log("end");
```

**Expected console output order:** `start` → `foo` → `bar` → `end` → `promise` → `timeout`

This output order is the key insight the visualizer teaches: microtasks (`promise`) always flush before the next macrotask (`timeout`), regardless of which was scheduled first.

---

## Execution model

| Concept | What the visualizer shows |
|---|---|
| Script load | The whole script is queued as a macrotask before any line runs |
| Synchronous code | Pushed directly onto the call stack; the event loop is not involved |
| Function call | New stack frame pushed on top |
| Function return | Top frame popped with exit animation |
| `setTimeout(fn, 0)` | Callback placed in macrotask queue after current task finishes |
| `Promise.resolve().then(fn)` | Callback placed in microtask queue immediately |
| Event loop tick | Drains the entire microtask queue, then picks one macrotask |

---
