export function trackEvent(name, data) {
  const umami = window.umami;
  if (!umami || typeof umami.track !== 'function') return;
  try {
    if (data) umami.track(name, data);
    else umami.track(name);
  } catch {
    /* ignore */
  }
}
