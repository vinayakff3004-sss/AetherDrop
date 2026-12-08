import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const bundleDir = path.join(__dirname, 'bundle');

fs.rmSync(bundleDir, { recursive: true, force: true });
fs.mkdirSync(bundleDir, { recursive: true });

// Copy built client UI
const clientDist = path.join(rootDir, 'client', 'dist');
if (!fs.existsSync(clientDist)) {
  throw new Error('client/dist not found. Run `npm run build --prefix client` first.');
}
fs.cpSync(clientDist, path.join(bundleDir, 'client-dist'), { recursive: true });

// Bundle server + all dependencies into a single CJS module for reliable Electron startup
const esbuildBin = path.join(rootDir, 'client', 'node_modules', 'esbuild', 'bin', 'esbuild');
const serverEntry = path.join(rootDir, 'server', 'src', 'index.js');
const serverOut = path.join(bundleDir, 'server.cjs');

execFileSync(
  process.execPath,
  [
    esbuildBin,
    serverEntry,
    '--bundle',
    '--platform=node',
    '--target=node20',
    '--format=cjs',
    `--outfile=${serverOut}`,
  ],
  { stdio: 'inherit' }
);

// Copy 512x512 app icon for window icon
fs.copyFileSync(
  path.join(rootDir, 'client', 'public', 'icon-512.png'),
  path.join(bundleDir, 'icon.png')
);

console.log('Desktop bundle prepared in', bundleDir);
