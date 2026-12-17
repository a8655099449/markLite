/**
 * MarkLite Compat Engine Host (Electron Standalone Chromium Runtime)
 * Shares the exact same ../dist frontend build as the <2MB Tauri Lite Engine.
 */
const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');

function createMainWindow() {
  const win = new BrowserWindow({
    title: 'MarkLite',
    width: 1220,
    height: 800,
    minWidth: 420,
    minHeight: 480,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open external links (such as GitHub Release downloads) in the OS default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
