import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { NextRequest } from "next/server";
import { db } from "./db";

export class RequestError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const token = () => randomBytes(32).toString("base64url");
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const guestCookie = (number: string) => `vmpro_order_${number}`;
export const adminCookie = "vmpro_admin";
export const cookieSettings = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.APP_ORIGIN?.startsWith("https:") ?? true,
  path: "/",
});

export function requireOrigin(request: NextRequest) {
  const origin = process.env.APP_ORIGIN;
  if (!origin || request.headers.get("origin") !== new URL(origin).origin) {
    throw new RequestError(403, "Request origin is not allowed.");
  }
}

export async function limit(key: string, maximum: number, minutes: number) {
  const now = new Date();
  const expires = new Date(now.getTime() + minutes * 60_000);
  const [result] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "expiresAt") VALUES (${key}, 1, ${expires})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."expiresAt" <= ${now} THEN 1 ELSE "RateLimit"."count" + 1 END,
      "expiresAt" = CASE WHEN "RateLimit"."expiresAt" <= ${now} THEN ${expires} ELSE "RateLimit"."expiresAt" END
    RETURNING "count"`;
  if (result.count > maximum) throw new RequestError(429, "Too many requests. Try again later.");
}

export const clientKey = (request: NextRequest) =>
  digest(request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "local");

export async function checkPassword(password: string, stored?: string) {
  const [salt, expected] = (stored ?? "dummy:" + "0".repeat(128)).split(":");
  const key = await promisify(scrypt)(password, salt, 64) as Buffer;
  const target = Buffer.from(expected, "hex");
  return target.length === key.length && timingSafeEqual(target, key) && Boolean(stored);
}

export async function requireAdmin(request: NextRequest) {
  const raw = request.cookies.get(adminCookie)?.value;
  if (!raw) throw new RequestError(401, "Sign in to continue.");
  const session = await db.adminSession.findUnique({
    where: { tokenHash: digest(raw) },
    include: { admin: true },
  });
  if (!session || session.expiresAt <= new Date() || session.admin.role !== "ADMIN") {
    throw new RequestError(401, "Sign in to continue.");
  }
  return session;
}

export async function guestOrder(request: NextRequest, orderNumber: string) {
  if (!/^VM-[A-F0-9]{20}$/.test(orderNumber)) throw new RequestError(404, "Order not found.");
  const raw = request.cookies.get(guestCookie(orderNumber))?.value;
  const order = raw && await db.order.findFirst({
    where: { orderNumber, guestTokenHash: digest(raw) },
    include: { items: true, payment: true },
  });
  if (!order) throw new RequestError(404, "Order not found.");
  return order;
}

export async function readJson(request: NextRequest): Promise<unknown> {
  const content = await readBody(request, 64 * 1024);
  try {
    return JSON.parse(content.toString("utf8"));
  } catch {
    throw new RequestError(400, "Invalid JSON.");
  }
}

export async function readBody(request: NextRequest, max: number) {
  if (Number(request.headers.get("content-length")) > max) {
    throw new RequestError(413, "Upload is too large.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, "Request is empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        throw new RequestError(413, "Upload is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

export async function multipart(request: NextRequest, max: number) {
  const body = await readBody(request, max);
  try {
    return await new Response(new Uint8Array(body), { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
  } catch {
    throw new RequestError(400, "Invalid upload.");
  }
}
