"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { euro, initialDesign, sizeLabel, type Design } from "../../lib/domain";
import { errorText } from "../../lib/client";
import type { StoreProduct } from "../catalogue";
import { Pad, type Photo } from "../pad";

export type LocalDesign = { file: File; photo: Photo; design: Design };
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
  add: (draft: LocalDesign, product: StoreProduct) => boolean;
}) {
  const [photo, setPhoto] = useState<(Photo & { file: File })>();
  const [design, setDesign] = useState<Design>(initialDesign);
  const [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState<string>();
  const [loading, setLoading] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const input = useRef<HTMLInputElement>(null);
  const loadId = useRef(0);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  async function upload(file?: File) {
    if (!file) return;
    const current = ++loadId.current;
    setMessage("");
    setLoading(true);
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
      setPhoto({ file, url, width: image.naturalWidth, height: image.naturalHeight });
      url = undefined;
      update(initialDesign);
    } catch (error) {
      if (current === loadId.current) setMessage(errorText(error));
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (current === loadId.current) setLoading(false);
    }
  }

  function update(next: Design) {
    setConfirmed(undefined);
    setDesign(next);
  }

  function dragStart(event: PointerEvent<SVGSVGElement>) {
    if (!photo) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  function drag(event: PointerEvent<SVGSVGElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const next = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, next);
    setConfirmed(undefined);
    if (other) {
      const start = Math.hypot(previous.x - other.x, previous.y - other.y);
      const end = Math.hypot(next.x - other.x, next.y - other.y);
      if (start > 0) setDesign(current => ({ ...current, zoom: clamp(current.zoom * end / start, 1, 4) }));
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    setDesign(current => ({
      ...current,
      x: clamp(current.x + (next.x - previous.x) * 2 / bounds.width, -1, 1),
      y: clamp(current.y + (next.y - previous.y) * 2 / bounds.height, -1, 1),
    }));
  }

  function stop(event: PointerEvent<SVGSVGElement>) {
    pointers.current.delete(event.pointerId);
  }

  return <section id="customize">
    <div className="section-head"><h2>Make it yours</h2></div>
    <div className="editor">
      <div className={photo ? "editor-stage draggable" : "editor-stage"}>
        <Pad size={selected?.sizeMm ?? 130} photo={photo} design={design} onPointerDown={dragStart}
          onPointerMove={drag} onPointerUp={stop} onLostPointerCapture={stop} />
        <p>{photo ? "Drag to position. Pinch to zoom on touchscreens." : "Your live preview"}</p>
      </div>
      <div className="editor-controls">
        <label>Shin pad size
          <select value={selected?.id ?? ""} onChange={event => { select(event.target.value); setConfirmed(undefined); }}>
            {!products.length && <option value="">Unavailable</option>}
            {products.map(product => <option key={product.id} value={product.id}>
              {sizeLabel(product.sizeMm)}{product.variant && ` · ${product.variant}`} · {product.priceCents === null ? "Coming soon" : euro(product.priceCents)}
            </option>)}
          </select>
        </label>
        <input type="file" ref={input} accept="image/jpeg,image/png,image/webp" aria-label="Design photograph"
          hidden onChange={event => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
        <div className="actions">
          <button className="button secondary" disabled={loading} onClick={() => input.current?.click()}>{photo ? "Replace photo" : "Upload photo"}</button>
          {photo && <button className="text-button" onClick={() => { loadId.current++; setLoading(false); setPhoto(undefined); update(initialDesign); }}>Remove photo</button>}
        </div>
        <p className="muted">{photo ? photo.file.name : "JPG, PNG or WEBP · Up to 10 MB"}</p>
        {ranges.map(([key, name, min, max, step]) => <label key={key} className="range-label">
          <span>{name}<span aria-hidden="true">{key === "rotation" ? `${Math.round(design[key])}°` : `${Math.round(design[key] * 100)}%`}</span></span>
          <input type="range" disabled={!photo} min={min} max={max} step={step} value={design[key]}
            onChange={event => update({ ...design, [key]: Number(event.target.value) })} />
        </label>)}
        <div className="actions">
          <button className="text-button" disabled={!photo} onClick={() => update(initialDesign)}>Reset design</button>
          {confirmed && confirmed === selected?.id ? <button className="button primary" disabled={!selected || selected.priceCents === null || loading}
            onClick={() => {
              if (photo && selected && add({ file: photo.file, photo, design }, selected)) {
                setConfirmed(undefined); setMessage("Design added to your cart.");
              }
            }}>Add to cart</button> :
            <button className="button primary" disabled={!photo || !selected || selected.priceCents === null || loading}
              onClick={() => { setConfirmed(selected?.id); setMessage(""); }}>Confirm design</button>}
        </div>
        {message && <p role="status">{message}</p>}
      </div>
    </div>
  </section>;
}
