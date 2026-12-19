import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolvePhpBin() {
  if (process.env.GROCY_PHP_BIN && existsSync(process.env.GROCY_PHP_BIN)) {
    return process.env.GROCY_PHP_BIN;
  }
  const exeName = process.platform === 'win32' ? 'php.exe' : 'php';
  const localBundled = path.join(appRoot, '.nimi', 'local', 'php', exeName);
  if (existsSync(localBundled)) {
    return localBundled;
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const wingetRoot = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    if (existsSync(wingetRoot)) {
      const dirs = readdirSync(wingetRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name.startsWith('PHP.PHP.'))
        .map((d) => d.name)
        .sort((a, b) => (a.includes('8.5') ? 0 : 1) - (b.includes('8.5') ? 0 : 1) || b.localeCompare(a));
      for (const dir of dirs) {
        const candidate = path.join(wingetRoot, dir, 'php.exe');
        if (existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }
  return exeName;
}

const autoloadPath = path.join(appRoot, 'packages', 'autoload.php');
if (!existsSync(autoloadPath)) {
  const phpBin = resolvePhpBin();
  const phpExtDir = path.join(path.dirname(phpBin), 'ext');
  const composerPhar = path.join(appRoot, '.local', 'composer.phar');
  if (!existsSync(composerPhar)) {
    await mkdir(path.dirname(composerPhar), { recursive: true });
    process.stdout.write('[grocy] Downloading composer.phar...\n');
    const resp = await fetch('https://getcomposer.org/download/latest-stable/composer.phar');
    if (!resp.ok) {
      throw new Error(`Failed to download composer.phar (HTTP ${resp.status})`);
    }
    await writeFile(composerPhar, Buffer.from(await resp.arrayBuffer()));
  }
  const phpArgs = [];
  if (existsSync(phpExtDir)) {
    phpArgs.push('-d', `extension_dir=${phpExtDir}`);
    for (const ext of ['openssl', 'mbstring', 'zip', 'curl', 'fileinfo', 'gd', 'intl', 'pdo_sqlite', 'sqlite3']) {
      if (existsSync(path.join(phpExtDir, `php_${ext}.dll`))) {
        phpArgs.push('-d', `extension=${ext}`);
      }
    }
  }
  phpArgs.push(composerPhar, 'install', '--no-dev', '--no-interaction', '--no-progress');
  process.stdout.write('[grocy] Installing upstream Grocy PHP packages via Composer...\n');
  const res = spawnSync(phpBin, phpArgs, { cwd: appRoot, stdio: 'inherit', windowsHide: true });
  if (res.status !== 0) {
    throw res.error || new Error(`Composer install failed with exit code ${String(res.status)}`);
  }
}

const jqueryCheck = path.join(appRoot, 'public', 'packages', 'jquery', 'dist', 'jquery.min.js');
if (!existsSync(jqueryCheck)) {
  const frontendDir = path.join(appRoot, 'grocy-frontend');
  const frontendModules = path.join(frontendDir, 'node_modules');
  if (!existsSync(path.join(frontendModules, 'jquery', 'dist', 'jquery.min.js'))) {
    process.stdout.write('[grocy] Installing upstream Grocy frontend vendor packages...\n');
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const res = spawnSync(
      npmCmd,
      ['install', '--allow-git=all', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--legacy-peer-deps'],
      { cwd: frontendDir, stdio: 'inherit', windowsHide: true },
    );
    if (res.status !== 0) {
      throw res.error || new Error(`Grocy frontend package install failed with exit code ${String(res.status)}`);
    }
  }
  const targetDir = path.join(appRoot, 'public', 'packages');
  await rm(targetDir, { recursive: true, force: true });
  await cp(frontendModules, targetDir, { recursive: true });
}

process.stdout.write('[grocy] Upstream Grocy PHP + frontend vendor runtime verified.\n');
