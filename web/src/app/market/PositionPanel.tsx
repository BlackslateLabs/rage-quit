import type { MarketView } from '@rage-quit/core'
import type { MarketBalances } from '../../wallet'
import type { Side } from '../rq/types'
import { fmtTokens } from '../ui/units'
import GetTokens from './GetTokens'
import { Panel } from './ui'

interface Props {
  view: MarketView
  side: Side
  onSide: (s: Side) => void
  amountStr: string
  onAmount: (v: string) => void
  amountValid: boolean
  balances: MarketBalances | null
  onUseBalance: () => void
  source: 'devnet' | 'synthetic'
  /** On-chain mode: exercising needs real tokens, so offer to buy them. */
  chain?: boolean
  amountRaw?: bigint | null
}

const cents = (p: number) => `${Math.round(p * 100)}¢`

/** The position everything else on the page is about: which side, how many tokens. */
export default function PositionPanel({ view, side, onSide, amountStr, onAmount, amountValid, balances, onUseBalance, source, chain = false, amountRaw = null }: Props) {
  const bal = balances ? (side === 'yes' ? balances.yesRaw : balances.noRaw) : null
  return (
    <Panel id="position-h" label="1 · YOUR POSITION" aside="the same position drives every number below">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div role="group" aria-label="Side you hold" className="flex flex-col gap-2">
          <span className="font-mono text-[12px] font-semibold text-ash">I HOLD</span>
          <div className="flex">
            {(['yes', 'no'] as const).map((s) => {
              const on = side === s
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSide(s)}
                  className={`min-h-12 min-w-[112px] cursor-pointer border-[3px] border-ink px-4 py-2 font-mono text-[15px] font-bold ${
                    on ? 'z-[1] bg-hazard text-ink shadow-[4px_4px_0_#3a332c]' : 'bg-soot text-ash hover:text-hazard'
                  } ${s === 'no' ? '-ml-[3px]' : ''}`}
                >
                  {s.toUpperCase()} <span className="font-normal opacity-80">{cents(s === 'yes' ? view.priceYes : view.priceNo)}</span>
                </button>
              )
            })}
          </div>
        </div>

        <label className="flex min-w-[170px] flex-[1_1_200px] flex-col gap-2 font-mono text-[12px] font-semibold text-ash">
          TOKENS
          <input
            value={amountStr}
            onChange={(e) => onAmount(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!amountValid}
            aria-describedby="position-hint"
            className={`min-h-12 w-full border-[3px] bg-pit px-3 py-2 text-[22px] font-bold tabular-nums text-concrete ${amountValid ? 'border-ink' : 'border-alarm'}`}
          />
        </label>

        <div className="flex flex-wrap gap-2 pb-0.5">
          {[100, 1000].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onAmount(String(n))}
              className="min-h-12 cursor-pointer border-2 border-rust bg-soot px-3 font-mono text-sm font-bold text-ash hover:border-hazard hover:text-hazard"
            >
              {n.toLocaleString('en-US')}
            </button>
          ))}
          {bal !== null && bal > 0n && (
            <button
              type="button"
              onClick={onUseBalance}
              className="min-h-12 cursor-pointer border-2 border-hazard bg-soot px-3 font-mono text-sm font-bold text-hazard"
            >
              MY BALANCE
            </button>
          )}
        </div>
      </div>
      <p id="position-hint" className="m-0 font-mono text-[12px] leading-snug text-dust">
        {!amountValid
          ? 'Enter a number like 1000 or 12.5 (up to 6 decimals).'
          : source === 'devnet' && balances
            ? `Wallet holds ${fmtTokens(balances.yesRaw)} YES and ${fmtTokens(balances.noRaw)} NO on this market (real devnet balances).`
            : 'No tokens needed to look: this is a what-if for any size. Default 1,000 unless your wallet holds some.'}
      </p>
      {chain && source === 'devnet' && balances && amountRaw !== null && amountRaw > 0n && !view.resolved && (
        <GetTokens view={view} side={side} amountRaw={amountRaw} held={side === 'yes' ? balances.yesRaw : balances.noRaw} />
      )}
    </Panel>
  )
}
