ALTER TABLE "Product"
  ADD CONSTRAINT "product_positive_size" CHECK ("sizeMm" > 0),
  ADD CONSTRAINT "product_nonnegative_price" CHECK ("priceCents" >= 0);
ALTER TABLE "Order"
  ADD CONSTRAINT "order_nonnegative_amounts" CHECK ("subtotalCents" >= 0 AND "shippingCents" >= 0),
  ADD CONSTRAINT "order_total_matches" CHECK ("totalCents" = "subtotalCents" + "shippingCents");
ALTER TABLE "OrderItem"
  ADD CONSTRAINT "order_item_quantity" CHECK ("quantity" BETWEEN 1 AND 20),
  ADD CONSTRAINT "order_item_nonnegative_price" CHECK ("unitPriceCents" >= 0);
ALTER TABLE "ShippingRate"
  ADD CONSTRAINT "shipping_nonnegative_prices" CHECK ("priceCents" >= 0 AND "freeAtCents" >= 0);
ALTER TABLE "GalleryItem"
  ADD CONSTRAINT "gallery_publication_requires_consent" CHECK (NOT "published" OR "customerConsent");
