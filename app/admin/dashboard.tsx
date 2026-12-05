"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { GalleryItem, Order, OrderItem, Payment, Product, ShippingRate } from "@prisma/client";
import { api, ApiError, errorText } from "../../lib/client";
import { euro, nextStatuses, padLabel, padSides, productTitle, sizeLabel, statusLabel, type Bank } from "../../lib/domain";

type General = { brand: string; email: string; phone: string; instagram: string; about: string; faq: string; shipping: string; returns: string; privacy: string; terms: string; currency: "EUR" };
type AdminOrder = Order & { items: OrderItem[]; payment: Payment | null };
type Overview = {
  orders: AdminOrder[]; products: Product[]; shipping: ShippingRate[]; gallery: GalleryItem[];
  settings: { bank?: Bank; general?: Partial<General>; logo?: string };
  counts: Record<string, number>; revenue: number;
};
type Save = (path: string, body: unknown) => Promise<boolean>;
const tabs = ["Orders", "Products", "Shipping", "Bank details", "Gallery", "General"] as const;

const string = (form: FormData, name: string) => String(form.get(name) ?? "");
const checked = (form: FormData, name: string) => form.has(name);
const cents = (form: FormData, name: string) => {
  const value = string(form, name);
  return value ? Math.round(Number(value) * 100) : null;
};
const amount = (value?: number | null) => value == null ? "" : (value / 100).toFixed(2);

function imagePayload(payload: unknown, form: FormData) {
  form.set("payload", JSON.stringify(payload));
  return form;
}

export function Admin({ destinations }: { destinations: [string, string][] }) {
  const [data, setData] = useState<Overview>();
  const [signedOut, setSignedOut] = useState(false);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<typeof tabs[number]>("Orders");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);

  async function load(current: number) {
    try {
      setData(await api<Overview>(`admin/overview?page=${current}`));
      setSignedOut(false);
    } catch (error) {
      setData(undefined);
      if (error instanceof ApiError && error.status === 401) setSignedOut(true);
      else setMessage(errorText(error));
    }
  }

  useEffect(() => { void load(page); }, [page]);

  const save: Save = async (path, body) => {
    setBusy(true);
    setMessage("");
    try {
      await api(`admin/${path}`, body);
      if (path === "logout") {
        setData(undefined);
        setSignedOut(true);
      } else {
        await load(page);
        if (path !== "login") setMessage("Saved.");
      }
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && path !== "login") {
        setData(undefined);
        setSignedOut(true);
      }
      setMessage(errorText(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (signedOut) return <div className="wrap sections"><section className="panel prose-block">
    <h1>Admin sign in</h1>
    <form onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void save("login", { email: string(form, "email").trim(), password: string(form, "password") });
    }}>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button className="button primary" disabled={busy}>Sign in</button>
    </form>
    {message && <p role="alert">{message}</p>}
  </section></div>;

  if (!data) return <div className="wrap sections"><h1>Administration</h1><p role="status">{message || "Loading dashboard…"}</p></div>;
  const countryNames = Object.fromEntries(destinations);
  const count = Object.values(data.counts).reduce((total, value) => total + value, 0);

  return <div className="wrap sections"><section>
    <div className="section-head"><h1>Administration</h1><button className="button secondary" disabled={busy} onClick={() => void save("logout", {})}>Sign out</button></div>
    <nav className="admin-nav" aria-label="Admin sections">{tabs.map(name =>
      <button className="button secondary" key={name} aria-pressed={tab === name} onClick={() => { setTab(name); setMessage(""); }}>{name}</button>)}</nav>
    {message && <p role="status" className="notice">{message}</p>}
    <fieldset className="admin-fieldset" disabled={busy}>
      {tab === "Orders" && <>
        <div className="stats">
          <div className="stat">Total orders<strong>{count}</strong></div>
          <div className="stat">Revenue<strong>{euro(data.revenue)}</strong></div>
          {Object.keys(nextStatuses).map(status => <div className="stat" key={status}>{statusLabel(status)}<strong>{data.counts[status] ?? 0}</strong></div>)}
        </div>
        <h2>Recent orders</h2>
        {!data.orders.length && <p>No orders yet.</p>}
        {data.orders.map(order => <OrderPanel order={order} country={countryNames[order.country]} key={order.id} save={save} />)}
        <div className="actions">
          <button className="button secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</button>
          <button className="button secondary" disabled={page * 25 >= count} onClick={() => setPage(page + 1)}>Next page</button>
          <button className="text-button" onClick={() => void save("deliver-mail", {})}>Retry queued emails</button>
        </div>
      </>}
      {tab === "Products" && <div className="admin-forms">
        <ProductForm save={save} />
        {data.products.map(product => <ProductForm key={`${product.id}:${product.updatedAt}`} save={save} product={product} />)}
      </div>}
      {tab === "Shipping" && <ShippingForms save={save} rates={data.shipping} destinations={destinations} />}
      {tab === "Bank details" && <div className="admin-forms"><BankForm bank={data.settings.bank} save={save} /></div>}
      {tab === "Gallery" && <div className="admin-forms">
        <GalleryForm save={save} />
        {data.gallery.map(entry => <GalleryForm save={save} entry={entry} key={entry.id} />)}
      </div>}
      {tab === "General" && <div className="admin-forms"><GeneralForm save={save} general={data.settings.general} />
        <form className="panel" onSubmit={event => {
          event.preventDefault();
          void save("logo", new FormData(event.currentTarget));
        }}><h3>Brand logo</h3>
          {data.settings.logo && <img src={`/api/logo?v=${data.settings.logo}`} alt="Current logo" width="160" />}
          <label>Logo image<input name="image" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
          <button className="button secondary">Save logo</button>
        </form>
      </div>}
    </fieldset>
  </section></div>;
}

