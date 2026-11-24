import { OrderView } from "./view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Order Confirmation", robots: { index: false, follow: false } };

export default async function OrderPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  return <OrderView number={number} />;
}
