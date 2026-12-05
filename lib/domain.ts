import { z } from "zod";

export const padSides = ["left", "right"] as const;
export type PadSide = typeof padSides[number];
export const padLabel: Record<PadSide, string> = { left: "Left shin pad", right: "Right shin pad" };
export const maxCartLines = 5;

export const sizes = [110, 120, 130, 155] as const;
export const productTitle = ({ name, variant }: { name: string; variant: string }) => variant ? `${name} · ${variant}` : name;
export const sizeLabel = (size: number) => `${size / 10} cm`;
export const euro = (cents: number) =>
  new Intl.NumberFormat("en", { style: "currency", currency: "EUR" }).format(cents / 100);

export const designSchema = z.object({
  zoom: z.number().min(1).max(4),
  rotation: z.number().min(-180).max(180),
  x: z.number().min(-1).max(1),
  y: z.number().min(-1).max(1),
  crop: z.number().min(0).max(0.4),
});
export type Design = z.infer<typeof designSchema>;
export const initialDesign: Design = { zoom: 1, rotation: 0, x: 0, y: 0, crop: 0 };

export const outlines: Record<number, string> = {
  110: "M31 14 Q80 1 129 14 Q145 20 144 40 L130 197 Q126 222 80 232 Q34 222 30 197 L16 40 Q15 20 31 14Z",
  120: "M30 10 Q82 -1 132 13 Q148 20 146 43 L131 202 Q125 227 80 235 Q36 226 30 202 L14 43 Q12 19 30 10Z",
  130: "M28 9 Q80 -3 131 10 Q148 16 146 41 L132 206 Q127 230 80 237 Q33 228 29 206 L13 41 Q11 17 28 9Z",
  155: "M35 8 Q81 -3 125 10 Q141 16 139 42 L128 206 Q123 231 80 239 Q38 230 32 206 L20 42 Q19 16 35 8Z",
};
export const outline = (size: number) => outlines[size] ?? outlines[130];

export function imageLayout(width: number, height: number, design: Design) {
  const radians = design.rotation * Math.PI / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const scale = Math.max((160 * cos + 240 * sin) / width, (160 * sin + 240 * cos) / height);
  const cropScale = design.zoom / (1 - 2 * design.crop);
  return {
    width: width * scale * cropScale,
    height: height * scale * cropScale,
    x: 80 + 80 * design.x,
    y: 120 + 120 * design.y,
  };
}

const requiredText = (max: number) => z.string().trim().min(1).max(max);
export const addressSchema = z.object({
  customerName: requiredText(120),
  customerEmail: z.email().max(254),
  customerPhone: z.string().trim().regex(/^\+[1-9][\d ()-]{6,23}$/),
  country: z.string().regex(/^[A-Z]{2}$/),
  region: requiredText(120),
  city: requiredText(120),
  streetAddress: requiredText(240),
  apartment: z.string().trim().max(120).optional(),
  postalCode: z.string().trim().max(32),
  instructions: z.string().trim().max(500).optional(),
});

export const cartSchema = z.array(z.object({
  productId: z.uuid(),
  quantity: z.number().int().min(1).max(20),
  designs: z.object({ left: designSchema, right: designSchema }),
})).min(1).max(maxCartLines);

export type CartLine = z.infer<typeof cartSchema>[number];
export const bankSchema = z.object({
  name: requiredText(120),
  holder: requiredText(120),
  iban: z.string().trim().min(15).max(42),
  bic: z.string().trim().regex(/^[A-Z0-9]{8}([A-Z0-9]{3})?$/),
  address: z.string().trim().max(240).optional(),
});
export type Bank = z.infer<typeof bankSchema>;

export const nextStatuses: Record<string, string[]> = {
  PENDING_PAYMENT: ["CANCELLED"],
  PAYMENT_VERIFICATION: ["CANCELLED"],
  PAID: ["IN_PRODUCTION", "CANCELLED"],
  IN_PRODUCTION: ["READY_FOR_SHIPPING", "CANCELLED"],
  READY_FOR_SHIPPING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};
export const statusLabel = (status: string) =>
  status.toLowerCase().replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());


export function shippingAmount(rate: { priceCents: number; freeAtCents: number | null }, subtotal: number) {
  return rate.freeAtCents !== null && subtotal >= rate.freeAtCents ? 0 : rate.priceCents;
}
