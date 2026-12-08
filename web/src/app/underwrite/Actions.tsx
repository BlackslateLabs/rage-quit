import { useState } from 'react'
import { useRqWallet } from '../../wallet'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { OfferView, TxResult } from '../rq/types'
import { useToast } from '../ui/toast'
import { fmtTokens, fmtUsd, parseUnits } from '../ui/units'
import { ERROR_MEANING, errInfo, fmtInput } from './lib'
import { Btn, Field, Panel } from './ui'

type Kind = 'deposit' | 'withdraw' | 'reclaim'

/** Deposit, withdraw (down to the reserve line) and reclaim (after expiry). */
export default function Actions({
  o,
  isOwner,
  expired,
  hasKey,
  onLog,
}: {
  o: OfferView
  isOwner: boolean
  expired: boolean
  hasKey: boolean
  onLog: (label: string, tx: TxResult) => void
}) {
  const { client } = useRageQuit()
  const toast = useToast()
  const wallet = useRqWallet()
  const [dep, setDep] = useState('')
  const [wd, setWd] = useState('')
  const [busy, setBusy] = useState<Kind | null>(null)

  const depRaw = dep.trim() === '' ? null : parseUnits(dep)
  const wdRaw = wd.trim() === '' ? null : parseUnits(wd)
  const depErr = dep.trim() !== '' && (depRaw === null ? 'Enter a USDC amount' : depRaw === 0n ? 'Must be above 0' : undefined)
  const wdErr =
    wd.trim() === ''
      ? undefined
      : wdRaw === null
        ? 'Enter a USDC amount'
        : wdRaw === 0n
          ? 'Must be above 0'
          : wdRaw > o.withdrawable
            ? expired
              ? `The escrow only holds ${fmtUsd(o.escrowUsdc)}`
              : `Above the reserve line: only ${fmtUsd(o.withdrawable)} can leave. The program would reject this (InsufficientReserve).`
            : undefined

  const can = isOwner && hasKey && busy === null

  async function run(kind: Kind, label: string, fn: () => Promise<TxResult>, done: string, after?: () => void) {
    setBusy(kind)
    try {
      const tx = await fn()
      toast({ tone: 'success', title: done, txUrl: tx.explorerUrl, simulated: tx.simulated })
      onLog(label, tx)
      after?.()
    } catch (e) {
      const i = errInfo(e)
      toast({ tone: 'error', title: `Rejected: ${i.code}`, body: ERROR_MEANING[i.code] ?? i.message })
    } finally {
      setBusy(null)
    }
  }

  const sweep = o.escrowUsdc > 0n || o.escrowYes > 0n || o.escrowNo > 0n

  return (
    <Panel
      title="FUND THE ESCROW"
      aside={isOwner ? 'you are the underwriter' : 'read-only: not your offer'}
    >
      {!isOwner && (
        <p className="m-0 mb-5 border-[3px] border-ink bg-hazard-light p-3 font-mono text-xs leading-snug font-semibold">
          Only the underwriter ({o.underwriter.slice(0, 4)}…{o.underwriter.slice(-4)}) can deposit, withdraw or reclaim. The program rejects anyone else
          with Unauthorized, so these controls are off for your wallet. Create your own offer to use them.
        </p>
      )}
      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (can && depRaw && !depErr)
              void run('deposit', `deposit ${fmtUsd(depRaw)}`, () => client.deposit(o.address, depRaw), `Deposited ${fmtUsd(depRaw)}`, () => {
                setDep('')
                void wallet.refresh()
              })
          }}
          noValidate
        >
          <Field
            id="uw-deposit"
            label="Deposit USDC"
            suffix="USDC"
            value={dep}
            onChange={(e) => setDep(e.target.value)}
            error={depErr}
            disabled={!isOwner}
            placeholder="0.00"
            hint={wallet.balances ? `Wallet: ${fmtUsd(BigInt(Math.round(wallet.balances.usdc * 1e6)))} mUSDC` : 'Adds to escrow_usdc. Allowed any time.'}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Btn tone="hazard" type="submit" disabled={!can || !depRaw || !!depErr}>
              {busy === 'deposit' ? 'Depositing…' : 'Deposit'}
            </Btn>
            {isOwner && o.required > o.escrowUsdc && (
              <button
                type="button"
                className="cursor-pointer border-0 bg-transparent p-0 font-mono text-xs font-bold text-ink underline hover:text-alarm"
                onClick={() => setDep(fmtInput(o.required - o.escrowUsdc))}
              >
                Top up the shortfall: {fmtUsd(o.required - o.escrowUsdc)}
              </button>
            )}
          </div>
        </form>

        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (can && wdRaw && !wdErr)
              void run('withdraw', `withdraw ${fmtUsd(wdRaw)}`, () => client.withdraw(o.address, wdRaw), `Withdrew ${fmtUsd(wdRaw)}`, () => {
                setWd('')
                void wallet.refresh()
              })
          }}
          noValidate
        >
          <Field
            id="uw-withdraw"
            label="Withdraw USDC"
            suffix="USDC"
            value={wd}
            onChange={(e) => setWd(e.target.value)}
            error={wdErr}
            disabled={!isOwner}
            placeholder="0.00"
            hint={
              <>
                Max withdrawable <b>{fmtUsd(o.withdrawable)}</b>{' '}
                {expired ? '(offer expired: everything)' : `= escrow ${fmtUsd(o.escrowUsdc)} − required ${fmtUsd(o.required)}`}
              </>
            }
          />
          <div className="flex flex-wrap items-center gap-3">
            <Btn tone="hazard" type="submit" disabled={!can || !wdRaw || !!wdErr}>
              {busy === 'withdraw' ? 'Withdrawing…' : 'Withdraw'}
            </Btn>
            {isOwner && o.withdrawable > 0n && (
              <button
                type="button"
                className="cursor-pointer border-0 bg-transparent p-0 font-mono text-xs font-bold text-ink underline hover:text-alarm"
                onClick={() => setWd(fmtInput(o.withdrawable))}
              >
                Max: {fmtUsd(o.withdrawable)}
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-t-[3px] border-ink pt-5">
        <Btn
          tone="alarm"
          disabled={!can || !expired || !sweep}
          onClick={() =>
            void run(
              'reclaim',
              'reclaim',
              () => client.reclaim(o.address),
              'Escrow reclaimed',
              () => void wallet.refresh(),
            )
          }
        >
          {busy === 'reclaim' ? 'Reclaiming…' : 'Reclaim escrow'}
        </Btn>
        <p className="m-0 min-w-0 flex-1 basis-60 font-mono text-xs leading-snug text-rust">
          {!expired
            ? 'Opens when the offer expires. Until then the reserve stays locked behind the rights you sold.'
            : sweep
              ? `Sweeps ${fmtUsd(o.escrowUsdc)} USDC${o.escrowYes + o.escrowNo > 0n ? ` + ${fmtTokens(o.escrowYes)} YES + ${fmtTokens(o.escrowNo)} NO` : ''} back to you.`
              : 'The escrow is empty: nothing left to reclaim.'}
        </p>
      </div>
    </Panel>
  )
}