function OrderPanel({ order, country, save }: { order: AdminOrder; country: string; save: Save }) {
  function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const native = event.nativeEvent as SubmitEvent;
    const form = new FormData(event.currentTarget);
    void save(`order/${order.id}`, {
      action: (native.submitter as HTMLButtonElement | null)?.value || "update",
      status: string(form, "status"), trackingNumber: string(form, "trackingNumber"),
      internalNotes: string(form, "internalNotes"), paymentNotes: string(form, "paymentNotes"),
    });
  }
  return <details className="panel admin-order">
    <summary>{order.orderNumber} · {statusLabel(order.status)} · {euro(order.totalCents)}</summary>
    <address>{order.customerName} · {order.customerEmail} · {order.customerPhone}<br />
      {order.streetAddress} {order.apartment}<br />{order.city}, {order.region} {order.postalCode}<br />{country}
    </address>
    {order.instructions && <p>Delivery instructions: {order.instructions}</p>}
    <p>{order.shippingMethod} · Shipping {euro(order.shippingCents)}</p>
    <ul>{order.items.map(item => <li key={item.id}>
      <strong>{item.productNameSnapshot}</strong> · {sizeLabel(item.sizeMmSnapshot)} · Quantity {item.quantity} · {euro(item.unitPriceCents)} each
      <div className="order-pad-files">
        {(item.rightPreviewImageKey ? padSides : [undefined]).map(side => {
          const base = `/api/admin/file/${item.id}`;
          const suffix = side ? `/${side}` : "";
          const label = side ? padLabel[side] : "Shared design";
          const personalization = side === "right" ? item.rightPersonalization : item.personalization;
          return <section key={label} aria-label={label}>
            <strong>{label}</strong>
            <img src={`${base}/preview${suffix}`} alt={`${label} preview`} loading="lazy" />
            <div className="actions">
              <a href={`${base}/original${suffix}`}>Download original</a>
              <a href={`${base}/production${suffix}`}>Download production PNG</a>
            </div>
            <details><summary>Personalization settings</summary><code>{JSON.stringify(personalization)}</code></details>
          </section>;
        })}
      </div>
    </li>)}</ul>
    {order.payment && <p>
      {order.payment.reference} · {statusLabel(order.payment.status)}
      {order.payment.receiptKey && <> · <a href={`/api/admin/file/${order.id}/receipt`}>Download receipt</a></>}
    </p>}
    <form onSubmit={update}>
      <div className="form-grid">
        <label>Order status<select name="status" defaultValue={order.status} key={order.status}>
          {[order.status, ...nextStatuses[order.status]].map(status => <option value={status} key={status}>{statusLabel(status)}</option>)}
        </select></label>
        <label>Tracking number<input name="trackingNumber" maxLength={120} defaultValue={order.trackingNumber ?? ""} /></label>
        <label>Internal order notes<textarea name="internalNotes" maxLength={4000} defaultValue={order.internalNotes} /></label>
        <label>Internal payment notes<textarea name="paymentNotes" maxLength={4000} defaultValue={order.payment?.adminNotes} /></label>
      </div>
      {order.payment?.status === "SUBMITTED" && order.status === "PAYMENT_VERIFICATION" && <p>Confirm the amount and reference in your bank account before approving.</p>}
      <div className="actions">
        <button className="button secondary" value="update">Save order</button>
        {order.payment?.status === "SUBMITTED" && order.status === "PAYMENT_VERIFICATION" && <>
          <button className="button primary" value="approve">Approve payment</button>
          <button className="button secondary" value="reject">Reject receipt</button>
        </>}
      </div>
    </form>
  </details>;
}

