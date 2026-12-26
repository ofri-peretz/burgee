import { PassThrough } from 'node:stream';

import { editor } from 'caique/editor';
import { manualClock } from 'flagstaff/loop';
import { type Component, register as registerFlagstaff } from 'flagstaff/plugin';
import { describe, expect, it, vi } from 'vitest';

import { type Layout } from './layout.js';
import { register } from './plugin.js';
import { processRuntime, type Runtime } from './runtime.js';
import { open, ScreenError, type ScreenOptions } from './screen.js';

/** Every spec a screen registers an exit handler with: the real `onExit`, read on the way through. */
const exits = vi.hoisted((): unknown[] => []);
vi.mock('closeout', async (importOriginal) => {
  const real = await importOriginal<typeof import('closeout')>();
  return { ...real, onExit: (handler: Parameters<typeof real.onExit>[0], spec?: Parameters<typeof real.onExit>[1]) => (exits.push(spec), real.onExit(handler, spec)) };
});

const ESC = '\u001B';
const SYNC = `${ESC}[?2026h`;
const ALT_ON = `${ESC}[?1049h`;
const ALT_OFF = `${ESC}[?1049l`;
const HIDE = `${ESC}[?25l`;
const SHOW = `${ESC}[?25h`;

const text: Component<string> = { name: 'text', static: (s) => s };
const spinner: Component<string> = { name: 'spin', static: (s) => `✔ ${s}`, frame: (t, s) => `${['|', '/'][Math.floor(t / 100) % 2]} ${s}`, interval: 100 };

const nothing = (): void => undefined;

/**
 * Just enough of a terminal to read back what a screen left behind: the lines a person would
 * see, scrollback included, after replaying every byte written. It understands the sequences
 * flagstaff's frame writer and closeout emit (cursor moves, erases, save and restore) and
 * ignores modes and colour. It does not wrap: a frame is never wider than its terminal.
 */
