"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api, errorText } from "../../lib/client";
import { addressSchema, euro, maxCartLines, padLabel, padSides, productTitle, sizeLabel, type PadSide } from "../../lib/domain";
import { Catalogue, type StoreProduct } from "../catalogue";
import { Pad } from "../pad";
import { Editor, type LocalPair } from "./editor";

type Address = z.input<typeof addressSchema>;
type CartPad = Omit<LocalPair[PadSide], "photo"> & { photo: Omit<LocalPair[PadSide]["photo"], "url"> };
type Line = { pads: Record<PadSide, CartPad>; key: string; product: StoreProduct; quantity: number };
type Quote = { subtotalCents: number; shippingCents: number; totalCents: number; method: string; estimate: string | null; unitPrices: number[] };
const emptyCart: Line[] = [];
let sessionCart = emptyCart;
const randomHex = (length: number) => Array.from(crypto.getRandomValues(new Uint8Array(length)),
  value => value.toString(16).padStart(2, "0")).join("");
const cartId = () => randomHex(16);

const addressFields = [
  ["customerName", "Full name", "name", "text"], ["customerEmail", "Email", "email", "email"],
  ["customerPhone", "Phone with country code", "tel", "tel"], ["region", "State / region", "address-level1", "text"],
  ["city", "City", "address-level2", "text"], ["streetAddress", "Street address", "address-line1", "text"],
  ["apartment", "Apartment / building (optional)", "address-line2", "text"], ["postalCode", "Postal code", "postal-code", "text"],
] as const;

function CartPadPreview({ pad, side, size }: { pad: CartPad; side: PadSide; size: number }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const value = URL.createObjectURL(pad.file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [pad.file]);
  return <Pad size={size} label={`Cart ${padLabel[side].toLowerCase()} preview`} photo={url ? { ...pad.photo, url } : undefined} design={pad.design} />;
}

