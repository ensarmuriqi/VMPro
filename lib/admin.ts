import { Prisma, OrderStatus } from "@prisma/client";
import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { countryNames } from "./countries";
import { db } from "./db";
import { bankSchema, nextStatuses } from "./domain";
import { deliverMail, queueOrderMail } from "./mail";
import {
  adminCookie, checkPassword, clientKey, cookieSettings, digest, limit, multipart,
  readJson, RequestError, requireAdmin, token,
} from "./security";
import { fileResponse, maxPhoto, publicPhoto, storage } from "./storage";

const shortText = z.string().trim().min(1).max(160);
const cents = z.number().int().min(0).max(10_000_000);
const sizeMm = z.number().int().min(50).max(400);
const uuid = z.uuid();

export const generalSchema = z.object({
  brand: shortText,
  email: z.union([z.email(), z.literal("")]),
  phone: z.string().trim().max(40),
  instagram: z.union([z.url().refine(value => new URL(value).protocol === "https:"), z.literal("")]),
  about: z.string().trim().max(3000),
  faq: z.string().trim().max(5000),
  shipping: z.string().trim().max(5000),
  returns: z.string().trim().max(5000),
  privacy: z.string().trim().max(5000),
  terms: z.string().trim().max(5000),
  currency: z.literal("EUR"),
});

async function signIn(request: NextRequest) {
  await limit(`sign-in:${clientKey(request)}`, 10, 15);
  const { email, password } = z.object({
    email: z.email().max(254), password: z.string().min(1).max(256),
  }).parse(await readJson(request));
  const normalized = email.toLowerCase();
  await limit(`account:${digest(normalized)}`, 10, 15);
  const admin = await db.adminUser.findUnique({ where: { email: normalized } });
  if (!await checkPassword(password, admin?.passwordHash) || !admin || admin.role !== "ADMIN") {
    throw new RequestError(401, "Email or password is incorrect.");
  }
  const raw = token();
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
  await db.$transaction([
    db.adminSession.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
    db.adminSession.create({ data: { adminId: admin.id, tokenHash: digest(raw), expiresAt } }),
  ]);
  const response = NextResponse.json({ signedIn: true });
  response.cookies.set(adminCookie, raw, { ...cookieSettings(), expires: expiresAt });
  return response;
}

