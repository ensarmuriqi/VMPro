import { test, expect, type APIRequestContext } from "@playwright/test";
import sharp from "sharp";
import { SMTPServer } from "smtp-server";

const messages: string[] = [];
const smtp = new SMTPServer({
  disabledCommands: ["AUTH", "STARTTLS"],
  onData(stream, _session, done) {
    const chunks: Buffer[] = [];
    stream.on("data", chunk => chunks.push(chunk));
    stream.on("end", () => { messages.push(Buffer.concat(chunks).toString("utf8")); done(); });
  },
});
const origin = "http://localhost:3100";
const post = (request: APIRequestContext, path: string, data: unknown) =>
  request.post(`/api/${path}`, { headers: { Origin: origin }, data });

test.beforeAll(async () => {
  await new Promise<void>(resolve => smtp.listen(2526, "127.0.0.1", resolve));
});
test.afterAll(async () => {
  await new Promise<void>(resolve => smtp.close(resolve));
});

test("guest order reaches delivery after manual transfer verification", async ({ browser, page, request }) => {
  const image = await sharp(Buffer.from('<svg width="480" height="640"><rect width="480" height="640" fill="#48b764"/><circle cx="255" cy="260" r="175" fill="#0b4588"/></svg>')).png().toBuffer();
  const file = { name: "test-design.png", mimeType: "image/png", buffer: image };
  const testSize = "17.1";
  const name = "E2E custom fit";
  expect((await request.get("/api/admin/overview")).status()).toBe(401);
  expect((await request.post("/api/admin/login", { data: {} })).status()).toBe(403);
  await page.goto("/admin");
  await page.getByLabel("Email").fill(process.env.TEST_ADMIN_EMAIL!);
  await page.getByLabel("Password").fill("Incorrect-Test-Password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("incorrect");
  await page.getByLabel("Password").fill(process.env.TEST_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Recent orders" })).toBeVisible();

  await page.getByRole("button", { name: "Products", exact: true }).click();
  const newProduct = page.getByRole("form", { name: "New product" });
  // A repeat run on the same dedicated test database may already have this fixture.
  if (!(await page.getByRole("form", { name, exact: true }).count())) {
    await newProduct.getByLabel("Name").fill(name);
    await newProduct.getByLabel("Size in cm").fill(testSize);
    await newProduct.getByLabel("Price in EUR").fill("19.00");
    await newProduct.getByLabel("Description").fill("Automated test fixture.");
    await newProduct.getByRole("button", { name: "Create product" }).click();
  }
  const product = page.getByRole("form", { name, exact: true });
  await expect(product).toBeVisible();
  await product.getByLabel("Price in EUR").fill("21.50");
  await product.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  await page.getByRole("button", { name: "Shipping", exact: true }).click();
  await page.getByLabel("Shipping price in EUR").fill("8.00");
  await page.getByRole("button", { name: "Save shipping rate" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.getByRole("combobox", { name: /^Destination/ }).selectOption("DE");
  await page.getByLabel("Shipping price in EUR").fill("5.00");
  await page.getByLabel("Delivery estimate (optional)").fill("Configured test estimate");
  await page.getByRole("button", { name: "Save shipping rate" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  await page.getByRole("button", { name: "Bank details" }).click();
  await page.getByLabel("Bank name").fill("Example Test Bank");
  await page.getByLabel("Account holder").fill("VMPRO Test");
  await page.getByLabel("IBAN").fill("ZZ00 TEST 0000 0000 00");
  await page.getByLabel("SWIFT / BIC").fill("TESTZZ00");
  await page.getByRole("button", { name: "Save bank details" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  const overview = await (await page.request.get("/api/admin/overview")).json();
  const productId = overview.products.find((entry: { name: string }) => entry.name === name).id;
  const quoted = await post(request, "quote", { country: "US", items: [{ productId, quantity: 1, unitPriceCents: 1 }] });
  expect(await quoted.json()).toMatchObject({ subtotalCents: 2150, shippingCents: 800, totalCents: 2950 });

  const customer = await browser.newContext();
  const shop = await customer.newPage();
  await shop.goto(`${origin}/shop`);
  const card = shop.locator("article").filter({ has: shop.getByRole("heading", { name, exact: true }) });
  await expect(card).toContainText("21.50");
  await card.getByRole("button", { name: "Customize" }).click();
  await shop.getByLabel("Design photograph").setInputFiles(file);
  await expect(shop.getByRole("img", { name: "Personalized shin pad preview" })).toBeVisible();
  const zoom = shop.getByRole("slider", { name: /Zoom/ });
  await zoom.focus();
  await zoom.press("ArrowRight");
  await shop.getByRole("slider", { name: /Rotation/ }).press("ArrowRight");
  await shop.getByRole("slider", { name: /Center crop/ }).press("ArrowRight");
  await shop.getByRole("slider", { name: /Horizontal position/ }).press("ArrowRight");
  await shop.getByRole("button", { name: "Confirm design" }).click();
  await shop.getByRole("button", { name: "Add to cart" }).click();
  await shop.getByRole("button", { name: "Confirm design" }).click();
  await shop.getByRole("button", { name: "Add to cart" }).click();
  await expect(shop.locator("#cart article")).toHaveCount(2);
  await shop.getByRole("button", { name: "Remove", exact: true }).last().click();
  await shop.getByLabel("Quantity").selectOption("2");
  await shop.getByRole("combobox", { name: /^Country/ }).selectOption("DE");
  await shop.getByLabel("Full name").fill("Example Player");
  await shop.getByLabel("Email", { exact: true }).fill("player@example.test");
  await shop.getByLabel("Phone with country code").fill("+49 1234567890");
  await shop.getByLabel("State / region").fill("Berlin");
  await shop.getByRole("textbox", { name: "City", exact: true }).fill("Berlin");
  await shop.getByLabel("Street address").fill("Example Street 1");
  await shop.getByLabel("Postal code").fill("10115");
  await shop.getByLabel("I have the right").check();
  await shop.getByRole("button", { name: "Calculate shipping" }).click();
  await expect(shop.getByText("€48.00")).toBeVisible();
  await expect(shop.getByText("Configured test estimate", { exact: false })).toBeVisible();
  await shop.getByRole("button", { name: /Place order/ }).click();
  await expect(shop.getByRole("heading", { name: "Order confirmation" })).toBeVisible();
  await expect(shop.getByText("Example Test Bank")).toBeVisible();
  await expect(shop.getByRole("img", { name: "Confirmed design preview" })).toBeVisible();
  const number = shop.url().split("/").at(-1)!;
  expect((await request.get(`/api/order/${number}`)).status()).toBe(404);
  await expect.poll(() => messages.some(message => message.includes(number) && message.includes("owner@example.test"))).toBe(true);
  const confirmation = messages.find(message => message.includes(number) && message.includes("player@example.test"))!;
  const decoded = confirmation.replace(/=\r?\n/g, "").replace(/=3D/g, "=");
  const link = decoded.match(/http:\/\/localhost:3100\/order\/VM-[A-F0-9]+#[a-f0-9]{64}/)?.[0];
  expect(link).toBeTruthy();
  const recovery = await browser.newContext();
  const recoveryPage = await recovery.newPage();
  await recoveryPage.goto(link!);
  await expect(recoveryPage.getByText("Example Test Bank")).toBeVisible();
  await recovery.close();

  const receipt = shop.locator('input[name="receipt"]');
  await receipt.setInputFiles({ name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("invalid file") });
  await shop.getByRole("button", { name: "Submit receipt" }).click();
  await expect(shop.getByRole("status")).toContainText("valid JPG");
  await receipt.setInputFiles(file);
  await shop.getByRole("button", { name: "Submit receipt" }).click();
  await expect(shop.getByRole("status")).toContainText("manual review");
  await expect(shop.getByText(`${number} · Payment verification`)).toBeVisible();

  await page.reload();
  const panel = page.locator("details.admin-order").filter({ hasText: number });
  await panel.locator("summary").first().click();
  const original = await panel.getByRole("link", { name: "Download original" }).getAttribute("href");
  const download = await page.request.get(original!);
  expect(await download.body()).toEqual(image);
  expect((await request.get(original!)).status()).toBe(401);
  const production = await panel.getByRole("link", { name: "Download production PNG" }).getAttribute("href");
  const exported = await (await page.request.get(production!)).body();
  const { data: pixels, info: generated } = await sharp(exported).raw().toBuffer({ resolveWithObject: true });
  expect([generated.width, generated.height, generated.channels]).toEqual([1200, 1800, 4]);
  expect(pixels[3]).toBe(0);
  const center = (900 * 1200 + 600) * 4;
  expect(pixels[center + 3]).toBe(255);
  expect(pixels[center + 2]).toBeGreaterThan(50);
  const config = await panel.locator("code").textContent();
  expect(JSON.parse(config!)).toMatchObject({ zoom: 1.01, rotation: 1, crop: 0.01, x: 0.01 });
  const receiptDownload = await panel.getByRole("link", { name: "Download receipt" }).getAttribute("href");
  expect(await (await page.request.get(receiptDownload!)).body()).toEqual(image);
  expect((await request.get(receiptDownload!)).status()).toBe(401);
  await panel.getByRole("button", { name: "Reject receipt" }).click();
  await expect(panel.locator("summary").first()).toContainText("Pending payment");
  await shop.reload();
  await expect(shop.getByText("Your receipt was rejected.", { exact: false })).toBeVisible();
  await receipt.setInputFiles(file);
  await shop.getByRole("button", { name: "Submit receipt" }).click();
  await expect(shop.getByRole("status")).toContainText("manual review");
  await page.reload();
  await panel.locator("summary").first().click();
  await panel.getByRole("button", { name: "Approve payment" }).click();
  await expect(panel.locator("summary").first()).toContainText("Paid");
  for (const status of ["IN_PRODUCTION", "READY_FOR_SHIPPING", "SHIPPED", "DELIVERED"]) {
    await panel.getByLabel("Order status").selectOption(status);
    if (status === "SHIPPED") await panel.getByLabel("Tracking number").fill("TEST-TRACKING-001");
    await panel.getByRole("button", { name: "Save order" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved.");
  }
  await shop.reload();
  await expect(shop.getByText("Tracking number: TEST-TRACKING-001")).toBeVisible();
  await expect(shop.getByText(`${number} · Delivered`)).toBeVisible();
  await expect.poll(() => messages.some(message => message.includes(number) && message.includes("is now delivered"))).toBe(true);

  await page.getByRole("button", { name: "Gallery", exact: true }).click();
  const galleryForm = page.locator("form").filter({ has: page.getByRole("heading", { name: "Add gallery entry" }) });
  await galleryForm.getByLabel("Customer product photograph").setInputFiles(file);
  const description = `Test gallery ${number}`;
  await galleryForm.getByRole("textbox", { name: "Description", exact: true }).fill(description);
  await galleryForm.getByLabel("Size in cm").fill(testSize);
  await galleryForm.getByLabel("Published", { exact: true }).check();
  await galleryForm.getByRole("button", { name: "Save gallery entry" }).click();
  await expect(page.getByRole("status")).toContainText("Explicit customer consent");
  await galleryForm.getByLabel("Customer gave explicit permission", { exact: false }).check();
  await galleryForm.getByRole("button", { name: "Save gallery entry" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await shop.goto(`${origin}/gallery`);
  await expect(shop.getByRole("img", { name: description, exact: true })).toBeVisible();
  await customer.close();
});

for (const viewport of [{ width: 1440, height: 920 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
  test(`storefront fits a ${viewport.width}px viewport`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /your game/i })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (viewport.width < 850) {
      await page.locator(".mobile-nav summary").click();
      await expect(page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Shop", exact: true })).toBeVisible();
    }
    await page.goto("/shop#customize");
    await expect(page.getByRole("heading", { name: "Make it yours" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  });
}
