import { contextBridge, ipcRenderer } from 'electron';

const on = (channel: string) => (cb: (...a: any[]) => void) => { ipcRenderer.on(channel, (_e, ...a) => cb(...a)); };

const api = {
  init: () => ipcRenderer.invoke('init'),
  spawn: (profileId: string, cols: number, rows: number, cwd?: string) => ipcRenderer.invoke('spawn', profileId, cols, rows, cwd),
  write: (id: number, data: string) => ipcRenderer.send('write', id, data),
  resize: (id: number, cols: number, rows: number) => ipcRenderer.send('resize', id, cols, rows),
  ack: (id: number, n: number) => ipcRenderer.send('ack', id, n),
  kill: (id: number) => ipcRenderer.send('kill', id),
  paneCount: (n: number) => ipcRenderer.send('panes', n),
  copy: (text: string) => ipcRenderer.send('copy', text),
  paste: () => ipcRenderer.invoke('paste'),
  openLink: (url: string) => ipcRenderer.send('open-link', url),
  openSettings: () => ipcRenderer.send('open-settings'),
  setSetting: (key: string, value: string | number | boolean): Promise<string | undefined> => ipcRenderer.invoke('set-setting', key, value),
  menu: (hasSelection: boolean) => ipcRenderer.send('menu', hasSelection),
  settingsWindow: () => ipcRenderer.send('settings-window'),
  preview: (key: string, value: string | number | boolean) => ipcRenderer.send('preview', key, value),
  terminalSize: (): Promise<{ cols: number; rows: number } | undefined> => ipcRenderer.invoke('terminal-size'),
  onPreview: on('preview'),
  adminWindow: () => ipcRenderer.send('admin-window'),
  growWindow: (dw: number, dh: number): Promise<boolean> => ipcRenderer.invoke('grow-window', dw, dh),
  closeWindow: () => ipcRenderer.send('close-window'),
  onData: on('data'), onExit: on('exit'), onConfig: on('config'), onAction: on('action'),
};
export type Api = typeof api;
contextBridge.exposeInMainWorld('term', api);
