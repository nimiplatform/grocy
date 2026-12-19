import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

export interface GrocySystemInfo {
  readonly grocy_version: {
    readonly Version: string;
    readonly ReleaseDate: string;
  };
  readonly php_version: string;
  readonly sqlite_version: string;
  readonly os?: string;
}

export interface GrocyBackendOptions {
  readonly appRoot: string;
  readonly userDataDir: string;
  readonly packaged: boolean;
  readonly phpBin?: string;
  readonly injectNimiOverlay?: boolean;
}

export interface GrocyReadyState {
  readonly port: number;
  readonly dataDir: string;
  readonly systemInfo: GrocySystemInfo;
}

const FORWARDED_REQUEST_HEADERS = [
  'content-type',
  'accept',
  'accept-language',
  'cookie',
  'range',
  'if-none-match',
  'if-modified-since',
  'x-requested-with',
  'grocy-api-key',
] as const;

const REQUIRED_WINDOWS_EXTENSIONS = [
  'fileinfo',
  'gd',
  'intl',
  'mbstring',
  'pdo_sqlite',
  'sqlite3',
  'curl',
  'openssl',
  'zip',
] as const;

export function isGrocyApiPath(pathname: string): boolean {
  return pathname.startsWith('/api/');
}

function toPosixPath(value: string): string {
  return value.replace(/\\/gu, '/');
}

