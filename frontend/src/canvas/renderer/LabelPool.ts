import { Container, Text, TextStyle } from "pixi.js";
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

/**
 * Reuses Pixi Text instances across frames. Labels live in screen space, so
 * their textures never need to be regenerated when the camera moves.
 */
export class LabelPool {
  private readonly entries: Text[] = [];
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

  place(value: string, x: number, y: number): void {
    if (!value) return;
    let text = this.entries[this.used];
    if (!text) {
      text = new Text({ text: value, style: this.style, resolution: this.resolution });
      this.container.addChild(text);
      this.entries.push(text);
    } else if (text.text !== value) {
      text.text = value;
    }
    text.position.set(Math.round(x), Math.round(y));
    text.visible = true;
    this.used += 1;
  }

  end(): void {
    for (let index = this.used; index < this.entries.length; index += 1) {
      const text = this.entries[index];
      if (text) text.visible = false;
    }
  }

  destroy(): void {
    for (const text of this.entries) text.destroy({ texture: true });
    this.entries.length = 0;
    this.used = 0;
    this.style.destroy();
  }
}
