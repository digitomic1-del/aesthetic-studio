import { pathToFileURL } from "url";
import fs from "fs";
import path from "path";

const [coreDir, workDir, outDir, specJson] = process.argv.slice(2);
const puppeteer = (await import(pathToFileURL(path.join(coreDir, "lib/puppeteer/puppeteer-core.js")).href)).default;
const jobs = JSON.parse(fs.readFileSync(specJson, "utf8"));

const browser = await puppeteer.launch({
  executablePath: "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  headless: "new",
  args: [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--window-size=1080,1920",
  ],
  defaultViewport: { width: 1080, height: 1920, deviceScaleFactor: 1 },
});

const page = await browser.newPage();
let loaded = "";

for (const job of jobs) {
  const htmlPath = path.join(workDir, `v${String(job.video).padStart(3, "0")}.html`);
  const url = pathToFileURL(htmlPath).href;
  if (loaded !== url) {
    await page.goto(url, { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction(
      () => typeof gsap !== "undefined" && Boolean(window.__timelines && window.__timelines.main),
      { timeout: 30000, polling: 100 }
    );
    loaded = url;
  }
  await page.evaluate((t) => {
    window.__timelines.main.pause(Math.max(0, t));
  }, job.seek);
  await page.screenshot({ path: path.join(outDir, job.out), type: "png" });
}

await browser.close();
console.log("captured", jobs.length, "scenes");
