/** Returns true when running inside the Electron desktop wrapper */
export const isDesktop = (): boolean =>
  typeof (window as any).bizDesktop !== 'undefined';

