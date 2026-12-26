// What the CAD program needs from this page to start in Safari on a first visit.
//
// It sets up some seventy graphics programs at once. The first time, WebKit translates them one after the other, in a process of its
// own: 40 to 60 seconds on a fast laptop (macOS 27.3, measured in December 2026). Until that is done, everything the page asks that process waits, and after 15 seconds
// WebKit gives up and answers with nothing: an empty buffer, for example, on which the CAD program ends without a word. On the next
// visit the translations are there, so it works.
//
// WebKit has a second way to set up a graphics program, `create…PipelineAsync`: it works on several at a time (10 seconds for all)
// and keeps nobody waiting. The CAD program gets a stand-in at once, and draws its first picture when the real ones are there.
// This is for the start only: what is set up later is one program or two, and is wanted at once.

/** A graphics program that is being made. Asked for before it is ready, it is made on the spot. */
class StandIn {
  constructor(make) { this.make = make; this.ready = null; }
  get real() { return (this.ready ??= this.make()); }
  get label() { return this.real.label; }
  getBindGroupLayout(i) { return this.real.getBindGroupLayout(i); }
}

/**
 * `scope`: the window the CAD program runs in. `tell(n)`: n programs are still being made; 0 when all are there.
 * Returns false where there is nothing to do.
 */
export function prepareInTheBackground(scope = globalThis, tell = () => {}) {
  const { GPUDevice, ResizeObserver } = scope, device = GPUDevice?.prototype;
  if (!device?.createRenderPipelineAsync) return false;
  let open = 0, begun = false, drawn = false;                              // drawn: a frame has gone by since the first program was asked for

  for (const kind of ['createRenderPipeline', 'createComputePipeline']) {
    const make = device[kind], begin = device[kind + 'Async'];
    device[kind] = function (d) {
      if (drawn) return make.call(this, d);
      const program = new StandIn(() => make.call(this, d));
      begun = true; open++; tell(open);
      // One that cannot be made is left to the usual way, which reports the mistake where the CAD program expects it.
      begin.call(this, d).then((real) => { program.ready ??= real; }, () => {}).then(() => { open--; tell(open); if (!open) setTimeout(goOn); });
      return program;
    };
  }
  for (const encoder of ['GPURenderPassEncoder', 'GPURenderBundleEncoder', 'GPUComputePassEncoder']) {
    const at = scope[encoder]?.prototype, set = at?.setPipeline;
    if (set) at.setPipeline = function (program) { return set.call(this, program instanceof StandIn ? program.real : program); };
  }

  // Until then no picture is drawn and no new size reported: both would ask, and wait.
  const frame = scope.requestAnimationFrame.bind(scope), cancel = scope.cancelAnimationFrame.bind(scope);
  const asked = new Map(), held = new Map(), sizes = new Map(); let last = 0;
  const ask = (n, f) => asked.set(n, frame((time) => { asked.delete(n); if (open) held.set(n, f); else { drawn ||= begun; f(time); } }));
  scope.requestAnimationFrame = (f) => { const n = ++last; if (open) held.set(n, f); else ask(n, f); return n; };
  scope.cancelAnimationFrame = (n) => { held.delete(n); if (asked.has(n)) { cancel(asked.get(n)); asked.delete(n); } };
  if (ResizeObserver) scope.ResizeObserver = class extends ResizeObserver {
    constructor(f) { super((entries, me) => { if (open) sizes.set(me, () => f(entries, me)); else f(entries, me); }); }
    disconnect() { sizes.delete(this); super.disconnect(); }
  };
  function goOn() {
    if (open) return;
    for (const [me, say] of [...sizes]) { sizes.delete(me); say(); }
    for (const [n, f] of [...held].sort(([a], [b]) => a - b)) { held.delete(n); ask(n, f); }
  }
  return true;
}
