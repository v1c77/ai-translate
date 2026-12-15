import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as esbuild from 'esbuild';

const outDir = path.resolve('.test-dist');
fs.rmSync(outDir, { recursive: true, force: true });

const testFiles = fs
  .readdirSync('test')
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => path.join('test', f));

await esbuild.build({
  entryPoints: testFiles,
  outdir: outDir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outExtension: { '.js': '.mjs' },
});

const builtFiles = fs
  .readdirSync(outDir)
  .filter((f) => f.endsWith('.mjs'))
  .map((f) => path.join(outDir, f));

try {
  execFileSync(process.execPath, ['--test', ...builtFiles], { stdio: 'inherit' });
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