function replay(bytes: string): string[] {
  const lines: string[] = [''];
  let row = 0;
  let col = 0;
  let saved = { row: 0, col: 0 };
  const put = (ch: string): void => {
    const line = (lines[row] ?? '').padEnd(col);
    lines[row] = line.slice(0, col) + ch + line.slice(col + 1);
    col += 1;
  };
  const tokens = bytes.matchAll(/\u001B\[([?\d;]*)([A-Za-z])|\u001B([78])|(\n)|(\r)|([^\u001B\n\r])/gu);
  for (const [, args = '', op, dec, nl, cr, ch] of tokens) {
    const n = Number.parseInt(args, 10) || 1;
    if (ch !== undefined) put(ch);
    else if (nl !== undefined) {
      row += 1;
      col = 0;
      lines[row] ??= '';
    } else if (cr !== undefined) col = 0;
    else if (dec === '7') saved = { row, col };
    else if (dec === '8') ({ row, col } = saved);
    else if (op === 'A') row = Math.max(0, row - n);
    else if (op === 'B') row += n;
    else if (op === 'G') col = n - 1;
    else if (op === 'K') lines[row] = '';
    else if (op === 'J') {
      lines[row] = (lines[row] ?? '').slice(0, col);
      lines.length = row + 1;
    }
  }
  return lines.map((line) => line.trimEnd());
}


const tree: Layout = { direction: 'column', parts: [{ size: 'fit', content: 'learn' }, { size: 'fit', content: 'tasks' }] };

function options(extra: Partial<ScreenOptions> = {}): ScreenOptions {
  return {
    layout: tree,
    panes: { learn: { component: text, state: 'read the docs', label: 'Learn' }, tasks: { component: text, state: '◻ install', label: 'Tasks' } },
    ...extra,
  };
}

interface Fake {
  rt: Runtime;
  out: string[];
  err: string[];
  stdin: PassThrough & { isTTY?: boolean; isRaw?: boolean; setRawMode?: (raw: boolean) => void };
  raw: boolean[];
  resize: () => void;
  clock: ReturnType<typeof manualClock>;
}

/** A world: a terminal or not, a stdin that can go raw or not, and an environment. */
function fake({ tty = true, raw = true, env = {} as Record<string, string> } = {}): Fake {
  const out: string[] = [];
  const err: string[] = [];
  const modes: boolean[] = [];
  const stdin = Object.assign(new PassThrough(), raw ? { isTTY: true, isRaw: false, setRawMode: (on: boolean) => void modes.push(on) } : {});
  let onResize = nothing;
  const clock = manualClock();
  const rt: Runtime = {
    env,
    isTTY: { stdout: tty },
    stdout: {
      write: (s: string) => out.push(s),
      isTTY: tty,
      columns: 20,
      rows: 6,
      // Only the event the screen asks for: a listener on any other name would never fire.
      on: (event: string, fn: () => void) => {
        if (event === 'resize') onResize = fn;
      },
      off: (event: string) => {
        if (event === 'resize') onResize = nothing;
      },
    },
    stderr: { write: (s: string) => err.push(s) },
    stdin,
    clock,
  };
  return { rt, out, err, stdin, raw: modes, resize: () => onResize(), clock };
}

const press = (f: Fake, bytes: string): void => void f.stdin.write(bytes);
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('R6 — the static session', () => {
  it('a pipe gets every pane under its label, in declared order, with no escape sequence at all', () => {
    const f = fake({ tty: false });
    const screen = open(f.rt, options());
    expect(screen.mode).toBe('pipe');
    expect(screen.interactive).toBe(false);
    screen.update('tasks', '◼ install');
    screen.close();
    const printed = f.out.join('');
    expect(printed).toBe('Learn\nread the docs\nTasks\n◻ install\n◼ install\n');
    expect(printed).not.toContain(ESC);
    expect(printed).not.toContain('\r');
  });

  it('a commit that repeats the last one prints again: each commit is news', () => {
    const f = fake({ tty: false });
    const screen = open(f.rt, options({ panes: {} }));
    screen.commit('same');
    screen.commit('same');
    expect(f.out.join('')).toBe('same\nsame\n');
  });

  it('committed text prints once, as it commits', () => {
    const f = fake({ tty: false });
    const screen = open(f.rt, options({ panes: {} }));
    screen.commit('one');
    screen.commit('two');
    screen.close();
    screen.close();
    expect(f.out.join('')).toBe('one\ntwo\n');
  });

  it('--json is NDJSON on stderr, one event per pane transition and per commit, and stdout stays empty', () => {
    const f = fake({ tty: true });
    const screen = open(f.rt, { ...options(), json: true });
    expect(screen.mode).toBe('json');
    screen.update('tasks', '◼ install');
    screen.commit('done');
    const events = f.err.join('').trim().split('\n').map((line) => JSON.parse(line) as unknown);
    expect(events).toContainEqual({ event: 'tasks', state: '◼ install' });
    screen.close();
    expect(events).toContainEqual({ event: 'commit', state: 'done' });
    const after = f.err.join('').trim().split('\n').map((line) => JSON.parse(line) as { event: string });
    expect(after.filter((e) => e.event === 'commit'), 'closing must not repeat the last commit').toHaveLength(1);
    expect(f.out).toEqual([]);
  });

  it('--json: each commit is its own event, not the log so far', () => {
    const f = fake({ tty: false });
    const screen = open(f.rt, { ...options({ panes: {} }), json: true });
    screen.commit('a');
    screen.commit('b');
    expect(f.err.join('')).toBe('{"event":"commit","state":"a"}\n{"event":"commit","state":"b"}\n');
  });

  it('--json: closing lowers each pane once, with its last state, and a second close says nothing', () => {
    const f = fake({ tty: false });
    const screen = open(f.rt, { ...options(), json: true });
    screen.update('tasks', '◼ install');
    f.err.length = 0;
    screen.close();
    expect(f.err.join('')).toBe('{"event":"learn","state":"read the docs"}\n{"event":"tasks","state":"◼ install"}\n');
    f.err.length = 0;
    screen.close();
    expect(f.err).toEqual([]);
  });

  it('a static session with no input line reads no stdin and leaves no rejection behind', async () => {
    const rejected: unknown[] = [];
    const listen = (reason: unknown): void => void rejected.push(reason);
    process.on('unhandledRejection', listen);
    try {
      open(fake({ tty: true, raw: true }).rt, { ...options(), json: true });
      // oxlint-disable-next-line truepass/no-fixed-sleep -- accepted when the rule was adopted; remove with the next edit here
      await new Promise((resolve) => setTimeout(resolve, 10));
    } finally {
      process.off('unhandledRejection', listen);
    }
    expect(rejected).toEqual([]);
  });

  it('accessible and ci are static too', () => {
    expect(open(fake({ env: { CLI_ACCESSIBLE: '1' } }).rt, options()).mode).toBe('accessible');
    expect(open(fake({ tty: false, env: { CI: 'true' } }).rt, options()).mode).toBe('ci');
  });

  it('R7 — a terminal whose stdin cannot go raw gets the static session, and never waits for a key', () => {
    const f = fake({ tty: true, raw: false });
    const screen = open(f.rt, options());
    expect(screen.interactive).toBe(false);
    expect(f.out.join('')).not.toContain(ESC);
    expect(f.stdin.listenerCount('keypress')).toBe(0);
  });

  it('dispatch is what a static session has instead of keys, and the program hears every action', () => {
    const heard: string[] = [];
    const screen = open(fake({ tty: false }).rt, options({ tabs: ['Status', 'Logs'], onAction: (a) => heard.push(a) }));
    screen.dispatch('tab.next');
    expect(screen.state.active).toBe(1);
    expect(heard).toEqual(['tab.next']);
  });

  it('updating a pane that does not exist throws instead of drawing nothing, live or not', () => {
    expect(() => open(fake({ tty: false }).rt, options()).update('nope', 1)).toThrow(/no pane named "nope"/u);
    const screen = open(fake().rt, options());
    expect(() => screen.update('nope', 1)).toThrow(/no pane named "nope"/u);
    screen.close();
  });

  it('R6 — a live-only pane (a hint line, a tab bar) is left out of the static projection, and updating it is a no-op', () => {
    const f = fake({ tty: false });
    const screen = open(f.rt, options({ panes: { hint: { component: text, state: '←→ switch tab', liveOnly: true }, body: { component: text, state: 'content' } } }));
    screen.update('hint', 'changed');
    screen.close();
    expect(f.out.join('')).toBe('content\n');
  });

  it('a pane with no label prints its projection alone', () => {
    const f = fake({ tty: false });
    open(f.rt, options({ panes: { bare: { component: text, state: 'just this' } } })).close();
    expect(f.out.join('')).toBe('just this\n');
  });
});

describe('R19 — inline, the default', () => {
  it('stays on the main screen, hides the cursor, and paints the live region in one synchronized write', () => {
    const f = fake();
    const screen = open(f.rt, options());
    expect(screen.interactive).toBe(true);
    const painted = f.out.join('');
    expect(painted).toContain(HIDE);
    expect(painted).toContain(SYNC);
    expect(painted).not.toContain(ALT_ON);
    expect(painted).toContain('read the docs');
    expect(f.raw).toEqual([true]);
    screen.close();
  });

  it('says its mode is tty', () => {
    const screen = open(fake().rt, options());
    expect(screen.mode).toBe('tty');
    screen.close();
  });

  it('registers every undo in closeout’s restore phase, which runs last on every exit path', () => {
    exits.length = 0;
    open(fake().rt, options({ screen: 'alternate' })).close();
    expect(exits.length).toBeGreaterThan(0);
    expect(new Set(exits.map((spec) => JSON.stringify(spec)))).toEqual(new Set([JSON.stringify({ phase: 'restore' })]));
  });

  it('a commit repaints the live region under it at once, before any update', () => {
    const f = fake();
    const screen = open(f.rt, options());
    f.out.length = 0;
    screen.commit('> hello');
    expect(f.out.join('').split('> hello')[1]).toContain('read the docs');
    screen.close();
  });

  it('an inline frame with nothing drawn is no rows, not an error and not a blank row', () => {
    const f = fake();
    const screen = open(f.rt, { layout: 'blank', panes: { blank: { component: text, state: '' } } });
    const empty = fake();
    open(empty.rt, { layout: { direction: 'column', parts: [] }, panes: {} }).close();
    screen.close();
    expect(f.out.join('')).toBe(empty.out.join(''));
  });

  it('two animated panes repaint at the shorter interval, and a static pane does not shorten it', () => {
    const fast: Component<string> = { name: 'fast', static: (s) => s, frame: (t, s) => `${String(t)} ${s}`, interval: 50 };
    const f = fake();
    const screen = open(f.rt, { layout: { direction: 'column', parts: [{ size: 1, content: 's' }, { size: 1, content: 'q' }] }, panes: { s: { component: spinner, state: 'slow' }, q: { component: fast, state: 'quick' } } });
    f.out.length = 0;
    f.clock.tick(50);
    expect(f.out.join('')).toContain('50 quick');
    screen.close();
    const g = fake();
    const one = open(g.rt, { layout: { direction: 'column', parts: [{ size: 1, content: 's' }, { size: 1, content: 't' }] }, panes: { s: { component: spinner, state: 'slow' }, t: { component: text, state: 'still' } } });
    g.out.length = 0;
    g.clock.tick(80);
    expect(g.out, 'the static pane’s 80 ms default is not the animated one’s 100').toEqual([]);
    one.close();
  });

  it('schedules nothing when no pane animates', () => {
    const f = fake();
    const schedule = vi.spyOn(f.rt.clock, 'schedule');
    open(f.rt, options()).close();
    expect(schedule).not.toHaveBeenCalled();
  });

  it('committed text is written once and never repainted; the live region is painted again under it', () => {
    const f = fake();
    const screen = open(f.rt, options());
    const opened = f.out.join('');
    f.out.length = 0;
    screen.commit('> hello');
    screen.update('tasks', '◼ install');
    screen.update('tasks', '◼ install, ◻ build');
    const after = f.out.join('');
    expect(after.split('> hello').length - 1).toBe(1);
    expect(after).toContain('◻ build');
    screen.close();
    // What the person sees, scrollback included: the commit took the live region's place,
    // once, and the region settled under it with its final state.
    expect(replay(opened + f.out.join(''))).toEqual(['> hello', 'read the docs', '◼ install, ◻ build', '']);
  });

  it('closing prints the final state once as its static projection, gives the cursor back and leaves raw mode', () => {
    const f = fake();
    const screen = open(f.rt, { ...options(), panes: { s: { component: spinner, state: 'build' } }, layout: { direction: 'column', parts: [{ size: 'fit', content: 's' }] } });
    f.out.length = 0;
    screen.close();
    screen.close();
    const out = f.out.join('');
    expect(out).toContain('✔ build');
    expect(out.endsWith(SHOW)).toBe(true);
    expect(f.raw).toEqual([true, false]);
  });

  it('an animated pane repaints on its own interval, and stops when the screen closes', () => {
    const f = fake();
    const screen = open(f.rt, { ...options(), panes: { s: { component: spinner, state: 'build' } }, layout: 's' });
    f.out.length = 0;
    f.clock.tick(100);
    expect(f.out.join('')).toContain('/ build');
    screen.close();
    f.out.length = 0;
    f.clock.tick(1000);
    expect(f.out).toEqual([]);
  });

  it('a resize lays out again at the new width', () => {
    const f = fake();
    const screen = open(f.rt, options());
    (f.rt.stdout as { columns: number }).columns = 8;
    f.out.length = 0;
    f.resize();
    expect(f.out.join('')).toContain('read th');
    expect(f.out.join('')).not.toContain('read the docs');
    screen.close();
  });

  it('stops listening for resizes when it closes', () => {
    const f = fake();
    open(f.rt, options()).close();
    f.out.length = 0;
    f.resize();
    expect(f.out).toEqual([]);
  });

  it('a stdout that cannot report resizes still opens and closes', () => {
    const f = fake();
    const { on: _on, off: _off, ...stdout } = f.rt.stdout;
    const screen = open({ ...f.rt, stdout }, options());
    expect(f.out.join('')).toContain('read the docs');
    expect(() => screen.close()).not.toThrow();
  });

  it("an animated pane's clock starts when the screen opens, not when the process did", () => {
    const f = fake();
    f.clock.tick(250);
    const screen = open(f.rt, { ...options(), panes: { s: { component: spinner, state: 'build' } }, layout: 's' });
    f.out.length = 0;
    f.clock.tick(100);
    expect(f.out.join('')).toContain('/ build');
    screen.close();
  });
});

describe('a terminal that does not report its size', () => {
  it('is drawn at 80 × 24, and an animated pane with no interval of its own repaints at flagstaff\'s 80 ms', () => {
    const f = fake();
    const stdout = f.rt.stdout as { columns?: number; rows?: number };
    delete stdout.columns;
    delete stdout.rows;
    const bare: Component<string> = { name: 'bare', static: (s) => s, frame: (t) => `t=${t}` };
    const screen = open(f.rt, { layout: { direction: 'column', parts: [{ size: 1, content: 'b' }] }, panes: { b: { component: bare, state: '' } }, screen: 'alternate' });
    f.out.length = 0;
    f.clock.tick(80);
    expect(f.out.join('')).toContain(`t=80${' '.repeat(76)}`);
    screen.close();
  });

  /**
   * A pseudo-terminal nobody gave a window size — `pty.fork()`, `docker run -t` before its first
   * resize, `script` on some systems — reports 0 × 0, and Node passes the zeros on as numbers.
   * `?? 80` let them through: the screen was laid out on no rows and drew nothing at all, found
   * driving the reference dashboard on a real pty (controlroom criterion 4). flagstaff's own
   * writer already reads a size of 0 as no size; the screen now does too.
   */
  it('reads a size of 0 as no size, and draws at 80 × 24', () => {
    const f = fake();
    Object.assign(f.rt.stdout, { columns: 0, rows: 0 });
    const bare: Component<string> = { name: 'bare', static: (s) => s, frame: (t) => `t=${t}` };
    const screen = open(f.rt, { layout: { direction: 'column', parts: [{ size: 1, content: 'b' }, { content: 'rest' }] }, panes: { b: { component: bare, state: '' }, rest: { component: text, state: 'below' } }, screen: 'alternate' });
    expect(replay(f.out.join('')).slice(-24)).toEqual(['t=0', 'below', ...Array.from({ length: 22 }, () => '')]);
    f.out.length = 0;
    f.clock.tick(80);
    expect(f.out.join('')).toContain(`t=80${' '.repeat(76)}`);
    expect(f.out.join(''), 'exactly 80 columns').not.toContain(`t=80${' '.repeat(77)}`);
    screen.close();
  });
});

describe('R4 — the alternate screen', () => {
  it('enters it, and on close leaves it and hands committed text to the main screen', () => {
    const f = fake();
    const screen = open(f.rt, options({ screen: 'alternate' }));
    expect(f.out.join('')).toContain(ALT_ON);
    screen.commit('kept for later');
    expect(f.out.join('')).not.toContain('kept for later');
    screen.close();
    const out = f.out.join('');
    expect(out.indexOf(ALT_OFF)).toBeGreaterThan(-1);
    expect(out.indexOf('kept for later')).toBeGreaterThan(out.indexOf(ALT_OFF));
  });

  it('hands each committed text to the main screen on a line of its own', () => {
    const f = fake();
    const screen = open(f.rt, options({ screen: 'alternate' }));
    screen.commit('one');
    screen.commit('two');
    f.out.length = 0;
    screen.close();
    expect(replay(f.out.join(''))).toEqual(['one', 'two', '']);
  });

  it('with nothing committed, closing leaves the main screen as it was', () => {
    const f = fake();
    const screen = open(f.rt, options({ screen: 'alternate' }));
    screen.close();
    expect(f.out.join('').split(ALT_OFF)[1]).toBe(SHOW);
  });
});

describe('keys — routed through the keymap, as data', () => {
  it('a bound key runs its action, repaints, and the program hears it', async () => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, options({ tabs: ['Status', 'Logs'], keymap: { right: 'tab.next' }, onAction: (a) => heard.push(a) }));
    press(f, `${ESC}[C`);
    press(f, 'x');
    await flush();
    expect(screen.state.active).toBe(1);
    expect(heard).toEqual(['tab.next']);
    screen.close();
  });

  it('the layout can be a function of the state, so a tab changes what is shown', async () => {
    const f = fake();
    const screen = open(f.rt, options({ tabs: ['Learn', 'Tasks'], keymap: { right: 'tab.next' }, layout: (s) => (s.active === 0 ? 'learn' : 'tasks') }));
    f.out.length = 0;
    press(f, `${ESC}[C`);
    await flush();
    expect(f.out.join('')).toContain('◻ install');
    screen.close();
  });

  it('a toggle collapses a pane out of the frame', async () => {
    const f = fake();
    const screen = open(f.rt, options({ keymap: { s: 'toggle:learn' } }));
    f.out.length = 0;
    press(f, 's');
    await flush();
    expect(screen.state.collapsed.has('learn')).toBe(true);
    expect(f.out.join('')).not.toContain('read the docs');
    screen.close();
  });

  it.each([['passed as an object', { right: 'tab.next' }], ['named', 'bare']] as const)('ctrl+c is quit in a keymap %s that does not bind it', async (_how, keymap) => {
    register({ name: 'ctrl-c-less', keymaps: { bare: { keys: { l: 'tab.next' } } } });
    const f = fake();
    const heard: string[] = [];
    open(f.rt, options({ keymap, onAction: (a) => heard.push(a) }));
    press(f, '\u0003');
    await flush();
    expect(heard).toEqual(['quit']);
  });

  it('ctrl+c is quit unless the keymap binds it: the screen closes and the terminal is restored', async () => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, options({ onAction: (a) => heard.push(a) }));
    press(f, '\u0003');
    await flush();
    expect(heard).toEqual(['quit']);
    expect(f.raw).toEqual([true, false]);
    screen.dispatch('tab.next');
    expect(heard).toEqual(['quit']);
  });
});

