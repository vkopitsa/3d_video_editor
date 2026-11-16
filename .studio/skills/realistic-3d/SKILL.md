---
name: realistic-3d
description: Make 3D objects and scenes look realistic, or match an attached screenshot/photo. Use when asked to make something "realistic", "like the photo/screenshot", "more detailed", or to fix how a model, material or light looks.
---

# Realistic 3D (three.js / R3F in Remotion)

## If the user attached an image
1. Look at it first. Write a short list: silhouette and proportions, part count and layout, materials (metal, rubber, glass, painted, worn), colours, surface detail (grooves, bolts, seams, labels), lighting and mood.
2. Compare with the current code (find the part via its `<Part id>` / source line in the Context, or `mcp__studio__get_context`). List the concrete differences, biggest first.
3. Fix them in that order. Match the reference, not a generic "better" look. Keep what already matches.
4. If no image was attached and the request says "like the photo", ask for it instead of guessing.

## Geometry
- Real proportions in metres. Check sizes against the neighbours (a step is ~0.4 m deep, a handrail ~0.9 m high).
- No perfect boxes: bevel edges (`RoundedBox` / `ExtrudeGeometry` bevel, radius 2-10 mm scaled), add chamfers, gaps and seams between panels.
- Add the small parts that sell realism: bolts, brackets, grooves, rims, cables, labels. Repeat with instancing (`<Instances>`) and give instanced parts an `instanceLabel`.
- Enough segments on curves (cylinders 32+, tori 48+) so silhouettes are smooth.

## Materials
- Reuse the project's material factories if it has them (see the project's look skill, e.g. `escalator-look`); otherwise create each material once at module level or with `useMemo` and dispose clones you create. Never make ad-hoc materials inside render.
- PBR values: metals `metalness 1`, roughness 0.2-0.5; painted metal `metalness 0`, roughness 0.4-0.7; rubber roughness 0.8-0.95; plastic 0.3-0.6. Pure black or white albedo looks fake: stay in 0.03-0.9.
- Break uniformity: seeded procedural roughness/normal maps, subtle colour variation, wear on edges, dirt in corners. Never unseeded `Math.random()`.
- Match the reference colours by eye, then check them under the scene lighting (they shift).

## Light and render
- Realism comes mostly from light: environment map, one key light with soft shadows, contact shadows / AO.
- Check that shadows reach the new geometry (`castShadow` / `receiveShadow`).
- Do not raise exposure to hide flat materials; fix the material.

## Rules
- Every frame is a pure function of the frame number. Do not touch timeline timings or part ids.
- GPU resources (environment maps, render targets, composer passes) are created once and released on unmount.
- Verify with one `view_frame` at a frame where the part is visible (draft), compare against the reference image, fix the biggest remaining difference, then stop. Say what still differs.
