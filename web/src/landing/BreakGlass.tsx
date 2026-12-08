import { useEffect, useRef, useState } from 'react'
import { Tag, Wrap } from './parts'

// Scripted replay of exercise(NO, 1,000) against an escrow that already holds 1,000 YES and $0:
// the program takes the NO, CPIs pm-AMM redeem_pair (1,000 pairs → $1,000), then pays $400.

const SHARDS: Array<[string, string, string, number, number, number]> = [
  ['0%', '0%', 'polygon(0 0,100% 0,60% 100%)', -160, -40, -70],
  ['30%', '0%', 'polygon(0 0,100% 10%,40% 100%)', -40, 260, 50],
  ['62%', '0%', 'polygon(0 0,100% 0,100% 80%)', 170, -30, 80],
  ['0%', '33%', 'polygon(0 0,100% 40%,20% 100%)', -200, 180, -40],
  ['35%', '35%', 'polygon(20% 0,100% 30%,60% 100%,0 70%)', 30, 320, 120],
  ['66%', '33%', 'polygon(0 20%,100% 0,80% 100%)', 210, 200, -90],
  ['0%', '66%', 'polygon(0 0,90% 40%,0 100%)', -150, 300, 60],
  ['33%', '64%', 'polygon(0 30%,100% 0,70% 100%)', -20, 380, -130],
  ['64%', '64%', 'polygon(30% 0,100% 0,100% 100%,0 80%)', 180, 340, 40],
]

const LOG = [
  { label: '1,000 NO → escrow', value: 'OK', color: 'text-concrete' },
  { label: 'redeem_pair(1,000) via pm-AMM', value: '+$1,000.00', color: 'text-hazard' },
  { label: 'paid to you at 40¢', value: '$400.00', color: 'text-ember' },
  { label: 'escrow left · tokens left', value: '$600.00 · 0', color: 'text-concrete' },
]

const STEP_LABELS = ['TAP THE GLASS TO CRACK IT', 'TAP AGAIN TO BREAK IT', 'PULL THE BUTTON', 'EXIT PAID']

type Stage = 0 | 1 | 2 // intact, cracked, broken

