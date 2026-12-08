// Must be imported before any Solana code: web3.js / anchor / spl-token use Buffer.
import { Buffer } from 'buffer'

if (!(globalThis as { Buffer?: unknown }).Buffer) {
  ;(globalThis as { Buffer?: unknown }).Buffer = Buffer
}
