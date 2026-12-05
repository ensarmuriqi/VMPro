import type { Metadata } from "next";
import Link from "next/link";
import { db } from "../lib/db";
import "./styles.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "VMPRO — Personalized Football Shin Pads", template: "%s | VMPRO" },
  description: "Create made-to-order football shin pads with a separate photo for each pad.",
  referrer: "no-referrer",
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  const settings = await db.storeSettings.findMany({ where: { key: { in: ["general", "logo"] } } });
  const general = settings.find(value => value.key === "general")?.value as { brand?: string; instagram?: string } | undefined;
  const hasLogo = settings.some(value => value.key === "logo");
  const links = [
    ["Home", "/"], ["Shop", "/shop"], ["Customize", "/shop#customize"],
    ["Customer Gallery", "/gallery"], ["About Us", "/info/about"], ["Contact", "/info/contact"],
  ];
  return <html lang="en"><body>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header"><div className="wrap nav">
      <Link className="wordmark" href="/" aria-label={general?.brand ?? "VMPRO"}>
        {hasLogo ? <img src="/api/logo" alt={general?.brand ?? "VMPRO"} /> : general?.brand ?? "VMPRO"}
      </Link>
      <nav className="desktop-nav" aria-label="Main navigation">{links.map(([label, url]) => <Link key={label} href={url}>{label}</Link>)}</nav>
      <details className="mobile-nav"><summary>Menu</summary>
        <nav aria-label="Mobile navigation">{links.map(([label, url]) => <Link key={label} href={url}>{label}</Link>)}</nav>
      </details>
      <Link href="/shop#cart" className="cart-link">Cart</Link>
    </div></header>
    <main id="main">{children}</main>
    <footer><div className="wrap footer">
      <Link className="wordmark" href="/">{general?.brand ?? "VMPRO"}</Link>
      <nav aria-label="Footer">
        <Link href="/shop">Shop</Link>
        {[["about", "About VMPRO"], ["contact", "Contact"], ["faq", "FAQ"], ["shipping", "Shipping Policy"], ["returns", "Returns Policy"], ["privacy", "Privacy Policy"], ["terms", "Terms and Conditions"]].map(([slug, title]) =>
          <Link key={slug} href={`/info/${slug}`}>{title}</Link>)}
        {general?.instagram && <a href={general.instagram}>Instagram</a>}
      </nav>
    </div></footer>
  </body></html>;
}
