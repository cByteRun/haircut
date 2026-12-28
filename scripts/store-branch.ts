/**
 * pnpm store:pull | store:push — keep the snapshot store on the `snapshots` branch of `origin`, for the hourly workflow.
 * The branch is one commit without history, replaced on every push, so the repository does not grow with each snapshot.
 * Pull replaces the local store; push refuses when the branch holds the same or a newer version.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { lockStore, storeDir } from '../server/storage/files.ts';
import type { Manifest } from '../server/storage/format.ts';

const branch = 'refs/heads/snapshots';
const git = (args: string[], env: NodeJS.ProcessEnv = {}) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } }).trim();
/** Commit of the branch, fetched, or null when the branch does not exist yet. */
function remote() {
  if (!git(['ls-remote', 'origin', branch])) return null;
  git(['fetch', '--quiet', '--depth=1', 'origin', branch]);
  return git(['rev-parse', 'FETCH_HEAD']);
}
const versionOf = (manifest: string) => (JSON.parse(manifest) as Manifest).version;

const action = process.argv[2];
if (action !== 'pull' && action !== 'push') throw new Error('Usage: store-branch.ts pull|push');
const directory = storeDir();
mkdirSync(dirname(directory), { recursive: true });
const temporary = mkdtempSync(join(action === 'pull' ? dirname(directory) : tmpdir(), '.store-'));
const release = lockStore();
try {
  const commit = remote();
  if (action === 'pull') {
    if (!commit) throw new Error('The repository has no `snapshots` branch yet. Run `pnpm store:push` where the store is.');
    const next = join(temporary, 'store');
    mkdirSync(next);
    git(['archive', '--format=tar', '-o', join(temporary, 'store.tar'), commit]);
    execFileSync('tar', ['-xf', join(temporary, 'store.tar'), '-C', next]);
    if (existsSync(directory)) renameSync(directory, join(temporary, 'previous'));
    renameSync(next, directory);
    console.log(`Pulled version ${versionOf(readFileSync(join(directory, 'manifest.json'), 'utf8'))} into ${directory}`);
  } else {
    const local = versionOf(readFileSync(join(directory, 'manifest.json'), 'utf8'));
    const stored = commit ? versionOf(git(['show', `${commit}:manifest.json`])) : 0;
    if (stored >= local) throw new Error(`The branch holds version ${stored}, this store ${local}. Pull first.`);
    const index = { GIT_INDEX_FILE: join(temporary, 'index') };
    git([`--work-tree=${directory}`, 'add', '--all', '--force', '.'], index);
    const next = git(['commit-tree', git(['write-tree'], index), '-m', `Snapshot store, version ${local}`]);
    git(['push', '--quiet', `--force-with-lease=${branch}:${commit ?? ''}`, 'origin', `${next}:${branch}`]);
    console.log(`Pushed version ${local}`);
  }
} finally {
  release();
  rmSync(temporary, { recursive: true, force: true });
}
