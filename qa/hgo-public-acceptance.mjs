import { chromium, webkit, devices } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import assert from "node:assert/strict";

const site = "https://handymanonthego.co.za";
const configurations = [
  ["desktop Chromium", chromium, { viewport: { width: 1440, height: 900 } }],
  ["desktop WebKit", webkit, { viewport: { width: 1440, height: 900 } }],
  ["iPhone emulation", webkit, devices["iPhone 13"]],
  ["Android emulation", chromium, devices["Pixel 7"]],
  ["tablet portrait", webkit, devices["iPad (gen 7)"]],
  ["tablet landscape", webkit, devices["iPad (gen 7) landscape"]],
];
let failures = 0;
for (const [label, engine, options] of configurations) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    async function check(name, test) {
      try {
        await test();
        console.log(`PASS ${label}: ${name}`);
      } catch (error) {
        failures++;
        console.log(`FAIL ${label}: ${name}: ${error.message}`);
      }
    }
    for (const path of ["/", "/login", "/signup?role=customer", "/signup?role=handyman", "/request", "/help", "/policies", "/forgot-password"]) {
      await check(path + " loads without horizontal overflow", async () => {
        const response = await page.goto(site + path, { waitUntil: "domcontentloaded", timeout: 65000 });
        assert.ok(response?.ok(), "HTTP " + response?.status());
        await page.locator("main").waitFor({ state: "visible" });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "horizontal overflow");
      });
    }
    await check("homepage routes to the correct forms", async () => {
      await page.goto(site);
      for (const [name, route] of [["Sign in", "/login"], ["Find a handyman", "/signup?role=customer"], ["I’m a handyman", "/signup?role=handyman"]]) {
        const link = page.getByRole("link", { name, exact: true });
        assert.equal(await link.getAttribute("href"), route);
        assert.ok(await link.isVisible(), name + " is hidden");
      }
    });
    await check("policy contents links and card spacing", async () => {
      await page.goto(site + "/policies");
      const policies = page.locator(".hgo-policies:visible");
      await policies.locator(".request-card").last().waitFor({ state: "visible" });
      const result = await policies.evaluate(container => {
        const elements = [...container.querySelectorAll(":scope > .request-card")];
        const gaps = elements.slice(1).map((card, index) => card.getBoundingClientRect().top - elements[index].getBoundingClientRect().bottom);
        const anchors = [...container.querySelectorAll("nav a[href^='#']")];
        return { gaps, validLinks: anchors.length > 0 && anchors.every(anchor => document.getElementById(anchor.hash.slice(1))) };
      });
      assert.ok(result.validLinks, "broken policy contents links");
      assert.ok(result.gaps.length && result.gaps.every(gap => gap >= 23), JSON.stringify(result.gaps));
    });
    await check("primary homepage controls are at least 44px high", async () => {
      await page.goto(site);
      for (const name of ["Sign in", "Find a handyman", "I’m a handyman"]) {
        const box = await page.getByRole("link", { name, exact: true }).boundingBox();
        assert.ok(box && box.height >= 44, name + " height " + box?.height);
      }
    });
    if (options.viewport.width <= 600) {
      await check("job progress labels sit below the numbered circles", async () => {
        await page.goto(site + "/request");
        const labels = await page.locator(".progress-step").evaluateAll(steps => steps.map(step => {
          const circle = step.querySelector("span")?.getBoundingClientRect();
          const label = step.querySelector("small")?.getBoundingClientRect();
          return Boolean(circle && label && label.top >= circle.bottom);
        }));
        assert.ok(labels.length && labels.every(Boolean));
      });
    }
    await check("Help and Policies are separate", async () => {
      await page.goto(site + "/help");
      await page.getByRole("heading", { name: "Help", exact: true }).waitFor();
      await page.getByText("Get help", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
      const footer = page.locator(".site-resources");
      assert.equal(await footer.getByRole("link", { name: "Help", exact: true }).getAttribute("href"), "/help");
      assert.equal(await footer.getByRole("link", { name: "Policies", exact: true }).getAttribute("href"), "/policies");
      await page.goto(site + "/help-and-policies#pricing");
      assert.equal(new URL(page.url()).hash, "#pricing");
      await page.getByRole("heading", { name: "Pricing structure", exact: true }).waitFor({ state: "visible" });
    });
    await check("password reset form gives the submit button space", async () => {
      await page.goto(site + "/forgot-password");
      const field = await page.getByRole("textbox", { name: "Email address" }).boundingBox();
      const button = await page.getByRole("button", { name: "Send reset link" }).boundingBox();
      assert.ok(field && button && button.y - field.y - field.height >= 23, "reset field and button gap below 24px");
    });
    await check("Services and How it works are visible and homepage supporting type matches", async () => {
      await page.goto(site);
      const header = page.locator("header");
      for (const [name, anchor] of [["Services", "#services"], ["How it works", "#how"]]) {
        const link = header.getByRole("link", { name, exact: true });
        assert.ok(await link.isVisible(), name + " is hidden");
        assert.equal(await link.getAttribute("href"), anchor);
      }
      const styles = await page.locator(".value-grid small, .partner-cta p, .step-grid p").evaluateAll(nodes => nodes.map(node => {
        const style = getComputedStyle(node);
        return style.fontSize + " " + style.color;
      }));
      assert.ok(styles.length >= 8, "expected all homepage supporting paragraphs");
      assert.deepEqual([...new Set(styles)], ["13px rgb(82, 97, 108)"]);
    });
    await check("signed-in job card spacing styles are served by production", async () => {
      await page.goto(site);
      const gap = await page.evaluate(() => {
        const wrapper = document.createElement("div");
        wrapper.className = "handyman-workspace";
        const list = document.createElement("div");
        list.className = "job-list";
        wrapper.append(list);
        document.body.append(wrapper);
        const gap = getComputedStyle(list).rowGap;
        wrapper.remove();
        return gap;
      });
      assert.equal(gap, "20px");
    });
    await check("notification alert styles provide space and a 44px target", async () => {
      await page.goto(site);
      const metrics = await page.evaluate(() => {
        const box = document.createElement("div");
        box.className = "device-alert-settings";
        const button = document.createElement("button");
        button.className = "btn btn-outline-dark";
        button.textContent = "Allow device alerts";
        box.append(button);
        document.body.append(box);
        const result = [getComputedStyle(box).marginBottom, button.getBoundingClientRect().height];
        box.remove();
        return result;
      });
      assert.equal(metrics[0], "16px");
      assert.ok(metrics[1] >= 44, String(metrics[1]));
    });
    await check("footer tagline is bold, readable and fits its viewport", async () => {
      await page.goto(site);
      const tagline = page.locator(".footer-tagline");
      await tagline.scrollIntoViewIfNeeded({ timeout: 15000 });
      assert.equal(await tagline.textContent(), "Your Home. Your Choice. Your Handyman.");
      const style = await tagline.evaluate(node => {
        const css = getComputedStyle(node);
        const box = node.getBoundingClientRect();
        return { size: css.fontSize, weight: Number(css.fontWeight), fits: box.left >= 0 && box.right <= document.documentElement.clientWidth + 1 };
      });
      assert.equal(style.size, "16px");
      assert.ok(style.weight >= 700 && style.fits, JSON.stringify(style));
    });
    await check("shared dashboard styles separate cards and clarify section text", async () => {
      await page.goto(site);
      const metrics = await page.evaluate(() => {
        const stack = document.createElement("div");
        stack.className = "dashboard-stack";
        stack.innerHTML = '<div class="section-heading"><h2>Profile</h2></div><section class="request-card"><p class="form-hint">Profile details</p></section><section class="request-card"><button class="btn">Edit profile</button></section>';
        document.body.append(stack);
        const cards = stack.querySelectorAll(".request-card");
        const heading = getComputedStyle(stack.querySelector("h2"));
        const hint = getComputedStyle(stack.querySelector(".form-hint"));
        const result = { gap: cards[1].getBoundingClientRect().top - cards[0].getBoundingClientRect().bottom, size: heading.fontSize, weight: heading.fontWeight, hintColor: hint.color };
        stack.remove();
        return result;
      });
      assert.deepEqual(metrics, { gap: 20, size: "20px", weight: "700", hintColor: "rgb(82, 97, 108)" });
    });
    await check("earnings summaries fit and wrap at narrow widths", async () => {
      await page.goto(site);
      const styles = await page.evaluate(() => {
        const details = document.createElement("details");
        details.className = "earnings-details";
        details.innerHTML = '<summary class="earnings-total-summary"><strong>Completed job earnings</strong><span class="earnings-summary-total">Direct payments R3 800<small>9 recent records</small></span></summary>';
        document.body.append(details);
        const summary = details.querySelector("summary");
        const label = details.querySelector("strong").getBoundingClientRect();
        const total = details.querySelector("span").getBoundingClientRect();
        const result = { layout: getComputedStyle(summary).display, below: total.top >= label.bottom, fits: total.right <= document.documentElement.clientWidth + 1 };
        details.remove();
        return result;
      });
      assert.equal(styles.layout, "grid");
      assert.equal(styles.below, options.viewport.width <= 420);
      assert.ok(styles.fits, "earnings total overflows the viewport");
    });
    await check("Privacy Policy is published and listed in Policies", async () => {
      await page.goto(site + "/policies#privacy");
      const privacy = page.locator("section#privacy");
      await privacy.getByRole("heading", { name: "Privacy Policy", exact: true }).waitFor({ state: "visible", timeout: 15000 });
      assert.equal(await page.getByRole("link", { name: "Privacy Policy", exact: true }).getAttribute("href"), "#privacy");
      assert.equal(await privacy.getByRole("link", { name: "Information Regulator", exact: true }).getAttribute("href"), "https://inforegulator.org.za/complaints/");
    });
    await check("keyboard can reach homepage sign in", async () => {
      await page.goto(site);
      let found = false;
      for (let i = 0; i < 15; i++) {
        await page.keyboard.press("Tab");
        if (await page.evaluate(() => document.activeElement?.getAttribute("href") === "/login")) {
          found = true;
          break;
        }
      }
      assert.ok(found, "Sign in not reached by Tab");
    });
    await check("policy page automated accessibility", async () => {
      await page.goto(site + "/policies");
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      assert.equal(violations.length, 0, violations.map(i => i.id + " " + i.nodes.map(n => n.target.join(" ") + " " + n.failureSummary).join("; ")).join(", "));
    });
  } finally {
    await browser.close();
  }
}
if (failures) process.exitCode = 1;
