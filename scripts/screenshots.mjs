#!/usr/bin/env node
/**
 * Takes the pictures of the README from a running app with the demo clinic.
 *   node scripts/screenshots.mjs [http://localhost:3000]
 */
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const base = process.argv[2] ?? "http://localhost:3000";
const folder = "docs/images";
mkdirSync(folder, { recursive: true });

const browser = await chromium.launch();
const desktop = { width: 1440, height: 900 };
const context = await browser.newContext({ locale: "en-GB", viewport: desktop, deviceScaleFactor: 2 });
const page = await context.newPage();
const save = async (name, options = {}) =>
  sharp(await page.screenshot(options))
    .resize({ width: options.width ?? 1600 })
    .webp({ quality: 86 })
    .toFile(`${folder}/${name}.webp`);
const open = async (path) => {
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
};
const links = (prefix) =>
  page
    .locator("a")
    .evaluateAll(
      (all, start) =>
        all
          .map((a) => a.getAttribute("href") ?? "")
          .filter((href) => new RegExp(`^${start}[0-9a-f-]{36}$`).test(href)),
      prefix,
    );

await open("/login");
await page.locator('input[type="email"]').fill("javier@brisamar.example");
await page.locator('input[type="password"]').fill("dentalia-demo-2026");
await page.locator('button[type="submit"]').click();
await page.waitForURL(`${base}/`);

await open("/");
await save("today");
await open("/pipeline");
await save("pipeline");
// The plan that shows most: accepted in part, with teeth, alternatives and money.
let best = { score: -1, path: "" };
for (const path of await links("/plans/")) {
  await open(path);
  const text = await page.locator("main").innerText();
  const teeth = await page.locator("main svg text").count();
  const score =
    teeth +
    (/Accepted in part/.test(text) ? 20 : 0) +
    (/Chosen/.test(text) ? 10 : 0) +
    (/In treatment/.test(text) ? 5 : 0);
  if (score > best.score) best = { score, path };
}
await open(best.path);
await save("plan");
await open(best.path.replace("/plans/", "/quote/"));
await save("quote");
await open("/reports");
await save("reports");
await open("/drafts");
await save("drafts");
// The next working day: whatever the hour, it is full and still ahead.
const tomorrow = new Date();
do tomorrow.setDate(tomorrow.getDate() + 1);
while ([0, 6].includes(tomorrow.getDay()));
await open(`/agenda?date=${tomorrow.toLocaleDateString("sv-SE")}`);
await save("agenda");

await page.setViewportSize({ width: 390, height: 844 });
const phones = [];
for (const path of ["/", "/pipeline", "/agenda", "/reports"]) {
  await open(path);
  phones.push(
    await sharp(await page.screenshot())
      .resize({ width: 390 })
      .png()
      .toBuffer(),
  );
}
await browser.close();
const gap = 28;
await sharp({
  create: {
    width: phones.length * (390 + gap) + gap,
    height: 844 + gap * 2,
    channels: 3,
    background: "#dde8e6",
  },
})
  .composite(phones.map((input, index) => ({ input, left: gap + index * (390 + gap), top: gap })))
  .webp({ quality: 86 })
  .toFile(`${folder}/phone.webp`);
