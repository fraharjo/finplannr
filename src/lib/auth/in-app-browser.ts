export interface InAppBrowserInfo {
  isInAppBrowser: boolean;
  appName: string | null;
}

const KNOWN_IN_APP_PATTERNS: ReadonlyArray<{ pattern: RegExp; appName: string }> = [
  { pattern: /WhatsApp/i, appName: 'WhatsApp' },
  { pattern: /Instagram/i, appName: 'Instagram' },
  { pattern: /\b(?:FBAN|FBAV|FB_IAB|FBIOS)\b/i, appName: 'Facebook' },
  { pattern: /\bLine\//i, appName: 'LINE' },
  { pattern: /BytedanceWebview|musical_ly|TikTok/i, appName: 'TikTok' },
  { pattern: /Telegram/i, appName: 'Telegram' },
];

/**
 * Detects whether a User-Agent belongs to an embedded in-app browser (WhatsApp,
 * Instagram, Facebook, LINE, TikTok, Telegram, or generic Android/iOS WebView)
 * where Google OAuth often fails or is blocked by Google's disallowed_useragent policy.
 */
export function detectInAppBrowser(userAgent: string | null | undefined): InAppBrowserInfo {
  if (!userAgent || typeof userAgent !== 'string') {
    return { isInAppBrowser: false, appName: null };
  }

  for (const { pattern, appName } of KNOWN_IN_APP_PATTERNS) {
    if (pattern.test(userAgent)) {
      return { isInAppBrowser: true, appName };
    }
  }

  // Generic Android WebView marker (`; wv)` or `Version/x.x` inside Android WebView)
  if (/;\s*wv\b/i.test(userAgent)) {
    return { isInAppBrowser: true, appName: 'Browser Aplikasi' };
  }

  // Generic iOS WKWebView/UIWebView: AppleWebKit on iPhone/iPad/iPod without Safari or known third-party iOS browsers
  const isIosDevice = /\b(?:iPhone|iPad|iPod)\b/i.test(userAgent);
  const hasWebKit = /AppleWebKit/i.test(userAgent);
  const hasStandardIosBrowserToken = /\b(?:Safari|CriOS|FxiOS|EdgiOS|OPiOS)\b/i.test(userAgent);
  if (isIosDevice && hasWebKit && !hasStandardIosBrowserToken) {
    return { isInAppBrowser: true, appName: 'Browser Aplikasi' };
  }

  return { isInAppBrowser: false, appName: null };
}
