import Link from "next/link";
import { Catalogue } from "./catalogue";
import { catalogue, gallery } from "./data";
import { GalleryGrid } from "./gallery/grid";
import { Pad } from "./pad";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [products, designs] = await Promise.all([catalogue(), gallery(3)]);
  return <>
    <section className="hero"><div className="wrap hero-layout">
      <div className="hero-copy">
        <h1>YOUR GAME.<br />YOUR STYLE.<br /><em>YOUR SHIN PADS.</em></h1>
        <p>Turn your favourite memories into personalized football shin pads. Upload your photo, create your design, and let VMPRO bring it to life.</p>
        <div className="actions">
          <Link className="button primary" href="/shop#customize">Create your shin pads</Link>
          <Link className="button secondary" href="/shop">Explore collection</Link>
        </div>
      </div>
      <div className="hero-art" aria-label="Illustrative custom shin pad designs">
        <div className="pitch" /><div className="hero-pad pad-back"><Pad size={155} artwork="silver" /></div>
        <div className="hero-pad pad-front"><Pad size={130} artwork="green" /></div>
      </div>
    </div></section>
    <div className="benefits"><div className="wrap"><span>Made to order</span><span>Your photo, your design</span><span>Worldwide shipping</span></div></div>
    <div className="wrap sections">
      <section><div className="section-head"><h2>How it works</h2></div>
        <ol className="steps">
          <li><h3>Choose your size</h3><p>Select your preferred shin pad size.</p></li>
          <li><h3>Create your design</h3><p>Upload your favourite photo and position it on your shin pads.</p></li>
          <li><h3>We make it &amp; deliver</h3><p>We make your personalized shin pads and ship them to your door.</p></li>
        </ol>
      </section>
      <section><div className="section-head"><h2>Find your fit</h2><Link href="/shop">Shop the collection</Link></div><Catalogue products={products} /></section>
      <section><div className="section-head"><h2>Customer gallery</h2><Link href="/gallery">View gallery</Link></div><GalleryGrid designs={designs} /></section>
      <section className="why"><h2>Why VMPRO?</h2><p>Bring a memory onto the pitch with a design that’s yours. Each pair is made to order and shipped worldwide.</p></section>
      <section className="callout"><h2>Make your shin pads personal.</h2><Link className="button primary" href="/shop#customize">Start customizing</Link></section>
    </div>
  </>;
}
