import { Effect, BlendFunction } from "postprocessing";
import { Uniform } from "three";

const fragment = /* glsl */ `
uniform float exposure;
uniform float frame;
uniform float contrast;
uniform float vignette;
uniform vec3 coolShadows;
uniform vec3 warmHighlights;

// three.js ACESFilmicToneMapping (Stephen Hill fit), identical to the renderer's built-in operator.
const mat3 ACESInputMat = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
const mat3 ACESOutputMat = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
vec3 rrtAndOdtFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFilmic(vec3 c) {
  c *= exposure / 0.6;
  c = ACESInputMat * c;
  c = rrtAndOdtFit(c);
  c = ACESOutputMat * c;
  return clamp(c, 0.0, 1.0);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = acesFilmic(max(inputColor.rgb, 0.0));
  // grade in a perceptual (gamma 2.2) space
  c = pow(c, vec3(1.0 / 2.2));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = (c - 0.5) * contrast + 0.5;                       // gentle S-ish contrast about mid grey
  c *= mix(coolShadows, warmHighlights, smoothstep(0.1, 0.8, l)); // cool shadows, neutral-warm highlights
  vec2 d = uv - 0.5;
  d.x *= 1.15;
  c *= 1.0 - vignette * smoothstep(0.25, 0.85, length(d));
  // 1/255 triangular-ish dither, seeded by pixel and frame number: kills banding in gradients, stays deterministic
  float n = hash12(gl_FragCoord.xy + frame * 17.0) + hash12(gl_FragCoord.yx * 1.37 + frame * 31.0) - 1.0;
  c += n / 255.0;
  c = pow(clamp(c, 0.0, 1.0), vec3(2.2));
  outputColor = vec4(c, inputColor.a);
}
`;

/** Tone mapping (ACES, as in the renderer) plus a mild cool filmic grade, light vignette and dither. */
export class GradeEffect extends Effect {
  constructor() {
    super("GradeEffect", fragment, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([
        ["exposure", new Uniform(1.0)],
        ["frame", new Uniform(0)],
        ["contrast", new Uniform(1.1)],
        ["vignette", new Uniform(0.16)],
        ["coolShadows", new Uniform([0.975, 0.992, 1.03])],
        ["warmHighlights", new Uniform([1.01, 1.0, 0.985])],
      ]),
    });
  }
  set frame(f: number) {
    this.uniforms.get("frame")!.value = f;
  }
}
