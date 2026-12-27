import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scratchDirs } from './__fixtures__/scratch-dir.js';
import { packageRoot } from './core.js';

const scratch = scratchDirs();

const CLAUDE = join(packageRoot(), 'claude');
const withoutGit = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

/** Run one pack hook as Claude Code does: the payload on stdin, the decision on stdout. */
function hook(file: string, payload: unknown, env: Record<string, string> = {}): string {
  const r = spawnSync(process.execPath, [join(CLAUDE, file)], { input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, ...env } });
  expect(r.status).toBe(0);
  return r.stdout;
}

const decision = (out: string): string | undefined => (out ? (JSON.parse(out) as { hookSpecificOutput: { permissionDecision: string } }).hookSpecificOutput.permissionDecision : undefined);

/** A repo with a commitlint config, a stand-in commitlint CLI (rejects scope zzz) and the provedone station. */
const repo = (): string => {
  const dir = scratch('hookset-commitmsg-');
  mkdirSync(join(dir, 'node_modules/@commitlint/cli'), { recursive: true });
  writeFileSync(
    join(dir, 'node_modules/@commitlint/cli/cli.js'),
    'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const bad=/^\\w+\\(zzz\\)/.test(s);if(bad)console.log("\\u2716 scope must be one of [ci] [scope-enum]");process.exit(bad?1:0)})',
  );
  writeFileSync(join(dir, 'commitlint.config.mjs'), 'export default {};\n');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { 'hook:provedone': 'provedone gate' } }));
  return dir;
};
const ask = (command: string, dir: string): string =>
  hook('guard-bash.mjs', { tool_name: 'Bash', tool_input: { command, run_in_background: true } }, { CLAUDE_PROJECT_DIR: dir });

