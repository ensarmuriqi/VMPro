import Link from "next/link";
import { euro, productTitle, sizeLabel } from "../lib/domain";
import { Pad } from "./pad";

export type StoreProduct = { id: string; name: string; sizeMm: number; variant: string; description: string; priceCents: number | null; hasImage: boolean };

export function Catalogue({ products, select }: { products: StoreProduct[]; select?: (id: string) => void }) {
  if (!products.length) return <p>The collection is currently unavailable.</p>;
  return <div className="product-grid">{products.map((product, index) =>
    <article className="product" key={product.id}>
      <div className="product-art">
        {product.hasImage ? <img alt={productTitle(product)} src={`/api/product/${product.id}`} /> :
          <Pad size={product.sizeMm} artwork={index % 3 === 0 ? "green" : index % 3 === 1 ? "silver" : "orange"} />}
      </div>
      <div className="product-copy">
        <h3>{productTitle(product)}</h3><p>{product.description}</p>
        <div className="product-meta"><span>{sizeLabel(product.sizeMm)}</span>
          <strong>{product.priceCents === null ? "Coming soon" : `${euro(product.priceCents)} per pair`}</strong></div>
        {select ? <button className="button secondary" disabled={product.priceCents === null} onClick={() => select(product.id)}>Customize</button> :
          <Link className="button secondary" href={`/shop?product=${product.id}#customize`}>View size</Link>}
      </div>
    </article>)}</div>;
}
