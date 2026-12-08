import { Buffer, BufferUsage, Container, Geometry, Mesh, Shader } from "pixi.js";
import type { Camera } from "../camera/Camera";
import type { FileBox } from "../../types/layout";
import type { Rect } from "../../types";

const CHUNK_SIZE = 1_500;
const INSTANCE_FLOATS = 8;
const INSTANCE_STRIDE = INSTANCE_FLOATS * 4;

interface InstancedChunk {
  readonly key: string;
  readonly container: Container;
  readonly mesh: Mesh<Geometry, Shader>;
  readonly geometry: Geometry;
  readonly instanceBuffer: Buffer;
  readonly data: Float32Array;
  readonly files: readonly FileBox[];
  readonly bounds: Rect;
}

const VERTEX_SHADER = `
in vec2 aPosition;
in vec2 aOrigin;
in vec2 aSize;
in vec4 aColor;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

out vec4 vColor;

void main(void) {
  vec2 position = aOrigin + aPosition * aSize;
  mat3 modelViewProjection = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((modelViewProjection * vec3(position, 1.0)).xy, 0.0, 1.0);
  vColor = aColor;
}
`;

const FRAGMENT_SHADER = `
in vec4 vColor;
out vec4 finalColor;

void main(void) {
  finalColor = vColor;
}
`;

/**
 * Experimental instanced renderer for file tiles. One base quad is shared by
 * every file; each chunk carries an instance buffer with origin, size and
 * colour. Enable it with ?renderer=instanced while comparing against the
 * historical Graphics renderer.
 */
export class InstancedFiles {
  readonly layer = new Container();
  private readonly shader: Shader;
  private readonly quadBuffer: Buffer;
  private readonly indexBuffer: Buffer;
  private chunks: InstancedChunk[] = [];
  private alpha = 1;
  private colorForFile: (id: string) => number = () => 0x808080;

  constructor() {
    this.layer.label = "codemap-instanced-files";
    this.shader = Shader.from({
      gl: { vertex: VERTEX_SHADER, fragment: FRAGMENT_SHADER },
    });
    this.quadBuffer = new Buffer({
      data: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
      label: "codemap-instanced-quad",
    });
    this.indexBuffer = new Buffer({
      data: new Uint32Array([0, 1, 2, 0, 2, 3]),
      usage: BufferUsage.INDEX | BufferUsage.COPY_DST,
      label: "codemap-instanced-index",
    });
  }

  get chunkCount(): number {
    return this.chunks.length;
  }

  setFiles(
    files: readonly FileBox[],
    colorForFile: (id: string) => number,
    alpha: number,
  ): void {
    this.colorForFile = colorForFile;
    this.alpha = alpha;
    this.clearChunks();
    const buckets = new Map<string, FileBox[]>();
    for (const file of files) {
      const key = chunkKey(file);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(file);
      else buckets.set(key, [file]);
    }
    for (const [key, chunkFiles] of buckets) {
      this.chunks.push(this.createChunk(key, chunkFiles));
    }
  }

  /** Rebuilds only the chunks whose position or membership changed. */
  rebuildChunks(
    keys: ReadonlySet<string>,
    files: readonly FileBox[],
    colorForFile: (id: string) => number,
    alpha: number,
  ): void {
    this.colorForFile = colorForFile;
    this.alpha = alpha;
    const affected = new Set(keys);
    for (const chunk of [...this.chunks]) {
      if (affected.has(chunk.key)) this.destroyChunk(chunk);
    }
    const buckets = new Map<string, FileBox[]>();
    for (const file of files) {
      const key = chunkKey(file);
      if (!affected.has(key)) continue;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(file);
      else buckets.set(key, [file]);
    }
    for (const [key, chunkFiles] of buckets) {
      this.chunks.push(this.createChunk(key, chunkFiles));
    }
  }

  /** Recolours all instances without rebuilding geometry. */
  setColors(colorForFile: (id: string) => number, alpha: number): void {
    this.colorForFile = colorForFile;
    this.alpha = alpha;
    for (const chunk of this.chunks) {
      let offset = 0;
      for (const file of chunk.files) {
        writeColor(chunk.data, offset, colorForFile(file.id), alpha);
        offset += INSTANCE_FLOATS;
      }
      chunk.instanceBuffer.update();
    }
  }