function escapeIniValue(value: string): string {
  return value.replace(/\\/gu, '/').replace(/"/gu, '\\"');
}

export function resolvePhpBinaryPath(appRoot: string, packaged: boolean, explicitBin?: string): string {
  if (explicitBin && existsSync(explicitBin)) {
    return explicitBin;
  }
  const envBin = process.env.GROCY_PHP_BIN?.trim();
  if (envBin && existsSync(envBin)) {
    return envBin;
  }

  const exeName = process.platform === 'win32' ? 'php.exe' : 'php';
  if (packaged) {
    const bundled = path.join(process.resourcesPath, 'grocy-runtime', 'php', exeName);
    if (existsSync(bundled)) {
      return bundled;
    }
  }

  const localBundled = path.join(appRoot, '.nimi', 'local', 'php', exeName);
  if (existsSync(localBundled)) {
    return localBundled;
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      const wingetRoot = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
      if (existsSync(wingetRoot)) {
        try {
          const entries = readdirSync(wingetRoot, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && entry.name.startsWith('PHP.PHP.'))
            .map((entry) => entry.name)
            .sort((a, b) => {
              const a85 = a.includes('8.5') ? 0 : 1;
              const b85 = b.includes('8.5') ? 0 : 1;
              return a85 - b85 || b.localeCompare(a);
            });
          for (const dirName of entries) {
            const candidate = path.join(wingetRoot, dirName, 'php.exe');
            if (existsSync(candidate)) {
              return candidate;
            }
          }
        } catch {
          // Fall through to PATH lookup below.
        }
      }
    }
  } else {
    for (const candidate of ['/opt/homebrew/bin/php', '/usr/local/bin/php', '/usr/bin/php']) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return exeName;
}

export function resolveGrocyAppRoot(appRoot: string, packaged: boolean): string {
  if (packaged) {
    return path.join(process.resourcesPath, 'grocy-runtime', 'grocy');
  }
  return appRoot;
}

export function resolveGrocyRouterPath(appRoot: string, packaged: boolean): string {
  if (packaged) {
    return path.join(process.resourcesPath, 'grocy-runtime', 'grocy-router.php');
  }
  return path.join(appRoot, 'src-electron', 'grocy-router.php');
}

export function buildPhpIniContent(phpBin: string, dataDir: string): string {
  const phpDir = path.dirname(phpBin);
  const extDir = path.join(phpDir, 'ext');
  const lines = [
    '[PHP]',
    'engine = On',
    'output_buffering = 4096',
    'display_errors = Off',
    'display_startup_errors = Off',
    'log_errors = On',
    `error_log = "${escapeIniValue(path.join(dataDir, 'php-errors.log'))}"`,
    'memory_limit = 256M',
    'max_execution_time = 60',
    'upload_max_filesize = 32M',
    'post_max_size = 32M',
    'date.timezone = "UTC"',
  ];

  if (existsSync(extDir)) {
    lines.push(`extension_dir = "${escapeIniValue(extDir)}"`);
    for (const ext of REQUIRED_WINDOWS_EXTENSIONS) {
      const dllPath = path.join(extDir, `php_${ext}.dll`);
      if (existsSync(dllPath)) {
        lines.push(`extension=${ext}`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

export function buildGrocyConfigPhp(): string {
  return [
    '<?php',
    "Setting('MODE', 'production');",
    "Setting('DEFAULT_LOCALE', 'en');",
    "Setting('CURRENCY', 'USD');",
    "Setting('BASE_URL', '/');",
    "Setting('DISABLE_AUTH', true);",
    "Setting('FEATURE_FLAG_AUTO_TORCH_ON_WITH_CAMERA', false);",
    '',
  ].join('\n');
}

async function allocateLoopbackPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to allocate loopback port for Grocy PHP server.'));
        return;
      }
      const { port } = address;
      server.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}

async function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    throw signal.reason ?? new Error('Aborted');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class GrocyBackend {
  private child?: ChildProcessWithoutNullStreams;
  private readonly lifetime = new AbortController();
  private readonly hostKey = randomBytes(32).toString('hex');
  private readonly ready: Promise<GrocyReadyState>;
  private readonly grocyRoot: string;
  private readonly publicDir: string;

  constructor(private readonly options: GrocyBackendOptions) {
    this.grocyRoot = resolveGrocyAppRoot(options.appRoot, options.packaged);
    this.publicDir = path.join(this.grocyRoot, 'public');
    this.ready = this.start();
    this.ready.catch(() => this.stop());
  }

  getPublicDir(): string {
    return this.publicDir;
  }

  private async prepareDataDir(): Promise<{ dataDir: string; phpIniPath: string; phpBin: string }> {
    const dataDir = path.join(this.options.userDataDir, 'grocy-data');
    const subdirs = [
      'storage',
      path.join('storage', 'productpictures'),
      path.join('storage', 'recipepictures'),
      path.join('storage', 'userpictures'),
      path.join('storage', 'userfiles'),
      path.join('storage', 'plugins'),
      'viewcache',
      'plugins',
    ];
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    await Promise.all(
      subdirs.map((sub) => mkdir(path.join(dataDir, sub), { recursive: true, mode: 0o700 })),
    );

    const configPhpPath = path.join(dataDir, 'config.php');
    if (!existsSync(configPhpPath)) {
      await writeFile(configPhpPath, buildGrocyConfigPhp(), { encoding: 'utf8', mode: 0o600 });
    }

    const customJsPath = path.join(dataDir, 'custom_js.html');
    const customCssPath = path.join(dataDir, 'custom_css.html');
    if (this.options.injectNimiOverlay !== false) {
      await writeFile(
        customJsPath,
        '<script type="module" src="/_nimi/nimi-overlay.js"></script>\n',
        'utf8',
      );
      await writeFile(
        customCssPath,
        '<link rel="stylesheet" href="/_nimi/nimi-overlay.css">\n',
        'utf8',
      );
    } else {
      await writeFile(customJsPath, '', 'utf8');
      await writeFile(customCssPath, '', 'utf8');
    }

    const phpBin = resolvePhpBinaryPath(this.options.appRoot, this.options.packaged, this.options.phpBin);
    const phpIniPath = path.join(dataDir, 'php.ini');
    await writeFile(phpIniPath, buildPhpIniContent(phpBin, dataDir), { encoding: 'utf8', mode: 0o600 });

    return { dataDir, phpIniPath, phpBin };
  }

  private async start(): Promise<GrocyReadyState> {
    const autoloadPath = path.join(this.grocyRoot, 'packages', 'autoload.php');
    if (!existsSync(autoloadPath)) {
      throw new Error(`Upstream Grocy Composer packages not found at ${autoloadPath}. Run pnpm run build:grocy-runtime first.`);
    }

    const routerPath = resolveGrocyRouterPath(this.options.appRoot, this.options.packaged);
    if (!existsSync(routerPath)) {
      throw new Error(`Grocy PHP router script not found at ${routerPath}.`);
    }

    const { dataDir, phpIniPath, phpBin } = await this.prepareDataDir();
    this.lifetime.signal.throwIfAborted();

    const port = await allocateLoopbackPort();
    this.lifetime.signal.throwIfAborted();

    const phpEnv: Record<string, string | undefined> = {
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      SYSTEMROOT: process.env.SYSTEMROOT,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      TMPDIR: process.env.TMPDIR,
      PATH: process.env.PATH,
      TZ: process.env.TZ,
      GROCY_APP_ROOT: this.grocyRoot,
      GROCY_DATAPATH: toPosixPath(dataDir),
      GROCY_MODE: 'production',
      GROCY_DISABLE_AUTH: 'true',
      GROCY_BASE_URL: '/',
      GROCY_NIMI_HOST_KEY: this.hostKey,
    };

    const child = spawn(
      phpBin,
      ['-c', phpIniPath, '-S', `127.0.0.1:${port}`, '-t', this.publicDir, routerPath],
      {
        cwd: this.grocyRoot,
        stdio: 'pipe',
        windowsHide: true,
        env: phpEnv,
      },
    );
    this.child = child;

    let stderrTail = '';
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderrTail = `${stderrTail}${text}`.slice(-4096);
    });
    child.stdout.on('data', () => {
      // Drain stdout so the PHP built-in server never blocks on a full pipe.
    });

    let exitedReason = '';
    child.once('error', (error) => {
      exitedReason = `Failed to spawn PHP (${phpBin}): ${error.message}`;
    });
    child.once('exit', (code, signal) => {
      exitedReason = `Grocy PHP server exited unexpectedly (${signal || `code ${String(code)}`}). ${stderrTail.trim()}`;
    });

    const systemInfo = await this.waitForGrocyBootstrap(port, () => exitedReason);
    return { port, dataDir, systemInfo };
  }

  private async waitForGrocyBootstrap(
    port: number,
    getExitedReason: () => string,
  ): Promise<GrocySystemInfo> {
    const deadline = Date.now() + 30_000;
    const baseUrl = `http://127.0.0.1:${port}`;
    const headers = { 'x-nimi-host-key': this.hostKey };
    let migrated = false;
    let lastError = 'Grocy PHP server did not respond in time.';

    while (Date.now() < deadline) {
      this.lifetime.signal.throwIfAborted();
      const exited = getExitedReason();
      if (exited) {
        throw new Error(exited);
      }

      try {
        if (!migrated) {
          // Trigger upstream Grocy's viewcache hash creation + SQLite migrations on '/'.
          const rootResp = await fetch(`${baseUrl}/`, {
            method: 'GET',
            headers,
            redirect: 'follow',
            signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(10_000)]),
          });
          if (rootResp.ok) {
            migrated = true;
          } else {
            lastError = `Grocy bootstrap GET / returned HTTP ${rootResp.status}`;
            await delay(150, this.lifetime.signal);
            continue;
          }
        }

        const infoResp = await fetch(`${baseUrl}/api/system/info`, {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(5_000)]),
        });
        if (infoResp.status === 200) {
          const payload = (await infoResp.json()) as Partial<GrocySystemInfo>;
          if (payload?.grocy_version && typeof payload.grocy_version.Version === 'string') {
            return payload as GrocySystemInfo;
          }
          lastError = 'Grocy /api/system/info returned unexpected JSON payload.';
        } else if (infoResp.status >= 300 && infoResp.status < 400) {
          // Viewcache redirect occurred; retry root migration once more.
          migrated = false;
        } else {
          lastError = `Grocy /api/system/info returned HTTP ${infoResp.status}`;
        }
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }

      await delay(150, this.lifetime.signal);
    }

    throw new Error(`Grocy PHP backend startup timed out after 30s: ${lastError}`);
  }

  async waitForReady(): Promise<GrocyReadyState> {
    return this.ready;
  }

  async waitForPort(): Promise<number> {
    const state = await this.ready;
    return state.port;
  }

  async apiRequest(
    pathname: string,
    search = '',
    init: {
      readonly method?: string;
      readonly body?: string;
      readonly headers?: Record<string, string>;
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<Response> {
    const { port } = await this.ready;
    const signal = init.signal
      ? AbortSignal.any([init.signal, this.lifetime.signal])
      : this.lifetime.signal;
    signal.throwIfAborted();

    const targetUrl = new URL(`http://127.0.0.1:${port}`);
    targetUrl.pathname = pathname;
    targetUrl.search = search;

    const headers = new Headers(init.headers);
    headers.set('x-nimi-host-key', this.hostKey);
    if (init.body !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }

    return fetch(targetUrl, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body !== undefined ? { body: init.body } : {}),
      signal,
      redirect: 'manual',
    });
  }

  async proxyRequest(
    pathname: string,
    search: string,
    request: Request,
    forwardedOrigin: string,
  ): Promise<Response> {
    const { port } = await this.ready;
    const signal = AbortSignal.any([request.signal, this.lifetime.signal]);
    signal.throwIfAborted();

    const targetUrl = new URL(`http://127.0.0.1:${port}`);
    targetUrl.pathname = pathname;
    targetUrl.search = search;

    const parsedOrigin = new URL(forwardedOrigin);
    const headers = new Headers();
    for (const name of FORWARDED_REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) {
        headers.set(name, value);
      }
    }
    headers.set('x-nimi-host-key', this.hostKey);
    headers.set('x-nimi-forwarded-host', parsedOrigin.host);
    headers.set('x-forwarded-proto', parsedOrigin.protocol.slice(0, -1));

    const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && request.body !== null;
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      ...(hasBody ? { body: request.body, duplex: 'half' } : {}),
      signal,
      redirect: 'manual',
    } as RequestInit);

    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.delete('content-encoding');
    responseHeaders.delete('content-length');
    responseHeaders.delete('transfer-encoding');
    responseHeaders.set('x-content-type-options', 'nosniff');

    const location = responseHeaders.get('location');
    if (location) {
      try {
        const resolved = new URL(location, targetUrl);
        if (resolved.host === targetUrl.host) {
          responseHeaders.set('location', `${parsedOrigin.origin}${resolved.pathname}${resolved.search}${resolved.hash}`);
        }
      } catch {
        // Keep relative location header intact.
      }
    }

    if (isGrocyApiPath(pathname)) {
      responseHeaders.delete('set-cookie');
      responseHeaders.set('content-security-policy', "sandbox; default-src 'none'");
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  stop(): void {
    if (this.lifetime.signal.aborted) {
      return;
    }
    this.lifetime.abort();
    if (this.child && !this.child.killed) {
      try {
        this.child.kill();
      } catch {
        // Ignore already-exited child errors.
      }
    }
  }
}