async function overview(page: number) {
  const [orders, products, shipping, settings, gallery, groups, revenue] = await Promise.all([
    db.order.findMany({ take: 25, skip: (page - 1) * 25, orderBy: { createdAt: "desc" }, include: { items: true, payment: true } }),
    db.product.findMany({ orderBy: { sizeMm: "asc" } }),
    db.shippingRate.findMany({ orderBy: { name: "asc" } }),
    db.storeSettings.findMany(),
    db.galleryItem.findMany({ orderBy: { createdAt: "desc" } }),
    db.order.groupBy({ by: ["status"], _count: { _all: true } }),
    db.order.aggregate({ where: { payment: { status: "APPROVED" } }, _sum: { totalCents: true } }),
  ]);
  return NextResponse.json({
    orders, products, shipping, gallery, settings: Object.fromEntries(settings.map(entry => [entry.key, entry.value])),
    counts: Object.fromEntries(groups.map(group => [group.status, group._count._all])),
    revenue: revenue._sum.totalCents ?? 0,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

async function adminFile(id: string, file: string, side?: string) {
  uuid.parse(id);
  if (file === "receipt" && side === undefined) {
    const payment = await db.payment.findUnique({ where: { orderId: id } });
    if (payment?.receiptKey && payment.receiptType) {
      return fileResponse(payment.receiptKey, payment.receiptType, `receipt.${extension(payment.receiptType)}`);
    }
  }
  const item = await db.orderItem.findUnique({ where: { id } });
  if (item && (side === undefined || side === "left" || side === "right")) {
    const original = side === "right" ? item.rightOriginalImageKey : item.originalImageKey;
    const originalType = side === "right" ? item.rightOriginalImageType : item.originalImageType;
    const preview = side === "right" ? item.rightPreviewImageKey : item.previewImageKey;
    const production = side === "right" ? item.rightProductionImageKey : item.productionImageKey;
    const prefix = side ? `${side}-` : "";
    if (file === "original" && original && originalType) {
      return fileResponse(original, originalType, `${prefix}original.${extension(originalType)}`);
    }
    if (file === "preview" && preview) return fileResponse(preview, "image/webp");
    if (file === "production" && production) return fileResponse(production, "image/png", `${prefix}production.png`);
  }
  throw new RequestError(404, "File not found.");
}

function extension(type: string) {
  return ({ "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" })[type] ?? "bin";
}

async function updateOrder(request: NextRequest, id: string) {
  uuid.parse(id);
  const input = z.object({
    action: z.enum(["approve", "reject", "update"]),
    status: z.enum(OrderStatus).optional(),
    trackingNumber: z.string().trim().max(120),
    internalNotes: z.string().trim().max(4000),
    paymentNotes: z.string().trim().max(4000),
  }).parse(await readJson(request));
  await db.$transaction(async tx => {
    const order = await tx.order.findUnique({ where: { id }, include: { payment: true } });
    if (!order?.payment) throw new RequestError(404, "Order not found.");
    const status = input.action === "approve" ? "PAID" : input.action === "reject" ? "PENDING_PAYMENT" : input.status ?? order.status;
    if (input.action !== "update") {
      if (order.status !== "PAYMENT_VERIFICATION" || order.payment.status !== "SUBMITTED") {
        throw new RequestError(409, "There is no submitted receipt to review.");
      }
    } else if (status !== order.status && !nextStatuses[order.status].includes(status)) {
      throw new RequestError(409, "This order cannot move to that status.");
    }
    if (status === "SHIPPED" && !input.trackingNumber) throw new RequestError(400, "Enter the shipment tracking number.");
    const changed = await tx.order.updateMany({
      where: { id, updatedAt: order.updatedAt },
      data: { status, trackingNumber: input.trackingNumber || null, internalNotes: input.internalNotes },
    });
    if (!changed.count) throw new RequestError(409, "The order changed. Refresh and try again.");
    await tx.payment.update({
      where: { orderId: id },
      data: {
        adminNotes: input.paymentNotes,
        ...(input.action === "approve" ? { status: "APPROVED", verifiedAt: new Date() } : {}),
        ...(input.action === "reject" ? { status: "REJECTED", verifiedAt: null } : {}),
      },
    });
    if (status !== order.status) await queueOrderMail(tx, { ...order, status, trackingNumber: input.trackingNumber });
  });
  after(deliverMail);
}

async function imageForm(request: NextRequest) {
  const form = await multipart(request, maxPhoto + 64 * 1024);
  try {
    return { payload: JSON.parse(String(form.get("payload"))), image: form.get("image") };
  } catch {
    throw new RequestError(400, "Invalid form values.");
  }
}

async function saveProduct(request: NextRequest) {
  const { payload, image } = await imageForm(request);
  const { id, ...data } = z.object({
    id: uuid.optional(), name: shortText, sizeMm, variant: z.string().trim().max(80), description: z.string().trim().max(2000),
    priceCents: cents.nullable(), active: z.boolean(),
  }).parse(payload);
  // Use a compensated upload for a rejected edit and reclaim the previous file after success.
  const old = id ? await db.product.findUnique({ where: { id } }) : null;
  if (id && !old) throw new RequestError(404, "Product not found.");
  const imageKey = image instanceof File && image.size ? await publicPhoto(image) : undefined;
  try {
    if (old) {
      const changed = await db.product.updateMany({ where: { id, updatedAt: old.updatedAt }, data: { ...data, image: imageKey } });
      if (!changed.count) throw new RequestError(409, "Product changed. Refresh and try again.");
    } else {
      await db.product.create({ data: { ...data, image: imageKey } });
    }
  } catch (error) {
    if (imageKey && (error instanceof RequestError || error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      await storage.remove(imageKey);
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new RequestError(409, "A product already uses this size and variation.");
    }
    throw error;
  }
  if (imageKey && old?.image) await storage.remove(old.image).catch(() => console.error("Product image cleanup failed"));
}

async function saveGallery(request: NextRequest) {
  const { payload, image } = await imageForm(request);
  const { id, ...data } = z.object({
    id: uuid.optional(), description: shortText, sizeMm,
    customerConsent: z.boolean(), published: z.boolean(),
  }).refine(value => !value.published || value.customerConsent, { message: "Explicit customer consent is required to publish." }).parse(payload);
  if (id) {
    // Editing metadata keeps the consent tied to the photo originally supplied.
    await db.galleryItem.update({ where: { id }, data });
  } else {
    const imageKey = await publicPhoto(image);
    await db.galleryItem.create({ data: { ...data, imageKey } });
  }
}

export async function adminApi(request: NextRequest, parts: string[]) {
  const [action, id, operation, side] = parts;
  if (request.method === "POST" && action === "login" && parts.length === 1) return signIn(request);
  const session = await requireAdmin(request);

  if (request.method === "GET") {
    if (action === "overview" && parts.length === 1) {
      const page = z.coerce.number().int().min(1).max(100000).parse(request.nextUrl.searchParams.get("page") ?? "1");
      return overview(page);
    }
    if (action === "file" && id && operation && (parts.length === 3 || parts.length === 4)) {
      return adminFile(id, operation, side);
    }
  }

  if (request.method === "POST") {
    await limit(`admin-actions:${session.adminId}`, 180, 15);
    if (action === "logout" && parts.length === 1) {
      await db.adminSession.deleteMany({ where: { tokenHash: session.tokenHash } });
      const response = NextResponse.json({ signedIn: false });
      response.cookies.set(adminCookie, "", { ...cookieSettings(), maxAge: 0 });
      return response;
    }
    if (action === "order" && id && parts.length === 2) {
      await updateOrder(request, id);
    } else if (action === "product" && parts.length === 1) {
      await saveProduct(request);
    } else if (action === "product" && id && operation === "delete" && parts.length === 3) {
      const { image } = await db.product.delete({ where: { id: uuid.parse(id) } });
      if (image) await storage.remove(image).catch(() => console.error("Product image cleanup failed"));
    } else if (action === "shipping" && parts.length === 1) {
      const data = z.object({
        code: z.string().refine(value => value === "*" || Object.hasOwn(countryNames, value)),
        priceCents: cents, active: z.boolean(), freeAtCents: cents.nullable(),
        estimate: z.string().trim().max(200), method: shortText,
      }).parse(await readJson(request));
      const name = data.code === "*" ? "Worldwide default" : countryNames[data.code];
      await db.shippingRate.upsert({ where: { code: data.code }, create: { ...data, name }, update: { ...data, name } });
    } else if ((action === "bank" || action === "general") && parts.length === 1) {
      const value = (action === "bank" ? bankSchema : generalSchema).parse(await readJson(request));
      await db.storeSettings.upsert({ where: { key: action }, create: { key: action, value }, update: { value } });
    } else if (action === "logo" && parts.length === 1) {
      const form = await multipart(request, maxPhoto + 64 * 1024);
      const value = await publicPhoto(form.get("image"));
      const prior = await db.storeSettings.findUnique({ where: { key: "logo" } });
      await db.storeSettings.upsert({ where: { key: "logo" }, create: { key: "logo", value }, update: { value } });
      if (typeof prior?.value === "string") await storage.remove(prior.value).catch(() => console.error("Logo cleanup failed"));
    } else if (action === "gallery" && parts.length === 1) {
      await saveGallery(request);
    } else if (action === "gallery" && id && operation === "delete" && parts.length === 3) {
      const { imageKey } = await db.galleryItem.delete({ where: { id: uuid.parse(id) } });
      await storage.remove(imageKey).catch(() => console.error("Gallery file cleanup failed"));
    } else if (action === "deliver-mail" && parts.length === 1) {
      await deliverMail();
    } else {
      throw new RequestError(404, "Page not found.");
    }
    return NextResponse.json({ saved: true });
  }
  throw new RequestError(404, "Page not found.");
}
