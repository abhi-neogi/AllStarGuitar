import { Capacitor } from '@capacitor/core';

/** True inside the Android (or iOS) app, false in a normal browser. */
export const isNative = (): boolean => Capacitor.isNativePlatform();
