import { execSync, spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const services = [
  { name: 'backend', args: ['--prefix', 'backend', 'start'] },
  { name: 'map-server', args: ['--prefix', 'map-server', 'start'] },
  { name: 'frontend', args: ['--prefix', 'frontend', 'run', 'preview', '--', '--port', '12045', '--host'] },
];

const children = [];
let shuttingDown = false;

function shutdown(signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.pid) continue;
    if (isWin) {
      try {
        execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
      } catch {
        // already exited
      }
    } else if (!child.killed) {
      child.kill(signal);
    }
  }
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
  process.exit(0);
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
  process.exit(0);
});

process.on('exit', () => shutdown('SIGTERM'));

for (const svc of services) {
  const child = spawn(npmCmd, svc.args, {
    stdio: 'inherit',
    shell: isWin,
  });
  child.on('exit', (code) => {
    if (!shuttingDown && code !== null && code !== 0) {
      console.error(`[${svc.name}] exited with code ${code}`);
    }
  });
  children.push(child);
}
