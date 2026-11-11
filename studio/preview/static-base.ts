import { staticBaseFromViteBase } from '../shared/staticBase';

// Must be imported BEFORE '@project': the preview is served only under /<secret>/, so staticFile() has to resolve
// there (served from the project's public/ via Vite publicDir) instead of at the guarded root.
(window as unknown as { remotion_staticBase: string }).remotion_staticBase = staticBaseFromViteBase(import.meta.env.BASE_URL);
