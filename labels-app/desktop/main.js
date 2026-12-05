// Pixberry Labels for Windows. Wraps the one-file label app (app/index.html) and adds:
//  - silent printing to any printer installed in Windows, at the slip's exact size (no dialog),
//  - a picker for serial (COM), USB and Bluetooth printers used by "Direct to thermal printer",
//    and remembers the ones you allow.
'use strict';
const path = require('node:path');
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');

if (!app.requestSingleInstanceLock()) app.quit();

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 860, minWidth: 380, minHeight: 500,
    title: 'Pixberry Labels', backgroundColor: '#f7f6f9', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  // Links open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });
  setUpDevicePickers(win);
}

// ---------- Device pickers for "Direct to thermal printer" ----------
async function pick(title, items) {
  if (!items.length) return null;
  const buttons = [...items.map(i => i.label).slice(0, 12), 'Cancel'];
  const { response } = await dialog.showMessageBox(win, { type: 'question', title, message: title, buttons, cancelId: buttons.length - 1, noLink: true });
  return response < items.length ? items[response].id : null;
}
function setUpDevicePickers(w) {
  const ses = w.webContents.session;
  // Allow serial, USB and HID access for the app's own page, and remember devices once chosen.
  ses.setPermissionCheckHandler((_wc, permission) => ['serial', 'usb', 'hid', 'bluetooth'].includes(permission) || null);
  ses.setDevicePermissionHandler(() => true);

  ses.on('select-serial-port', async (event, portList, _wc, callback) => {
    event.preventDefault();
    const id = await pick('Choose the printer\'s COM port', portList.map(p => ({ id: p.portId, label: `${p.displayName || p.portName}${p.portName && p.displayName ? ` (${p.portName})` : ''}` })));
    if (!portList.length) dialog.showMessageBox(w, { type: 'info', message: 'No COM ports found. Check the printer is on and plugged in.' });
    callback(id || '');
  });
  ses.on('select-usb-device', async (event, details, callback) => {
    event.preventDefault();
    const id = await pick('Choose the USB printer', details.deviceList.map(d => ({ id: d.deviceId, label: d.productName || `USB ${d.vendorId.toString(16)}:${d.productId.toString(16)}` })));
    if (!details.deviceList.length) dialog.showMessageBox(w, { type: 'info', message: 'No USB devices found. Check the printer is on and plugged in.' });
    callback(id || undefined);
  });
  // Bluetooth: devices arrive over a few seconds; collect them, then ask.
  let btTimer = null, btDevices = new Map(), btCallback = null;
  w.webContents.on('select-bluetooth-device', (event, list, callback) => {
    event.preventDefault();
    btCallback = callback;
    list.forEach(d => btDevices.set(d.deviceId, d.deviceName || d.deviceId));
    if (btTimer) return;
    btTimer = setTimeout(async () => {
      const items = [...btDevices].map(([id, name]) => ({ id, label: name }));
      btTimer = null; btDevices = new Map();
      const id = await pick('Choose the Bluetooth printer', items);
      if (!items.length) dialog.showMessageBox(w, { type: 'info', message: 'No Bluetooth printers found nearby. Turn the printer on and try again.' });
      btCallback(id || '');
    }, 4000);
  });
}

// ---------- Windows printers ----------
ipcMain.handle('printers:list', async () => {
  const list = await win.webContents.getPrintersAsync();
  return list.map(p => ({ id: p.name, name: p.displayName || p.name, type: 'system', detail: p.isDefault ? 'default' : '' }));
});

// Prints the slip image(s) on the chosen printer with no dialog: one page per copy, page size = slip size.
ipcMain.handle('printers:print-image', async (_e, { printer, png, widthMm, heightMm, copies }) => {
  if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,')) throw new Error('Bad image');
  const w = Math.max(20, Math.min(300, +widthMm || 72)), h = Math.max(20, Math.min(600, +heightMm || 90));
  const n = Math.max(1, Math.min(500, Math.round(+copies || 1)));
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0;padding:0}
    img{display:block;width:${w}mm;height:${h}mm;page-break-after:always;break-after:page;image-rendering:pixelated}img:last-child{page-break-after:auto;break-after:auto}</style></head>
    <body>${Array.from({ length: n }, () => `<img src="${png}">`).join('')}</body></html>`;
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await pw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((resolve, reject) => {
      pw.webContents.print({
        silent: !!printer, deviceName: printer || undefined, printBackground: true, color: false,
        margins: { marginType: 'none' }, pageSize: { width: Math.round(w * 1000), height: Math.round(h * 1000) }, scaleFactor: 100,
      }, (ok, reason) => (ok ? resolve() : reject(new Error(reason || 'Printing failed'))));
    });
    return true;
  } finally { pw.destroy(); }
});

app.whenReady().then(createWindow);
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
