const { app, BrowserWindow, Tray, Menu, nativeImage, shell, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let tray = null;
let isQuitting = false;

const isDev = process.env.ELECTRON_DEV === 'true';
const outDir = path.join(__dirname, '..', 'out');

const MIME_TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webp': 'image/webp',
  '.webm': 'audio/webm', '.mp3': 'audio/mpeg', '.txt': 'text/plain',
};

// Register custom protocol to serve Next.js static export
protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 480,
    minHeight: 600,
    title: 'Messenger',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0a0a12',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
    show: false,
    autoHideMenuBar: true,
  });

  // Load the app
  if (isDev) {
    mainWindow.loadURL('http://localhost:3000');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadURL('app://./index.html');
  }

  // Block Ctrl+C / Ctrl+X outside inputs
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && (input.key === 'c' || input.key === 'x' || input.key === 'C' || input.key === 'X')) {
      // Allow in focused input/textarea
      mainWindow.webContents.executeJavaScript(
        `document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA'`
      ).then(isInput => {
        if (!isInput) event.preventDefault();
      }).catch(() => {});
      // Block synchronously first, the async check above is a backup
      event.preventDefault();
    }
    // Block Ctrl+U (view source), Ctrl+S (save)
    if ((input.control || input.meta) && (input.key === 'u' || input.key === 's' || input.key === 'U' || input.key === 'S')) {
      event.preventDefault();
    }
  });

  // Show when ready
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Open external links in browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Disable native Chromium context menu so app uses custom in-chat menu.
  // This prevents default right-click menu from overlaying message actions.
  mainWindow.webContents.on('context-menu', (event) => {
    event.preventDefault();
  });

  // Minimize to tray instead of closing
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  // Create a simple 16x16 tray icon programmatically
  const iconSize = 16;
  const canvas = nativeImage.createEmpty();

  // Try to load icon file, fallback to default
  let trayIcon;
  try {
    trayIcon = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: iconSize, height: iconSize });
  } catch {
    trayIcon = canvas;
  }

  tray = new Tray(trayIcon);
  tray.setToolTip('Messenger');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Открыть',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Выход',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.focus();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }
    }
  });
}

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // Serve static files from out/ via app:// protocol
    protocol.handle('app', (request) => {
      const reqUrl = new URL(request.url);
      const host = reqUrl.hostname || '';
      const pathname = decodeURIComponent(reqUrl.pathname || '');

      // app://./index.html -> host ".", pathname "/index.html"
      // app://_next/static/... -> host "_next", pathname "/static/..."
      // Build a repo-relative path preserving host when it is part of URL.
      let filePath = '';
      if (!host || host === '.') {
        filePath = pathname;
      } else {
        filePath = `/${host}${pathname}`;
      }

      if (filePath === '/' || filePath === '') filePath = '/index.html';

      // On Windows, leading "/" can make path.join treat it as absolute.
      const relativePath = filePath.replace(/^\/+/, '');
      const fullPath = path.join(outDir, relativePath);

      // Check if file exists, fall back to index.html for SPA routing
      const target = fs.existsSync(fullPath) ? fullPath : path.join(outDir, 'index.html');
      const ext = path.extname(target).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';

      const data = fs.readFileSync(target);
      return new Response(data, {
        headers: { 'Content-Type': mime },
      });
    });

    createWindow();
    createTray();
  });
}

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  } else {
    mainWindow.show();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    // Don't quit — tray keeps running
  }
});
