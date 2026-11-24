import { db } from "../../lib/db";
import { destinations } from "../../lib/countries";
import { catalogue } from "../data";
import { Shop } from "./shop";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shop & Customize" };

export default async function ShopPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const [products, rates, params] = await Promise.all([catalogue(), db.shippingRate.findMany(), searchParams]);
  const byCode = new Map(rates.map(rate => [rate.code, rate.active]));
  const supported = destinations.filter(([code]) => byCode.get(code) ?? byCode.get("*") ?? false);
  return <Shop products={products} initialProduct={params.product} destinations={supported} />;
}
