# Rage Quit

**A guaranteed exit price for any prediction-market position.** Underwriters escrow USDC and sell exit rights on pm-AMM markets; holders can rage quit at the strike however thin the pool gets.

**Two wrongs make a right:** when a YES holder and a NO holder both quit, the escrow redeems the pair for $1 through pm-AMM's `redeem_pair` in the same transaction. So backing both sides at 40¢ locks **$400 instead of $800**.

Built on Solana devnet for the Solana Foundation Perps & Prediction Markets hackathon. Work in progress: see [docs/SPEC.md](docs/SPEC.md) and [docs/PROGRESS-LOG.md](docs/PROGRESS-LOG.md).
