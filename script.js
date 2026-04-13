class JavaScriptExecutionVisualizer {
    constructor() {
        this.isPlaying = false;
        this.isPaused = false;
        this.currentStep = 0;
        const savedSpeed = typeof localStorage !== 'undefined' && localStorage.getItem('viz-speed');
        this.speed = savedSpeed ? parseInt(savedSpeed, 10) : 5;
        this.animationTimeout = null;
        this.pendingTimeouts = [];

        this.callStack = [];
        this.heap = new Map();
        this.microtaskQueue = [];
        this.macrotaskQueue = [];
        this.consoleOutputs = [];
        this.history = [];

        this.elements = {
            playBtn: document.getElementById('playBtn'),
            pauseBtn: document.getElementById('pauseBtn'),
            resetBtn: document.getElementById('resetBtn'),
            stepForwardBtn: document.getElementById('stepForwardBtn'),
            stepBackwardBtn: document.getElementById('stepBackwardBtn'),
            speedSlider: document.getElementById('speedSlider'),
            speedValue: document.getElementById('speedValue'),

            lineNumbers: document.getElementById('lineNumbers'),
            codeContent: document.getElementById('codeContent'),
            callStack: document.getElementById('callStack'),
            heap: document.getElementById('heap'),
            eventLoop: document.getElementById('eventLoop'),
            microtaskQueue: document.getElementById('microtaskQueue'),
            macrotaskQueue: document.getElementById('macrotaskQueue'),
            consoleOutput: document.getElementById('consoleOutput'),
            stepInfo: document.getElementById('stepInfo'),
        };

        this.exampleCode =
`console.log("start");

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

console.log("end");`;

        this.executionSteps = [
            { type: 'queue_main', task: 'main script',
              desc: '📥 The browser queues the entire script as the very first macrotask. The call stack is still empty — nothing has run yet.' },
            { type: 'event_loop_check', action: 'check_macrotasks',
              desc: '🔄 The call stack is empty. The event loop checks the macrotask queue and finds the main script ready to run.' },
            { type: 'init_script', task: 'main script',
              desc: '🚀 The main script task is dequeued and pushed onto the call stack. Synchronous execution begins from the top of the file.' },
            { type: 'execute', line: 1, action: 'console.log', args: ['"start"'],
              desc: '▶ console.log("start") is called synchronously. The call stack is not empty so the event loop is not involved — pushed directly on top.' },
            { type: 'heap_alloc', line: 3, variable: 'num', value: 42, varType: 'number',
              desc: '🗃 let num = 42 — a number primitive is declared and stored in the heap.' },
            { type: 'heap_alloc', line: 4, variable: 'obj', value: '{ name: "Alice" }', varType: 'object',
              desc: '🗃 let obj = { name: "Alice" } — an object is allocated in the heap. Variables hold a reference to it.' },
            { type: 'heap_alloc', line: 5, variable: 'arr', value: '[1, 2, 3]', varType: 'array',
              desc: '🗃 let arr = [1, 2, 3] — an array is allocated in the heap.' },
            { type: 'call', line: 16, function: 'bar', action: 'push_to_stack',
              desc: '📥 bar() is called. A new stack frame is pushed on top of main script. Execution jumps into the function body.' },
            { type: 'call', line: 12, function: 'foo', action: 'push_to_stack',
              desc: '📥 foo() is called inside bar(). Another frame is pushed. The call stack now has 3 frames: main script → bar → foo.' },
            { type: 'execute', line: 8, action: 'console.log', args: ['"foo"'],
              desc: '▶ console.log("foo") runs synchronously inside foo(). Direct call, no queuing.' },
            { type: 'return', line: 9, function: 'foo', action: 'pop_from_stack',
              desc: '📤 foo() reaches its end and returns. Its frame is popped off the call stack. Execution resumes inside bar().' },
            { type: 'execute', line: 13, action: 'console.log', args: ['"bar"'],
              desc: '▶ console.log("bar") runs synchronously inside bar().' },
            { type: 'return', line: 14, function: 'bar', action: 'pop_from_stack',
              desc: '📤 bar() returns. Its frame is popped. Only main script remains on the call stack.' },
            { type: 'async', line: 18, action: 'setTimeout', task: 'macrotask', callback: 'console.log("timeout")',
              desc: '⏳ setTimeout(fn, 0) hands the callback to the Web API timer. After the delay it is placed in the macrotask queue — not run now.' },
            { type: 'async', line: 22, action: 'Promise.resolve().then', task: 'microtask', callback: 'console.log("promise")',
              desc: '⚡ Promise.resolve() creates an already-resolved promise. The .then() callback is immediately scheduled as a microtask — runs before any macrotask.' },
            { type: 'execute', line: 26, action: 'console.log', args: ['"end"'],
              desc: '▶ console.log("end") — the last synchronous statement. After this, main script finishes.' },
            { type: 'return',
              desc: '📤 The main script task completes. Its frame is popped. The call stack is now empty — the event loop can act.' },
            { type: 'event_loop_check', action: 'check_microtasks',
              desc: '🔄 Call stack is empty. The event loop always drains the entire microtask queue before touching the next macrotask. Checking now…' },
            { type: 'process_microtask', task: 'console.log("promise")', action: 'execute_microtask',
              desc: '⚡ The Promise callback moves: microtask queue → event loop → call stack. Microtasks always run before the next macrotask.' },
            { type: 'event_loop_check', action: 'check_macrotasks',
              desc: '🔄 Microtask queue is now empty. The event loop picks up the next macrotask.' },
            { type: 'process_macrotask', task: 'console.log("timeout")', action: 'execute_macrotask',
              desc: '📦 The setTimeout callback moves: macrotask queue → event loop → call stack. This is a brand-new task — the cycle starts again.' },
        ];

        this.init();
    }

    init() {
        console.log('Initializing visualizer...');
        this.setupEventListeners();
        this.elements.speedSlider.value = this.speed;
        this.elements.speedValue.textContent = this.speed;
        this.renderCode();
        this.reset();
        console.log('Visualizer initialized successfully');
    }

    setupEventListeners() {
        console.log('Setting up event listeners...');

        // Check if elements exist
        if (!this.elements.playBtn) {
            console.error('playBtn element not found!');
            return;
        }

        this.elements.playBtn.addEventListener('click', () => {
            console.log('Play button clicked');
            this.play();
        });

        this.elements.pauseBtn.addEventListener('click', () => {
            console.log('Pause button clicked');
            this.pause();
        });

        this.elements.resetBtn.addEventListener('click', () => {
            console.log('Reset button clicked');
            this.reset();
        });

        this.elements.stepForwardBtn.addEventListener('click', () => {
            console.log('Step forward button clicked');
            this.stepForward();
        });

        this.elements.stepBackwardBtn.addEventListener('click', () => {
            console.log('Step backward button clicked');
            this.stepBackward();
        });

        this.elements.speedSlider.addEventListener('input', (e) => {
            this.speed = parseInt(e.target.value, 10);
            this.elements.speedValue.textContent = this.speed;
            if (typeof localStorage !== 'undefined') localStorage.setItem('viz-speed', this.speed);
            console.log('Speed changed to:', this.speed);
        });

        console.log('Event listeners set up successfully');
    }

    renderCode() {
        console.log('Rendering code...');
        const lines = this.exampleCode.split('\n');
        let lineNumbersHtml = '';
        let codeHtml = '';

        lines.forEach((line, index) => {
            const lineNumber = index + 1;
            lineNumbersHtml += `<div>${lineNumber}</div>`;
            codeHtml += `<div class="code-line" data-line="${lineNumber}">${this.highlightSyntax(line)}</div>`;
        });

        this.elements.lineNumbers.innerHTML = lineNumbersHtml;
        this.elements.codeContent.innerHTML = codeHtml;
        console.log('Code rendered successfully');
    }

    highlightSyntax(code) {
        if (!code.trim()) return this.escapeHtml(code);

        // Use a character-by-character tokenizer approach
        const tokens = this.tokenizeCode(code);
        return tokens.map(token => this.formatToken(token)).join('');
    }

    tokenizeCode(code) {
        const tokens = [];
        let i = 0;

        while (i < code.length) {
            const char = code[i];

            // Whitespace
            if (/\s/.test(char)) {
                let whitespace = '';
                while (i < code.length && /\s/.test(code[i])) {
                    whitespace += code[i];
                    i++;
                }
                tokens.push({ type: 'whitespace', value: whitespace });
                continue;
            }

            // String literals
            if (char === '"' || char === "'") {
                let string = char;
                const quote = char;
                i++;
                while (i < code.length && code[i] !== quote) {
                    if (code[i] === '\\' && i + 1 < code.length) {
                        string += code[i] + code[i + 1];
                        i += 2;
                    } else {
                        string += code[i];
                        i++;
                    }
                }
                if (i < code.length) string += code[i++];
                tokens.push({ type: 'string', value: string });
                continue;
            }

            // Comments
            if (char === '/' && i + 1 < code.length && code[i + 1] === '/') {
                let comment = '';
                while (i < code.length && code[i] !== '\n') {
                    comment += code[i];
                    i++;
                }
                tokens.push({ type: 'comment', value: comment });
                continue;
            }

            // Numbers
            if (/\d/.test(char)) {
                let number = '';
                while (i < code.length && /[\d.]/.test(code[i])) {
                    number += code[i];
                    i++;
                }
                tokens.push({ type: 'number', value: number });
                continue;
            }

            // Identifiers and keywords
            if (/[a-zA-Z_$]/.test(char)) {
                let identifier = '';
                while (i < code.length && /[a-zA-Z0-9_$]/.test(code[i])) {
                    identifier += code[i];
                    i++;
                }

                // Check if it's followed by parentheses (function call)
                let nextNonSpace = i;
                while (nextNonSpace < code.length && /\s/.test(code[nextNonSpace])) {
                    nextNonSpace++;
                }
                const isFunction = nextNonSpace < code.length && code[nextNonSpace] === '(';

                tokens.push({ type: 'identifier', value: identifier, isFunction });
                continue;
            }

            // Arrow function
            if (char === '=' && i + 1 < code.length && code[i + 1] === '>') {
                tokens.push({ type: 'arrow', value: '=>' });
                i += 2;
                continue;
            }

            // Single character operators and punctuation
            if (/[+\-*/%=!&|<>(){}[\];,.]/.test(char)) {
                tokens.push({ type: 'punctuation', value: char });
                i++;
                continue;
            }

            // Any other character
            tokens.push({ type: 'other', value: char });
            i++;
        }

        return tokens;
    }

    formatToken(token) {
        const escaped = this.escapeHtml(token.value);

        switch (token.type) {
            case 'string':
                return `<span class="syntax-string">${escaped}</span>`;

            case 'comment':
                return `<span class="syntax-comment">${escaped}</span>`;

            case 'number':
                return `<span class="syntax-number">${escaped}</span>`;

            case 'arrow':
                return `<span class="syntax-arrow">${escaped}</span>`;

            case 'identifier':
                // Keywords
                const keywords = ['function', 'const', 'let', 'var', 'if', 'else', 'for', 'while', 'return', 'async', 'await', 'Promise', 'setTimeout', 'resolve', 'then'];
                if (keywords.includes(token.value)) {
                    return `<span class="syntax-keyword">${escaped}</span>`;
                }

                // Console
                if (token.value === 'console') {
                    return `<span class="syntax-console">${escaped}</span>`;
                }

                // Console methods
                if (['log', 'error', 'warn', 'info'].includes(token.value)) {
                    return `<span class="syntax-method">${escaped}</span>`;
                }

                // Function calls
                if (token.isFunction) {
                    return `<span class="syntax-function">${escaped}</span>`;
                }

                // Regular identifier
                return escaped;

            case 'punctuation':
                if (/[+\-*/%=!&|<>]/.test(token.value)) {
                    return `<span class="syntax-operator">${escaped}</span>`;
                } else {
                    return `<span class="syntax-punctuation">${escaped}</span>`;
                }

            default:
                return escaped;
        }
    }

    escapeHtml(text) {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    play() {
        console.log('Starting play...');
        if (this.isPaused) {
            this.isPaused = false;
            this.elements.playBtn.disabled = true;
            this.elements.pauseBtn.disabled = false;
            this.continueExecution();
        } else {
            this.isPlaying = true;
            this.elements.playBtn.disabled = true;
            this.elements.pauseBtn.disabled = false;
            this.elements.stepForwardBtn.disabled = true;
            this.startExecution();
        }
    }

    pause() {
        console.log('Pausing...');
        this.isPaused = true;
        this.elements.playBtn.disabled = false;
        this.elements.pauseBtn.disabled = true;
        this.elements.stepForwardBtn.disabled = false;
        if (this.animationTimeout) {
            clearTimeout(this.animationTimeout);
        }
        this.pendingTimeouts.forEach(id => clearTimeout(id));
        this.pendingTimeouts = [];
        document.querySelectorAll('.task-flying, .stack-frame-exiting').forEach(el => el.remove());
    }

    reset() {
        console.log('Resetting...');
        this.isPlaying = false;
        this.isPaused = false;
        this.currentStep = 0;
        this.history = [];

        if (this.animationTimeout) {
            clearTimeout(this.animationTimeout);
        }
        this.pendingTimeouts.forEach(id => clearTimeout(id));
        this.pendingTimeouts = [];
        document.querySelectorAll('.task-flying, .stack-frame-exiting').forEach(el => el.remove());

        this.elements.playBtn.disabled = false;
        this.elements.pauseBtn.disabled = true;
        this.elements.stepForwardBtn.disabled = false;
        this.elements.stepBackwardBtn.disabled = true;

        this.callStack = [];
        this.heap.clear();
        this.microtaskQueue = [];
        this.macrotaskQueue = [];
        this.consoleOutputs = [];

        this.clearHighlights();
        this.updateAllVisualizations();
        if (this.elements.stepInfo) {
            this.elements.stepInfo.innerHTML = '<span class="step-info-idle">Press ▶ Play or ⏩ Step Forward to begin</span>';
        }
    }

    stepForward() {
        console.log('Step forward, current step:', this.currentStep);
        if (this.currentStep < this.executionSteps.length) {
            this.saveState();
            this.executeStep(this.executionSteps[this.currentStep]);
            this.currentStep++;
            this.elements.stepBackwardBtn.disabled = false;
        }

        if (this.currentStep >= this.executionSteps.length) {
            this.elements.stepForwardBtn.disabled = true;
        }
    }

    stepBackward() {
        console.log('Step backward, history length:', this.history.length);
        if (this.history.length > 0) {
            const previousState = this.history.pop();
            this.restoreState(previousState);
            this.elements.stepForwardBtn.disabled = false;
        }

        if (this.history.length === 0) {
            this.elements.stepBackwardBtn.disabled = true;
        }
    }

    startExecution() {
        this.continueExecution();
    }

    continueExecution() {
        if (!this.isPlaying && !this.isPaused) return;
        if (this.isPaused) return;
        if (this.currentStep >= this.executionSteps.length) {
            this.isPlaying = false;
            this.elements.playBtn.disabled = false;
            this.elements.pauseBtn.disabled = true;
            this.elements.stepForwardBtn.disabled = true;
            return;
        }

        this.saveState();
        this.executeStep(this.executionSteps[this.currentStep]);
        this.currentStep++;

        const delay = this.getAnimationDelay();
        this.animationTimeout = setTimeout(() => {
            this.continueExecution();
        }, delay);
    }

    executeStep(step) {
        console.log('Executing step:', step);
        this.updateStepInfo(step);
        this.clearHighlights();

        switch (step.type) {
            case 'queue_main':
                this.addToMacrotaskQueue(step.task);
                break;

            case 'init_script': {
                const sourceEl = this.elements.macrotaskQueue.querySelectorAll('.task-item')[0];
                const idx = this.macrotaskQueue.indexOf(step.task);
                if (idx > -1) {
                    this.macrotaskQueue.splice(idx, 1);
                    this.pushToCallStack(step.task);
                    this.animateMoveToStack(step.task, sourceEl, false);
                }
                break;
            }

            case 'execute':
                this.highlightLine(step.line);
                if (step.action === 'console.log') {
                    this.addConsoleOutput(step.args[0].replace(/"/g, ''));
                }
                break;

            case 'heap_alloc':
                this.highlightLine(step.line);
                this.addToHeap(step.variable, step.value, step.varType);
                break;

            case 'call':
                this.highlightLine(step.line);
                this.pushToCallStack(step.function);
                break;

            case 'return':
                this.popFromCallStack();
                break;

            case 'async':
                this.highlightLine(step.line);
                if (step.task === 'microtask') {
                    this.addToMicrotaskQueue(step.callback);
                } else if (step.task === 'macrotask') {
                    this.addToMacrotaskQueue(step.callback);
                }
                break;

            case 'event_loop_check':
                this.animateEventLoop();
                break;

            case 'process_microtask':
                this.processMicrotask(step.task);
                break;

            case 'process_macrotask':
                this.processMacrotask(step.task);
                break;
        }

        this.updateAllVisualizations();
    }

    // Utility methods
    getAnimationDelay() {
        return Math.max(200, 2200 - (this.speed * 200));
    }

    saveState() {
        const state = {
            currentStep: this.currentStep,
            callStack: [...this.callStack],
            heap: new Map(this.heap),
            microtaskQueue: [...this.microtaskQueue],
            macrotaskQueue: [...this.macrotaskQueue],
            consoleOutputs: [...this.consoleOutputs]
        };
        this.history.push(state);
        if (this.history.length > 100) {
            this.history.shift();
        }
    }

    restoreState(state) {
        this.currentStep = state.currentStep;
        this.callStack = [...state.callStack];
        this.heap = new Map(state.heap);
        this.microtaskQueue = [...state.microtaskQueue];
        this.macrotaskQueue = [...state.macrotaskQueue];
        this.consoleOutputs = [...state.consoleOutputs];
        this.updateAllVisualizations();
    }

    // Highlighting methods
    highlightLine(lineNumber) {
        const codeLine = document.querySelector(`[data-line="${lineNumber}"]`);
        const lineNumberDiv = this.elements.lineNumbers.children[lineNumber - 1];

        if (codeLine) {
            codeLine.classList.add('current');
            if (lineNumberDiv) {
                lineNumberDiv.classList.add('current-line');
            }

            this.pendingTimeouts.push(setTimeout(() => {
                codeLine.classList.remove('current');
                codeLine.classList.add('executed');
                if (lineNumberDiv) {
                    lineNumberDiv.classList.remove('current-line');
                }
            }, 1000));
        }
    }

    clearHighlights() {
        document.querySelectorAll('.code-line.current').forEach(line => {
            line.classList.remove('current');
        });
        document.querySelectorAll('.line-numbers .current-line').forEach(line => {
            line.classList.remove('current-line');
        });
    }

    // Stack operations
    pushToCallStack(functionName) {
        this.callStack.push(functionName);
    }

    popFromCallStack() {
        const frames = this.elements.callStack.querySelectorAll('.stack-frame');
        this.animateStackFrameExit(frames[frames.length - 1]); // last DOM = visually topmost
        this.callStack.pop();
        this.updateCallStack();
    }

    animateStackFrameExit(frameEl) {
        if (!frameEl || typeof requestAnimationFrame !== 'function') return;

        const rect = frameEl.getBoundingClientRect();

        const clone = document.createElement('div');
        clone.className = 'stack-frame stack-frame-exiting';
        clone.textContent = frameEl.textContent;
        Object.assign(clone.style, {
            position: 'fixed',
            left: rect.left + 'px',
            top: rect.top + 'px',
            width: rect.width + 'px',
            margin: '0',
            zIndex: '9998',
            pointerEvents: 'none',
            animation: 'none',
            transform: 'translateY(0) scale(1)',
            opacity: '1',
            transition: [
                'transform 0.4s cubic-bezier(0.4, 0, 1, 1)',
                'opacity 0.35s ease-in 0.05s',
            ].join(', '),
        });
        document.body.appendChild(clone);

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (!clone.parentNode) return;
                clone.style.transform = 'translateY(-48px) scale(0.7)';
                clone.style.opacity = '0';
            });
        });

        this.pendingTimeouts.push(setTimeout(() => {
            if (clone.parentNode) clone.remove();
        }, 450));
    }

    // Heap operations
    addToHeap(variable, value, type) {
        this.heap.set(variable, { value, type });
    }

    // Queue operations
    addToMicrotaskQueue(task) {
        this.microtaskQueue.push(task);
    }

    addToMacrotaskQueue(task) {
        this.macrotaskQueue.push(task);
    }

    processMicrotask(task) {
        const index = this.microtaskQueue.indexOf(task);
        if (index > -1) {
            const sourceEl = this.elements.microtaskQueue.querySelectorAll('.task-item')[index];
            this.microtaskQueue.splice(index, 1);
            const match = task.match(/console\.log\(["'](.+)["']\)/);
            if (match) this.addConsoleOutput(match[1]);
            this.pushToCallStack('Promise callback');
            this.animateMoveToStack(task, sourceEl, true);

            this.pendingTimeouts.push(setTimeout(() => {
                this.popFromCallStack();
            }, 900));
        }
    }

    processMacrotask(task) {
        const index = this.macrotaskQueue.indexOf(task);
        if (index > -1) {
            const sourceEl = this.elements.macrotaskQueue.querySelectorAll('.task-item')[index];
            this.macrotaskQueue.splice(index, 1);
            const match = task.match(/console\.log\(["'](.+)["']\)/);
            if (match) this.addConsoleOutput(match[1]);
            this.pushToCallStack('setTimeout callback');
            this.animateMoveToStack(task, sourceEl, false);

            this.pendingTimeouts.push(setTimeout(() => {
                this.popFromCallStack();
            }, 900));
        }
    }

    animateMoveToStack(task, sourceEl, isFromMicrotask) {
        if (!sourceEl || typeof requestAnimationFrame !== 'function') return;

        const sourceRect   = sourceEl.getBoundingClientRect();
        const elRect       = this.elements.eventLoop.getBoundingClientRect();
        const stackEl      = this.elements.callStack;

        // Timing (ms)
        const leg1Ms  = 300;   // queue  → event loop
        const pauseMs = 120;   // dwell at event loop
        const leg2Ms  = 280;   // event loop → call stack
        const fadeMs  = 180;   // fade-out starts this many ms into leg 2

        const clone = document.createElement('div');
        clone.className = `task-item ${isFromMicrotask ? 'microtask' : 'macrotask'} task-flying`;
        clone.textContent = task;
        Object.assign(clone.style, {
            position: 'fixed',
            left:    sourceRect.left + 'px',
            top:     sourceRect.top  + 'px',
            width:   sourceRect.width + 'px',
            margin:  '0',
            zIndex:  '9999',
            pointerEvents: 'none',
        });
        document.body.appendChild(clone);

        // ── Leg 1: queue → event loop ─────────────────────────────────────────
        const elLeft = elRect.left + (elRect.width  - sourceRect.width)  / 2;
        const elTop  = elRect.top  + (elRect.height - 30) / 2;

        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (!clone.parentNode) return;
            clone.style.transition = `left ${leg1Ms}ms cubic-bezier(0.4,0,0.2,1), top ${leg1Ms}ms cubic-bezier(0.4,0,0.2,1)`;
            clone.style.left = elLeft + 'px';
            clone.style.top  = elTop  + 'px';
        }));

        // Flash the event loop indicator as the clone arrives
        this.pendingTimeouts.push(setTimeout(() => {
            const indicator = document.querySelector('.loop-indicator');
            if (indicator) {
                indicator.classList.add('task-transit');
                this.pendingTimeouts.push(setTimeout(() => indicator.classList.remove('task-transit'), 300));
            }
        }, leg1Ms));

        // ── Leg 2: event loop → call stack ───────────────────────────────────
        this.pendingTimeouts.push(setTimeout(() => {
            if (!clone.parentNode) return;

            const frames   = stackEl.querySelectorAll('.stack-frame');
            const targetEl = frames[frames.length - 1];
            let targetLeft, targetTop;
            if (targetEl) {
                const r   = targetEl.getBoundingClientRect();
                targetLeft = r.left;
                targetTop  = r.top;
            } else {
                const r   = stackEl.getBoundingClientRect();
                targetLeft = r.left + (r.width - sourceRect.width) / 2;
                targetTop  = r.top + 10;
            }

            clone.style.transition = [
                `left ${leg2Ms}ms cubic-bezier(0.34,1.56,0.64,1)`,
                `top  ${leg2Ms}ms cubic-bezier(0.34,1.56,0.64,1)`,
                `opacity 0.2s ease ${fadeMs}ms`,
            ].join(', ');
            clone.style.left    = targetLeft + 'px';
            clone.style.top     = targetTop  + 'px';
            clone.style.opacity = '0';
        }, leg1Ms + pauseMs));

        // ── Cleanup ───────────────────────────────────────────────────────────
        this.pendingTimeouts.push(setTimeout(() => {
            if (clone.parentNode) clone.remove();
        }, leg1Ms + pauseMs + leg2Ms + 150));
    }

    // Console operations
    addConsoleOutput(text) {
        this.consoleOutputs.push(text);
    }

    // Event loop animation
    animateEventLoop() {
        const loopIndicator = document.querySelector('.loop-indicator');
        const loopStatus = document.querySelector('.loop-status');

        if (loopIndicator) {
            loopIndicator.classList.add('active');
        }
        if (loopStatus) {
            loopStatus.textContent = 'Processing...';
        }

        this.pendingTimeouts.push(setTimeout(() => {
            if (loopIndicator) {
                loopIndicator.classList.remove('active');
            }
            if (loopStatus) {
                loopStatus.textContent = 'Idle';
            }
        }, 1000));
    }

    updateStepInfo(step) {
        if (!this.elements.stepInfo) return;
        const stepNum = this.currentStep + 1;
        const total   = this.executionSteps.length;
        const desc    = step.desc || '';
        // Force CSS re-animation by replacing the element content
        this.elements.stepInfo.innerHTML = `
            <div class="step-info-content">
                <span class="step-counter">Step ${stepNum} / ${total}</span>
                <span class="step-description">${this.escapeHtml(desc)}</span>
            </div>`;
    }

    // Update all visualizations
    updateAllVisualizations() {
        this.updateCallStack();
        this.updateHeap();
        this.updateMicrotaskQueue();
        this.updateMacrotaskQueue();
        this.updateConsoleOutput();
    }

    updateCallStack() {
        if (this.callStack.length === 0) {
            this.elements.callStack.innerHTML = '<div class="stack-empty">Empty</div>';
        } else {
            const stackHtml = this.callStack.map(func =>
                `<div class="stack-frame">${this.escapeHtml(func)}()</div>`
            ).join('');
            this.elements.callStack.innerHTML = stackHtml;
        }
    }

    updateHeap() {
        if (this.heap.size === 0) {
            this.elements.heap.innerHTML = '<div class="heap-empty">No variables</div>';
        } else {
            const heapHtml = Array.from(this.heap.entries()).map(([key, data]) => {
                const typeClass = `heap-${data.type}`;
                const escapedKey = this.escapeHtml(String(key));
                const escapedValue = this.escapeHtml(String(data.value));
                return `<div class="heap-object ${typeClass}" title="${escapedKey}: ${escapedValue}">
                    <div class="heap-name">${escapedKey}</div>
                    <div class="heap-value">${escapedValue}</div>
                </div>`;
            }).join('');
            this.elements.heap.innerHTML = heapHtml;
        }
    }

    updateMicrotaskQueue() {
        if (this.microtaskQueue.length === 0) {
            this.elements.microtaskQueue.innerHTML = '<div class="queue-empty">Empty</div>';
        } else {
            const queueHtml = this.microtaskQueue.map(task =>
                `<div class="task-item microtask">${this.escapeHtml(task)}</div>`
            ).join('');
            this.elements.microtaskQueue.innerHTML = queueHtml;
        }
    }

    updateMacrotaskQueue() {
        if (this.macrotaskQueue.length === 0) {
            this.elements.macrotaskQueue.innerHTML = '<div class="queue-empty">Empty</div>';
        } else {
            const queueHtml = this.macrotaskQueue.map(task =>
                `<div class="task-item macrotask">${this.escapeHtml(task)}</div>`
            ).join('');
            this.elements.macrotaskQueue.innerHTML = queueHtml;
        }
    }

    updateConsoleOutput() {
        if (this.consoleOutputs.length === 0) {
            this.elements.consoleOutput.innerHTML = '<div class="console-empty">No output yet...</div>';
        } else {
            const outputHtml = this.consoleOutputs.map(output =>
                `<div class="console-line log">${this.escapeHtml(output)}</div>`
            ).join('');
            this.elements.consoleOutput.innerHTML = outputHtml;
            this.elements.consoleOutput.scrollTop = this.elements.consoleOutput.scrollHeight;
        }
    }
}

// Initialize the visualizer when the DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    console.log('DOM loaded, creating visualizer...');
    try {
        new JavaScriptExecutionVisualizer();
    } catch (error) {
        console.error('Error creating visualizer:', error);
        // Show error to user
        document.body.innerHTML = `
            <div style="color: red; padding: 2rem; font-family: Arial;">
                <h2>Error loading visualizer</h2>
                <p>${error.message}</p>
                <p>Check the browser console for more details.</p>
            </div>
        `;
    }
});