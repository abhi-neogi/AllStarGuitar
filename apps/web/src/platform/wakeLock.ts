import { isNative } from './native';

/** Keeps the screen awake while auto-scrolling or playing. Uses the keep-awake plugin in the Android app. */
type Sentinel = { release(): Promise<void> };
let sentinel: Sentinel | null = null;
let wanted = 0;
let nativeOn = false;

export async function acquireWakeLock(): Promise<void> {
  wanted++;
  if (isNative()) {
    if (nativeOn) return;
    nativeOn = true;
    const { KeepAwake } = await import('@capacitor-community/keep-awake');
    await KeepAwake.keepAwake().catch(() => undefined);
    return;
  }
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } };
  if (sentinel || !nav.wakeLock) return;
  try {
    sentinel = await nav.wakeLock.request('screen');
  } catch {
    // not allowed (e.g. tab hidden) - harmless
  }
}

export async function releaseWakeLock(): Promise<void> {
  wanted = Math.max(0, wanted - 1);
  if (wanted > 0) return;
  if (isNative()) {
    if (!nativeOn) return;
    nativeOn = false;
    const { KeepAwake } = await import('@capacitor-community/keep-awake');
    await KeepAwake.allowSleep().catch(() => undefined);
    return;
  }
  if (!sentinel) return;
  const s = sentinel;
  sentinel = null;
  await s.release().catch(() => undefined);
}
