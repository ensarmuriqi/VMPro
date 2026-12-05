"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { euro, initialDesign, padLabel, padSides, sizeLabel, type Design, type PadSide } from "../../lib/domain";
import { errorText } from "../../lib/client";
import type { StoreProduct } from "../catalogue";
import { Pad, type Photo } from "../pad";

type LocalDesign = { file: File; photo: Photo; design: Design };
export type LocalPair = Record<PadSide, LocalDesign>;
type DraftUpdate = (draft: LocalDesign | undefined) => LocalDesign | undefined;

const ranges = [
  ["zoom", "Zoom", 1, 4, 0.01],
  ["rotation", "Rotation", -180, 180, 1],
  ["crop", "Center crop", 0, 0.4, 0.01],
  ["x", "Horizontal position", -1, 1, 0.01],
  ["y", "Vertical position", -1, 1, 0.01],
] as const;
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

export function Editor({ products, selected, select, add }: {
  products: StoreProduct[]; selected?: StoreProduct; select: (id: string) => void;
  add: (pair: LocalPair, product: StoreProduct) => boolean;
}) {
  const [drafts, setDrafts] = useState<Partial<LocalPair>>({});
  const [loading, setLoading] = useState({ left: false, right: false });
  const [confirmed, setConfirmed] = useState<string>();
  const [message, setMessage] = useState("");
  const { left, right } = drafts;
  const ready = Boolean(left && right && selected && selected.priceCents !== null && !loading.left && !loading.right);

  function update(side: PadSide, apply: DraftUpdate) {
    setDrafts(current => ({ ...current, [side]: apply(current[side]) }));
    setConfirmed(undefined);
    setMessage("");
  }

  return <section id="customize">
    <div className="section-head"><h2>Design your pair</h2></div>
    <div className="editor-intro">
      <p>Upload one photo for each shin pad and adjust each design separately.</p>
      <label>Shin pad size
        <select value={selected?.id ?? ""} onChange={event => { select(event.target.value); setConfirmed(undefined); }}>
          {!products.length && <option value="">Unavailable</option>}
          {products.map(product => <option key={product.id} value={product.id}>
            {sizeLabel(product.sizeMm)}{product.variant && ` · ${product.variant}`} · {product.priceCents === null ? "Coming soon" : euro(product.priceCents)}
          </option>)}
        </select>
      </label>
    </div>
    <div className="pad-editors">
      {padSides.map(side => <PadEditor key={side} side={side} size={selected?.sizeMm ?? 130} draft={drafts[side]}
        loading={loading[side]} onLoading={value => setLoading(current => ({ ...current, [side]: value }))}
        onChange={apply => update(side, apply)} />)}
    </div>
    <div className="pair-actions">
      <p role="status">{message || (!left || !right ? "Add a photo to both pads to continue." : "")}</p>
      {confirmed && confirmed === selected?.id ?
        <button className="button primary" disabled={!ready} onClick={() => {
          if (left && right && selected && add({ left, right }, selected)) {
            setConfirmed(undefined);
            setMessage("Pair added to your cart.");
          }
        }}>Add to cart</button> :
        <button className="button primary" disabled={!ready} onClick={() => { setConfirmed(selected?.id); setMessage(""); }}>Confirm pair</button>}
    </div>
  </section>;
}

function PadEditor({ side, size, draft, loading, onLoading, onChange }: {
  side: PadSide; size: number; draft?: LocalDesign; loading: boolean;
  onLoading: (loading: boolean) => void; onChange: (update: DraftUpdate) => void;
}) {
  const [message, setMessage] = useState("");
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const input = useRef<HTMLInputElement>(null);
  const loadId = useRef(0);
  const photoUrl = draft?.photo.url;
  const design = draft?.design ?? initialDesign;

  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);
  useEffect(() => () => { loadId.current++; }, []);

  async function upload(file?: File) {
    if (!file) return;
    const current = ++loadId.current;
    setMessage("");
    onLoading(true);
    let url: string | undefined;
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
        throw new Error("Choose a JPG, PNG or WEBP image up to 10 MB.");
      }
      url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      await image.decode();
      if (image.naturalWidth * image.naturalHeight > 40_000_000) throw new Error("Choose a photo up to 40 megapixels.");
      if (current !== loadId.current) return;
      const photo = { url, width: image.naturalWidth, height: image.naturalHeight };
      onChange(() => ({ file, photo, design: initialDesign }));
      url = undefined;
    } catch (error) {
      if (current === loadId.current) setMessage(errorText(error));
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (current === loadId.current) onLoading(false);
    }
  }

  function transform(apply: (design: Design) => Design) {
    onChange(current => current && { ...current, design: apply(current.design) });
  }

  function dragStart(event: PointerEvent<SVGSVGElement>) {
    if (!draft) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  function drag(event: PointerEvent<SVGSVGElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const next = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, next);
    if (other) {
      const start = Math.hypot(previous.x - other.x, previous.y - other.y);
      const end = Math.hypot(next.x - other.x, next.y - other.y);
      if (start > 0) transform(current => ({ ...current, zoom: clamp(current.zoom * end / start, 1, 4) }));
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    transform(current => ({
      ...current,
      x: clamp(current.x + (next.x - previous.x) * 2 / bounds.width, -1, 1),
      y: clamp(current.y + (next.y - previous.y) * 2 / bounds.height, -1, 1),
    }));
  }

  function stop(event: PointerEvent<SVGSVGElement>) {
    pointers.current.delete(event.pointerId);
  }

  return <section className="pad-editor" aria-labelledby={`${side}-pad-title`}>
    <h3 id={`${side}-pad-title`}>{padLabel[side]}</h3>
    <div className={draft ? "editor-stage draggable" : "editor-stage"}>
      <Pad size={size} photo={draft?.photo} design={design} label={`${padLabel[side]} preview`} onPointerDown={dragStart}
        onPointerMove={drag} onPointerUp={stop} onLostPointerCapture={stop} />
    </div>
    <div className="editor-controls">
      <input type="file" ref={input} accept="image/jpeg,image/png,image/webp" aria-label={`${padLabel[side]} photo`}
        hidden onChange={event => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
      <div className="actions">
        <button className="button secondary" disabled={loading} onClick={() => input.current?.click()}>
          {draft ? "Replace photo" : "Upload photo"}
        </button>
        {draft && <button className="text-button" onClick={() => {
          loadId.current++;
          onLoading(false);
          setMessage("");
          onChange(() => undefined);
        }}>Remove photo</button>}
      </div>
      <p className="muted">{loading ? "Loading photo…" : draft?.file.name ?? "JPG, PNG or WEBP · Up to 10 MB"}</p>
      {ranges.map(([key, name, min, max, step]) => <label key={key} className="range-label">
        <span>{name}<span aria-hidden="true">{key === "rotation" ? `${Math.round(design[key])}°` : `${Math.round(design[key] * 100)}%`}</span></span>
        <input type="range" disabled={!draft} min={min} max={max} step={step} value={design[key]} onChange={event => {
          const value = Number(event.target.value);
          transform(current => ({ ...current, [key]: value }));
        }} />
      </label>)}
      <button className="text-button reset-design" disabled={!draft} onClick={() => transform(() => initialDesign)}>Reset design</button>
      {message && <p role="alert">{message}</p>}
    </div>
  </section>;
}
