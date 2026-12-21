import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, net, protocol, session, webContents } from 'electron';
import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';
import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import {
  GrocyBackend,
  isGrocyApiPath,
  renderBackendErrorPageHtml,
  resolveGrocyAppRoot,
  resolveStaticFileInside,
} from './backend.js';
import { PantryCompanion } from './pantry-companion.js';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind user data, session data and temp to the Nimi-assigned Host profile before
// any session, window, or companion process initializes.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`);
  app.exit(78);
  throw error;
}

const {
  createNimiElectronAppChromeHost,
  isAllowedElectronRendererUrl,
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const APP_ID = 'io.github.nimiplatform.grocy';
const NATIVE_BUNDLE_IDENTIFIER = 'ai.nimi.apps.io.github.nimiplatform.grocy';
const IS_PRODUCTION_BUNDLE = typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined'
  && __NIMI_ELECTRON_PRODUCTION__;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(
  currentDir,
  process.platform === 'win32'
    ? 'app-icon.ico'
    : process.platform === 'darwin'
      ? 'app-icon-macos.png'
      : 'app-icon.png',
);
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) {
  throw new Error('Packaged App icon is missing.');
}
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');
const productionRendererUrl = 'https://grocy.invalid/';
const developmentRendererUrl = readDevelopmentRendererUrl();
const rendererUrl = developmentRendererUrl || productionRendererUrl;
const allowedRendererUrls = [rendererUrl];

let resettingRenderer = false;
let resettingRendererPromise: Promise<void> | undefined;
let quitting = false;
let backend: GrocyBackend | undefined;
let backendStartupError: string | null = null;
let backendStartPromise: Promise<void> | undefined;
let activeSessionServices: NimiElectronAppBusinessServices | undefined;
let companion: PantryCompanion | undefined;

