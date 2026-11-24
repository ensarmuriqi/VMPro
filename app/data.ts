import { db } from "../lib/db";

export async function catalogue() {
  const products = await db.product.findMany({ where: { active: true }, orderBy: [{ sizeMm: "asc" }, { variant: "asc" }] });
  return products.map(({ id, name, sizeMm, variant, description, priceCents, image }) => ({
    id, name, sizeMm, variant, description, priceCents, hasImage: Boolean(image),
  }));
}

export function gallery(take?: number) {
  return db.galleryItem.findMany({
    where: { published: true, customerConsent: true },
    orderBy: { createdAt: "desc" }, take,
    select: { id: true, sizeMm: true, description: true },
  });
}
