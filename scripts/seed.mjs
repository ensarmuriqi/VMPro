import { promisify } from "node:util";
import { randomBytes, scrypt } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
try {
  for (const sizeMm of [110, 120, 130, 155]) {
    await db.product.upsert({
      where: { sizeMm_variant: { sizeMm, variant: "" } },
      update: {},
      create: {
        sizeMm,
        name: `VMPRO Shin Pads – ${sizeMm / 10} cm`,
        description: "Made to order with your photograph printed on the shin pad.",
      },
    });
  }

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 14) {
    throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 14 characters) to create the administrator.");
  }
  const salt = randomBytes(16).toString("hex");
  const key = await promisify(scrypt)(password, salt, 64);
  await db.adminUser.upsert({
    where: { email },
    update: {},
    create: { email, passwordHash: `${salt}:${key.toString("hex")}` },
  });
} finally {
  await db.$disconnect();
}
