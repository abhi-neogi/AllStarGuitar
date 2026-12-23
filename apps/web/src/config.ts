import { deviceStorage } from './platform/storage';

/** API base baked in at build time (VITE_API_BASE). Empty = same origin (dev proxy / server-hosted build). */
const BUILD_API_BASE: string = ((import.meta.env?.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '');

/**
 * Where the AllStarGuitar server is. Set in Settings (e.g. http://192.168.1.3:8790 for the phone app),
 * falling back to the build-time value.
 */
export function apiBase(): string {
  return (deviceStorage.get<string>('serverUrl', '') || BUILD_API_BASE).replace(/\/$/, '');
}

export function setServerUrl(url: string): void {
  deviceStorage.set('serverUrl', url.trim().replace(/\/$/, ''));
}
