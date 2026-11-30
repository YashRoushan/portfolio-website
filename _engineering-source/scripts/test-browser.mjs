import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(resolve(process.env.PORTFOLIO_QA_DEPS, "package.json"));
const { chromium, expect } = require("@playwright/test");
const { AxeBuilder } = require("@axe-core/playwright");
const site = process.env.PORTFOLIO_QA_URL;
const browser = await chromium.launch(process.env.PORTFOLIO_QA_CHROME
  ? { executablePath: process.env.PORTFOLIO_QA_CHROME }
  : { channel: "chrome" });

async function heading(page, name) {
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function visit(page, url) {
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  assert.ok(response?.ok(), url + " returned HTTP " + response?.status());
}

async function pageTest(name, verify, viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await verify(page);
    assert.deepEqual(errors, [], "Uncaught browser errors");
    console.log("PASS " + name);
  } finally {
    await context.close();
  }
}

async function a11y(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  assert.deepEqual(violations.map(({ id, nodes }) => ({
    id, elements: nodes.map(({ target }) => target),
  })), [], "WCAG 2.1 AA automated accessibility findings");
}

async function fitsViewport(page) {
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - window.innerWidth
  );
  assert.ok(overflow <= 1, "Horizontal overflow: " + overflow + "px");
}

async function checkStyles(page) {
  await expect.poll(() => page.evaluate(() =>
    [...document.querySelectorAll('link[rel="stylesheet"]')].some(link => link.sheet !== null)
  )).toBe(true);
}

async function pinnedSections(page) {
  await visit(page, site + "#experience");
  await checkStyles(page);
  await page.evaluate(() => document.fonts.ready);
  const scrollTop = () => page.evaluate(() => window.scrollY);
  const top = locator => locator.evaluate(node => node.getBoundingClientRect().top);
  const header = page.locator(".site-header");
  const frame = await header.boundingBox();
  const experienceTitle = page.getByRole("heading", { name: "Professional experience." });
  await expect(experienceTitle).toBeInViewport();
  const mobile = page.viewportSize().width <= 800;
  assert.ok(await top(experienceTitle) >= frame.height - 1, "Header must not cover the anchor");
  await expect(page.locator(".coursework-disclosure")).toHaveAttribute("open", "");
  await page.mouse.move(frame.width / 2, page.viewportSize().height / 2);

  for (const id of ["work", "experience", "expertise", "more-projects"]) {
    const section = page.locator("#" + id);
    const title = section.getByRole("heading", { level: 2 });
    const items = section.locator(":scope > :last-child");
    await section.evaluate(node => node.scrollIntoView({ block: "start", behavior: "instant" }));
    await page.evaluate(() => window.scrollBy({ top: 80, behavior: "instant" }));
    const start = await scrollTop();
    const headingY = await top(title);
    const itemsY = await top(items);
    if (!mobile) assert.ok(headingY >= frame.height - 1 && headingY < frame.height + 100, id + " heading is in the reading area");

    await page.mouse.wheel(0, 140);
    await expect.poll(scrollTop).toBe(start + 140);
    const expectedHeadingY = mobile ? headingY - 140 : headingY;
    assert.ok(Math.abs(await top(title) - expectedHeadingY) <= 1, id + " heading scroll position");
    assert.ok(Math.abs(await top(items) - itemsY + 140) <= 1, id + " items did not scroll with the wheel");
    assert.equal(await top(header), 0);

    await page.mouse.wheel(0, -140);
    await expect.poll(scrollTop).toBe(start);
    assert.ok(Math.abs(await top(title) - headingY) <= 1 && Math.abs(await top(items) - itemsY) <= 1,
      id + " did not return to the same spot when scrolling up");
    await section.evaluate(node => window.scrollBy({
      top: node.getBoundingClientRect().bottom + 8, behavior: "instant",
    }));
    await expect(title).not.toBeInViewport();
  }

  for (const role of await page.locator("#experience details").all()) {
    const summary = role.locator("summary");
    const firstPoint = role.locator(".role-details li").first();
    await expect(summary.locator("p")).toHaveCount(0);
    await expect(firstPoint).toBeHidden();
    await summary.press("Enter");
    await expect(role).toHaveAttribute("open", "");
    await expect(firstPoint).toBeVisible();
    await summary.press("Enter");
    await expect(role).not.toHaveAttribute("open", "");
    await expect(firstPoint).toBeHidden();
  }
  await page.getByRole("link", { name: "Back to top" }).click();
  await expect.poll(scrollTop).toBe(0);

  // Check the very first keystroke with the browser's initial focus.
  await page.goto("about:blank");
  await visit(page, site);
  await page.keyboard.press("PageDown");
  await expect.poll(scrollTop).toBeGreaterThan(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("#experience .chapter-heading")).toHaveCSS("position", "static");
  await expect(page.locator("#experience h2")).toHaveCSS("position", "static");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("html")).toHaveCSS("overflow-y", "visible");
}

