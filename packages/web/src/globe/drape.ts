/**
 * The map's own drawing, as a texture around the globe. One image covers the
 * whole world; a second, sharp one covers whatever is in view once the camera
 * rests, so lines stay crisp however close it is.
 */
import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  Vector4,
  type Material,
} from "three";
import type { SurfaceDrawing } from "../../../core/src/cartography.js";

/** Texture coordinates: left and bottom edge, then width and height. */
export type Region = [u: number, v: number, width: number, height: number];

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function canvasTexture(anisotropy: number) {
  const texture = new CanvasTexture(document.createElement("canvas"));
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = anisotropy;
  return texture;
}
/** Textures cannot change size in place, so a new size starts a new one. */
function resize(texture: CanvasTexture, width: number, height: number) {
  const canvas = texture.image as HTMLCanvasElement;
  if (canvas.width === width && canvas.height === height) return canvas;
  texture.dispose();
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export class Drape {
  readonly world: CanvasTexture;
  private patch: CanvasTexture;
  private image: HTMLImageElement | null = null;
  private size = [1, 1];
  private limit: number;
  /** Counts drawings and patches, so that a stale patch gives up. */
  private job = 0;
  private uniforms = {
    patchMap: { value: null as CanvasTexture | null },
    patchBox: { value: new Vector4(0, 0, 1, 1) },
    patchOn: { value: 0 },
  };
  private goal = 0;

  constructor(capabilities: {
    maxTextureSize: number;
    getMaxAnisotropy(): number;
  }) {
    const anisotropy = Math.min(8, capabilities.getMaxAnisotropy());
    this.limit = Math.min(4096, capabilities.maxTextureSize);
    this.world = canvasTexture(anisotropy);
    this.world.wrapS = RepeatWrapping;
    this.patch = canvasTexture(anisotropy);
    this.uniforms.patchMap.value = this.patch;
  }

  /** Teaches a mapped material to prefer the sharp patch where there is one. */
  dress<T extends Material>(material: T): T {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform sampler2D patchMap;
          uniform vec4 patchBox;
          uniform float patchOn;`,
        )
        .replace(
          "#include <map_fragment>",
          `vec4 drawing = texture2D(map, vMapUv);
          vec2 spot = vec2(fract(vMapUv.x - patchBox.x), vMapUv.y - patchBox.y) / patchBox.zw;
          vec2 rim = min(spot, 1.0 - spot);
          drawing = mix(drawing, texture2D(patchMap, spot),
            patchOn * smoothstep(0.0, 0.03, min(rim.x, rim.y)));
          diffuseColor *= drawing;`,
        );
    };
    return material;
  }

  /** Takes over a new drawing. The old one stays up until this is ready. */
  async load(drawing: SurfaceDrawing, css: string): Promise<() => void> {
    const url = URL.createObjectURL(
      new Blob([drawing.svg(css)], { type: "image/svg+xml" }),
    );
    const image = new Image();
    try {
      image.src = url;
      await image.decode();
    } finally {
      URL.revokeObjectURL(url);
    }
    return () => {
      this.job++;
      this.image = image;
      this.size = [drawing.width, drawing.height];
      this.goal = this.uniforms.patchOn.value = 0;
      const width = this.limit,
        height = Math.round((width * drawing.height) / drawing.width);
      const canvas = resize(this.world, width, height);
      canvas.getContext("2d")!.drawImage(image, 0, 0, width, height);
      this.world.needsUpdate = true;
    };
  }

  /**
   * Redraws a region at `density` pixels per world width, if the world image is
   * not sharp enough for it. Works in strips to keep frames short, unless it
   * has to be done now.
   */
  async sharpen(region: Region, density: number, now = false): Promise<void> {
    const image = this.image;
    if (!image || density <= this.limit * 1.05) return;
    const job = ++this.job;
    const [u, v, du, dv] = region,
      [w, h] = this.size;
    // Whole pixels per turn, and a whole number of them left of the patch:
    // where it crosses the seam, two copies of the drawing then meet cleanly.
    const turn = Math.floor(
      Math.min(density, this.limit / du, (this.limit * w) / (dv * h)),
    );
    const tall = (turn * h) / w;
    const width = Math.min(this.limit, Math.ceil(du * turn)),
      height = Math.min(this.limit, Math.ceil(dv * tall));
    const left = Math.floor((u - Math.floor(u)) * turn),
      above = Math.max(0, Math.floor((1 - v - dv) * tall));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    const strips = now ? 1 : Math.ceil((width * height) / 1.2e6);
    for (let i = 0; i < strips; i++) {
      if (i) await nextFrame();
      if (job !== this.job) return;
      const from = Math.floor((height * i) / strips),
        to = Math.floor((height * (i + 1)) / strips);
      for (const copy of [0, turn])
        context.drawImage(
          image,
          0,
          ((above + from) / tall) * h,
          w,
          ((to - from) / tall) * h,
          copy - left,
          from,
          turn,
          to - from,
        );
    }
    this.patch.dispose();
    this.patch.image = canvas;
    this.patch.needsUpdate = true;
    this.uniforms.patchBox.value.set(
      left / turn,
      1 - (above + height) / tall,
      width / turn,
      height / tall,
    );
    this.uniforms.patchOn.value = now ? 1 : 0;
    this.goal = 1;
  }

  /** Whether the current patch still serves this view. */
  covers([u, v, du, dv]: Region, density: number) {
    if (density <= this.limit * 1.05) return true;
    if (!this.goal) return false;
    const box = this.uniforms.patchBox.value;
    const canvas = this.patch.image as HTMLCanvasElement;
    const offset = u - box.x - Math.floor(u - box.x + 1e-6);
    return (
      offset + du <= box.z + 1e-6 &&
      v >= box.y - 1e-6 &&
      v + dv <= box.y + box.w + 1e-6 &&
      canvas.width / box.z >= density * 0.8
    );
  }

  /** Fades a new patch in; true while there is more to fade. */
  step(dt: number): boolean {
    const on = this.uniforms.patchOn;
    if (on.value === this.goal) return false;
    on.value = Math.min(this.goal, on.value + dt * 6);
    return true;
  }
}
