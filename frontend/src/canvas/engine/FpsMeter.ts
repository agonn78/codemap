export class FpsMeter {
  private readonly samples: number[] = [];
  private cursor = 0;
  private filled = 0;
  private smoothed = 60;

  add(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0 || deltaMs > 1_000) return;
    this.samples[this.cursor] = deltaMs;
    this.cursor = (this.cursor + 1) % 30;
    this.filled = Math.min(30, this.filled + 1);

    let sum = 0;
    for (let index = 0; index < this.filled; index += 1) sum += this.samples[index] ?? 0;
    this.smoothed = this.filled > 0 ? 1_000 / (sum / this.filled) : 60;
  }

  get fps(): number {
    return Math.round(this.smoothed);
  }
}
