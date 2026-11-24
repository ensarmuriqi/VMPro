import nodemailer from "nodemailer";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { statusLabel } from "./domain";

export async function queueOrderMail(
  tx: Prisma.TransactionClient,
  order: { id: string; orderNumber: string; customerEmail: string; status: string; trackingNumber?: string | null },
  orderLink?: string,
) {
  const status = statusLabel(order.status);
  const body = `Your VMPRO order ${order.orderNumber} is now ${status.toLowerCase()}.` +
    (orderLink ? `\n\nView your order or submit a receipt: ${orderLink}\n\nKeep this private link to access your order.` : "") +
    (order.trackingNumber ? `\n\nTracking number: ${order.trackingNumber}` : "");
  const entries = [{
    orderId: order.id,
    recipient: order.customerEmail,
    subject: `VMPRO ${order.orderNumber} · ${status}`,
    body,
  }];
  if (orderLink && process.env.ORDER_ALERT_EMAIL) {
    entries.push({
      orderId: order.id,
      recipient: process.env.ORDER_ALERT_EMAIL,
      subject: `New VMPRO order ${order.orderNumber}`,
      body: `Review the new order at ${process.env.APP_ORIGIN}/admin.`,
    });
  }
  await tx.emailMessage.createMany({ data: entries });
}

export async function deliverMail() {
  if (!process.env.SMTP_URL || !process.env.MAIL_FROM) return;
  const url = new URL(process.env.SMTP_URL);
  const secure = url.protocol === "smtps:";
  if (!secure && url.protocol !== "smtp:") throw new Error("SMTP_URL must use smtp:// or smtps://.");
  const transport = nodemailer.createTransport({
    host: url.hostname,
    port: Number(url.port || (secure ? 465 : 587)),
    secure,
    requireTLS: !secure && url.searchParams.get("allowInsecure") !== "true",
    auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
    connectionTimeout: 3000, greetingTimeout: 3000, socketTimeout: 5000,
  });
  const available = { OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(Date.now() - 10 * 60_000) } }] };
  const messages = await db.emailMessage.findMany({
    where: { sentAt: null, ...available },
    orderBy: { createdAt: "asc" },
    take: 10,
  });
  for (const message of messages) {
    const claimedAt = new Date();
    const claim = await db.emailMessage.updateMany({
      where: { id: message.id, sentAt: null, ...available },
      data: { claimedAt },
    });
    if (!claim.count) continue;
    try {
      await transport.sendMail({
        from: process.env.MAIL_FROM, to: message.recipient, subject: message.subject, text: message.body,
      });
    } catch {
      await db.emailMessage.updateMany({ where: { id: message.id, claimedAt }, data: { claimedAt: null } });
      continue;
    }
    await db.emailMessage.updateMany({ where: { id: message.id, claimedAt }, data: { sentAt: new Date() } });
  }
}