  /** Updates chunk visibility and returns the number of visible chunks. */
  update(camera: Camera): number {
    const viewport = camera.getVisibleWorldRect(80);
    let visible = 0;
    for (const chunk of this.chunks) {
      const bounds = chunk.bounds;
      const isVisible =
        bounds.x < viewport.x + viewport.width &&
        bounds.x + bounds.width > viewport.x &&
        bounds.y < viewport.y + viewport.height &&
        bounds.y + bounds.height > viewport.y;
      chunk.container.visible = isVisible;
      if (isVisible) visible += 1;
    }
    return visible;
  }

  destroy(): void {
    this.clearChunks();
    this.layer.parent?.removeChild(this.layer);
    this.layer.destroy();
    this.shader.destroy(true);
    this.quadBuffer.destroy();
    this.indexBuffer.destroy();
  }

  private clearChunks(): void {
    for (const chunk of this.chunks) this.destroyChunk(chunk);
    this.chunks = [];
  }

  private destroyChunk(chunk: InstancedChunk): void {
    this.layer.removeChild(chunk.container);
    chunk.container.destroy({ children: true });
    chunk.geometry.destroy(false);
    chunk.instanceBuffer.destroy();
    this.chunks = this.chunks.filter((candidate) => candidate !== chunk);
  }

  private createChunk(key: string, files: FileBox[]): InstancedChunk {
    const data = new Float32Array(files.length * INSTANCE_FLOATS);
    let offset = 0;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const file of files) {
      data[offset] = file.x;
      data[offset + 1] = file.y;
      data[offset + 2] = file.width;
      data[offset + 3] = file.height;
      writeColor(data, offset, this.colorForFile(file.id), this.alpha);
      offset += INSTANCE_FLOATS;
      minX = Math.min(minX, file.x);
      minY = Math.min(minY, file.y);
      maxX = Math.max(maxX, file.x + file.width);
      maxY = Math.max(maxY, file.y + file.height);
    }

    const instanceBuffer = new Buffer({
      data,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
      shrinkToFit: false,
      label: "codemap-instances-" + key,
    });
    const geometry = new Geometry({
      attributes: {
        aPosition: {
          buffer: this.quadBuffer,
          format: "float32x2",
          stride: 2 * 4,
          offset: 0,
        },
        aOrigin: {
          buffer: instanceBuffer,
          format: "float32x2",
          stride: INSTANCE_STRIDE,
          offset: 0,
          instance: true,
          divisor: 1,
        },
        aSize: {
          buffer: instanceBuffer,
          format: "float32x2",
          stride: INSTANCE_STRIDE,
          offset: 2 * 4,
          instance: true,
          divisor: 1,
        },
        aColor: {
          buffer: instanceBuffer,
          format: "float32x4",
          stride: INSTANCE_STRIDE,
          offset: 4 * 4,
          instance: true,
          divisor: 1,
        },
      },
      indexBuffer: this.indexBuffer,
      instanceCount: files.length,
    });
    const mesh = new Mesh({ geometry, shader: this.shader });
    const container = new Container();
    container.addChild(mesh);
    container.visible = false;
    this.layer.addChild(container);
    return {
      key,
      container,
      mesh,
      geometry,
      instanceBuffer,
      data,
      files,
      bounds: {
        x: Number.isFinite(minX) ? minX : 0,
        y: Number.isFinite(minY) ? minY : 0,
        width: Math.max(0, maxX - minX),
        height: Math.max(0, maxY - minY),
      },
    };
  }
}

function writeColor(data: Float32Array, offset: number, color: number, alpha: number): void {
  data[offset + 4] = ((color >> 16) & 0xff) / 255;
  data[offset + 5] = ((color >> 8) & 0xff) / 255;
  data[offset + 6] = (color & 0xff) / 255;
  data[offset + 7] = alpha;
}

function chunkKey(file: FileBox): string {
  return Math.floor(file.x / CHUNK_SIZE) + ":" + Math.floor(file.y / CHUNK_SIZE);
}
