// Levanta la app en modo producción y la publica en https://mpwatcher.com con Cloudflare Tunnel.
// Uso: npm run public            (compila y luego sirve)
//      npm run public -- --skip-build
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';

function findCloudflared() {
  const candidates = [
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
  ];
  return candidates.find((c) => fs.existsSync(c)) ?? 'cloudflared';
}

// El puerto 3000 debe estar libre (lo ocupan `npm run dev` u otra instancia de este script)
const portBusy = await new Promise((resolve) => {
  const s = net.createServer().once('error', () => resolve(true)).once('listening', () => s.close(() => resolve(false)));
  s.listen(3000);
});
if (portBusy) {
  console.error('✖ El puerto 3000 ya está en uso.');
  console.error('  Probablemente el sitio ya está corriendo (otra terminal con `npm run public` o `npm run dev`).');
  console.error('  Detén esa instancia con Ctrl+C y vuelve a ejecutar este comando.');
  process.exit(1);
}

if (!process.argv.includes('--skip-build')) {
  console.log('▶ Compilando para producción…');
  const b = spawnSync('npm', ['run', 'build', '-w', 'apps/web'], { cwd: root, stdio: 'inherit', shell: isWin });
  if (b.status !== 0) process.exit(b.status ?? 1);
}

console.log('▶ Iniciando la app en http://localhost:3000 …');
const app = spawn('npm', ['run', 'start', '-w', 'apps/web', '--', '-p', '3000'], { cwd: root, stdio: 'inherit', shell: isWin });

// Las credenciales del túnel viven en %USERPROFILE%\.cloudflared\<id>.json: se arma la
// configuración con la carpeta del usuario actual, para que funcione en cualquier PC.
const baseConfig = fs.readFileSync(path.join(root, 'infra', 'cloudflared', 'config.yml'), 'utf8');
const tunnelId = baseConfig.match(/^tunnel:\s*(\S+)/m)?.[1];
const credFile = path.join(os.homedir(), '.cloudflared', `${tunnelId}.json`);
if (!fs.existsSync(credFile)) {
  console.error(`✖ Faltan las credenciales del túnel: ${credFile}`);
  console.error('  Copia las credenciales del túnel (cloudflared tunnel login / tunnel create) en esa carpeta.');
  app.kill();
  process.exit(1);
}
const configFile = path.join(os.tmpdir(), 'mpwatcher-cloudflared.yml');
fs.writeFileSync(configFile, baseConfig.replace(/^credentials-file:.*$/m, `credentials-file: ${credFile}`));

console.log('▶ Abriendo túnel → https://mpwatcher.com …');
const tunnel = spawn(findCloudflared(), ['tunnel', '--config', configFile, 'run'], {
  cwd: root,
  stdio: ['ignore', 'inherit', 'inherit'],
});

const stop = () => {
  app.kill();
  tunnel.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
app.on('exit', (code) => { console.log(`La app se detuvo (${code}).`); tunnel.kill(); process.exit(code ?? 1); });
tunnel.on('exit', (code) => { console.log(`El túnel se detuvo (${code}).`); app.kill(); process.exit(code ?? 1); });
