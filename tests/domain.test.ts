import assert from "node:assert/strict";
import test from "node:test";
import { addressSchema, cartSchema, imageLayout, initialDesign, outline, shippingAmount, sizes } from "../lib/domain.ts";

test("all four catalogue sizes have distinct printable outlines", () => {
  assert.equal(new Set(sizes.map(outline)).size, 4);
});

test("photo geometry preserves proportions through rotation and crop", () => {
  const design = { ...initialDesign, zoom: 1.8, crop: 0.1, rotation: 90, x: 0.5, y: -0.25 };
  const bounds = imageLayout(800, 400, design);
  assert.equal(bounds.width / bounds.height, 2);
  assert.equal(bounds.x, 120);
  assert.equal(bounds.y, 90);
  assert.ok(bounds.width >= 240 && bounds.height >= 160);
});

test("cart validation requires two designs and validates both transformations", () => {
  const line = { productId: "ae381fb8-7502-46a4-8436-be60796f4773", quantity: 1, designs: { left: initialDesign, right: initialDesign } };
  assert.ok(cartSchema.safeParse([line]).success);
  assert.ok(!cartSchema.safeParse([{ ...line, quantity: 0 }]).success);
  assert.ok(!cartSchema.safeParse([{ ...line, designs: { left: initialDesign } }]).success);
  assert.ok(!cartSchema.safeParse([{ ...line, designs: { ...line.designs, right: { ...initialDesign, rotation: 181 } } }]).success);
});

test("checkout rejects a phone number without an international prefix", () => {
  const address = {
    customerName: "Test Player", customerEmail: "player@example.test", customerPhone: "123456789",
    country: "DE", region: "Berlin", city: "Berlin", streetAddress: "Example Street 1", postalCode: "10115",
  };
  assert.ok(!addressSchema.safeParse(address).success);
  assert.ok(addressSchema.safeParse({ ...address, customerPhone: "+49 123456789" }).success);
});

test("shipping uses a free threshold only when configured and reached", () => {
  assert.equal(shippingAmount({ priceCents: 699, freeAtCents: 5000 }, 4999), 699);
  assert.equal(shippingAmount({ priceCents: 699, freeAtCents: 5000 }, 5000), 0);
  assert.equal(shippingAmount({ priceCents: 699, freeAtCents: null }, 5000), 699);
});
