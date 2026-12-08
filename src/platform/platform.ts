// Platform helpers: saving files on web, Electron (Windows), Capacitor (Android) and Claude artifacts.
import { zipFiles } from './zip';

declare global {
  interface Window {
    swarasenseDesktop?: { saveFile: (name: string, data: ArrayBuffer) => Promise<string | null>; version: string };
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }
}

export type PlatformKind = 'web' | 'desktop' | 'android' | 'ios';

export function platform(): PlatformKind {
  if (typeof window === 'undefined') return 'web';
  if (window.swarasenseDesktop) return 'desktop';
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.()) return cap.getPlatform?.() === 'ios' ? 'ios' : 'android';
  return 'web';
}

export function inSandboxedFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

const ARTIFACT_EXT = new Set(['gif', 'png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'txt', 'json', 'md', 'csv', 'html', 'svg', 'pdf', 'zip']);

/** Inside a published Claude artifact, files go through the platform's downloads capability. */
async function artifactSave(blob: Blob, filename: string): Promise<string | null> {
  const claude = (window as any).claude;
  if (!claude || typeof claude.use !== 'function') return null;
  let downloads: any = null;
  try { downloads = await claude.use('downloads'); } catch { downloads = null; }
  if (!downloads) return null;
  const ext = filename.split('.').pop()!.toLowerCase();
  let name = filename;
  let data: Blob = blob;
  if (!ARTIFACT_EXT.has(ext)) {
    // WAV and MIDI are not on the allowed list here, so they travel inside a zip
    data = await zipFiles([{ name: filename, data: blob }]);
    name = filename.replace(/\.[^.]+$/, '') + '.zip';
  }
  try {
    await downloads.save({ filename: name, data });
    return name === filename ? 'Saved' : `Saved ${name} (unzip it to get ${filename})`;
  } catch (e: any) {
    const code = e?.code;
    if (code === 'declined') return 'Download cancelled';
    if (code === 'rate_limited') return 'A download prompt is already open';
    if (code === 'host_unavailable') return 'This app view cannot save files. Open SwaraSense in a browser to download.';
    return `Download not available here (${code ?? 'error'})`;
  }
}

/** Save or share a generated file. Returns a short message describing where it went. */
export async function saveBlob(blob: Blob, filename: string): Promise<string> {
  const viaArtifact = await artifactSave(blob, filename);
  if (viaArtifact) return viaArtifact;
  const kind = platform();
  if (kind === 'desktop' && window.swarasenseDesktop) {
    const path = await window.swarasenseDesktop.saveFile(filename, await blob.arrayBuffer());
    return path ? `Saved to ${path}` : 'Save cancelled';
  }
  if (kind === 'android' || kind === 'ios') {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const data = toBase64(await blob.arrayBuffer());
    const res = await Filesystem.writeFile({ path: filename, data, directory: Directory.Cache });
    try {
      await Share.share({ title: filename, url: res.uri, dialogTitle: 'Save or share' });
      return 'Opened the share sheet';
    } catch {
      const doc = await Filesystem.writeFile({ path: `SwaraSense/${filename}`, data, directory: Directory.Documents, recursive: true });
      return `Saved to ${doc.uri}`;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
  return inSandboxedFrame() ? 'Download started (if nothing appears, open SwaraSense in its own tab or the app)' : 'Download started';
}
