import BreakGlass from './BreakGlass'
import EvacuationPlan from './EvacuationPlan'
import Footer from './Footer'
import Hero from './Hero'
import Inspection from './Inspection'
import MeltChart from './MeltChart'
import Nav from './Nav'
import SiteRules from './SiteRules'
import WhatItIs from './WhatItIs'

/** The "Containment" landing: Meltdown's lava vat inside Emergency Exit's hazard-yellow site. */
export default function Landing() {
  return (
    <div className="overflow-x-clip bg-pit text-concrete">
      <Nav />
      <main>
        <Hero />
        <WhatItIs />
        <MeltChart />
        <EvacuationPlan />
        <Inspection />
        <BreakGlass />
        <SiteRules />
      </main>
      <Footer />
    </div>
  )
}
