import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolvePhpBin() {
  if (process.env.GROCY_PHP_BIN?.trim()) {
    const explicitBin = process.env.GROCY_PHP_BIN.trim();
    if (!existsSync(explicitBin)) {
      throw new Error(`GROCY_PHP_BIN points to a missing PHP binary: ${explicitBin}`);
    }
    return explicitBin;
  }
  const exeName = process.platform === 'win32' ? 'php.exe' : 'php';
  const localCandidates = process.platform === 'win32'
    ? [path.join(appRoot, '.nimi', 'local', 'php', 'php.exe')]
    : [
        path.join(appRoot, '.nimi', 'local', 'php-darwin-arm64', 'php'),
        path.join(appRoot, '.nimi', 'local', 'php-darwin-arm64', 'bin', 'php'),
        path.join(appRoot, '.nimi', 'local', 'php', 'php'),
        path.join(appRoot, '.nimi', 'local', 'php', 'bin', 'php'),
      ];
  for (const candidate of localCandidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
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

function hasSystemComposer() {
  const composerCmd = process.platform === 'win32' ? 'composer.bat' : 'composer';
  const probe = spawnSync(composerCmd, ['--version'], { stdio: 'ignore', windowsHide: true });
  return probe.status === 0 ? composerCmd : null;
}

const autoloadPath = path.join(appRoot, 'packages', 'autoload.php');
if (!existsSync(autoloadPath)) {
  const systemComposer = hasSystemComposer();
  if (systemComposer && !process.env.GROCY_COMPOSER_PHAR) {
    process.stdout.write('[grocy] Installing upstream Grocy PHP packages via system Composer (vendor-dir: packages)...\n');
    const res = spawnSync(
      systemComposer,
      ['install', '--no-dev', '--no-interaction', '--no-progress'],
      { cwd: appRoot, stdio: 'inherit', windowsHide: true },
    );
    if (res.status !== 0) {
      throw res.error || new Error(`Composer install failed with exit code ${String(res.status)}`);
    }
  } else {
    const phpBin = resolvePhpBin();
    const phpCheck = spawnSync(phpBin, ['-v'], { stdio: 'ignore', windowsHide: true });
    if (phpCheck.status !== 0) {
      throw new Error(
        `PHP 8.5 is required to prepare Grocy Composer packages (${autoloadPath}), but "${phpBin}" could not be executed. Install PHP 8.5 or set GROCY_PHP_BIN, or run "composer install --no-dev".`,
      );
    }
    const phpExtDir = path.join(path.dirname(phpBin), 'ext');
    const explicitComposerPhar = process.env.GROCY_COMPOSER_PHAR?.trim();
    const composerPhar = explicitComposerPhar || path.join(appRoot, '.local', 'composer.phar');
    if (explicitComposerPhar && !existsSync(explicitComposerPhar)) {
      throw new Error(`GROCY_COMPOSER_PHAR points to a missing file: ${explicitComposerPhar}`);
    }
    if (!existsSync(composerPhar)) {
      await mkdir(path.dirname(composerPhar), { recursive: true });
      process.stdout.write('[grocy] Downloading composer.phar...\n');
      let resp;
      try {
        resp = await fetch('https://getcomposer.org/download/latest-stable/composer.phar');
      } catch (error) {
        throw new Error(
          `Grocy Composer packages are missing (${autoloadPath}) and composer.phar could not be downloaded (${error instanceof Error ? error.message : String(error)}). `
          + 'Install Composer or provide GROCY_COMPOSER_PHAR / .local/composer.phar and run "pnpm run build:grocy-runtime".',
        );
      }
      if (!resp.ok) {
        throw new Error(`Failed to download composer.phar (HTTP ${resp.status}). Install Composer or provide GROCY_COMPOSER_PHAR.`);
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
    process.stdout.write('[grocy] Installing upstream Grocy PHP packages via Composer (vendor-dir: packages)...\n');
    const res = spawnSync(phpBin, phpArgs, { cwd: appRoot, stdio: 'inherit', windowsHide: true });
    if (res.status !== 0) {
      throw res.error || new Error(`Composer install failed with exit code ${String(res.status)}`);
    }
  }
  if (!existsSync(autoloadPath)) {
    throw new Error(`Composer completed but ${autoloadPath} is still missing.`);
  }
}

const jqueryCheck = path.join(appRoot, 'public', 'packages', 'jquery', 'dist', 'jquery.min.js');
if (!existsSync(jqueryCheck)) {
  const frontendDir = path.join(appRoot, 'grocy-frontend');
  const frontendModules = path.join(frontendDir, 'node_modules');
  if (!existsSync(path.join(frontendModules, 'jquery', 'dist', 'jquery.min.js'))) {
    process.stdout.write('[grocy] Installing upstream Grocy frontend vendor packages...\n');
    const npmArgs = [
      'install',
      '--allow-git=all',
      '--omit=dev',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--no-save',
      '--no-package-lock',
      '--legacy-peer-deps',
    ];
    const res = process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', `npm ${npmArgs.join(' ')}`], {
          cwd: frontendDir,
          stdio: 'inherit',
          windowsHide: true,
        })
      : spawnSync('npm', npmArgs, {
          cwd: frontendDir,
          stdio: 'inherit',
          windowsHide: true,
        });
    if (res.status !== 0) {
      throw res.error || new Error(`Grocy frontend package install failed with exit code ${String(res.status)}`);
    }
  }
  const targetDir = path.join(appRoot, 'public', 'packages');
  await rm(targetDir, { recursive: true, force: true });
  await cp(frontendModules, targetDir, { recursive: true });
}

process.stdout.write('[grocy] Upstream Grocy PHP + frontend vendor runtime verified.\n');
