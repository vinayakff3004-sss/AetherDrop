const { app, BrowserWindow, dialog, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

function resolveBundlePaths() {
  // Packaged app places extraResources under process.resourcesPath/bundle
  const packagedBundle = path.join(process.resourcesPath || '', 'bundle');
  if (fs.existsSync(path.join(packagedBundle, 'client-dist'))) {
    return {
      clientDist: path.join(packagedBundle, 'client-dist'),
      serverEntry: path.join(packagedBundle, 'server.cjs'),
      iconPath: path.join(packagedBundle, 'icon.png'),
    };
  }

  // Local `npm run prepare:bundle` layout
  const localBundle = path.join(__dirname, 'bundle');
  if (fs.existsSync(path.join(localBundle, 'client-dist'))) {
    return {
      clientDist: path.join(localBundle, 'client-dist'),
      serverEntry: path.join(localBundle, 'server.cjs'),
      iconPath: path.join(localBundle, 'icon.png'),
    };
  }

  throw new Error('Desktop bundle missing. Run prepare-bundle.mjs first.');
}

let serverHandle = null;
let mainWindow = null;

async function createWindow() {
  const { clientDist, serverEntry, iconPath } = resolveBundlePaths();
  const { startSignalingServer } = require(serverEntry);

  try {
    serverHandle = await startSignalingServer({ port: 45678, staticDir: clientDist });
  } catch {
    // Fallback to any free ephemeral port if 45678 is already bound
    serverHandle = await startSignalingServer({ port: 0, staticDir: clientDist });
  }

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = ['media', 'clipboard-read', 'clipboard-sanitized-write', 'notifications'];
    callback(allowed.includes(permission));
  });

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 380,
    minHeight: 620,
    title: 'AetherDrop',
    backgroundColor: '#050507',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${serverHandle.port}`);
}

app.whenReady().then(() => {
  createWindow().catch((err) => {
    dialog.showErrorBox('AetherDrop Startup Error', String(err && err.stack ? err.stack : err));
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().catch(() => {});
    }
  });
});

app.on('window-all-closed', async () => {
  if (serverHandle) {
    await serverHandle.close().catch(() => {});
    serverHandle = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