async function portfolio(page, mobile) {
  await visit(page, site);
  await checkStyles(page);
  await heading(page, /Yash\s*Roushan/);
  const intro = page.getByRole("region", { name: /^about me$/i });
  await expect(intro.getByText("I’m a full-stack engineer in Halifax building web apps and AI tools.", { exact: true })).toBeInViewport();
  const firstPortrait = intro.getByRole("img", { name: /Yash Roushan/ });
  const portraitFrame = intro.locator(".intro-portrait");
  await expect(portraitFrame).toBeInViewport({ ratio: 1 });
  await expect(firstPortrait).toBeInViewport();
  await expect.poll(() => firstPortrait.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator("main > #about:first-child + #work")).toHaveCount(1);
  const dashboard = page.locator("#work article").first().getByRole("img", { name: /Stock Atlas dashboard/ });
  await expect(dashboard).toBeInViewport();
  await expect.poll(() => dashboard.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  const portraitBox = await portraitFrame.boundingBox();
  const projectBox = await dashboard.boundingBox();
  assert.ok(portraitBox.width >= (mobile ? 110 : 220), "Portrait should be larger than an avatar");
  assert.ok(projectBox.y > portraitBox.y + portraitBox.height, "Project screenshot should follow the portrait");
  assert.ok(projectBox.y + projectBox.height <= page.viewportSize().height * 2, "Dashboard should be within one scroll");
  await expect(dashboard).toHaveJSProperty("currentSrc", new URL(mobile ? "art/stock-chart.webp" : "art/stock-dashboard.webp", site).href);
  await expect(page.locator("#work article h3")).toHaveText(["Stock Atlas", "Task Planner", "Local IT Help Desk Chatbot"]);
  await expect(page.locator("#work + #experience")).toHaveCount(1);
  await expect(page.locator("#experience .role-details li").filter({ hasText: "319 Cisco ISE nodes" })).toContainText("3 SolarWinds dashboards");
  await intro.getByRole("link", { name: "My background" }).click();
  await expect(page.getByRole("heading", { name: /Background & education/ })).toBeInViewport();
  const menu = page.getByRole("button", { name: /^(Open|Close) navigation$/ });
  if (mobile) {
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
  }
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "About", exact: true }).click();
  if (mobile) await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(page).toHaveURL(/#about$/);
  await expect(intro.getByRole("heading", { level: 1 })).toBeInViewport();
  await intro.getByRole("link", { name: "View selected work" }).click();
  await expect(page).toHaveURL(/#work$/);
  const projects = page.getByRole("navigation", { name: "Featured projects" });
  const links = projects.getByRole("link");
  await expect(links).toHaveCount(3);
  for (const link of await links.all()) {
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "location");
    const card = page.locator(await link.getAttribute("href"));
    await expect(card.getByRole("heading")).toBeInViewport();
    assert.ok((await card.boundingBox()).y >= (await page.locator(".site-header").boundingBox()).height - 1);
  }
  await page.locator("#task-planner").evaluate(node => window.scrollTo(0, window.scrollY + node.getBoundingClientRect().top - 110));
  await expect(links.nth(1)).toHaveAttribute("aria-current", "location");
  const coursework = page.locator(".coursework-disclosure");
  const toggle = coursework.locator("summary");
  await expect(toggle).toHaveAccessibleName("Hide 7 coursework projects");
  await expect(coursework).toHaveAttribute("open", "");
  await expect(coursework.locator("article:visible")).toHaveCount(7);
  await expect(coursework.getByRole("heading", { name: "Quick Cash" })).toBeVisible();
  await toggle.press("Enter");
  await expect(toggle).toHaveAccessibleName("Show 7 coursework projects");
  await expect(coursework.locator("article:visible")).toHaveCount(0);
  await toggle.press("Space");
  await expect(coursework.locator("article:visible")).toHaveCount(7);
  await fitsViewport(page);
  await a11y(page);
  const resumeLink = page.getByRole("link", { name: "View my résumé" });
  await resumeLink.click();
  await expect(page).toHaveURL(site + "resume/");
  await checkStyles(page);
  await heading(page, /résumé\s*yash roushan/i);
  const portrait = page.locator(".resume-masthead img");
  await expect(portrait).toBeInViewport();
  await expect.poll(() => portrait.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("heading", { name: "AI Trainer & Coding Evaluator" })).toBeInViewport();
  const download = page.getByRole("link", { name: "Download PDF" });
  await expect(download).toBeInViewport();
  const pdf = await page.request.get(new URL(await download.getAttribute("href"), page.url()).href);
  assert.ok(pdf.ok() && (await pdf.body()).subarray(0, 5).toString() === "%PDF-");
  await fitsViewport(page);
  await a11y(page);
  const index = page.getByRole("navigation", { name: "Résumé sections" });
  await index.getByRole("link", { name: "Projects" }).click();
  await expect(page).toHaveURL(/#resume-projects$/);
  await page.getByRole("link", { name: "Stock Portfolio Tracker" }).click();
  await expect(page).toHaveURL(/work\/stock-portfolio-tracker\/$/);
}

async function caseStudies(page) {
  const previews = {
    "stock-portfolio-tracker": async () => {
      const purchase = page.getByRole("checkbox", { name: "Buy 1 more AAPL share at $180" });
      await purchase.check();
      await expect(page.locator("[data-apple-shares]")).toHaveText("6");
      await expect(page.locator("[data-average-cost]")).toContainText("$163.33");
      await expect(page.locator("[data-portfolio-value]").first()).toHaveText("$2,340.00");
      await page.getByRole("tab", { name: "Holdings" }).press("ArrowRight");
      await expect(page.getByRole("tabpanel", { name: "Transactions" })).toBeVisible();
      await expect(page.locator("[data-extra-trade]")).toBeVisible();
      await expect(page.locator("[data-portfolio-basis]")).toHaveText("$2,180.00");
      await purchase.uncheck();
      await expect(page.locator("[data-extra-trade]")).toBeHidden();
      await expect(page.locator("[data-portfolio-basis]")).toHaveText("$2,000.00");
      await expect(page.locator("[data-average-cost]")).toContainText("$160.00");
    },
    "task-planner": async () => {
      const task = page.getByRole("checkbox", { name: "Plan the week" });
      await task.check();
      await expect(page.locator("#preview").getByRole("status")).toHaveText("2 of 3 tasks complete");
      await task.uncheck();
      await expect(page.locator("#preview").getByRole("status")).toHaveText("1 of 3 tasks complete");
    },
    "local-it-help-desk": async () => {
      await page.getByRole("button", { name: "Printer setup" }).click();
      await expect(page.getByRole("link", { name: "Open Computer Science printing" })).toBeVisible();
    },
    "process-simulator": async () => {
      await page.getByRole("button", { name: "Next state" }).click();
      await expect(page.locator("[data-process-state]")).toHaveText("Blocked");
    },
  };
  for (const [slug, testPreview] of Object.entries(previews)) {
    await visit(page, site + "work/" + slug + "/");
    await checkStyles(page);
    await expect(page.locator(".case-summary #preview")).toBeInViewport();
    await page.getByRole("navigation", { name: "In this case study" })
      .getByRole("link", { name: "Interactive preview" }).click();
    await expect(page).toHaveURL(/#preview$/);
    await testPreview();
    await fitsViewport(page);
    await a11y(page);
  }
}

async function snake(page) {
  await visit(page, site + "demos/snake/");
  await page.getByRole("button", { name: "Start game" }).click();
  await expect(page.getByRole("status")).toHaveText("Game in progress.");
  const board = page.getByRole("application");
  const startRow = await board.locator(".head").evaluate((node) => node.style.gridRowStart);
  await board.press("ArrowUp");
  await expect.poll(() => board.locator(".head").evaluate((node) => node.style.gridRowStart)).not.toBe(startRow);
  await board.press("Space");
  await expect(page.getByRole("status")).toHaveText("Game paused.");
  await page.getByRole("button", { name: "Restart" }).click();
  await expect(page.getByRole("status")).toHaveText("Game in progress.");
}

async function resumeSnake(page) {
  const startTime = new Date("2026-11-17T00:00:00Z");
  await page.clock.install({ time: startTime });
  await page.clock.pauseAt(new Date(startTime.getTime() + 5000));
  await visit(page, site + "resume/");
  const resumeGame = page.getByText("Play Snake", { exact: true });
  const frameSelector = 'iframe[title="Snake game"]';
  await expect(page.locator(frameSelector)).toHaveCount(0);
  await resumeGame.click();

  const frame = page.frameLocator(frameSelector);
  const speed = frame.getByLabel("Speed");
  const board = frame.getByRole("application");
  await expect(speed).toHaveValue("classic");
  await expect(frame.getByRole("button", { name: "Music" })).toHaveAttribute("aria-pressed", "false");
  const column = () => board.locator(".head").evaluate((cell) => Number(cell.style.gridColumnStart));
  await speed.selectOption("slow");
  await frame.getByRole("button", { name: "Start game" }).click();
  const startColumn = await column();
  await page.clock.runFor(180);
  assert.equal(await column(), startColumn, "Slow should wait longer than 180 ms");
  await page.clock.runFor(110);
  assert.equal(await column(), startColumn + 1, "Slow should take one step after 290 ms");

  await speed.selectOption("fast");
  await page.clock.runFor(150);
  assert.equal(await column(), startColumn + 2, "Fast should take a step within 150 ms");
  await fitsViewport(page);
  await resumeGame.click();
  await expect(page.locator(frameSelector)).toHaveCount(0);
}

async function snakeMusic(page) {
  const startTime = new Date("2026-11-17T00:00:00Z");
  await page.clock.install({ time: startTime });
  await page.clock.pauseAt(new Date(startTime.getTime() + 5000));
  await visit(page, site + "demos/snake/");
  const music = page.locator("#music");
  const toggle = page.getByRole("button", { name: "Music" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  assert.equal(await music.getAttribute("src"), null, "Music should load only after opt-in");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Start game" }).click();
  await expect.poll(() => music.evaluate((track) => track.currentTime), { timeout: 15000 }).toBeGreaterThan(0);
  await page.getByRole("application").press("Space");
  await expect.poll(() => music.evaluate((track) => track.paused)).toBe(true);
  await page.getByRole("application").press("Space");
  await expect.poll(() => music.evaluate((track) => track.paused)).toBe(false);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => music.evaluate((track) => track.paused)).toBe(true);
}

async function weather(page) {
  await page.route("https://geocoding-api.open-meteo.com/**", (route) => route.fulfill({
    json: { results: [{ id: 2643743, name: "London", country: "United Kingdom", admin1: "England", latitude: 51.51, longitude: -0.13 }] },
  }));
  await page.route("https://api.open-meteo.com/**", (route) => route.fulfill({
    json: {
      timezone: "UTC",
      current: { time: 1794830400, temperature_2m: 7, weather_code: 3, is_day: 1 },
      daily: { time: [1794787200], temperature_2m_max: [9], temperature_2m_min: [2], weather_code: [3], precipitation_probability_max: [12] },
    },
  }));
  await visit(page, site + "demos/weather/");
  await heading(page, "Weather Explorer");
  await expect(page.getByText("Halifax, NS", { exact: true })).toBeVisible();
  const search = page.getByRole("combobox", { name: "Search cities worldwide" });
  await search.fill("London");
  await expect(page.getByRole("option", { name: /London.*United Kingdom/ })).toBeVisible();
  await search.press("ArrowDown");
  await search.press("Enter");
  await expect(page.getByText("London, United Kingdom", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Extended forecast" })).toBeVisible();
  await page.getByRole("button", { name: "°F" }).click();
  await expect(page.locator(".big-temp")).toHaveText("45°F");
  await fitsViewport(page);
  await a11y(page);
}

async function helpdesk(page) {
  await page.route("**/demos/helpdesk/model-worker.js", (route) => route.fulfill({
    contentType: "text/javascript",
    body: 'self.onmessage = ({data}) => self.postMessage(data.kind === "load" ? {kind: "ready"} : {kind: "answer", text: "Model received " + data.messages.length + " message(s)."});',
  }));
  await visit(page, site + "work/local-it-help-desk/");
  const link = page.getByRole("link", { name: "Try live demo" });
  await visit(page, new URL(await link.getAttribute("href"), page.url()).href);
  await heading(page, "IT Help Desk Chatbot");
  const input = page.getByLabel("IT question");
  const chat = page.getByRole("log");
  await input.fill("reset my CSID password");
  await input.press("Enter");
  await expect(chat.getByRole("link", { name: "CSID account and password self-service" })).toBeVisible();
  await page.getByRole("button", { name: "Enable on-device AI" }).click();
  await expect(page.getByRole("status")).toHaveText("Model ready.");
  await input.fill("External monitor problem");
  await input.press("Enter");
  await expect(chat.getByText("Model received 3 message(s).")).toBeVisible();
  await page.getByRole("button", { name: "Reset conversation" }).click();
  await expect(chat.locator(".turn")).toHaveCount(0);
  await input.fill("<img src=x onerror=alert(1)>");
  await input.press("Enter");
  await expect(chat.getByText("Model received 1 message(s).")).toBeVisible();
  await expect(chat.locator("img")).toHaveCount(0);
  await fitsViewport(page);
  await a11y(page);
}

async function stock(page) {
  await visit(page, site);
  await page.getByRole("link", { name: "Try with sample data" }).click();
  await heading(page, "Sample portfolio");
  await expect(page.getByRole("row", { name: /AAPL 45/ })).toBeVisible();
  await expect(page.getByText("$34,382.50", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: /Holdings value and cost basis/ })).toBeVisible();
  await expect(page.locator("form")).toHaveCount(0);
  await page.getByRole("link", { name: "Stock Atlas", exact: true }).click();
  const guest = page.waitForResponse((response) => response.url().endsWith("/api/auth/demo"));
  await page.getByRole("button", { name: "Try the demo" }).click();
  const session = await guest;
  assert.ok(session.ok(), "Stock guest login failed");
  const { token } = await session.json();
  const origin = new URL(page.url()).origin;
  const headers = { Authorization: "Bearer " + token };
  await heading(page, "Portfolio overview");
  await expect(page.getByRole("combobox", { name: "Select portfolio" })).toHaveValue(/.+/);
  const list = await page.request.get(origin + "/api/portfolios", { headers });
  assert.ok(list.ok(), "Could not load portfolios");
  const { portfolios } = await list.json();
  const id = portfolios.find(({ name }) => name === "Sample portfolio").id;
  const summary = await page.request.get(origin + "/api/portfolios/" + id + "/summary", { headers });
  assert.ok(summary.ok(), "Could not load portfolio calculations");
  const data = await summary.json();
  assert.ok(data.summary.holdings.length > 0, "Sample holdings are missing");
  const trade = await page.request.post(origin + "/api/transactions", {
    headers,
    data: { portfolioId: id, ticker: "AAPL", type: "BUY", quantity: 1, price: 200, occurredAt: new Date().toISOString() },
  });
  assert.equal(trade.status(), 201, "Could not save a trade in the expiring demo workspace");
  const records = await page.request.get(origin + "/api/transactions?portfolioId=" + id, { headers });
  assert.ok(records.ok() && (await records.json()).transactions.some(
    ({ ticker, quantity, priceCents }) => ticker === "AAPL" && quantity === 1 && priceCents === 20000,
  ), "Saved trade is missing from the ledger");
}

async function tasks(page) {
  await visit(page, "https://yash-task-planner.yashroushan.chatgpt.site/");
  const guest = page.waitForResponse((response) => response.url().endsWith("/api/v1/auth/demo"));
  await page.getByRole("button", { name: "Try the demo" }).click();
  const session = await guest;
  assert.ok(session.ok(), "Task Planner guest login failed");
  const { accessToken } = await session.json();
  const origin = new URL(page.url()).origin;
  const headers = { Authorization: "Bearer " + accessToken };
  const name = "Portfolio QA task";
  try {
    await page.waitForURL("**/app/tasks");
    await heading(page, "Tasks");
    await page.getByRole("button", { name: "New Task" }).click();
    await page.getByLabel("Title", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Create Task" }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Edit " + name }).click();
    await page.getByLabel("Title", { exact: true }).fill(name + " edited");
    await page.getByRole("button", { name: "Update Task" }).click();
    await expect(page.getByText(name + " edited", { exact: true })).toBeVisible();
  } finally {
    await page.request.post(origin + "/api/v1/auth/logout", { headers });
  }
}

async function liveWeather(page) {
  const network = [];
  const domain = (request) => new URL(request.url()).hostname.endsWith(".open-meteo.com");
  page.on("requestfailed", (request) => {
    if (domain(request)) network.push(new URL(request.url()).hostname + " " + request.failure()?.errorText);
  });
  page.on("response", (response) => {
    if (domain(response)) network.push(new URL(response.url()).hostname + " HTTP " + response.status());
  });
  await visit(page, site + "demos/weather/");
  try {
    await expect(page.getByText("Halifax, NS", { exact: true })).toBeVisible({ timeout: 20000 });
    const search = page.getByRole("combobox", { name: "Search cities worldwide" });
    await search.fill("London");
    await page.getByRole("option", { name: /London.*United Kingdom/ }).first().click({ timeout: 18000 });
    await expect(page.getByText("London, United Kingdom", { exact: true })).toBeVisible({ timeout: 20000 });
  } catch (error) {
    console.error("Open-Meteo requests:", network);
    console.error("Weather UI status:", await page.locator(".status").allTextContents());
    throw error;
  }
}

async function liveModel(page) {
  await visit(page, site + "demos/helpdesk/");
  await page.getByRole("button", { name: "Enable on-device AI" }).click();
  await expect(page.getByRole("status")).toHaveText("Model ready.", { timeout: 120000 });
  const input = page.getByLabel("IT question");
  await input.fill("How can I troubleshoot a blank external monitor?");
  await input.press("Enter");
  await expect(page.getByRole("log").locator(".turn").last()).toContainText("On-device AI", { timeout: 90000 });
}

try {
  if (process.argv.includes("--live")) {
    const results = await Promise.allSettled([
      pageTest("Live Stock Tracker guest, holdings and stored trade", stock),
      pageTest("Live Task Planner guest, task creation, saved reload and edit", tasks),
      pageTest("Live weather geocoding and forecasts", liveWeather),
      pageTest("Real browser model download and inference", liveModel),
      pageTest("Original Snake soundtrack playback, pause and mute", snakeMusic),
    ]);
    const failures = results.filter((result) => result.status === "rejected");
    for (const failure of failures) console.error(failure.reason);
    if (failures.length) process.exitCode = 1;
  } else {
    const mobile = { width: 375, height: 812 };
    const checks = [
      ["Pinned sections, wheel reversal, keyboard and motion preferences at 1440px", pinnedSections],
      ["Mobile scrolling headings, keyboard and motion preferences at 375px", pinnedSections, mobile],
      ["Desktop portfolio and résumé accessibility at 1440px", (page) => portfolio(page, false)],
      ["Mobile navigation, layout and accessibility at 375px", (page) => portfolio(page, true), mobile],
      ["Case study navigation, previews and accessibility at 1440px", caseStudies],
      ["Case study navigation, previews and accessibility at 375px", caseStudies, mobile],
      ["Snake start, keyboard steering, pause and restart", snake],
      ["Embedded résumé Snake, speed intervals and close", resumeSnake, mobile],
      ["Weather search, keyboard selection and units", weather, mobile],
      ["Help-desk link lookup, simulated model, reset and safe text rendering", helpdesk, mobile],
    ];
    for (const [name, verify, viewport] of checks) {
      try {
        await pageTest(name, verify, viewport);
      } catch (error) {
        console.error("FAIL " + name, error);
        process.exitCode = 1;
      }
    }
  }
} finally {
  await browser.close();
}
