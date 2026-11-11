/** Remotion builds staticFile() URLs as `${window.remotion_staticBase}/${file}`, so the base has no trailing slash. */
export const staticBaseFromViteBase = (base: string): string => base.replace(/\/+$/, '');
