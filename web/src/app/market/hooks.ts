import { useEffect, useState } from 'react'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { OfferView, RightView } from '../rq/types'

/** Offers on a market, newest first; re-read after every rage_quit state change. */
export function useOffers(market: string): { offers: OfferView[]; loaded: boolean } {
  const { client, version } = useRageQuit()
  const [state, setState] = useState<{ market: string; offers: OfferView[] } | null>(null)
  useEffect(() => {
    let stop = false
    client.listOffers(market).then((offers) => {
      if (!stop) setState({ market, offers })
    })
    return () => {
      stop = true
    }
  }, [client, version, market])
  const fresh = state && state.market === market
  return { offers: fresh ? state.offers : [], loaded: !!fresh }
}

/** The wallet's rights on one offer (null while unknown / no wallet / no offer). */
export function useRights(offer: string | null, holder: string | null): RightView | null {
  const { client, version } = useRageQuit()
  const [state, setState] = useState<RightView | null>(null)
  useEffect(() => {
    if (!offer || !holder) {
      setState(null)
      return
    }
    let stop = false
    client
      .getRight(offer, holder)
      .then((r) => {
        if (!stop) setState(r)
      })
      .catch(() => {
        if (!stop) setState(null)
      })
    return () => {
      stop = true
    }
  }, [client, version, offer, holder])
  return state && state.offer === offer && state.holder === holder ? state : null
}
