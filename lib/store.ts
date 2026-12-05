import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { countryNames } from "./countries";
import { db } from "./db";
import { addressSchema, bankSchema, cartSchema, maxCartLines, padLabel, padSides, productTitle, shippingAmount, type CartLine } from "./domain";
import { deliverMail, queueOrderMail } from "./mail";
import {
  clientKey, cookieSettings, digest, guestCookie, guestOrder, limit, multipart,
  readJson, RequestError,
} from "./security";
import { fileResponse, maxPhoto, maxReceipt, receiptFile, saveDesign, storage } from "./storage";

const quoteLine = z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(20) });
const quoteInput = z.object({ country: z.string().regex(/^[A-Z]{2}$/), items: z.array(quoteLine).min(1).max(maxCartLines) });
const checkoutInput = z.object({
  items: cartSchema,
  address: addressSchema,
  expectedTotalCents: z.number().int().nonnegative(),
  checkoutToken: z.string().regex(/^[a-f0-9]{64}$/),
  privacyAccepted: z.literal(true),
});

async function quote(tx: Prisma.TransactionClient, country: string, items: Pick<CartLine, "productId" | "quantity">[]) {
  if (!Object.hasOwn(countryNames, country)) throw new RequestError(400, "Select a supported country.");
  const [products, rates, settings] = await Promise.all([
    tx.product.findMany({ where: { id: { in: items.map(item => item.productId) }, active: true } }),
    tx.shippingRate.findMany({ where: { code: { in: [country, "*"] } } }),
    tx.storeSettings.findUnique({ where: { key: "bank" } }),
  ]);
  const rate = rates.find(entry => entry.code === country) ?? rates.find(entry => entry.code === "*");
  if (!rate?.active) throw new RequestError(400, "Shipping is currently unavailable for this country.");
  const bank = bankSchema.safeParse(settings?.value);
  if (!bank.success) throw new RequestError(503, "Bank transfer checkout is currently unavailable.");
  const lines = items.map(item => {
    const product = products.find(candidate => candidate.id === item.productId);
    if (!product || product.priceCents === null) throw new RequestError(409, "A selected product is unavailable.");
    return { product, unitPriceCents: product.priceCents, quantity: item.quantity };
  });
  const subtotalCents = lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);
  const shippingCents = shippingAmount(rate, subtotalCents);
  return { lines, subtotalCents, shippingCents, totalCents: subtotalCents + shippingCents, rate, bank: bank.data };
}

function orderResponse(orderNumber: string, raw: string) {
  const response = NextResponse.json({ orderNumber });
  response.cookies.set(guestCookie(orderNumber), raw, { ...cookieSettings(), maxAge: 60 * 60 * 24 * 90 });
  return response;
}