app.setName('Grocy');
if (process.platform === 'win32') {
  app.setAppUserModelId(IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`);
}

const chromeHost = createNimiElectronAppChromeHost({
  metadata: { name: 'Grocy', version: '4.8.0' },
  allowedRendererUrls,
  app,
  titleBarStyle: 'native',
  menu: {
    buildFromTemplate: (template) => Menu.buildFromTemplate(template as Electron.MenuItemConstructorOptions[]),
    setApplicationMenu: (menu) => Menu.setApplicationMenu(menu as Electron.Menu | null),
  },
});

protocol.registerSchemesAsPrivileged([
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
]);

function startCompanionIfReady(): void {
  companion?.stop();
  companion = undefined;
  if (!activeSessionServices || !backend || backendStartupError || quitting) {
    return;
  }
  const nextCompanion = new PantryCompanion(activeSessionServices.integration, backend);
  companion = nextCompanion;
  void nextCompanion.serve().catch((error: unknown) => {
    process.stderr.write(`[grocy-pantry-companion] ${error instanceof Error ? error.message : 'Unavailable'}\n`);
  });
}

async function startGrocyBackend(): Promise<void> {
  if (backendStartPromise) {
    return backendStartPromise;
  }
  const task = (async () => {
    companion?.stop();
    companion = undefined;
    backend?.stop();
    backend = undefined;
    backendStartupError = null;

    const nextBackend = new GrocyBackend({
      appRoot,
      userDataDir: app.getPath('userData'),
      packaged: IS_PRODUCTION_BUNDLE,
      injectNimiOverlay: true,
    });
    backend = nextBackend;

    try {
      const { systemInfo } = await nextBackend.waitForReady();
      if (backend !== nextBackend || quitting) {
        nextBackend.stop();
        return;
      }
      process.stdout.write(
        `[grocy-backend] Ready: Grocy ${systemInfo.grocy_version.Version} (PHP ${systemInfo.php_version}, SQLite ${systemInfo.sqlite_version})\n`,
      );
      startCompanionIfReady();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`[grocy-backend] ${message}\n`);
      nextBackend.stop();
      if (backend === nextBackend) {
        backend = undefined;
        backendStartupError = message;
      }
    }
  })();
  backendStartPromise = task;
  try {
    await task;
  } finally {
    if (backendStartPromise === task) {
      backendStartPromise = undefined;
    }
  }
}

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) {
    app.dock?.setIcon(windowIcon);
  }

  const phpErrorLogPath = path.join(app.getPath('userData'), 'grocy-data', 'php-errors.log');
  const makeBackendErrorResponse = (pathname: string, message: string): Response => {
    if (isGrocyApiPath(pathname)) {
      return Response.json(
        { error_message: message },
        {
          status: 503,
          headers: {
            'content-security-policy': "sandbox; default-src 'none'",
            'x-content-type-options': 'nosniff',
          },
        },
      );
    }
    return new Response(
      renderBackendErrorPageHtml({
        message,
        logPath: phpErrorLogPath,
      }),
      {
        status: 503,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        },
      },
    );
  };

  registerNimiElectronAppBridge({
    chromeHost,
    appId: APP_ID,
    allowedRendererUrls,
    assetMediaPlatform: { protocol, webRequest: session.defaultSession.webRequest, webContents },
    ipcMain,
    onSessionReady: (services) => {
      activeSessionServices = services;
      startCompanionIfReady();
    },
    onSessionInvalidated: () => {
      companion?.stop();
      companion = undefined;
      activeSessionServices = undefined;
      void resetAccountScopedRenderer();
    },
  });

  const renderer = new URL(rendererUrl);
  const overlayBaseDir = path.join(appRoot, 'dist', 'renderer');
  const grocyPublicDir = path.join(resolveGrocyAppRoot(appRoot, IS_PRODUCTION_BUNDLE), 'public');

  protocol.handle(renderer.protocol.slice(0, -1), async (request) => {
    const url = new URL(request.url);
    if (url.host !== renderer.host) {
      return new Response(null, { status: 403 });
    }

    if (url.pathname === '/_nimi/retry-backend') {
      if (request.method !== 'POST') {
        return new Response(null, { status: 405 });
      }
      const origin = request.headers.get('origin');
      if ((origin && origin !== renderer.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return new Response(null, { status: 403 });
      }
      await startGrocyBackend();
      return new Response(null, {
        status: 303,
        headers: { location: `${renderer.origin}/` },
      });
    }

    // Serve our on-demand Nimi overlay bundle under /_nimi/*
    if (url.pathname.startsWith('/_nimi/')) {
      if (developmentRendererUrl) {
        return net.fetch(request, { bypassCustomProtocolHandlers: true });
      }
      const overlayFile = resolveStaticFileInside(overlayBaseDir, url.pathname);
      if (overlayFile) {
        return net.fetch(pathToFileURL(overlayFile).href);
      }
      return new Response(null, { status: 404 });
    }

    // Serve static upstream Grocy frontend assets directly from disk in parallel
    // so CSS/JS/fonts do not serialize on single-threaded PHP built-in server on Windows.
    if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname !== '/' && !isGrocyApiPath(url.pathname)) {
      const staticAsset = resolveStaticFileInside(grocyPublicDir, url.pathname);
      if (staticAsset) {
        return net.fetch(pathToFileURL(staticAsset).href);
      }
    }

    if (isGrocyApiPath(url.pathname)) {
      const origin = request.headers.get('origin');
      if ((origin && origin !== renderer.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return new Response(null, { status: 403 });
      }
    }

    if (!backend || backendStartupError) {
      return makeBackendErrorResponse(
        url.pathname,
        backendStartupError || 'Grocy local PHP + SQLite service is not running.',
      );
    }

    try {
      return await backend.proxyRequest(url.pathname, url.search, request, renderer.origin);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`[grocy-proxy] ${message}\n`);
      return makeBackendErrorResponse(
        url.pathname,
        `Grocy local PHP + SQLite service is temporarily unavailable: ${message}`,
      );
    }
  });

  await startGrocyBackend();
  await createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !resettingRenderer && BrowserWindow.getAllWindows().length === 0) {
    app.quit();
  }
});

app.on('before-quit', () => {
  quitting = true;
  activeSessionServices = undefined;
  companion?.stop();
  companion = undefined;
  backend?.stop();
  backend = undefined;
});

async function resetAccountScopedRenderer(): Promise<void> {
  if (quitting) {
    return;
  }
  if (resettingRendererPromise) {
    return resettingRendererPromise;
  }
  const windows = BrowserWindow.getAllWindows();
  if (windows.length === 0) {
    return;
  }
  resettingRenderer = true;
  const task = (async () => {
    try {
      for (const win of windows) {
        if (!win.isDestroyed()) {
          win.destroy();
        }
      }
      if (!quitting) {
        await createMainWindow();
      }
    } catch (error: unknown) {
      process.stderr.write(`[nimi-app-session-reset] ${error instanceof Error ? error.message : String(error)}\n`);
    } finally {
      resettingRenderer = false;
      resettingRendererPromise = undefined;
    }
  })();
  resettingRendererPromise = task;
  return task;
}

async function createMainWindow(): Promise<void> {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 480,
    minHeight: 600,
    title: 'Grocy',
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  chromeHost.bindWindow(win);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    try {
      const parsed = new URL(url);
      if (!isAllowedElectronRendererUrl(url, allowedRendererUrls) || isGrocyApiPath(parsed.pathname)) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });
  try {
    await win.loadURL(rendererUrl);
  } catch (error) {
    if (!win.isDestroyed()) {
      throw error;
    }
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some((value) => value === flag || value.startsWith(prefix));
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) {
    return '';
  }
  if (values.length !== 1) {
    throw new Error('Nimi development renderer URL must be singular.');
  }
  const selected = values[0];
  if (!selected) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())
    || !parsed.port
    || parsed.username
    || parsed.password
    || (parsed.pathname !== '/' && parsed.pathname !== '')
    || parsed.search
    || parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}
