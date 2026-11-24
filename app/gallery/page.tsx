import Link from "next/link";
import { gallery } from "../data";
import { GalleryGrid } from "./grid";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customer Gallery" };

export default async function Gallery() {
  return <div className="wrap sections"><section><h1>Customer gallery</h1><GalleryGrid designs={await gallery()} /></section>
    <section className="callout"><h2>Your design could be next.</h2><Link className="button primary" href="/shop#customize">Create your shin pads</Link></section></div>;
}
