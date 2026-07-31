import { chromium } from "playwright-core";

export async function launchFoundryBrowser(executablePath) {
  return chromium.launch({
    executablePath,
    headless: true,
    args: ["--disable-gpu", "--force-device-scale-factor=1"],
  });
}

export class FoundryClientSession {
  constructor({ browser, baseUrl, userName, password = "", role, expectedSystemVersion }) {
    this.browser = browser;
    this.baseUrl = baseUrl.replace(/\/+$/u, "");
    this.userName = userName;
    this.password = password;
    this.role = role;
    this.expectedSystemVersion = expectedSystemVersion;
    this.consoleIssues = [];
  }

  async join(viewport) {
    this.page = await this.browser.newPage({ viewport, deviceScaleFactor: 1 });
    this.page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) {
        this.consoleIssues.push({ type: message.type(), text: message.text() });
      }
    });
    this.page.on("pageerror", (error) => {
      this.consoleIssues.push({ type: "pageerror", text: error.stack ?? error.message });
    });
    await this.page.goto(`${this.baseUrl}/join`, { waitUntil: "domcontentloaded" });
    await this.page.waitForSelector('select[name="userid"]', { state: "visible" });
    await this.page.evaluate((label) => {
      const select = document.querySelector('select[name="userid"]');
      const option = [...select.options].find((entry) => entry.textContent.trim() === label);
      if (!option) throw new Error(`Foundry user is unavailable: ${label}`);
      option.disabled = false;
    }, this.userName);
    await this.page.selectOption('select[name="userid"]', { label: this.userName });
    const password = this.page.locator('input[name="password"]');
    if (await password.count()) await password.fill(this.password);
    await Promise.all([
      this.page.waitForURL(/\/game(?:$|\?)/u),
      this.page.click('button[name="join"]'),
    ]);
    await this.waitUntilReady();
    return this;
  }

  async waitUntilReady() {
    await this.page.waitForFunction(
      (version) => globalThis.game?.ready === true && globalThis.game?.witchIron?.api?.version === version,
      this.expectedSystemVersion,
      { timeout: 30_000 },
    );
    await this.page.evaluate(() => document.querySelectorAll(".notification").forEach((element) => element.remove()));
  }

  async reload() {
    await this.page.reload({ waitUntil: "domcontentloaded" });
    await this.waitUntilReady();
  }

  async setTheme(theme) {
    await this.page.evaluate((value) => game.witchIron.themes.setActive(value), theme);
    await this.page.waitForFunction((value) => document.documentElement.dataset.wiTheme === value, theme);
  }

  async showChat() {
    await this.page.evaluate(async () => {
      await ui.sidebar.expand();
      ui.sidebar.changeTab("chat", "primary");
    });
    await this.page.locator("#chat").waitFor({ state: "visible" });
  }

  async inventory() {
    return this.page.evaluate(() => ({
      foundryVersion: game.version,
      foundryBuild: game.release?.build,
      systemVersion: game.witchIron?.api?.version,
      user: { id: game.user.id, name: game.user.name, isGM: game.user.isGM },
      world: game.world.id,
      browser: navigator.userAgent,
    }));
  }

  async startEventTrace(rootSelector) {
    await this.page.evaluate((selector) => {
      const root = document.querySelector(selector);
      if (!root) throw new Error(`Trace root missing: ${selector}`);
      const events = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "input", "change", "focusin", "focusout", "keydown", "keyup"];
      const trace = [];
      const listeners = [];
      const describe = (target) => {
        if (!(target instanceof Element)) return String(target);
        return `${target.tagName.toLowerCase()}#${target.id}.${[...target.classList].join(".")}`;
      };
      for (const type of events) {
        for (const capture of [true, false]) {
          const listener = (event) => trace.push({
            type,
            phase: capture ? "capture" : "bubble",
            target: describe(event.target),
            currentTarget: describe(event.currentTarget),
            defaultPrevented: event.defaultPrevented,
            key: event instanceof KeyboardEvent ? event.key : undefined,
            value: event.target instanceof HTMLSelectElement ? event.target.value : undefined,
          });
          root.addEventListener(type, listener, capture);
          listeners.push({ type, capture, listener });
        }
      }
      globalThis.__wiInteractionTrace = { root, trace, listeners };
    }, rootSelector);
  }

  async stopEventTrace() {
    return this.page.evaluate(() => {
      const value = globalThis.__wiInteractionTrace;
      if (!value) return [];
      for (const entry of value.listeners) value.root.removeEventListener(entry.type, entry.listener, entry.capture);
      delete globalThis.__wiInteractionTrace;
      return value.trace;
    });
  }

  async close() {
    await this.page?.close();
  }
}
