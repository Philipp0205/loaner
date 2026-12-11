// Every string the offline feature shows. Plain words, no em dashes.
export const OFFLINE_COPY = {
  offline: "Offline",
  pending: (n) => (n === 1 ? "1 change waiting to sync" : `${n} changes waiting to sync`),
  synced: "All changes synced",
  conflict: (name) => `${name} was changed on another phone, so we kept that`,
  needsConnection: "You are offline. This needs a connection.",
  savedOffline: "Saved on this phone. It syncs when you are back online.",
  cannotReach: "Cannot reach Boxophil. Check your connection.",
};
