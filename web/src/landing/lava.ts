// Metaball lava for the hero vat. A low-res ImageData field (≈2.8 CSS px per pixel, upscaled
// by the browser: chunky on purpose, but not blocky) with a wavy surface, falling drips that merge into it, a heat ramp
// (deep red → orange → white-hot), a bright rim at the skin and drifting dark crust.

// The shapes are designed in "cells" of 4.5 CSS px; RES pixels are rendered per cell per axis.
const CSS_PX_PER_CELL = 4.5
const RES = 1.6

interface Drip {
  x: number
  y: number
  vy: number
  r: number
  wait: number
}

export class LavaVat {
  private ctx: CanvasRenderingContext2D
  private img: ImageData | null = null
  private wave = new Float32Array(0)
  private drips: Drip[] = []
  private W = 0
  private H = 0
  private canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2d canvas unavailable')
    this.ctx = ctx
  }

  /** Match the field to the element's CSS size. Cheap to call on every resize. */
  resize(cssW: number, cssH: number) {
    const W = Math.max(64, Math.round((cssW / CSS_PX_PER_CELL) * RES))
    const H = Math.max(64, Math.round((cssH / CSS_PX_PER_CELL) * RES))
    if (W === this.W && H === this.H) return
    this.W = this.canvas.width = W
    this.H = this.canvas.height = H
    this.img = this.ctx.createImageData(W, H)
    this.wave = new Float32Array(W)
    const n = Math.max(3, Math.min(12, Math.round(W / RES / 36)))
    this.drips = Array.from({ length: n }, () => ({ x: (Math.random() * W) / RES, y: -20, vy: 0, r: 5 + Math.random() * 4, wait: Math.random() * 2.5 }))
  }

  /**
   * Draw one frame.
   * @param T     seconds since start (drives waves and crust)
   * @param level lava surface as a fraction of the height, from the bottom (0..1)
   * @param dt    seconds since the last frame (drip physics)
   */
  draw(T: number, level: number, dt: number) {
    const { W, H, img, wave, drips } = this
    if (!img) return
    const d = img.data
    // Physics and the field are in cell units; pixel (px, py) samples cell (px / RES, py / RES).
    const Wc = W / RES
    const surf = (H / RES) * (1 - level)
    for (let px = 0; px < W; px++) {
      const x = px / RES
      wave[px] = surf + Math.sin(x * 0.06 + T * 1.4) * 2 + Math.sin(x * 0.021 - T * 0.9) * 3 + Math.sin(x * 0.17 + T * 2.3) * 0.8
    }

    const step = Math.min(dt, 0.05)
    for (const q of drips) {
      if (q.wait > 0) {
        q.wait -= step
        continue
      }
      q.vy += 26 * step
      q.y += q.vy * step * 3
      if (q.y > surf + 6) {
        q.x = 10 + Math.random() * (Wc - 20)
        q.y = -12
        q.vy = 0
        q.r = 5 + Math.random() * 4
        q.wait = 0.3 + Math.random() * 2
      }
    }
    const live = drips.filter((q) => q.wait <= 0)

    let i = 0
    for (let py = 0; py < H; py++) {
      const y = py / RES
      for (let px = 0; px < W; px++, i += 4) {
        const x = px / RES
        const dy = y - wave[px]
        // Heat saturates a few cells under the skin so a full vat stays orange; drips add the white-hot spots.
        let f = dy > 0 ? 1.2 + 1.5 * (1 - Math.exp(-dy * 0.07)) : 1.2 * Math.exp(dy * 0.32)
        for (const q of live) {
          const ax = x - q.x
          const ay = y - q.y
          const by = y - (q.y - q.r * 1.6) // a tail above each drip so it reads as falling
          const r2 = q.r * q.r
          f += r2 / (ax * ax + ay * ay + 1) + (0.45 * r2) / (ax * ax * 2.2 + by * by + 1)
        }
        if (f < 0.85) {
          d[i + 3] = 0
          continue
        }
        const a = Math.min(1, (f - 0.85) / 0.25)
        const h = Math.min(1, Math.max(0, (f - 1) / 2.6))
        let r: number, g: number, b: number
        if (h < 0.35) {
          const u = h / 0.35
          r = 122 + 133 * u
          g = 18 + 59 * u
          b = 0
        } else if (h < 0.7) {
          const u = (h - 0.35) / 0.35
          r = 255
          g = 77 + 77 * u
          b = 31 * u
        } else {
          const u = (h - 0.7) / 0.3
          r = 255
          g = 154 + 70 * u
          b = 31 + 107 * u
        }
        const rim = Math.exp(-((f - 1.05) * (f - 1.05)) / 0.006) * 70
        const crust =
          Math.sin(x * 0.16 + T * 0.6) * Math.sin(y * 0.23 - T * 0.45) * Math.sin((x + y) * 0.05 + T * 0.3) +
          0.35 * Math.sin(x * 0.037 - y * 0.051 + T * 0.2) * Math.sin(x * 0.011 + y * 0.09 - T * 0.25)
        if (h > 0.15) {
          // soft-edged dark crust plates drifting on the surface
          const c = Math.min(1, Math.max(0, (crust - 0.4) / 0.3))
          const k = c * c * (3 - 2 * c)
          r *= 1 - 0.45 * k
          g *= 1 - 0.55 * k
          b *= 1 - 0.6 * k
        }
        d[i] = Math.min(255, r + rim)
        d[i + 1] = Math.min(255, g + rim * 0.7)
        d[i + 2] = b
        d[i + 3] = 255 * a
      }
    }
    this.ctx.putImageData(img, 0, 0)
  }
}
