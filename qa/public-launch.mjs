// npm install --prefix qa --no-save --package-lock=false playwright @axe-core/playwright
// npx --prefix qa playwright install chromium webkit
// node qa/public-launch.mjs http://localhost:3000 [chromium|webkit]
import assert from "node:assert/strict";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium, webkit, devices } from "playwright";

const [, , origin = "http://localhost:3000", engine = "chromium"] = process.argv;
assert.ok(engine === "chromium" || engine === "webkit");
const baseURL = new URL(origin).origin;
const proxy = baseURL.startsWith("https:") && process.env.HTTPS_PROXY;
const browser = await (engine === "webkit" ? webkit : chromium).launch({
  executablePath: process.env.BROWSER_PATH,
  proxy: proxy ? { server: proxy } : undefined,
});

try {
  const context = await browser.newContext({
    ...(engine === "webkit" ? devices["iPhone 13"] : devices["Pixel 7"]),
    baseURL,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const link = (root, name) => root.getByRole("link", { name, exact: true });

  async function follow(root, name, href) {
    const target = link(root, name);
    assert.equal(await target.getAttribute("href"), href);
    await target.click();
    await page.waitForURL(href);
    await page.locator("main").waitFor();
  }

  async function checkContacts() {
    for (const [label, destination] of [
      ["support@handymanonthego.co.za", "mailto:support@handymanonthego.co.za"],
      ["+27 60 507 5446", "tel:+27605075446"],
    ]) {
      const contact = link(page, label);
      assert.equal(await contact.getAttribute("href"), destination);
      // Check tap readiness without opening an email client or placing a call.
      await contact.click({ trial: true });
    }
    console.log("PASS", new URL(page.url()).pathname, "support links");
  }

  const footer = page.getByRole("navigation", { name: "Help and policies" });
  await page.goto("/login");
  await follow(footer, "Help", "/help");
  await checkContacts();
  await follow(page, "Open HGO Support", "/support");
  await checkContacts();
  assert.equal(await link(page, "Sign in").getAttribute("href"), "/login");
  await follow(page, "Reset password", "/forgot-password");
  await page.getByRole("textbox", { name: "Email address" }).waitFor();
  await page.getByRole("button", { name: "Send reset link" }).waitFor();
  await follow(page, "Back to sign in", "/login");
  await follow(page, "Get help signing in", "/support");
  console.log("PASS signed-out help and password recovery navigation");

  await follow(footer, "Policies", "/policies");
  await checkContacts();
  const contents = page.getByRole("navigation", { name: "On this page" });
  const sections = ["terms", "pricing", "payments", "verification", "refunds-and-cancellations", "privacy", "contact"];
  for (const id of sections) {
    const item = contents.locator(`a[href="#${id}"]`);
    const title = await item.innerText();
    await item.click();
    await page.waitForURL(`/policies#${id}`);
    const heading = page.locator(`section#${id} h2`);
    assert.equal(await heading.innerText(), title);
    await page.waitForFunction(el => {
      const box = el.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
    }, await heading.elementHandle());
  }
  const privacy = page.locator("#privacy");
  const notice = await privacy.innerText();
  assert.match(notice, /within 30 days of telling you the verification decision/);
  assert.match(notice, /appeal within 30 days of receiving the decision/);
  assert.match(notice, /within 30 days after the appeal closes/);
  assert.match(notice, /within 30 days of account closure/);
  assert.equal(await link(privacy, "HGO Support").getAttribute("href"), "mailto:support@handymanonthego.co.za");
  assert.equal(await link(privacy, "Information Regulator").getAttribute("href"), "https://inforegulator.org.za/complaints/");
  console.log("PASS all seven policy links and privacy deadlines");

  await page.goto("/help-and-policies#pricing");
  assert.equal(new URL(page.url()).hash, "#pricing");
  assert.equal(await page.locator("#pricing h2").innerText(), "Pricing structure");
  console.log("PASS legacy pricing bookmark");

  const paths = [
    "/support", "/help", "/policies", "/login", "/forgot-password",
    "/signup?role=customer", "/signup?role=handyman", "/", "/request", "/help-and-policies#pricing",
  ];
  const failures = [];
  for (const path of paths) {
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      const response = await page.goto(path);
      assert.ok(response?.ok(), `HTTP ${response?.status()}`);
      await page.locator("main").waitFor();
      assert.equal(await link(footer, "Help").getAttribute("href"), "/help");
      assert.equal(await link(footer, "Policies").getAttribute("href"), "/policies");
      if (path.startsWith("/signup?")) {
        const title = path.endsWith("customer") ? "Create a customer account." : "Join as a handyman.";
        assert.equal(await page.locator("h1").innerText(), title);
        assert.equal(await page.locator('[name="account-role"]').count(), 0);
      }
      if (process.env.QA_SCREENSHOTS && ["/support", "/login", "/help", "/policies"].includes(path)) {
        await page.screenshot({
          path: join(process.env.QA_SCREENSHOTS, `${engine}-${path.slice(1)}-390.png`),
          fullPage: true, animations: "disabled", scale: "css",
        });
      }
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      for (const { id, nodes } of violations) {
        failures.push(`${path} ${id}: ${nodes.map(node => node.target.join(" ")).join(", ")}`);
      }
      for (const width of [320, 360, 390, 412, 768, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        if (scrollWidth > width + 1) failures.push(`${path} overflows at ${width}px`);
      }
      console.log("Checked", path, "at six widths and scanned accessibility at 390px");
    } catch (error) {
      failures.push(`${path}: ${error.message}`);
    }
  }
  assert.deepEqual(failures, []);
  console.log("PASS public launch checks", engine);
} finally {
  await browser.close();
}
