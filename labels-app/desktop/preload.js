// Gives the label page native printing: list the printers installed in Windows and print a slip
// to one of them at its exact size, with no print dialog.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('PixberryNative', {
  platform: 'windows',
  listPrinters: () => ipcRenderer.invoke('printers:list'),
  printImage: opts => ipcRenderer.invoke('printers:print-image', opts),
  sendBytes: () => Promise.reject(new Error('Use "Direct to thermal printer" for serial and USB printers.')),
});
