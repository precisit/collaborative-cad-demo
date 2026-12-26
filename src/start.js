// The start of the page as steps with names, so that a start that stands still can be seen, and told: "it stopped at step 3 of 5".
// Plain, tested without a browser.

const STEPS = { load: 'loading the CAD program', start: 'starting the CAD program', graphics: 'preparing the graphics', empty: 'opening an empty part', part: 'opening the part' };
/** So many seconds without any news are too many. Translating the graphics programs brings no news before the end. */
const PATIENCE = 30, FOR_GRAPHICS = 120, AFTER_ERROR = 5;

export class Start {
  constructor() { Object.assign(this, { main: 'load', graphics: 0, long: false, quiet: 0, error: null, over: false }); }
  /** The graphics are prepared beside the rest, and the rest waits for them. `long`: for a second or more, so not a word about it on most visits. */
  get step() { return this.graphics ? 'graphics' : this.main; }
  /** A step has begun, or there is news from it. */
  at(step = this.main) { if (step !== this.main) this.error = null; this.main = step; this.quiet = 0; }
  /** So many graphics programs are still being prepared. */
  preparing(n) { if (n !== this.graphics) this.quiet = 0; if (!n) this.long = false; this.graphics = n; }
  /** Something went wrong; perhaps the start goes on all the same. */
  trouble(text) { if (this.quiet < Infinity && !/^ResizeObserver loop/.test(text)) this.error = String(text).replace(/^Uncaught /, ''); }     // that one is a browser's remark, not a fault
  /** It does not go on. */
  stop(text) { this.error = String(text); this.quiet = Infinity; }
  /** Once a second, while somebody can see the page: a browser lets a hidden page draw nothing, so its start may well stand still. */
  second() { if (this.over) return; this.quiet++; if (this.graphics) this.long = true; }
  get stands() { return !this.over && this.quiet >= (this.step === 'graphics' ? FOR_GRAPHICS : this.error ? AFTER_ERROR : PATIENCE); }
  /** What to say when it stands still. */
  get message() {
    const names = Object.keys(STEPS), where = `step ${names.indexOf(this.step) + 1} of ${names.length}, ${STEPS[this.step]}`;
    return this.error ? `The CAD program did not start. It stopped at ${where}: ${this.error.replace(/\.$/, '')}.` : `This takes longer than it should. It is at ${where}.`;
  }
}
