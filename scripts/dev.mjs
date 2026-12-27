// Starts backend and frontend dev servers together without extra dependencies.
import { spawn } from 'node:child_process';
import path from 'node:path';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function runService(name, cwd, args, color) {
  const child = spawn(npmCmd, args, {
    cwd: path.resolve(cwd),
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });

  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  child.stdout.on('data', (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.length) process.stdout.write(`${prefix}${line}\n`);
    }
  });
  child.stderr.on('data', (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.length) process.stderr.write(`${prefix}${line}\n`);
    }
  });
  child.on('exit', (code) => {
    console.log(`${prefix}exited with code ${code ?? 0}`);
  });
  return child;
}

const backend = runService('backend', 'backend', ['run', 'dev'], '36');
const frontend = runService('frontend', 'frontend', ['run', 'dev'], '35');

function shutdown() {
  backend.kill('SIGTERM');
  frontend.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
