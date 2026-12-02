// Pure: whether the browser's screen lock can be trusted on this phone. No React, Next or database here.

/**
 * WebKit bug 254545: from iOS 16.4 to 18.3 the lock did nothing in an app added to the Home Screen.
 * In a tab it works. Without the API there is nothing to ask.
 */
export function wakeLockWorks(ua: string, standalone: boolean, hasApi: boolean): boolean {
  if (!hasApi) return false;
  if (!standalone) return true;
  const m = /(?:iPhone OS|CPU OS) (\d+)_(\d+)/.exec(ua);
  if (!m) return true;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return major > 18 || (major === 18 && minor >= 4);
}
