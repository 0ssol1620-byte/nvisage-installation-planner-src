// Publish dist/ to the gh-pages branch of the public site repository (GitHub Pages, "Deploy from a branch").
// DL-46: the source repository (`origin`) is private; the public repository holds only the built site,
// pushed as a single commit each time, so no source, docs or history are published.
// Usage: npm run deploy   — runs the full build (type check + private-asset gate) first.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
// npm is a .cmd shim on Windows (needs a shell); git is run directly so arguments with spaces stay intact
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: cmd === 'npm' && process.platform === 'win32' });
const out = (cmd, args) => execFileSync(cmd, args, { cwd: root }).toString().trim();

run('npm', ['run', 'build']);
const remote = 'https://github.com/0ssol1620-byte/nvisage-installation-planner.git';
const rev = out('git', ['rev-parse', '--short', 'HEAD']);
const dir = mkdtempSync(join(tmpdir(), 'nvisage-pages-'));
try {
  cpSync(join(root, 'dist'), dir, { recursive: true });
  writeFileSync(join(dir, '.nojekyll'), '');
  // the public site repository states the same terms as the source (all rights reserved)
  cpSync(join(root, 'LICENSE'), join(dir, 'LICENSE'));
  run('git', ['init', '-q', '-b', 'gh-pages'], dir);
  run('git', ['add', '-A'], dir);
  run('git', ['-c', `user.name=${out('git', ['config', 'user.name'])}`, '-c', `user.email=${out('git', ['config', 'user.email'])}`, 'commit', '-q', '-m', `Deploy ${rev}`], dir);
  run('git', ['push', '-f', remote, 'gh-pages'], dir);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('✓ deployed to gh-pages');