async function checkout(request: NextRequest) {
  await limit(`checkout:${clientKey(request)}`, 15, 15);
  const form = await multipart(request, maxPhoto * maxCartLines * padSides.length + 64 * 1024);
  const metadata = form.get("payload");
  if (typeof metadata !== "string" || metadata.length > 32_768) throw new RequestError(400, "Missing order details.");
  let input: unknown;
  try {
    input = JSON.parse(metadata);
  } catch {
    throw new RequestError(400, "Invalid order details.");
  }
  const { address, items, expectedTotalCents, checkoutToken } = checkoutInput.parse(input);
  const guestTokenHash = digest(checkoutToken);
  const previous = await db.order.findUnique({ where: { guestTokenHash } });
  if (previous) return orderResponse(previous.orderNumber, checkoutToken);

  const estimate = await quote(db, address.country, items);
  if (estimate.totalCents !== expectedTotalCents) throw new RequestError(409, "The total changed. Review a new quote.");
  const savedKeys: string[] = [];
  const orderNumber = `VM-${randomBytes(10).toString("hex").toUpperCase()}`;
  const reference = `VMPRO-${randomBytes(10).toString("hex").toUpperCase()}`;

  try {
    const photos = items.map((_, index) => {
      const left = form.get(`photo-${index}-left`);
      const right = form.get(`photo-${index}-right`);
      for (const [side, file] of [["left", left], ["right", right]] as const) {
        if (!(file instanceof File) || !file.size) {
          throw new RequestError(400, `Add a photo for the ${padLabel[side].toLowerCase()} in pair ${index + 1}.`);
        }
        if (file.size > maxPhoto) {
          throw new RequestError(413, `The ${padLabel[side].toLowerCase()} photo in pair ${index + 1} must be 10 MB or less.`);
        }
      }
      return { left, right };
    });
    const designs: { left: Awaited<ReturnType<typeof saveDesign>>; right: Awaited<ReturnType<typeof saveDesign>> }[] = [];
    for (const [index, item] of items.entries()) {
      const size = estimate.lines[index].product.sizeMm;
      const left = await saveDesign(photos[index].left, size, item.designs.left, savedKeys);
      const right = await saveDesign(photos[index].right, size, item.designs.right, savedKeys);
      designs.push({ left, right });
    }
    const order = await db.$transaction(async tx => {
      const current = await quote(tx, address.country, items);
      if (current.totalCents !== expectedTotalCents || current.lines.some((line, index) =>
        line.product.sizeMm !== estimate.lines[index].product.sizeMm ||
        line.unitPriceCents !== estimate.lines[index].unitPriceCents)) {
        throw new RequestError(409, "Product details changed. Review a new quote.");
      }
      const created = await tx.order.create({ data: {
        ...address, orderNumber, guestTokenHash, privacyAcceptedAt: new Date(),
        subtotalCents: current.subtotalCents, shippingCents: current.shippingCents,
        totalCents: current.totalCents, shippingMethod: current.rate.method, bankSnapshot: current.bank,
        items: { create: current.lines.map(({ product, unitPriceCents, quantity }, index) => ({
          productId: product.id, productNameSnapshot: productTitle(product), sizeMmSnapshot: product.sizeMm,
          unitPriceCents, quantity,
          personalization: items[index].designs.left, ...designs[index].left,
          rightPersonalization: items[index].designs.right,
          rightOriginalImageKey: designs[index].right.originalImageKey,
          rightOriginalImageType: designs[index].right.originalImageType,
          rightPreviewImageKey: designs[index].right.previewImageKey,
          rightProductionImageKey: designs[index].right.productionImageKey,
        })) },
        payment: { create: { reference } },
      } });
      await queueOrderMail(tx, created, `${new URL(process.env.APP_ORIGIN!).origin}/order/${orderNumber}#${checkoutToken}`);
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    after(deliverMail);
    return orderResponse(order.orderNumber, checkoutToken);
  } catch (error) {
    // A transport error can leave the transaction outcome unknown.
    const committed = await db.order.findUnique({ where: { orderNumber } });
    if (committed) return orderResponse(committed.orderNumber, checkoutToken);
    const cleanup = await Promise.allSettled(savedKeys.map(key => storage.remove(key)));
    if (cleanup.some(result => result.status === "rejected")) console.error("Checkout file cleanup failed");
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      const existing = await db.order.findUnique({ where: { guestTokenHash } });
      if (existing) return orderResponse(existing.orderNumber, checkoutToken);
      throw new RequestError(409, "The order could not be saved. Please retry.");
    }
    throw error;
  }
}

async function uploadReceipt(request: NextRequest, number: string) {
  const order = await guestOrder(request, number);
  await limit(`receipt:${order.id}`, 10, 60);
  const form = await multipart(request, maxReceipt + 64 * 1024);
  const { bytes, type } = await receiptFile(form.get("receipt"));
  const newKey = await storage.put(bytes);

  try {
    await db.$transaction(async tx => {
      const moved = await tx.order.updateMany({
        where: { id: order.id, status: "PENDING_PAYMENT" }, data: { status: "PAYMENT_VERIFICATION" },
      });
      if (!moved.count) throw new RequestError(409, "This order is no longer accepting receipts.");
      const result = await tx.payment.updateMany({
        where: { orderId: order.id, status: { in: ["PENDING", "REJECTED"] } },
        data: { receiptKey: newKey, receiptType: type, status: "SUBMITTED" },
      });
      if (!result.count) throw new RequestError(409, "A receipt is already under review.");
    });
  } catch (error) {
    const committed = await db.payment.findFirst({ where: { orderId: order.id, receiptKey: newKey } });
    if (committed) return NextResponse.json({ submitted: true });
    await storage.remove(newKey);
    throw error;
  }
  if (order.payment?.receiptKey) await storage.remove(order.payment.receiptKey).catch(() => console.error("Receipt file cleanup failed"));
  return NextResponse.json({ submitted: true });
}

export async function storefront(request: NextRequest, parts: string[]) {
  const [action, number, operation, itemId, side] = parts;
  if (request.method === "POST" && parts.length === 1 && action === "quote") {
    await limit(`quote:${clientKey(request)}`, 90, 15);
    const input = quoteInput.parse(await readJson(request));
    const { lines, subtotalCents, shippingCents, totalCents, rate } = await quote(db, input.country, input.items);
    return NextResponse.json({
      subtotalCents, shippingCents, totalCents, method: rate.method, estimate: rate.estimate,
      unitPrices: lines.map(line => line.unitPriceCents),
    });
  }
  if (request.method === "POST" && parts.length === 1 && action === "checkout") return checkout(request);
  if (action === "order" && number) {
    if (operation === "access" && request.method === "POST" && parts.length === 3) {
      await limit(`access:${clientKey(request)}`, 30, 15);
      const { token } = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).parse(await readJson(request));
      const order = await db.order.findFirst({ where: { orderNumber: number, guestTokenHash: digest(token) } });
      if (!order) throw new RequestError(404, "Order not found.");
      return orderResponse(number, token);
    }
    if (operation === "receipt" && request.method === "POST" && parts.length === 3) return uploadReceipt(request, number);
    if (request.method === "GET") {
      const order = await guestOrder(request, number);
      if (operation === "preview" && itemId && (parts.length === 4 || parts.length === 5)) {
        const item = order.items.find(line => line.id === itemId);
        if (item && (side === undefined || side === "left")) return fileResponse(item.previewImageKey, "image/webp");
        if (item?.rightPreviewImageKey && side === "right") return fileResponse(item.rightPreviewImageKey, "image/webp");
      }
      if (parts.length === 2) {
        const { id, guestTokenHash, internalNotes, items, payment, ...publicOrder } = order;
        return NextResponse.json({
          ...publicOrder,
          countryName: countryNames[order.country],
          payment: payment && { reference: payment.reference, status: payment.status },
          items: items.map(item => ({
            id: item.id, name: item.productNameSnapshot, size: item.sizeMmSnapshot,
            price: item.unitPriceCents, quantity: item.quantity, hasPair: Boolean(item.rightPreviewImageKey),
          })),
        }, { headers: { "Cache-Control": "private, no-store" } });
      }
    }
  }
  if (request.method === "GET" && parts.length === 1 && action === "logo") {
    const item = await db.storeSettings.findUnique({ where: { key: "logo" } });
    if (typeof item?.value === "string") return fileResponse(item.value, "image/jpeg");
  }
  if (request.method === "GET" && parts.length === 2 && action === "gallery") {
    const item = await db.galleryItem.findFirst({ where: { id: number, published: true, customerConsent: true } });
    if (item) return fileResponse(item.imageKey, "image/jpeg");
  }
  if (request.method === "GET" && parts.length === 2 && action === "product") {
    const item = await db.product.findFirst({ where: { id: number, active: true } });
    if (item?.image) return fileResponse(item.image, "image/jpeg");
  }
  throw new RequestError(404, "Page not found.");
}
