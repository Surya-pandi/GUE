export function isSameRequestOrigin(origin: string | null, requestUrl: string) {
  if (!origin) return false;
  try {
    const originUrl = new URL(origin);
    return originUrl.origin === origin && originUrl.origin === new URL(requestUrl).origin;
  } catch {
    return false;
  }
}
