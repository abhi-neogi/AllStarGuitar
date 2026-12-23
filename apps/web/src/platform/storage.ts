/**
 * Small per-device settings (last instrument, theme...). Browser localStorage for now;
 * on Android swap this for @capacitor/preferences without touching components.
 */
export const deviceStorage = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`asg:${key}`);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown): void {
    try {
      localStorage.setItem(`asg:${key}`, JSON.stringify(value));
    } catch {
      // storage unavailable (private mode) - settings just won't persist
    }
  },
};
