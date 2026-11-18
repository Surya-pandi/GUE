export function validPushEndpoint(value: string) {
  try {
    const url = new URL(value);
    const hosts = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "web.push.apple.com", "notify.windows.com"];
    return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443") &&
      hosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch { return false; }
}
