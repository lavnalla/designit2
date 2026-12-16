/** One inference at a time; result ownership is tied to the media generation. */
export class FrameGate {
  private generation = 0;
  private pending: { generation: number; sequence: number } | null = null;
  private sequence = 0;
  reset() { this.generation += 1; this.pending = null; }
  begin() {
    if (this.pending) return null;
    this.pending = { generation: this.generation, sequence: ++this.sequence };
    return this.pending;
  }
  finish(token: { generation: number; sequence: number }) {
    if (this.pending !== token || token.generation !== this.generation) return false;
    this.pending = null;
    return true;
  }
  get busy() { return this.pending !== null; }
}