export default function BreakGlass() {
  const [stage, setStage] = useState<Stage>(0)
  const [fly, setFly] = useState(false)
  const [fired, setFired] = useState(false)
  const [step, setStep] = useState(0) // log lines shown; 5 = confirmed
  const [tally, setTally] = useState(0)
  const [shake, setShake] = useState(false)
  const timers = useRef<number[]>([])
  const raf = useRef(0)

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout)
      cancelAnimationFrame(raf.current)
    },
    [],
  )

  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms))
  const jolt = () => {
    setShake(false)
    requestAnimationFrame(() => setShake(true))
    later(() => setShake(false), 400)
  }

  function hit() {
    if (stage === 0) {
      setStage(1)
      jolt()
    } else if (stage === 1) {
      setStage(2)
      setFly(false)
      jolt()
      later(() => setFly(true), 30)
    }
  }

  function pull() {
    if (stage < 2 || fired) return
    setFired(true)
    setStep(0)
    setTally(0)
    jolt()
    const t0 = performance.now()
    const tick = (now: number) => {
      const e = (now - t0) / 1000
      setStep(e < 0.3 ? 1 : e < 0.75 ? 2 : e < 1.25 ? 3 : 4)
      setTally(Math.min(400, Math.max(0, ((e - 0.75) / 0.7) * 400)))
      if (e > 1.7) {
        setTally(400)
        setStep(5)
        return
      }
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }

  function reset() {
    cancelAnimationFrame(raf.current)
    setStage(0)
    setFly(false)
    setFired(false)
    setStep(0)
    setTally(0)
  }

  const idx = fired ? 3 : stage
  const lines = fired ? LOG.slice(0, Math.min(4, step)) : []
  const status = !fired ? 'READY' : step >= 5 ? 'CONFIRMED' : 'SENDING…'

  return (
    <section id="button" className={`relative scroll-mt-4 overflow-hidden ${shake ? 'animate-shake' : ''}`}>
      {fired && <div aria-hidden="true" className="pointer-events-none absolute inset-0 animate-alarm bg-alarm opacity-0" />}
      <Wrap className="relative flex flex-wrap items-start gap-14 py-20 md:py-28">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-6">
          <Tag tone="hazard">TRY IT · THE NO HOLDER QUITS</Tag>
          <h2 className="stencil-h2">
            Break glass.
            <br />
            <span className="text-hazard">Pull. Get paid.</span>
          </h2>
          <p className="m-0 max-w-[520px] text-lg leading-[1.55] text-ash">
            The escrow already holds 1,000 YES from an earlier quitter and has $0 cash. Pull anyway: the pairs redeem first, then
            you get paid, all in one Solana transaction.
          </p>
          <div className="flex max-w-[520px] flex-col gap-2.5 border-2 border-rust bg-char p-[22px] font-mono" aria-live="polite">
            <div className="flex justify-between gap-3 text-[13px] font-semibold text-ash">
              <span>exercise(NO, 1,000) at 40¢</span>
              <span className="text-hazard">{status}</span>
            </div>
            <div className={`text-[64px] font-bold leading-none tabular-nums ${tally > 0 ? 'text-hazard' : 'text-[#4A423A]'}`}>
              ${tally.toFixed(2)}
            </div>
            {lines.map((l) => (
              <div key={l.label} className="flex animate-line-in justify-between gap-4 border-t border-rust py-[9px] text-[15px]">
                <span className="text-ash">{l.label}</span>
                <span className={`font-bold ${l.color}`}>{l.value}</span>
              </div>
            ))}
            {fired && (
              <button
                type="button"
                onClick={reset}
                className="mt-1.5 min-h-11 cursor-pointer self-start border-0 bg-hazard px-4 font-mono text-sm font-bold text-ink"
              >
                Reset the box
              </button>
            )}
          </div>
        </div>

        <div className="mx-auto flex max-w-[420px] flex-[1_1_320px] flex-col items-center">
          <div className="relative z-[2] h-14 w-24">
            {fired && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-1/2 -mt-[800px] -ml-[800px] h-[1600px] w-[1600px] animate-beacon opacity-30"
                style={{
                  background:
                    'conic-gradient(from 0deg, rgba(255,214,60,.95), rgba(255,196,0,0) 22deg, rgba(255,196,0,0) 180deg, rgba(255,214,60,.95) 202deg, rgba(255,196,0,0) 224deg)',
                }}
              />
            )}
            <div
              className="absolute inset-0 rounded-[48px_48px_6px_6px] border-[3px] border-ink transition-[background,box-shadow] duration-300"
              style={{ background: fired ? '#FFC400' : '#7A5A00', boxShadow: fired ? '0 0 40px 12px rgba(255,196,0,.8)' : 'none' }}
            />
            <div className="absolute -right-3.5 -bottom-2.5 -left-3.5 h-3.5 bg-soot" />
          </div>

          <div className="relative flex w-full flex-col gap-[18px] border-4 border-ink bg-alarm p-[22px] shadow-[10px_10px_0_#FFC400]">
            <div className="border-[3px] border-ink bg-white p-2.5 text-center font-stencil text-2xl leading-[1.1] text-ink">
              BREAK GLASS
              <br />
              IN CASE OF RAGE
            </div>
            <div className="relative grid h-[300px] place-items-center border-[3px] border-ink bg-[#3A0C09] shadow-[inset_0_10px_30px_rgba(0,0,0,.6)]">
              <button
                type="button"
                onClick={pull}
                disabled={stage < 2 || fired}
                className="pull-btn h-[min(210px,60vw)] w-[min(210px,60vw)] cursor-pointer rounded-full border-[6px] border-ink font-stencil text-[40px] leading-[.95] text-white disabled:cursor-default"
              >
                RAGE
                <br />
                QUIT
              </button>
              {stage < 2 && (
                <button
                  type="button"
                  onClick={hit}
                  aria-label={stage === 0 ? 'Crack the glass' : 'Break the glass'}
                  className="glass-pane absolute inset-0 cursor-pointer border-0 p-0"
                >
                  <svg viewBox="0 0 300 300" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
                    <path d="M40 30 L120 110 M30 220 L90 150" stroke="rgba(255,255,255,.55)" strokeWidth="6" strokeLinecap="round" />
                    {stage === 1 && (
                      <g fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="420" className="animate-crack">
                        <path d="M160 140 L120 60 L135 10" />
                        <path d="M160 140 L250 90 L295 70" />
                        <path d="M160 140 L230 220 L260 300" />
                        <path d="M160 140 L80 200 L10 230" />
                        <path d="M160 140 L60 120 L5 110" />
                        <path d="M160 140 L170 250 L150 300" />
                        <path d="M140 100 L190 115 L215 160 L195 190 L130 185 L115 150 Z" />
                        <path d="M120 60 L250 90 M80 200 L230 220" />
                      </g>
                    )}
                  </svg>
                </button>
              )}
              {stage === 2 &&
                SHARDS.map(([left, top, clip, dx, dy, rot]) => (
                  <div
                    key={left + top}
                    aria-hidden="true"
                    className="pointer-events-none absolute h-[110px] w-[110px]"
                    style={{
                      left,
                      top,
                      clipPath: clip,
                      background: 'linear-gradient(135deg, rgba(255,255,255,.75), rgba(200,225,235,.3))',
                      transform: fly ? `translate(${dx}px,${dy}px) rotate(${rot}deg)` : 'none',
                      opacity: fly ? 0 : 1,
                      transition: 'transform .9s cubic-bezier(.2,.7,.3,1), opacity .9s ease-in',
                    }}
                  />
                ))}
            </div>
            <div className="flex items-center justify-between gap-3 font-mono text-sm font-bold text-white">
              <span>{STEP_LABELS[idx]}</span>
              <span className="shrink-0 whitespace-nowrap bg-ink px-2 py-0.5 text-hazard">{idx + 1} / 4</span>
            </div>
          </div>
        </div>
      </Wrap>
    </section>
  )
}
