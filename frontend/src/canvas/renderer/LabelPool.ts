import { Container, Text, TextStyle } from "pixi.js";
import type { Camera } from "../camera/Camera";
import type { LabelFont } from "./labelMetrics";

export interface LabelStyle {
  readonly font: LabelFont;
  readonly fontSize: number;
  readonly fill: number;
  readonly fontWeight: "400" | "500" | "600";
  readonly letterSpacing?: number;
  readonly stroke?: { readonly color: number; readonly width: number };
}

const FONT_FAMILY = '"Segoe UI", "Inter", system-ui, sans-serif';

interface LabelEntry {
  readonly text: Text;
  worldX: number;
  worldY: number;
}

/**
 * Reuses Pixi Text instances across frames. Each label stores a world anchor
 * and is reprojected to screen space every frame: pan and zoom keep labels
 * glued to their element without regenerating any glyph texture.
 */
export class LabelPool {
  private readonly entries: LabelEntry[] = [];
  private readonly style: TextStyle;
  private readonly resolution: number;
  private readonly strokeWidth: number;
  private used = 0;

  constructor(
    private readonly container: Container,
    style: LabelStyle,
    resolution: number,
  ) {
    this.style = new TextStyle({
      fontFamily: FONT_FAMILY,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      fill: style.fill,
      letterSpacing: style.letterSpacing ?? 0,
      stroke: style.stroke,
    });
    this.resolution = resolution;
    this.strokeWidth = style.stroke?.width ?? 0;
  }

  /** Repaints every cached label after a theme switch (no texture allocation). */
  setPalette(fill: number, strokeColor: number): void {
    this.style.fill = fill;
    if (this.strokeWidth > 0) {
      this.style.stroke = { color: strokeColor, width: this.strokeWidth };
    }
  }

  begin(): void {
    this.used = 0;
  }

  place(value: string, worldX: number, worldY: number): void {
    if (!value) return;
    let entry = this.entries[this.used];
    if (!entry) {
      const text = new Text({ text: value, style: this.style, resolution: this.resolution });
      entry = { text, worldX, worldY };
      this.container.addChild(text);
      this.entries.push(entry);
    } else {
      if (entry.text.text !== value) entry.text.text = value;
      entry.worldX = worldX;
      entry.worldY = worldY;
    }
    entry.text.visible = true;
    this.used += 1;
  }

  /** Projects the used labels into screen space (cheap, no allocation). */
  reproject(camera: Camera): void {
    for (let index = 0; index < this.used; index += 1) {
      const entry = this.entries[index];
      if (!entry) continue;
      entry.text.position.set(
        Math.round((entry.worldX - camera.x) * camera.zoom + camera.width / 2),
        Math.round((entry.worldY - camera.y) * camera.zoom + camera.height / 2),
      );
    }
  }

  end(): void {
    for (let index = this.used; index < this.entries.length; index += 1) {
      const entry = this.entries[index];
      if (entry) entry.text.visible = false;
    }
  }

  destroy(): void {
    for (const entry of this.entries) entry.text.destroy({ texture: true });
    this.entries.length = 0;
    this.used = 0;
    this.style.destroy();
  }
}