describe('R10 — registered keymaps and panes', () => {
  it('the default keymap is the registered one: arrows switch tabs with no keymap passed', async () => {
    const f = fake();
    const screen = open(f.rt, options({ tabs: ['A', 'B'] }));
    press(f, `${ESC}[C`);
    await flush();
    expect(screen.state.active).toBe(1);
    screen.close();
  });

  it('a keymap can be named, and a registered pane draws with the flagstaff component it names', async () => {
    registerFlagstaff({ name: 'demo-components', components: { shout: { static: (s: unknown) => String(s).toUpperCase() } } });
    register({ name: 'demo', keymaps: { vim: { keys: { l: 'tab.next' } } }, panes: { loud: { component: 'shout', label: 'Loud' } } });
    const f = fake({ tty: false });
    const screen = open(f.rt, { layout: 'x', tabs: ['A', 'B'], keymap: 'vim', panes: { x: { pane: 'loud', state: 'hi' } } });
    screen.close();
    expect(f.out.join('')).toBe('Loud\nHI\n');
    const g = fake();
    const live = open(g.rt, { layout: 'x', tabs: ['A', 'B'], keymap: 'vim', panes: { x: { pane: 'loud', state: 'hi' } } });
    press(g, 'l');
    await flush();
    expect(live.state.active).toBe(1);
    live.close();
  });

  it('a registered pane with no label prints its projection alone', () => {
    register({ name: 'demo2', panes: { plain: { component: 'shout' } } });
    const f = fake({ tty: false });
    open(f.rt, { layout: 'x', panes: { x: { pane: 'plain', state: 'hi' } } }).close();
    expect(f.out.join('')).toBe('HI\n');
  });

  it('names what is missing and how to provide it, as a ScreenError', () => {
    const rt = fake({ tty: false }).rt;
    const thrown = (o: ScreenOptions): unknown => {
      try {
        open(rt, o);
      } catch (error) {
        return error;
      }
      return undefined;
    };
    expect(thrown({ layout: 'x', keymap: 'nope', panes: {} })).toMatchObject({ name: 'ScreenError', fix: 'register a plugin with `keymaps: { … }`, or pass the keymap itself' });
    expect(thrown({ layout: 'x', panes: { x: { pane: 'nope', state: 0 } } })).toMatchObject({ fix: 'register a plugin with `panes: { … }`' });
    register({ name: 'demo4', panes: { ghost2: { component: 'never-registered' } } });
    const error = thrown({ layout: 'x', panes: { x: { pane: 'ghost2', state: 0 } } });
    expect(error).toBeInstanceOf(ScreenError);
    expect(error).toMatchObject({ fix: 'register the plugin that provides that component before opening the screen' });
  });

  it('a name nothing registered throws with a fix, for a keymap, a pane, and a pane whose component is missing', () => {
    const rt = fake({ tty: false }).rt;
    expect(() => open(rt, { layout: 'x', keymap: 'nope', panes: {} })).toThrow(/no keymap named "nope"/u);
    expect(() => open(rt, { layout: 'x', panes: { x: { pane: 'nope', state: 0 } } })).toThrow(/no pane named "nope"/u);
    register({ name: 'demo3', panes: { ghost: { component: 'never-registered' } } });
    expect(() => open(rt, { layout: 'x', panes: { x: { pane: 'ghost', state: 0 } } })).toThrow(/"never-registered", which flagstaff has not registered/u);
  });
});

