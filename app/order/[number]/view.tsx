"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, errorText } from "../../../lib/client";
import { euro, padLabel, padSides, sizeLabel, statusLabel, type Bank } from "../../../lib/domain";

type Order = {
  orderNumber: string; status: string; trackingNumber: string | null;
  customerName: string; customerEmail: string; customerPhone: string;
  country: string; countryName: string; region: string; city: string; streetAddress: string; apartment: string | null; postalCode: string;
  subtotalCents: number; shippingCents: number; totalCents: number; shippingMethod: string; bankSnapshot: Bank;
  payment: { reference: string; status: string };
  items: { id: string; name: string; size: number; price: number; quantity: number; hasPair: boolean }[];
};

export function OrderView({ number }: { number: string }) {
  const [order, setOrder] = useState<Order>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `order/${number}`;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const token = window.location.hash.slice(1);
        if (token) {
          await api(`${path}/access`, { token });
          window.history.replaceState(null, "", window.location.pathname);
        }
        const result = await api<Order>(path);
        if (active) setOrder(result);
      } catch (error) {
        if (active) setNotice(errorText(error));
      }
    }
    void load();
    return () => { active = false; };
  }, [path]);

  async function receipt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      await api(`${path}/receipt`, new FormData(event.currentTarget));
      setOrder(await api<Order>(path));
      setNotice("Receipt submitted for manual review.");
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  if (!order) return <div className="wrap sections"><h1>Order confirmation</h1><p role="status">{notice || "Loading your order…"}</p></div>;
  return <div className="wrap sections">
    <section><h1>Order confirmation</h1><p>{order.orderNumber} · {statusLabel(order.status)}</p>
      {order.trackingNumber && <p>Tracking number: {order.trackingNumber}</p>}
      <div className="cart-items">{order.items.map(item => <article key={item.id} className="cart-row">
        {item.hasPair ? <div className="cart-pads">{padSides.map(side => <figure key={side}>
          <img className="cart-preview" src={`/api/${path}/preview/${item.id}/${side}`} alt={`${padLabel[side]} preview`} />
          <figcaption>{side === "left" ? "Left" : "Right"}</figcaption>
        </figure>)}</div> : <img className="cart-preview" src={`/api/${path}/preview/${item.id}`} alt="Confirmed shared design preview" />}
        <div><h3>{item.name}</h3><p>{sizeLabel(item.size)} · {item.quantity} {item.quantity === 1 ? "pair" : "pairs"}</p></div><strong>{euro(item.price * item.quantity)}</strong>
      </article>)}</div>
    </section>
    <div className="checkout">
      <section className="panel"><h2>Bank transfer</h2>
        <p>Payment status: <strong>{statusLabel(order.payment.status)}</strong></p>
        {order.payment.status === "REJECTED" && <p>Your receipt was rejected. You can submit a corrected receipt.</p>}
        {order.status !== "CANCELLED" && order.payment.status !== "APPROVED" && <dl>
          <div><dt>Bank</dt><dd>{order.bankSnapshot.name}</dd></div>
          <div><dt>Account holder</dt><dd>{order.bankSnapshot.holder}</dd></div>
          <div><dt>IBAN</dt><dd>{order.bankSnapshot.iban}</dd></div>
          <div><dt>SWIFT / BIC</dt><dd>{order.bankSnapshot.bic}</dd></div>
          {order.bankSnapshot.address && <div><dt>Bank address</dt><dd>{order.bankSnapshot.address}</dd></div>}
          <div><dt>Payment reference</dt><dd>{order.payment.reference}</dd></div>
          <div><dt>Amount to transfer</dt><dd>{euro(order.totalCents)}</dd></div>
        </dl>}
        {order.status === "PENDING_PAYMENT" && <form onSubmit={receipt}>
          <label>Payment receipt (PDF, JPG or PNG, up to 5 MB)<input name="receipt" type="file" accept="application/pdf,image/jpeg,image/png" required /></label>
          <button className="button primary" disabled={busy}>Submit receipt</button>
        </form>}
        {notice && <p role="status">{notice}</p>}
      </section>
      <aside className="summary"><h2>Shipping address</h2>
        <address>{order.customerName}<br />{order.streetAddress} {order.apartment}<br />{order.city}, {order.region} {order.postalCode}<br />{order.countryName}</address>
        <p>{order.shippingMethod}</p>
        <dl>
          <div><dt>Subtotal</dt><dd>{euro(order.subtotalCents)}</dd></div>
          <div><dt>Shipping</dt><dd>{euro(order.shippingCents)}</dd></div>
          <div><dt>Total</dt><dd>{euro(order.totalCents)}</dd></div>
        </dl>
      </aside>
    </div>
  </div>;
}
