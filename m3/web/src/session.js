// Same-origin invalidation only. Never publish identity, cookies or campaign data.
// Reuse one channel so the tab initiating a change does not notify itself.
export const sessionChanges = typeof BroadcastChannel === 'function' && typeof window !== 'undefined'
  ? new BroadcastChannel('campaignrepo-session')
  : null;
