import Image from "next/image";
import InstallHgo from "@/components/install-hgo";
import { fairPriceGuidanceEnabled } from "@/lib/fairprice-visibility";
import { ArrowRight, BadgeCheck, Bolt, Check, ChevronRight, Clock3, Hammer, House, Leaf, MapPin, Paintbrush, ShieldCheck, Sparkles, Star, Wrench } from "lucide-react";

const services = [
  { name: "Plumbing", image: "plumbing", detail: "Leaks, taps, toilets & geysers", icon: Wrench },
  { name: "Electrical", image: "electrical", detail: "Faults, fittings & installations", icon: Bolt },
  { name: "Painting", image: "painting", detail: "Interior, exterior & touch-ups", icon: Paintbrush },
  { name: "Carpentry", image: "carpentry", detail: "Doors, cupboards & repairs", icon: Hammer },
  { name: "Home repairs", image: "home-repairs", detail: "Everyday fixes around your home", icon: House },
  { name: "Yard clean-up", image: "yard-cleanup", detail: "Leaves, small branches & outdoor tidying", icon: Leaf }
];

function BrandMark({ small = false }: { small?: boolean }) {
  return <span className={small ? "brand-mark brand-mark-small" : "brand-mark"} aria-hidden="true" />;
}

export default function Home() {
  return <main>
    <header className="nav-wrap"><nav className="container nav">
      <a className="brand" href="/" aria-label="Handyman on the Go home"><BrandMark/><span className="brand-name">Handyman <span className="brand-accent">On The Go</span><sup>™</sup></span></a>
      <div className="nav-links"><a href="#services">Services</a><a href="#how">How it works</a>{fairPriceGuidanceEnabled && <a href="#fairprice">FairPrice</a>}</div>
      <a className="btn btn-nav" href="/signup?role=customer">Get started <ArrowRight size={16}/></a>
    </nav></header>

    <section className="hero"><div className="container hero-grid">
      <div className="hero-copy">
        <div className="eyebrow"><span className="eyebrow-dot"/> THE SMARTER WAY TO GET IT DONE</div>
        <h1>Your place.<br/><em>Your people.</em><br/>Your choice.</h1>
        <p className="hero-text">From the little fixes to the big to-dos, meet local service pros and choose the offer that works for you.</p>
        <div className="hero-buttons"><a className="btn btn-orange" href="/signup?role=customer">Find a handyman <ArrowRight size={18}/></a><a className="btn btn-outline hero-handyman-link" href="/signup?role=handyman">I’m a handyman</a></div>
        <div className="hero-install"><InstallHgo className="btn hero-install-button" showIcon /></div>
        <div className="hero-assurance"><span className="assurance-icon"><ShieldCheck size={19}/></span><span><b>Good work starts with a good choice.</b><small>Compare offers. Choose with confidence.</small></span></div>
      </div>
      <Image
        className="hero-team-photo"
        src="/home-service-team.webp?v=2"
        alt="Handymen and service providers together with tools and moving supplies"
        width={1231}
        height={1277}
        priority
        unoptimized
      />
    </div>
    <div className="container hero-foot"><span><MapPin size={15}/> Now serving Gauteng, South Africa</span><span>For homes. For businesses. For the people who make them work.</span></div></section>

    <section className="value-strip"><div className="container value-grid"><div><BadgeCheck/><span><b>Your choice comes first</b><small>Compare before you decide</small></span></div><div><Clock3/><span><b>Less back-and-forth</b><small>One place to find help</small></span></div><div><Star/><span><b>Work that matters</b><small>More opportunities for local pros</small></span></div></div></section>

    <section className="section" id="services"><div className="container"><div className="section-heading"><div><div className="eyebrow">A HAND FOR EVERY TO-DO</div><h2>What needs doing<br/><em>around your place?</em></h2></div><a className="text-link" href="/signup?role=customer">Explore services <ArrowRight size={16}/></a></div><div className="service-grid">{services.map(({ name, image, detail, icon: Icon }) => (
      <a className="service-card service-card-photo" href="/signup?role=customer" key={name}>
        <Image src={`/services/${image}.webp`} alt="" fill unoptimized className="service-card-image" />
        <span className="service-icon" aria-hidden="true"><Icon size={22} /></span>
        <b>{name}</b>
        <small>{detail}</small>
        <ChevronRight className="service-arrow" size={17} aria-hidden="true" />
      </a>
    ))}</div></div></section>

    {fairPriceGuidanceEnabled && <section className="fair section" id="fairprice"><div className="container fair-grid"><div><div className="eyebrow">A FAIRER STARTING POINT</div><h2>See labour guidance.<br/><em>Compare offers.</em></h2><p>FairPrice shows labour pricing guidance where verified rates are available. Customers can see it after selecting a job location, and handymen can use it when preparing an offer.</p><a className="text-link" href="/signup?role=customer">See how requests work <ArrowRight size={16}/></a></div><div className="fair-panel"><div className="fair-panel-top"><span className="fair-symbol"><Sparkles size={20}/></span></div><h3>FairPrice guidance</h3><strong>Labour pricing for your service and area.</strong><p>Where available, you’ll see an approved per-job labour range or a verified hourly rate. Your handyman sets the final quote.</p><div className="fair-check"><Check size={15}/> Compare actual quotes before booking</div></div></div></section>}

    <section className="section" id="how"><div className="container"><div className="eyebrow">SIMPLE FROM THE START</div><h2>From “I need a hand”<br/><em>to “job well done”.</em></h2><div className="step-grid">{[["Describe the job","Tell us what needs fixing, add photos and share your location."],(fairPriceGuidanceEnabled ? ["Check labour pricing","See FairPrice guidance where it’s available for your service and location."] : ["Receive offers","Nearby handymen can respond with a price and an estimated arrival time."]),["Compare & choose","Review offers, ratings and estimated arrival times."],["Get it sorted","Confirm your booking and follow progress through completion."]].map(([t,d], index)=><div key={t}><span>{String(index + 1).padStart(2, "0")}</span><b>{t}</b><p>{d}</p></div>)}</div></div></section>

    <section className="partner-cta" id="handymen"><div className="container partner-inner"><div><div className="eyebrow">GOOD HANDS. MORE OPPORTUNITY.</div><h2>Your skills deserve<br/>to be in demand.</h2><p>For independent handymen and service professionals ready to connect with customers and grow their work.</p></div><a className="btn btn-light" href="/signup?role=handyman">Join as a handyman <ArrowRight size={17}/></a></div></section>

    <section className="bottom-cta"><div className="container cta-inner"><div><div className="eyebrow">YOUR PLACE. YOUR PEOPLE. YOUR CHOICE.</div><h2>Let’s get that job<br/>off your list.</h2><p>Post a job and compare offers from local handymen in Gauteng.</p></div><a className="btn btn-orange" href="/signup?role=customer">Get started <ArrowRight size={17}/></a></div></section>
    <footer><div className="container footer-inner"><a className="brand footer-brand" href="/"><BrandMark small/><span className="brand-name">Handyman <span className="brand-accent">on the Go</span><sup>™</sup></span></a><span>Your Home. Your Choice. Your Handyman.</span><a href="/help-and-policies">Help &amp; Policies</a><small>Built for South Africa.</small></div></footer>
  </main>;
}
