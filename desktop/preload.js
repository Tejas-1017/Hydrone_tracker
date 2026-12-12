const { contextBridge, ipcRenderer } = require('electron');

const token = (process.argv.find((a) => a.startsWith('--cally-token=')) || '').split('=')[1] || '';

contextBridge.exposeInMainWorld('cally', {
  token,
  getAutoStart: () => ipcRenderer.invoke('autostart:get'),
  setAutoStart: (on) => ipcRenderer.invoke('autostart:set', on),
  openMicSettings: () => ipcRenderer.send('settings:microphone'),
  openNotificationSettings: () => ipcRenderer.send('settings:notifications'),
  setOverlayVisible: (visible) => ipcRenderer.send('overlay:visible', !!visible),
  openAssistant: () => ipcRenderer.send('overlay:open'),
  onNavigate: (callback) => {
    const listener = (_event, route) => callback(route);
    ipcRenderer.on('navigate', listener);
    return () => ipcRenderer.removeListener('navigate', listener);
  },
});