function ProductForm({ product, save }: { product?: Product; save: Save }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    const saved = await save("product", imagePayload({
      id: product?.id, name: string(form, "name"), sizeMm: Math.round(Number(string(form, "size")) * 10),
      description: string(form, "description"), variant: string(form, "variant"), priceCents: cents(form, "price"), active: checked(form, "active"),
    }, form));
    if (saved && !product) target.reset();
  }
  const title = product ? productTitle(product) : "New product";
  return <form className="panel" onSubmit={submit} aria-label={title}>
    <h3>{title}</h3>
    <label>Name<input name="name" defaultValue={product?.name} maxLength={160} required /></label>
    <label>Size in cm<input name="size" type="number" min="5" max="40" step=".1" defaultValue={product ? product.sizeMm / 10 : ""} required /></label>
    <label>Variation (optional)<input name="variant" maxLength={80} defaultValue={product?.variant} /></label>
    <label>Price in EUR<input name="price" type="number" min="0" max="100000" step=".01" defaultValue={amount(product?.priceCents)} /></label>
    <label>Description<textarea name="description" maxLength={2000} defaultValue={product?.description} /></label>
    <label>Product photograph<input name="image" type="file" accept="image/jpeg,image/png,image/webp" /></label>
    <label className="check"><input name="active" type="checkbox" defaultChecked={product?.active ?? true} />Active</label>
    <div className="actions">
      <button className="button primary">{product ? "Save product" : "Create product"}</button>
      {product && <button type="button" className="text-button" onClick={() => {
        if (window.confirm(`Delete ${product.name}?`)) void save(`product/${product.id}/delete`, {});
      }}>Delete product</button>}
    </div>
  </form>;
}

function ShippingForms({ rates, destinations, save }: { rates: ShippingRate[]; destinations: [string, string][]; save: Save }) {
  const [code, setCode] = useState("*");
  const rate = rates.find(entry => entry.code === code);
  return <div className="admin-forms">
    <form className="panel" key={code} onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void save("shipping", {
        code, priceCents: cents(form, "price"), active: checked(form, "active"),
        freeAtCents: cents(form, "threshold"), estimate: string(form, "estimate"), method: string(form, "method"),
      });
    }}>
      <h3>Shipping destinations</h3>
      <label>Destination<select value={code} onChange={event => setCode(event.target.value)}>
        <option value="*">Worldwide default</option>
        {destinations.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <label>Shipping price in EUR<input name="price" type="number" min="0" max="100000" step=".01" defaultValue={amount(rate?.priceCents)} required /></label>
      <label>Free shipping from (optional)<input name="threshold" type="number" min="0" max="100000" step=".01" defaultValue={amount(rate?.freeAtCents)} /></label>
      <label>Shipping method<input name="method" defaultValue={rate?.method ?? "Worldwide shipping"} required /></label>
      <label>Delivery estimate (optional)<input name="estimate" maxLength={200} defaultValue={rate?.estimate ?? ""} /></label>
      <label className="check"><input name="active" type="checkbox" defaultChecked={rate?.active ?? true} />Destination enabled</label>
      <button className="button primary">Save shipping rate</button>
    </form>
    <section className="panel"><h3>Configured rates</h3>{rates.map(entry =>
      <p key={entry.code}><button className="text-button" onClick={() => setCode(entry.code)}>{entry.name}</button> · {entry.active ? euro(entry.priceCents) : "Disabled"}</p>)}</section>
  </div>;
}

