// Online state: the app kit's, under the names the app uses.
const { net } = window.AppKit.offline;

/** True when we should act offline. */
export const isOffline = () => net.offline();

/** A request got through. */
export const markOnline = () => net.markOnline();

/** A fetch threw a network error. */
export const markOffline = () => net.markOffline();

export { net };