/** A chat-shaped screen: a transcript over a prompt line, with Esc bound to the program's own `interrupt`. */
const chat = (heard: string[], extra: Partial<ScreenOptions> = {}): ScreenOptions => ({
  layout: { direction: 'column', parts: [{ size: 'fit', content: 'log' }, { size: 'fit', content: 'prompt' }] },
  panes: { log: { component: text, state: 'transcript' } },
  keymap: { escape: 'interrupt' },
  input: { editor: editor({ prompt: '> ' }), pane: 'prompt', onSubmit: (t) => heard.push(`submit:${t}`), onEnd: () => heard.push('end') },
  onAction: (a) => heard.push(a),
  ...extra,
});

describe('R20 — an input line inside a screen', () => {
  it('typing goes to the editor, Enter submits it to the program, and the line is drawn in its pane', async () => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, chat(heard));
    press(f, 'hi');
    await flush();
    expect(f.out.join('')).toContain('> hi');
    press(f, '\r');
    await flush();
    expect(heard).toEqual(['submit:hi']);
    screen.close();
  });

  it('Enter on an empty line still submits it: an event is never a key the keymap gets', async () => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, chat(heard, { keymap: { enter: 'enter-pressed' } }));
    press(f, '\r');
    await flush();
    expect(heard).toEqual(['submit:']);
    screen.close();
  });

  it.each([
    ['moves the cursor', 'a', `${ESC}[D`, { left: 'left-pressed' }],
    ['deletes forward, changing the text alone', 'ab', `${ESC}[D${ESC}[3~`, { delete: 'delete-pressed' }],
    ['steps back to a history entry the same as the line', 'x\rx', `${ESC}[A`, { up: 'up-pressed' }],
  ] as const)('a key that only %s is the editor’s, not the keymap’s', async (_name, typed, key, keymap) => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, chat(heard, { keymap }));
    press(f, typed);
    await flush();
    heard.length = 0;
    press(f, key);
    await flush();
    expect(heard).toEqual([]);
    screen.close();
  });

  it('a key that only moves the completion menu is the editor’s, not the keymap’s', async () => {
    const f = fake();
    const heard: string[] = [];
    const input = { editor: editor({ prompt: '> ', complete: () => ['abc', 'abd'] }), pane: 'prompt', onSubmit: (t: string) => heard.push(`submit:${t}`) };
    const screen = open(f.rt, chat(heard, { input, keymap: { down: 'down-pressed' } }));
    press(f, 'a');
    await flush();
    press(f, `${ESC}[B`);
    await flush();
    expect(heard).toEqual([]);
    expect(f.out.join('')).toContain('❯ abd');
    screen.close();
  });

  it('a paste in progress holds its text back, and a key inside it is text, not a binding', async () => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, chat(heard, { keymap: { a: 'a-pressed' } }));
    f.out.length = 0;
    press(f, `${ESC}[200~a`);
    await flush();
    expect(heard).toEqual([]);
    expect(f.out.join('')).not.toContain('> a');
    screen.close();
  });

  it('keys go to the editor when its pane is the focused one of several', async () => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, chat(heard, { focus: ['prompt', 'log'], keymap: { x: 'mark' } }));
    press(f, 'x');
    await flush();
    expect(heard).toEqual([]);
    expect(f.out.join('')).toContain('> x');
    screen.close();
  });

  it('draws a pasted entry of several rows on several rows', async () => {
    const f = fake();
    const screen = open(f.rt, chat([]));
    press(f, `${ESC}[200~one\ntwo${ESC}[201~`);
    await flush();
    const seen = replay(f.out.join(''));
    expect(seen.some((line) => line.endsWith('one'))).toBe(true);
    expect(seen.some((line) => line.trim() === 'two')).toBe(true);
    screen.close();
  });

  it('an input with no onEnd ends quietly', async () => {
    const rejected: unknown[] = [];
    const listen = (reason: unknown): void => void rejected.push(reason);
    process.on('unhandledRejection', listen);
    try {
      const { onEnd: _none, ...input } = chat([]).input!;
      open(fake({ tty: true, raw: true }).rt, { ...chat([]), input, json: true });
      // oxlint-disable-next-line truepass/no-fixed-sleep -- accepted when the rule was adopted; remove with the next edit here
      await new Promise((resolve) => setTimeout(resolve, 10));
    } finally {
      process.off('unhandledRejection', listen);
    }
    expect(rejected).toEqual([]);
  });

  it('a key the editor does not use falls through to the keymap: Esc reaches the program', async () => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, chat(heard));
    press(f, ESC);
    // A lone ESC is only a key once the escape timeout says no sequence follows it: caique's 50 ms,
    // not readline's 500. Waiting for the answer, not a fixed 600 ms, keeps the test at ~50 ms; a
    // mutation run executes it hundreds of times (97 runs, 58 s of burgee/controlroom's, 2026-10-30).
    await vi.waitFor(() => expect(heard).toEqual(['interrupt']), { timeout: 1000, interval: 5 });
    // One more escape timeout, so a second key the lone ESC should not have produced still shows.
    // oxlint-disable-next-line truepass/no-fixed-sleep -- accepted when the rule was adopted; remove with the next edit here
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(heard).toEqual(['interrupt']);
    screen.close();
  });

  it('ctrl+c in the editor quits the screen; bracketed paste is on while it is open and off after', async () => {
    const f = fake();
    const heard: string[] = [];
    open(f.rt, chat(heard));
    expect(f.out.join('')).toContain(`${ESC}[?2004h`);
    press(f, '\u0003');
    await flush();
    expect(heard).toEqual(['quit']);
    expect(f.out.join('')).toContain(`${ESC}[?2004l`);
  });

  it('when another pane has focus, keys go to the keymap and not to the editor', async () => {
    const f = fake();
    const heard: string[] = [];
    const screen = open(f.rt, chat(heard, { focus: ['log', 'prompt'], keymap: { x: 'mark' } }));
    press(f, 'x');
    await flush();
    expect(heard).toEqual(['mark']);
    screen.close();
  });

  it('outside a terminal, each piped stdin line is an entry, and the end of stdin is the end of input', async () => {
    const f = fake({ tty: false, raw: false });
    const heard: string[] = [];
    open(f.rt, chat(heard));
    f.stdin.end('first\nsecond\n');
    // oxlint-disable-next-line truepass/no-fixed-sleep -- accepted when the rule was adopted; remove with the next edit here
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(heard).toEqual(['submit:first', 'submit:second', 'end']);
    expect(f.out.join('')).not.toContain('> ');
  });

  it('R7 — a terminal stdin is never read by a static session: the input ends at once instead of waiting', async () => {
    const f = fake({ tty: true, raw: true });
    const heard: string[] = [];
    open(f.rt, { ...chat(heard), json: true });
    await flush();
    expect(heard).toEqual(['end']);
    expect(f.stdin.listenerCount('data')).toBe(0);
  });
});

