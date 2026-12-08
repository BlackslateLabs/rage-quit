import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from '../router'
import { LavaVat } from './lava'
import { ammPays, FLOOR_USD, fmtClock, STRIKE_CENTS, T_MAX, T_MIN } from './melt'
import { HazardTape, Wrap, useReducedMotion } from './parts'

const VAT_H = 600 // px; the beam and wordmark positions below are tuned to this
const CYCLE = 16 // s: 13 s melting toward expiry, 1.4 s at the bottom, 1.6 s refilling
const MELT_END = 13 / CYCLE
const HOLD_END = 14.4 / CYCLE
const STILL_T = 60 // reduced motion: freeze at one minute left

/** Where the demo clock is at time T (s), and what the AMM pays then. */
function cycleAt(T: number): { sec: number; pays: number } {
  const p = (T % CYCLE) / CYCLE
  const low = ammPays(T_MIN)
  if (p < MELT_END) {
    const u = p / MELT_END
    const sec = T_MIN + (T_MAX - T_MIN) * (1 - u) * (1 - u)
    return { sec, pays: ammPays(sec) }
  }
  if (p < HOLD_END) return { sec: T_MIN, pays: low }
  const r = (p - HOLD_END) / (1 - HOLD_END)
  const e = r * r * (3 - 2 * r)
  return { sec: T_MIN + (T_MAX - T_MIN) * e, pays: low + (ammPays(T_MAX) - low) * e }
}

/** Lava height (fraction of the vat): laps into the wordmark above the floor, drains hard below it. */
function lavaLevel(pays: number): number {
  const px = pays >= FLOOR_USD ? 300 + (pays - FLOOR_USD) * 1.9 : 300 * Math.pow(pays / FLOOR_USD, 1.2)
  return px / VAT_H
}

function useMeltClock(canvasRef: RefObject<HTMLCanvasElement | null>, boxRef: RefObject<HTMLDivElement | null>) {
  const reduced = useReducedMotion()
  const [sec, setSec] = useState(reduced ? STILL_T : T_MAX)

  useEffect(() => {
    const canvas = canvasRef.current
    const box = boxRef.current
    if (!canvas || !box) return
    const vat = new LavaVat(canvas)
    const fit = () => vat.resize(box.clientWidth, box.clientHeight)
    fit()
    const ro = new ResizeObserver(() => {
      fit()
      if (reduced) vat.draw(0, lavaLevel(ammPays(STILL_T)), 0)
    })
    ro.observe(box)

    if (reduced) {
      vat.draw(0, lavaLevel(ammPays(STILL_T)), 0)
      return () => ro.disconnect()
    }

    let raf = 0
    let visible = true
    let clock = 0 // seconds of animation actually shown (pauses offscreen)
    let last = 0
    let lastUi = 0
    const frame = (now: number) => {
      const dt = last ? (now - last) / 1000 : 1 / 60
      last = now
      clock += Math.min(dt, 0.1)
      const { sec: s, pays } = cycleAt(clock)
      vat.draw(clock, lavaLevel(pays), dt)
      if (now - lastUi > 100) {
        lastUi = now
        setSec(s)
      }
      raf = requestAnimationFrame(frame)
    }
    const start = () => {
      if (!raf) {
        last = 0
        raf = requestAnimationFrame(frame)
      }
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      if (visible) start()
      else stop()
    })
    io.observe(box)
    start()
    return () => {
      stop()
      io.disconnect()
      ro.disconnect()
    }
  }, [canvasRef, boxRef, reduced])

  return sec
}

