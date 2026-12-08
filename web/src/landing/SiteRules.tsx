import { WarnSign, Wrap } from './parts'

const RULES = [
  {
    title: 'No exits after resolution',
    body: 'Once a market resolves or the offer expires, exercise is rejected, so nobody dumps a dead token at the strike.',
  },
  {
    title: 'No withdrawing below the reserve',
    body: 'Underwriters can pull anything above the required reserve. Try to go under and the transaction fails.',
  },
  {
    title: 'Strikes add up to $1, max',
    body: 'YES strike plus NO strike can never exceed $1, which is what makes pairing them always safe.',
  },
]

export default function SiteRules() {
  return (
    <section className="border-t-4 border-ink bg-concrete text-ink">
      <Wrap className="flex flex-col gap-10 py-20 md:py-26">
        <h2 className="stencil-h2">Site rules, enforced on-chain.</h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-6">
          {RULES.map((r) => (
            <div key={r.title} className="flex flex-col gap-3.5 border-4 border-ink bg-white p-7">
              <WarnSign />
              <h3 className="m-0 text-[22px] font-extrabold">{r.title}</h3>
              <p className="m-0 text-base leading-[1.55]">{r.body}</p>
            </div>
          ))}
        </div>
      </Wrap>
    </section>
  )
}