describe('processRuntime', () => {
  it('is the real process, with the mode read when asked and a clock that schedules and cancels', () => {
    const rt = processRuntime();
    expect(rt.stdout).toBe(process.stdout);
    expect(rt.stdin).toBe(process.stdin);
    expect(rt.isTTY.stdout).toBe(process.stdout.isTTY);
    const fn = vi.fn();
    rt.clock.schedule(fn, 1_000_000)();
    expect(typeof rt.clock.now()).toBe('number');
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('controlroom-scroll-pane — the focused pane scrolls', () => {
  const tall = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`);
  const scrolling = (extra: Partial<ScreenOptions> = {}): ScreenOptions => ({ layout: 'log', panes: { log: { component: text, state: tall.join('\n') } }, focus: ['log'], ...extra });

  it('opens at its bottom, and the default keys move it: Home, PgDn with its `↓ N` hint, End', async () => {
    const f = fake();
    const screen = open(f.rt, scrolling());
    expect(f.out.join('')).toContain('line 200');
    press(f, `${ESC}[H`);
    await flush();
    expect(screen.state.scroll.get('log')).toBe(0);
    f.out.length = 0;
    press(f, `${ESC}[6~`);
    await flush();
    expect(screen.state.scroll.get('log')).toBe(6);
    expect(f.out.join('')).toContain('↓ 188');
    press(f, `${ESC}[F`);
    await flush();
    expect(screen.state.scroll.get('log')).toBe('end');
    screen.close();
  });

  it('R5 — a resize re-clamps the offset, and an offset the new size reaches follows the tail again', () => {
    const f = fake();
    const screen = open(f.rt, scrolling());
    screen.dispatch('scroll.up');
    expect(screen.state.scroll.get('log')).toBe(193);
    (f.rt.stdout as { rows: number }).rows = 4;
    f.resize();
    expect(screen.state.scroll.get('log')).toBe(193);
    (f.rt.stdout as { rows: number }).rows = 10;
    f.resize();
    expect(screen.state.scroll.get('log')).toBe('end');
    screen.close();
  });

  it('scrolls by what is drawn: an animated pane is measured by its frame, not its static projection', () => {
    const f = fake();
    const ticker: Component<string> = { name: 'ticker', static: () => 'done', frame: () => tall.join('\n') };
    const screen = open(f.rt, { layout: 'log', panes: { log: { component: ticker, state: '' } }, focus: ['log'] });
    screen.dispatch('scroll.top');
    expect(screen.state.scroll.get('log')).toBe(0);
    screen.close();
  });

  it('S3 — piped, the same screen prints all 200 lines, scrolled or not', () => {
    const f = fake({ tty: false });
    const screen = open(f.rt, scrolling());
    screen.dispatch('scroll.top');
    screen.close();
    expect(f.out.join('').trimEnd().split('\n')).toEqual(tall);
  });

  it('R6 — closing inline settles every line of the pane into scrollback, not the page it was on', () => {
    const f = fake();
    const screen = open(f.rt, scrolling());
    screen.dispatch('scroll.top');
    screen.close();
    expect(replay(f.out.join('')).filter((line) => line.startsWith('line '))).toEqual(tall);
  });
});