export default function Hero() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const sec = useMeltClock(canvasRef, boxRef)
  const amm = ammPays(sec)
  const wins = amm < FLOOR_USD
  const gap = Math.round(Math.abs(FLOOR_USD - amm))

  return (
    <section aria-label="Rage Quit: liquidity melts, your exit doesn't">
      <HazardTape />
      <div ref={boxRef} className="relative overflow-hidden bg-pit" style={{ height: VAT_H }}>
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-glow"
          style={{ background: 'radial-gradient(ellipse 80% 55% at 50% 100%, rgba(255,90,31,.3), rgba(14,12,10,0) 70%)' }}
        />
        <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 block h-full w-full" />

        <div className="absolute inset-x-5 top-5 flex flex-wrap justify-between gap-3 font-mono text-[12px] font-semibold text-ash md:inset-x-10 md:text-[13px]">
          <span>
            VAT 01<span className="hidden sm:inline"> · pm-AMM DEPTH = L₀ × √(TIME LEFT)</span>
          </span>
          <span className="text-hazard">● REPLAY · REAL DEVNET RESERVES</span>
        </div>

        <div className="pointer-events-none absolute inset-x-0 flex flex-col items-center gap-1.5 px-4 text-center" style={{ bottom: 313 }}>
          <span className="font-stencil text-[clamp(17px,2.4vw,34px)] tracking-[3px] text-concrete">
            LIQUIDITY MELTS. YOUR EXIT DOESN'T.
          </span>
          <h1
            className="m-0 font-stencil text-[clamp(72px,28vw,120px)] font-normal leading-[.78] tracking-[4px] text-hazard sm:text-[clamp(60px,15vw,230px)]"
            style={{ WebkitTextStroke: '3px #111', textShadow: '0 10px 0 #111' }}
          >
            {/* Stacked on phones so the wordmark still fills the vat. */}
            <span className="block sm:inline">RAGE</span> <span className="block sm:inline">QUIT</span>
          </h1>
        </div>

        <div
          className="absolute inset-x-0 flex h-[26px] items-center justify-center transition-shadow duration-400"
          style={{
            bottom: 287,
            background: 'linear-gradient(#E6EBF0, #9AA4AE 55%, #5E666E)',
            boxShadow: `0 8px 20px rgba(0,0,0,.65), ${wins ? '0 0 40px 8px rgba(255,196,0,.45)' : '0 0 0 0 rgba(0,0,0,0)'}`,
          }}
        >
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{ background: 'radial-gradient(circle at 12px 13px, #3E454C 3px, rgba(0,0,0,0) 4px) 0 0 / 64px 26px repeat-x' }}
          />
          <span className="relative border-2 border-ink bg-hazard px-3 py-0.5 font-mono text-[13px] font-bold tracking-[2px] text-ink">
            FLOOR · {STRIKE_CENTS}¢ · GUARANTEED
          </span>
        </div>
      </div>
      <HazardTape reverse />

      <div className="border-b-[3px] border-soot bg-char">
        <Wrap className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] items-stretch gap-4 py-[22px] font-mono">
          <Gauge label="TIME LEFT">
            <span className="text-concrete">T−{fmtClock(sec)}</span>
          </Gauge>
          <Gauge label="AMM PAYS · 1,000 YES @ 79¢">
            <span className="text-ember">${Math.round(amm)}</span>
          </Gauge>
          <Gauge label="RAGE QUIT PAYS">
            <span className="text-hazard">${FLOOR_USD}</span>
          </Gauge>
          <div
            className={`flex items-center gap-3 border-2 px-4 py-3 ${wins ? 'border-alarm bg-[#2A0D0A]' : 'border-rust bg-char'}`}
          >
            <span
              aria-hidden="true"
              className={`h-[18px] w-[18px] flex-none rounded-full ${wins ? 'animate-blink bg-[#FF3B2F] shadow-[0_0_14px_#FF3B2F]' : 'bg-[#3BD16F] shadow-[0_0_14px_#3BD16F]'}`}
            />
            <span className="flex flex-col gap-1">
              <span className={`text-[11px] font-semibold ${wins ? 'text-white' : 'text-ash'}`}>
                {wins ? 'RAGE QUIT WINS BY' : 'AMM STILL AHEAD BY'}
              </span>
              <span className={`text-[26px] font-bold leading-none tabular-nums ${wins ? 'text-white' : 'text-ash'}`}>${gap}</span>
            </span>
          </div>
          <Link href="/market" className="btn-alarm grid place-items-center px-4 py-3.5 text-center font-sans text-lg font-black">
            Buy a guaranteed exit
          </Link>
        </Wrap>
      </div>
    </section>
  )
}

function Gauge({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-2 border-rust px-4 py-3">
      <span className="text-[11px] font-semibold text-ash">{label}</span>
      <span className="text-[34px] font-bold leading-none tabular-nums">{children}</span>
    </div>
  )
}
