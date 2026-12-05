import { test, expect, type APIRequestContext } from "@playwright/test";
import sharp from "sharp";
import { SMTPServer } from "smtp-server";
import { initialDesign } from "../lib/domain";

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

test("a two-photo pair reaches delivery after manual transfer verification", async ({ browser, page, request }) => {
  const image = await sharp(Buffer.from('<svg width="480" height="640"><rect width="480" height="640" fill="#48b764"/><circle cx="255" cy="260" r="175" fill="#0b4588"/></svg>')).png().toBuffer();
  const file = { name: "left-design.png", mimeType: "image/png", buffer: image };
  const rightImage = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#e32829" } }).jpeg().toBuffer();
  const rightFile = { name: "right-design.jpg", mimeType: "image/jpeg", buffer: rightImage };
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

  const missingPhoto = await request.post("/api/checkout", {
    headers: { Origin: origin },
    multipart: {
      payload: JSON.stringify({
        checkoutToken: "d".repeat(64), privacyAccepted: true, expectedTotalCents: 2950,
        address: { customerName: "Example Player", customerEmail: "player@example.test", customerPhone: "+49 1234567890",
          country: "US", region: "NY", city: "New York", streetAddress: "Example Street 1", postalCode: "10001" },
        items: [{ productId, quantity: 1, designs: { left: initialDesign, right: initialDesign } }],
      }),
      "photo-0-left": file,
    },
  });
  expect(missingPhoto.status()).toBe(400);
  expect(await missingPhoto.json()).toMatchObject({ error: expect.stringContaining("right shin pad") });

  const customer = await browser.newContext();
  const shop = await customer.newPage();
  await shop.goto(`${origin}/shop`);
  const card = shop.locator("article").filter({ has: shop.getByRole("heading", { name, exact: true }) });
  await expect(card).toContainText("21.50");
  await card.getByRole("button", { name: "Customize" }).click();
  const leftEditor = shop.getByRole("region", { name: "Left shin pad", exact: true });
  const rightEditor = shop.getByRole("region", { name: "Right shin pad", exact: true });
  const confirm = shop.getByRole("button", { name: "Confirm pair" });
  await shop.getByLabel("Left shin pad photo").setInputFiles(file);
  await expect(leftEditor.getByText("left-design.png")).toBeVisible();
  await expect(confirm).toBeDisabled();
  await shop.getByLabel("Right shin pad photo").setInputFiles(rightFile);
  await expect(rightEditor.getByText("right-design.jpg")).toBeVisible();
  await leftEditor.getByRole("slider", { name: "Zoom" }).press("ArrowRight");
  await leftEditor.getByRole("slider", { name: "Rotation" }).press("ArrowRight");
  await leftEditor.getByRole("slider", { name: "Center crop" }).press("ArrowRight");
  await leftEditor.getByRole("slider", { name: "Horizontal position" }).press("ArrowRight");
  await expect(rightEditor.getByRole("slider", { name: "Zoom" })).toHaveValue("1");
  await rightEditor.getByRole("slider", { name: "Rotation" }).press("ArrowLeft");
  await expect(leftEditor.getByRole("slider", { name: "Rotation" })).toHaveValue("1");
  await confirm.click();
  await shop.getByRole("button", { name: "Add to cart" }).click();
  await expect(shop.getByRole("img", { name: "Cart left shin pad preview" })).toBeVisible();
  await expect(shop.getByRole("img", { name: "Cart right shin pad preview" })).toBeVisible();
  await confirm.click();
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
  const leftPreview = shop.getByRole("img", { name: "Left shin pad preview" });
  const rightPreview = shop.getByRole("img", { name: "Right shin pad preview" });
  await expect(leftPreview).toBeVisible();
  await expect(rightPreview).toBeVisible();
  const leftSource = (await leftPreview.getAttribute("src"))!;
  const rightSource = (await rightPreview.getAttribute("src"))!;
  expect(leftSource.endsWith("/left")).toBe(true);
  expect(rightSource.endsWith("/right")).toBe(true);
  const leftBytes = await (await shop.request.get(leftSource)).body();
  const rightBytes = await (await shop.request.get(rightSource)).body();
  expect(leftBytes).not.toEqual(rightBytes);
  expect((await request.get(rightSource)).status()).toBe(404);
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
  for (const [side, expectedImage, settings] of [
    ["Left", image, { zoom: 1.01, rotation: 1, crop: 0.01, x: 0.01 }],
    ["Right", rightImage, { zoom: 1, rotation: -1, crop: 0, x: 0 }],
  ] as const) {
    const files = panel.getByRole("region", { name: `${side} shin pad` });
    const original = (await files.getByRole("link", { name: "Download original" }).getAttribute("href"))!;
    const download = await page.request.get(original);
    expect(await download.body()).toEqual(expectedImage);
    expect(download.headers()["content-disposition"]).toContain(`${side.toLowerCase()}-original.`);
    expect((await request.get(original)).status()).toBe(401);
    const production = (await files.getByRole("link", { name: "Download production PNG" }).getAttribute("href"))!;
    const exported = await (await page.request.get(production)).body();
    const { data: pixels, info: generated } = await sharp(exported).raw().toBuffer({ resolveWithObject: true });
    expect([generated.width, generated.height, generated.channels]).toEqual([1200, 1800, 4]);
    expect(pixels[3]).toBe(0);
    const center = (900 * 1200 + 600) * 4;
    expect(pixels[center + 3]).toBe(255);
    if (side === "Left") expect(pixels[center + 2]).toBeGreaterThan(50);
    else expect(pixels[center]).toBeGreaterThan(200);
    expect(JSON.parse((await files.locator("code").textContent())!)).toMatchObject(settings);
  }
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
    await expect(page.getByRole("heading", { name: "Design your pair" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  });
}
