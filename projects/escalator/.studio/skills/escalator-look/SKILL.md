---
name: escalator-look
description: Where the escalator project's look lives (src/look/ materials, textures, environment, post, shadow flags) and its look rules. Use together with the global realistic-3d skill when changing materials, light, shadows or post in the escalator project.
---

# Escalator look specifics

Use together with the global `realistic-3d` skill. Paths are relative to `projects/escalator`.

- **Materials:** use the factories in `src/look/materials.ts`; add a new factory there instead of an ad-hoc `MeshStandardMaterial`. Shared materials mount with `dispose={null}`; dispose clones with `disposeMaterial()`, never `material.dispose()`.
- **Textures:** seeded procedural roughness/normal maps from `src/look/textures.ts`.
- **Light:** environment map in `src/look/Environment.tsx`, lights in `src/look/Lighting.tsx`, contact shadows / AO (N8AO) in `src/look/Post.tsx`.
- **Shadows:** check `castShadow` / `receiveShadow` and `src/look/ShadowFlags.tsx`.
- **Quality:** `quality` (`draft`/`final`) controls shadow map size and post; the Player uses draft, renders use final. The look wins over render time.
- **Do not touch** `src/timeline.ts` timings, scene boundaries or part ids. Every pickable mesh stays wrapped in `<Part id>` and listed in `studio.json`.
- PMREM, render targets and composer passes are created once per renderer and cached; release them on unmount.
- Verify a part with a draft still (`npm run still -- --frame=N --out=out/x.png`, needs approval) or `view_frame`, and delete scratch stills.
