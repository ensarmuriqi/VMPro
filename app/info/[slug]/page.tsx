import { notFound } from "next/navigation";
import { db } from "../../../lib/db";

const pages = {
  about: ["About VMPRO", "VMPRO makes personalized football shin pads to order. Choose your size, upload a photo for each pad and arrange both designs before placing your order."],
  contact: ["Contact", "Contact details will be available here once configured."],
  faq: ["FAQ", "Upload one JPG, PNG or WEBP photo per pad. Orders are paid by bank transfer after checkout. VMPRO reviews your payment before production begins."],
  shipping: ["Shipping Policy", "Available destinations, shipping charges and any delivery estimate appear at checkout."],
  returns: ["Returns Policy", "The store owner has yet to publish the returns policy."],
  privacy: ["Privacy Policy", "VMPRO uses your contact and shipping information to fulfill your order. Your original photo and receipt are stored privately. Customer photos appear in the gallery only with explicit permission."],
  terms: ["Terms and Conditions", "The store owner has yet to publish the terms and conditions."],
} as const;

export const dynamic = "force-dynamic";

export default async function Info({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!Object.hasOwn(pages, slug)) notFound();
  const [title, fallback] = pages[slug as keyof typeof pages];
  const entry = await db.storeSettings.findUnique({ where: { key: "general" } });
  const general = entry?.value as Record<string, string> | undefined;
  return <div className="wrap sections"><section className="prose-block">
    <h1>{title}</h1>
    {slug === "contact" && (general?.email || general?.phone) ?
      <address>{general.email && <p><a href={`mailto:${general.email}`}>{general.email}</a></p>}
        {general.phone && <p><a href={`tel:${general.phone}`}>{general.phone}</a></p>}</address> :
      <p className="multiline">{general?.[slug] || fallback}</p>}
    {slug === "contact" && general?.instagram && <a href={general.instagram}>Instagram</a>}
  </section></div>;
}