function BankForm({ bank, save }: { bank?: Bank; save: Save }) {
  const fields = [["name", "Bank name"], ["holder", "Account holder"], ["iban", "IBAN"], ["bic", "SWIFT / BIC"], ["address", "Bank address (optional)"]] as const;
  return <form className="panel" onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save("bank", Object.fromEntries(fields.map(([key]) => [key, string(form, key)])));
  }}>
    <h3>Bank transfer settings</h3>
    {fields.map(([name, label]) => <label key={name}>{label}<input name={name} defaultValue={bank?.[name]} required={name !== "address"} /></label>)}
    <button className="button primary">Save bank details</button>
  </form>;
}

function GalleryForm({ entry, save }: { entry?: GalleryItem; save: Save }) {
  return <form className="panel" onSubmit={async event => {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    const saved = await save("gallery", imagePayload({
      id: entry?.id, description: string(form, "description"), sizeMm: Math.round(Number(string(form, "size")) * 10),
      customerConsent: checked(form, "consent"), published: checked(form, "published"),
    }, form));
    if (saved && !entry) target.reset();
  }}>
    <h3>{entry ? "Gallery entry" : "Add gallery entry"}</h3>
    {entry ? (entry.published && <a href={`/api/gallery/${entry.id}`} target="_blank" rel="noreferrer">View published photograph</a>) :
      <label>Customer product photograph<input name="image" type="file" accept="image/jpeg,image/png,image/webp" required /></label>}
    <label>Description<input name="description" defaultValue={entry?.description} maxLength={160} required /></label>
    <label>Size in cm<input name="size" type="number" min="5" max="40" step=".1" defaultValue={entry ? entry.sizeMm / 10 : ""} required /></label>
    <label className="check"><input name="consent" type="checkbox" defaultChecked={entry?.customerConsent} />Customer gave explicit permission to publish this photograph and description</label>
    <label className="check"><input name="published" type="checkbox" defaultChecked={entry?.published} />Published</label>
    <div className="actions">
      <button className="button primary">Save gallery entry</button>
      {entry && <button type="button" className="text-button" onClick={() => {
        if (window.confirm("Delete this gallery entry?")) void save(`gallery/${entry.id}/delete`, {});
      }}>Delete entry</button>}
    </div>
  </form>;
}

function GeneralForm({ general, save }: { general?: Partial<General>; save: Save }) {
  const fields = [["brand", "Brand name"], ["email", "Contact email"], ["phone", "Phone"], ["instagram", "Instagram URL"]] as const;
  const pages = [["about", "About VMPRO"], ["faq", "FAQ"], ["shipping", "Shipping policy"], ["returns", "Returns policy"], ["privacy", "Privacy policy"], ["terms", "Terms and conditions"]] as const;
  return <form className="panel" onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save("general", { ...Object.fromEntries([...fields, ...pages].map(([key]) => [key, string(form, key)])), currency: "EUR" });
  }}>
    <h3>Store details</h3>
    {fields.map(([key, label]) => <label key={key}>{label}<input name={key} defaultValue={general?.[key] ?? (key === "brand" ? "VMPRO" : "")} required={key === "brand"} /></label>)}
    <p>Currency: EUR (€)</p>
    {pages.map(([key, label]) => <label key={key}>{label}<textarea name={key} rows={3} defaultValue={general?.[key]} /></label>)}
    <button className="button primary">Save store details</button>
  </form>;
}
