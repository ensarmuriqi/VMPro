DROP INDEX "Product_sizeMm_key";
ALTER TABLE "Product" ADD COLUMN "variant" TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX "Product_sizeMm_variant_key" ON "Product"("sizeMm", "variant");
ALTER TABLE "Order" ADD COLUMN "privacyAcceptedAt" TIMESTAMP(3);