describe('the pack as consumers lint it', () => {
  // Consumers vendor these files byte for byte (`hookset check` fails on any change), so a lint error in one
  // cannot be fixed where it is reported. agents' oxlint (unicorn/prefer-string-starts-ends-with) rejected
  // `/^Merge /.test(…)` in guard-bash 1.4.1: a regex that is only an anchored literal is startsWith/endsWith.
  const ANCHORED_LITERAL = /\/\^[\w :-]+\/[a-z]*\.test\(|\/[\w :-]+\$\/[a-z]*\.test\(/u;
  it.each(['guard-bash.mjs', 'stop-after-3.mjs', 'verify-before-stop.mjs', 'worktree-sweep.mjs', 'format-on-edit.mjs'])(
    '%s tests no anchored literal with a regex',
    (file) => {
      const hits = readFileSync(join(CLAUDE, file), 'utf8')
        .split('\n')
        .flatMap((line, i) => (ANCHORED_LITERAL.test(line) ? [`${file}:${String(i + 1)}: ${line.trim()}`] : []));
      expect(hits).toEqual([]);
    },
  );

  // serverless denies oxlint's correctness, suspicious and perf categories over its whole tree, vendored
  // hooks included; guard-bash 1.7.0 failed it twice (consistent-function-scoping, prefer-set-has).
  it('passes oxlint with the categories consumers deny', () => {
    const bin = join(dirname(createRequire(import.meta.url).resolve('oxlint/package.json')), 'bin/oxlint');
    const args = ['--disable-nested-config', '--deny=correctness', '--deny=suspicious', '--deny=perf', '--format=unix', CLAUDE];
    // Run outside the repo: from here oxlint picks up our own root config, which ignores the pack.
    const r = spawnSync(process.execPath, [bin, ...args], { cwd: tmpdir(), encoding: 'utf8' });
    expect(r.stdout.split('\n').filter((line) => line.includes('[Error/'))).toEqual([]);
    expect(r.status).toBe(0);
  });
});

describe('guard-bash', () => {
  it('passes its own deny, allow and ask cases', () => {
    const r = spawnSync(process.execPath, [join(CLAUDE, 'guard-bash.mjs'), '--self-test'], { encoding: 'utf8' });
    expect(r.stdout).toMatch(/^ok: \d+ denied, \d+ allowed, \d+ asked, \d+ timed, \d+ edits, \d+ messages\n$/);
    expect(r.status).toBe(0);
  });

  it.each([
    ['git push --no-verify', 'deny'],
    ['LEFTHOOK=0 git push', 'deny'],
    ['git config core.hooksPath .nohooks', 'deny'],
    ['npm publish', 'ask'],
    ['git push origin main', undefined],
  ])('answers %s with %s', (command, want) => {
    expect(decision(hook('guard-bash.mjs', { tool_name: 'Bash', tool_input: { command, timeout: 600000 } }))).toBe(want);
  });

  it.each([
    [{}, 'deny'],
    [{ timeout: 120000 }, 'deny'],
    [{ timeout: 600000 }, undefined],
    [{ run_in_background: true }, undefined],
  ])('answers a foreground git push with %o by %s: its hooks outlive the default timeout', (input, want) => {
    const out = hook('guard-bash.mjs', { tool_name: 'Bash', tool_input: { command: 'git push -u origin x', ...input } });
    expect(decision(out)).toBe(want);
    if (want) expect(out).toContain('timeout: 600000');
  });

  describe('a commit message the commit-msg stations would reject', () => {
    it.each([
      ['git commit -m "feat(zzz): x\n\nVerified-by: t -> exit 0"', 'scope must be one of'],
      ['git commit -m "feat(ci): x"', 'Verified-by'],
    ])('denies %s, naming the fix', (command, fix) => {
      const out = ask(command, repo());
      expect(decision(out)).toBe('deny');
      expect(out).toContain(fix);
    });

    it('leaves a valid message, an interactive commit and a repo without commitlint alone', () => {
      const dir = repo();
      expect(ask('git commit -m "feat(ci): x\n\nVerified-by: t -> exit 0"', dir)).toBe('');
      expect(ask('git commit', dir)).toBe('');
      expect(ask('git commit -m "feat(zzz): x"', scratch('hookset-nolint-'))).toBe('');
    });
  });

  it("asks before a command the repo lists and denies an edit under a frozen glob, from the repo's hookset.json", () => {
    const dir = scratch('hookset-claude-');
      mkdirSync(join(dir, '.claude'));
      writeFileSync(join(dir, '.claude/hookset.json'), JSON.stringify({ ask: ['vercel deploy --prod'], frozen: ['content/**/*.md', 'sdlc/baseline/*.json'] }));
      const env = { CLAUDE_PROJECT_DIR: dir };
      const listed = hook('guard-bash.mjs', { tool_input: { command: 'npx vercel deploy --prod' } }, env);
      expect(decision(listed)).toBe('ask');
      // A repo-listed phrase says why it was listed, not that it publishes: `-- --force` on a sync is not a release.
      expect(listed).toContain('.claude/hookset.json');
      expect(listed).not.toContain('publishes or deploys');
      expect(decision(hook('guard-bash.mjs', { tool_input: { file_path: join(dir, 'content/a/b.md') } }, env))).toBe('deny');
      expect(decision(hook('guard-bash.mjs', { tool_input: { file_path: 'sdlc/baseline/unscored.json' } }, env))).toBe('deny');
      expect(decision(hook('guard-bash.mjs', { tool_input: { file_path: join(dir, 'content/a/b.ts') } }, env))).toBeUndefined();
      // Dot segments cannot step around a frozen glob, given absolute or relative.
      expect(decision(hook('guard-bash.mjs', { tool_input: { file_path: `${dir}/content/../content/a/b.md` } }, env))).toBe('deny');
      expect(decision(hook('guard-bash.mjs', { tool_input: { file_path: './docs/../sdlc/baseline/unscored.json' } }, env))).toBe('deny');
  });

  it('denies an edit under a frozen glob when the paths come with Windows backslashes', () => {
    // A backslash in a directory name stands in for a Windows path on POSIX; Windows reads it as two folders.
    const dir = join(scratch('hookset-claude-'), 'win\\proj');
    mkdirSync(join(dir, '.claude'), { recursive: true });
    writeFileSync(join(dir, '.claude/hookset.json'), JSON.stringify({ frozen: ['content/**/*.md'] }));
    const file = `${dir}\\content\\a\\b.md`;
    expect(decision(hook('guard-bash.mjs', { tool_input: { file_path: file } }, { CLAUDE_PROJECT_DIR: dir }))).toBe('deny');
  });

  it("denies an edit to a generated file and names the command that writes it, from the repo's hookset.json", () => {
    const dir = scratch('hookset-claude-');
    mkdirSync(join(dir, '.claude'));
    writeFileSync(join(dir, '.claude/hookset.json'), JSON.stringify({ generated: { 'public/r/**': 'npm run registry:build' } }));
    const env = { CLAUDE_PROJECT_DIR: dir };
    const out = hook('guard-bash.mjs', { tool_input: { file_path: join(dir, 'public/r/button.json') } }, env);
    expect(decision(out)).toBe('deny');
    expect(out).toContain('npm run registry:build');
    expect(decision(hook('guard-bash.mjs', { tool_input: { file_path: join(dir, 'src/button.tsx') } }, env))).toBeUndefined();
  });

  it('has no opinion on a payload it cannot read', () => {
    expect(hook('guard-bash.mjs', 'not json')).toBe('');
  });
});

describe('stop-after-3', () => {
  it('passes its own cases', () => {
    const r = spawnSync(process.execPath, [join(CLAUDE, 'stop-after-3.mjs'), '--self-test'], { encoding: 'utf8' });
    expect(r.stdout).toMatch(/^ok: \d+ counted, \d+ ignored, stop on 3\n$/);
  });

  it('ends the turn on the third failed test run in a session, and not before', () => {
    const session = `vitest-${String(process.pid)}-${String(Date.now())}`;
    const fail = { session_id: session, hook_event_name: 'PostToolUseFailure', tool_input: { command: 'npx vitest run' } };
    expect(hook('stop-after-3.mjs', fail)).toBe('');
    expect(hook('stop-after-3.mjs', { ...fail, hook_event_name: 'PostToolUse', tool_response: { exitCode: 1 } })).toBe('');
    const third = JSON.parse(hook('stop-after-3.mjs', fail)) as { continue: boolean; stopReason: string };
    expect(third.continue).toBe(false);
    expect(third.stopReason).toMatch(/failed 3 times in a row/);
    expect(hook('stop-after-3.mjs', fail)).toBe('');
  });

  it('keeps the count through an interrupted run: only a completed pass resets it', () => {
    const session = `vitest-int-${String(process.pid)}-${String(Date.now())}`;
    const fail = { session_id: session, hook_event_name: 'PostToolUseFailure', tool_input: { command: 'npx vitest run' } };
    hook('stop-after-3.mjs', fail);
    hook('stop-after-3.mjs', fail);
    expect(hook('stop-after-3.mjs', { ...fail, hook_event_name: 'PostToolUse', tool_response: { interrupted: true } })).toBe('');
    const third = JSON.parse(hook('stop-after-3.mjs', fail)) as { continue: boolean };
    expect(third.continue).toBe(false);
  });

  it('ignores commands that are not test runs, and payloads with no command', () => {
    expect(hook('stop-after-3.mjs', { session_id: 'x', hook_event_name: 'PostToolUseFailure', tool_input: { command: 'npm run build' } })).toBe('');
    expect(hook('stop-after-3.mjs', { session_id: 'x', tool_input: {} })).toBe('');
  });
});

describe('verify-before-stop', () => {
  it('passes its own cases', () => {
    const r = spawnSync(process.execPath, [join(CLAUDE, 'verify-before-stop.mjs'), '--self-test'], { encoding: 'utf8' });
    expect(r.stdout).toBe('ok: 24 cases\n');
  });

  it('sends a turn back once when code changed after the last passing test run, and lets it end after a pass', () => {
    const dir = scratch('hookset-vbs-');
    const git = (...args: string[]): void => void spawnSync('git', args, { cwd: dir, env: withoutGit() });
    git('init', '-q');
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'root');
    const session = `vitest-vbs-${String(process.pid)}-${String(Date.now())}`;
    const stop = { session_id: session, hook_event_name: 'Stop', cwd: dir, stop_hook_active: false };
    expect(hook('verify-before-stop.mjs', stop)).toBe('');
    writeFileSync(join(dir, 'a.ts'), 'export const a = 1;\n');
    // Written by another session or a generator: not this session's to verify.
    expect(hook('verify-before-stop.mjs', stop)).toBe('');
    hook('verify-before-stop.mjs', { session_id: session, hook_event_name: 'PostToolUse', cwd: dir, tool_name: 'Write', tool_input: { file_path: join(dir, 'a.ts') } });
    const back = JSON.parse(hook('verify-before-stop.mjs', stop)) as { decision: string; reason: string };
    expect(back.decision).toBe('block');
    expect(back.reason).toContain('a.ts');
    // The second stop of the same turn always ends it.
    expect(hook('verify-before-stop.mjs', { ...stop, stop_hook_active: true })).toBe('');
    const ran = { session_id: session, hook_event_name: 'PostToolUse', cwd: dir, tool_input: { command: 'npx vitest run' } };
    expect(hook('verify-before-stop.mjs', { ...ran, tool_response: { exitCode: 1 } })).toBe('');
    expect(hook('verify-before-stop.mjs', stop)).not.toBe('');
    // A background launch returns before its tests finish, so it proves nothing.
    expect(hook('verify-before-stop.mjs', { ...ran, tool_input: { command: 'npx vitest run', run_in_background: true }, tool_response: { exitCode: 0 } })).toBe('');
    expect(hook('verify-before-stop.mjs', stop)).not.toBe('');
    expect(hook('verify-before-stop.mjs', { ...ran, tool_response: { exitCode: 0 } })).toBe('');
    expect(hook('verify-before-stop.mjs', stop)).toBe('');
  });

  it('does not judge docs, or the globs the repo lists under verifyIgnore', () => {
    const dir = scratch('hookset-vbs-');
    spawnSync('git', ['init', '-q'], { cwd: dir, env: withoutGit() });
    mkdirSync(join(dir, '.claude'));
    writeFileSync(join(dir, '.claude/hookset.json'), JSON.stringify({ verifyIgnore: ['.claude/**', 'fixtures/**'] }));
    mkdirSync(join(dir, 'fixtures'));
    writeFileSync(join(dir, 'fixtures/x.json'), '{}');
    writeFileSync(join(dir, 'README.md'), '# x\n');
    const stop = { session_id: `vitest-vbs-ign-${String(process.pid)}`, hook_event_name: 'Stop', cwd: dir };
    expect(hook('verify-before-stop.mjs', stop, { CLAUDE_PROJECT_DIR: dir })).toBe('');
  });
});

describe('worktree-sweep', () => {
  it('passes its own cases', () => {
    const r = spawnSync(process.execPath, [join(CLAUDE, 'worktree-sweep.mjs'), '--self-test'], { encoding: 'utf8' });
    expect(r.stdout).toBe('ok: 13 cases\n');
    expect(r.status).toBe(0);
  });

  it('starts nothing without hookset installed, when off, or on any other event, and sweeps at most once a day', () => {
    const dir = scratch('hookset-sweep-');
    const state = scratch('hookset-sweep-state-');
    const stamp = join(state, 'hookset-worktree-sweep', `${createHash('sha256').update(dir).digest('hex').slice(0, 16)}.json`);
    const env = { CLAUDE_PROJECT_DIR: dir, HOOKSET_WORKTREE_SWEEP_DIR: state };
    expect(hook('worktree-sweep.mjs', { hook_event_name: 'SessionStart' }, env)).toBe('');
    expect(existsSync(stamp)).toBe(false);
    mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
    // A stand-in bin that records the arguments it was started with.
    const bin = join(dir, 'node_modules', '.bin', 'hookset');
    writeFileSync(bin, `#!/bin/sh\necho "$@" > "${join(dir, 'ran')}"\n`, { mode: 0o755 });
    // What npm links on Windows, where the hook looks for hookset.cmd.
    writeFileSync(`${bin}.cmd`, `@echo %* > "${join(dir, 'ran')}"\r\n`);
    expect(hook('worktree-sweep.mjs', { hook_event_name: 'PreToolUse' }, env)).toBe('');
    expect(hook('worktree-sweep.mjs', { hook_event_name: 'SessionStart' }, { ...env, HOOKSET_WORKTREES: '0' })).toBe('');
    expect(hook('worktree-sweep.mjs', 'not json', env)).toBe('');
    expect(existsSync(stamp)).toBe(false);
    expect(hook('worktree-sweep.mjs', { hook_event_name: 'SessionStart' }, { ...env, HOOKSET_WORKTREES_OLDER_THAN: '7' })).toBe('');
    expect(JSON.parse(readFileSync(stamp, 'utf8'))).toMatchObject({ args: ['worktrees', '--prune', '--json', '--older-than', '7'] });
    const first = readFileSync(stamp, 'utf8');
    expect(hook('worktree-sweep.mjs', { hook_event_name: 'SessionStart' }, env)).toBe('');
    expect(readFileSync(stamp, 'utf8')).toBe(first);
  });
});

/** A repo with a stand-in prettier that rewrites the file it is given to `formatted`. */
const formatRepo = (pkg: unknown): string => {
  const dir = scratch('hookset-format-');
  mkdirSync(join(dir, 'node_modules/.bin'), { recursive: true });
  const bin = join(dir, 'node_modules/.bin/prettier');
  writeFileSync(bin, `#!${process.execPath}\nrequire("node:fs").writeFileSync(process.argv.at(-1), "formatted\\n");\n`);
  chmodSync(bin, 0o755);
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg));
  writeFileSync(join(dir, 'a.ts'), 'const  a=1\n');
  return dir;
};
const edit = (dir: string, env: Record<string, string> = {}, event = 'PostToolUse'): string =>
  hook('format-on-edit.mjs', { hook_event_name: event, cwd: dir, tool_name: 'Edit', tool_input: { file_path: join(dir, 'a.ts') } }, { CLAUDE_PROJECT_DIR: dir, ...env });

describe('format-on-edit', () => {
  it('passes its own cases', () => {
    const r = spawnSync(process.execPath, [join(CLAUDE, 'format-on-edit.mjs'), '--self-test'], { encoding: 'utf8' });
    expect(r.stdout).toBe('ok: 16 cases\n');
  });

  it.skipIf(process.platform === 'win32')('formats the edited file in a repo that checks prettier, silently', () => {
    const dir = formatRepo({ scripts: { 'format:check': 'prettier --check .' } });
    expect(edit(dir)).toBe('');
    expect(readFileSync(join(dir, 'a.ts'), 'utf8')).toBe('formatted\n');
  });

  it.skipIf(process.platform === 'win32')('leaves a repo alone that only has prettier installed, or turned it off, or on a failed edit', () => {
    const installed = formatRepo({ devDependencies: { prettier: '3' } });
    edit(installed);
    expect(readFileSync(join(installed, 'a.ts'), 'utf8')).toBe('const  a=1\n');
    const off = formatRepo({ prettier: {} });
    edit(off, { HOOKSET_FORMAT: '0' });
    edit(off, {}, 'PostToolUseFailure');
    expect(readFileSync(join(off, 'a.ts'), 'utf8')).toBe('const  a=1\n');
  });
});
