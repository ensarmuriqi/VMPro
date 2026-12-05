-- Existing orders have one shared design. Leave their right-side fields empty.
ALTER TABLE "OrderItem"
  ADD COLUMN "rightOriginalImageKey" TEXT,
  ADD COLUMN "rightOriginalImageType" TEXT,
  ADD COLUMN "rightPreviewImageKey" TEXT,
  ADD COLUMN "rightProductionImageKey" TEXT,
  ADD COLUMN "rightPersonalization" JSONB,
  ADD CONSTRAINT "order_item_complete_right_pad"
    CHECK (num_nonnulls(
      "rightOriginalImageKey", "rightOriginalImageType", "rightPreviewImageKey",
      "rightProductionImageKey", "rightPersonalization"
    ) IN (0, 5));
