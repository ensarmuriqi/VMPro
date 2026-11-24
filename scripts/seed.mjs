import { promisify } from "node:util";
import { randomBytes, scrypt } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { z } from "zod";

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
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
  if (!z.email().max(254).safeParse(email).success || !password || password.length < 14 || password.length > 256) {
    throw new Error("Set a valid ADMIN_EMAIL and an ADMIN_PASSWORD of 14 to 256 characters.");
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
