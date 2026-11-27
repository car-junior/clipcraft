import { contextBridge, ipcRenderer, webUtils } from 'electron'

const api = {
  getBackend: () => ipcRenderer.invoke('backend:get'),
  restartBackend: () => ipcRenderer.invoke('backend:restart'),
  onBackend: (cb: (state: unknown) => void) => {
    const fn = (_e: unknown, s: unknown) => cb(s)
    ipcRenderer.on('backend:state', fn)
    return () => ipcRenderer.removeListener('backend:state', fn)
  },
  openVideo: (): Promise<string | null> => ipcRenderer.invoke('dialog:openVideo'),
  openAudio: (): Promise<string | null> => ipcRenderer.invoke('dialog:openAudio'),
  openFolder: (): Promise<string | null> => ipcRenderer.invoke('dialog:openFolder'),
  youtubeLogin: (): Promise<{ ok: boolean; browser?: string; reason?: string; message?: string }> => ipcRenderer.invoke('youtube:login'),
  youtubeStatus: (): Promise<{ loggedIn: boolean; browser: string | null }> => ipcRenderer.invoke('youtube:status'),
  youtubeLogout: (): Promise<boolean> => ipcRenderer.invoke('youtube:logout'),
  openPath: (p: string) => ipcRenderer.invoke('shell:openPath', p),
  showItem: (p: string) => ipcRenderer.invoke('shell:showItem', p),
  // Caminho real de um arquivo arrastado para a janela
  pathForFile: (f: File) => webUtils.getPathForFile(f)
}

contextBridge.exposeInMainWorld('clipcraft', api)
export type ClipCraftBridge = typeof api
