import { useMemo, useState } from 'react'
import { explorerTx, quoteBuy, type MarketView } from '@rage-quit/core'
import { useRqWallet } from '../../wallet'
import { toClientError } from '../rq/chainClient'
import type { Side } from '../rq/types'
import { useToast } from '../ui/toast'
import { fmtTokens, fmtUsd } from '../ui/units'
import { humanError } from './errors'

interface Props {
  view: MarketView
  side: Side
  /** Tokens the position needs (raw). */
  amountRaw: bigint
  /** Tokens the wallet holds on `side` (raw). */
  held: bigint
}

/** Smallest USDC input (raw) whose quote delivers at least `need` tokens, or null if the pool can't. */
function costFor(view: MarketView, side: Side, need: bigint, at: number): bigint | null {
  let lo = 1n
  let hi = need * 4n + 1_000_000n
  if (quoteBuy(view, side, hi, at).tokensOutRaw < need) return null
  while (lo < hi) {
    const mid = (lo + hi) / 2n
    if (quoteBuy(view, side, mid, at).tokensOutRaw >= need) hi = mid
    else lo = mid + 1n
  }
  return lo
}

/**
 * Chain mode only: exercising needs the real YES/NO tokens in the wallet. When the wallet holds
 * fewer than the position size, offer to buy the difference on pm-AMM (sized with the same quote
 * helper as the seed script, +1% input headroom, 1% minimum-out slack).
 */
export default function GetTokens({ view, side, amountRaw, held }: Props) {
  const { client, refresh } = useRqWallet()
  const toast = useToast()
  const [pending, setPending] = useState(false)
  const need = amountRaw > held ? amountRaw - held : 0n
  const SIDE = side.toUpperCase()

  const plan = useMemo(() => {
    if (need === 0n || view.resolved) return null
    const base = costFor(view, side, need, view.asOf)
    if (base === null) return { shallow: true as const }
    const amountIn = (base * 101n + 99n) / 100n // 1% headroom over the quote
    return { shallow: false as const, amountIn, minOut: (need * 99n) / 100n }
  }, [view, side, need])

  if (need === 0n) return null

  async function buy() {
    if (!client || !plan || plan.shallow || pending) return
    setPending(true)
    try {
      const sig = await client.send.swap(view.pda, side === 'yes' ? 'usdcToYes' : 'usdcToNo', Number(plan.amountIn), Number(plan.minOut))
      toast({
        tone: 'success',
        title: `Bought ${SIDE} on pm-AMM`,
        body: `About ${fmtTokens(need)} ${SIDE} for up to ${fmtUsd(plan.amountIn)}. You can quit these now.`,
        txUrl: explorerTx(sig),
      })
      await refresh()
    } catch (e) {
      const h = humanError(toClientError(e))
      toast({ tone: 'error', title: h.title, body: h.body })
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 border-2 border-dashed border-hazard bg-pit p-3 font-mono text-[13px]" role="group" aria-label="Get tokens">
      <span className="font-semibold text-concrete">
        <span className="text-hazard">NEED TOKENS · </span>
        you hold {fmtTokens(held)} {SIDE} but this position is {fmtTokens(amountRaw)}. Exercising hands your real {SIDE} tokens to the escrow, so get the missing{' '}
        {fmtTokens(need)} first.
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={buy}
          disabled={pending || !plan || plan.shallow}
          className="min-h-12 cursor-pointer border-[3px] border-ink bg-hazard px-4 py-2 font-mono text-[14px] font-bold text-ink shadow-[4px_4px_0_#3a332c] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? 'BUYING…' : `BUY ${fmtTokens(need)} ${SIDE} ON PM-AMM${plan && !plan.shallow ? ` · ≈${fmtUsd(plan.amountIn)}` : ''}`}
        </button>
        <span className="text-[12px] text-dust">
          {plan?.shallow ? "The pool is too shallow to fill that size: lower the token amount." : 'Includes the 2% pm-AMM fee and 1% price headroom. Paid from your wallet’s USDC.'}
        </span>
      </div>
    </div>
  )
}