export function Shop({ products, initialProduct, destinations }: {
  products: StoreProduct[]; initialProduct?: string; destinations: [string, string][];
}) {
  const router = useRouter();
  const [productId, setProduct] = useState(initialProduct);
  const [cart, setCart] = useState<Line[]>(emptyCart);
  const [quote, setQuote] = useState<{ key: string; value: Quote }>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const checkoutToken = useRef<string | undefined>(undefined);
  const { register, handleSubmit, watch } = useForm<Address & { privacyAccepted: boolean }>({ defaultValues: { country: "" } });
  const country = watch("country");
  const selected = products.find(product => product.id === productId) ?? products[0];
  const items = cart.map(line => ({ productId: line.product.id, quantity: line.quantity }));
  const quoteKey = JSON.stringify({ country, items });
  const currentQuote = quote?.key === quoteKey ? quote.value : undefined;

  useEffect(() => setCart(sessionCart), []);

  function changeCart(lines: Line[]) {
    sessionCart = lines;
    setCart(lines);
    setQuote(undefined);
    setNotice("");
  }

  function select(id: string) {
    setProduct(id);
    document.getElementById("customize")?.scrollIntoView({ block: "start" });
  }

  function add(pair: LocalPair, product: StoreProduct) {
    if (busy) return false;
    if (cart.length >= maxCartLines) {
      setNotice(`A cart can contain up to ${maxCartLines} pair designs.`);
      document.getElementById("cart")?.scrollIntoView();
      return false;
    }
    function cartPad({ file, photo: { width, height }, design }: LocalPair[PadSide]): CartPad {
      return { file, photo: { width, height }, design };
    }
    const pads = { left: cartPad(pair.left), right: cartPad(pair.right) };
    changeCart([...cart, { pads, product, key: cartId(), quantity: 1 }]);
    return true;
  }

  async function estimate() {
    setBusy(true);
    setNotice("");
    try {
      setQuote({ key: quoteKey, value: await api<Quote>("quote", { country, items }) });
    } catch (error) {
      setQuote(undefined);
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const submit = handleSubmit(async data => {
    const address = addressSchema.safeParse(data);
    if (!address.success) {
      const issue = address.error.issues[0];
      const label = addressFields.find(([key]) => key === issue.path[0])?.[1] ?? "Delivery details";
      setNotice(`${label}: ${issue.message}`);
      return;
    }
    if (!currentQuote || !data.privacyAccepted || busy) return;
    setBusy(true);
    setNotice("");
    checkoutToken.current ??= randomHex(32);
    const body = new FormData();
    body.set("payload", JSON.stringify({
      address: address.data, privacyAccepted: true, expectedTotalCents: currentQuote.totalCents,
      checkoutToken: checkoutToken.current, items: cart.map(({ pads }, index) => ({
        ...items[index], designs: { left: pads.left.design, right: pads.right.design },
      })),
    }));
    cart.forEach(({ pads }, index) => {
      for (const side of padSides) body.set(`photo-${index}-${side}`, pads[side].file);
    });
    try {
      const result = await api<{ orderNumber: string }>("checkout", body);
      checkoutToken.current = undefined;
      changeCart([]);
      router.push(`/order/${result.orderNumber}`);
    } catch (error) {
      setNotice(errorText(error));
      setQuote(undefined);
    } finally {
      setBusy(false);
    }
  });

  return <div className="wrap sections">
    <section><h1>Shop the collection</h1><p>Choose a fit and make it your own.</p><Catalogue products={products} select={select} /></section>
    <Editor products={products} selected={selected} select={setProduct} add={add} />
    <section id="cart"><div className="section-head"><h2>Your cart</h2><span>{cart.length} {cart.length === 1 ? "pair design" : "pair designs"}</span></div>
      {!cart.length ? <p className="empty">Your cart is empty. Confirm a pair to add it here.</p> : <>
        <div className="cart-items">{cart.map((line, index) => <article key={line.key} className="cart-row">
          <div className="cart-pads">{padSides.map(side =>
            <CartPadPreview key={side} pad={line.pads[side]} side={side} size={line.product.sizeMm} />)}</div>
          <div><h3>{productTitle(line.product)}</h3><p>{sizeLabel(line.product.sizeMm)} · {euro(currentQuote?.unitPrices[index] ?? line.product.priceCents ?? 0)} per pair</p></div>
          <label>Quantity<select value={line.quantity} disabled={busy} onChange={event => changeCart(cart.map(item =>
            item.key === line.key ? { ...item, quantity: Number(event.target.value) } : item))}>
            {Array.from({ length: 20 }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
          </select></label>
          <button className="text-button" disabled={busy} onClick={() => changeCart(cart.filter(item => item.key !== line.key))}>Remove</button>
        </article>)}</div>
        <div className="checkout">
          <form onSubmit={submit}>
            <h3>Delivery details</h3>
            <fieldset disabled={busy} className="form-grid">
              <label>Country<select {...register("country")} required><option value="">Select a country</option>
                {destinations.map(([code, name]) => <option value={code} key={code}>{name}</option>)}</select></label>
              {addressFields.map(([key, title, autoComplete, type]) => <label key={key}>{title}
                <input type={type} autoComplete={autoComplete} required={!["postalCode", "apartment"].includes(key)} {...register(key)} />
              </label>)}
              <label className="full">Delivery instructions (optional)<textarea rows={3} {...register("instructions")} /></label>
              <label className="check full"><input type="checkbox" required {...register("privacyAccepted")} />
                <span>I have the right to use these photographs and agree to the <a href="/info/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span>
              </label>
              <button type="submit" disabled={!currentQuote} className="button primary full">Place order · bank transfer</button>
            </fieldset>
          </form>
          <aside className="summary">
            <h3>Order summary</h3>
            <dl>
              <div><dt>Subtotal</dt><dd>{euro(currentQuote?.subtotalCents ?? cart.reduce((total, line) => total + (line.product.priceCents ?? 0) * line.quantity, 0))}</dd></div>
              <div><dt>Shipping</dt><dd>{currentQuote ? euro(currentQuote.shippingCents) : country ? "Calculate shipping" : "Choose a country"}</dd></div>
              <div><dt>Total</dt><dd>{currentQuote ? euro(currentQuote.totalCents) : "—"}</dd></div>
            </dl>
            {currentQuote && <p>{currentQuote.method}{currentQuote.estimate && <><br />Estimated delivery: {currentQuote.estimate}</>}</p>}
            <button type="button" className="button secondary" onClick={estimate} disabled={!country || busy}>Calculate shipping</button>
            {!destinations.length && <p>Checkout will open once shipping is configured.</p>}
            <p className="muted">Bank transfer instructions appear after you place your order.</p>
          </aside>
        </div>
      </>}
      {notice && <p className="notice" role="alert">{notice}</p>}
    </section>
  </div>;
}
