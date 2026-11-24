import { sizeLabel } from "../../lib/domain";

export function GalleryGrid({ designs }: { designs: { id: string; sizeMm: number; description: string }[] }) {
  if (!designs.length) return <p className="empty">Customer designs will appear here when published with permission.</p>;
  return <div className="gallery-grid">{designs.map(design => <figure key={design.id}>
    <img src={`/api/gallery/${design.id}`} alt={design.description} loading="lazy" />
    <figcaption>{design.description}<span>{sizeLabel(design.sizeMm)}</span></figcaption>
  </figure>)}</div>;
}
