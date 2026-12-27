import { Notice, requestUrl } from "obsidian";
import { ParsedStatblock } from "./parser";

const DDB_URLS = {
	home: "https://www.dndbeyond.com/",
	createMagicItem: "https://www.dndbeyond.com/homebrew/creations/create-magic-item",
	createMonster: "https://www.dndbeyond.com/homebrew/creations/create-monster",
} as const;

const DEBUG_PORT = 9222;
const CDP_BASE = `http://127.0.0.1:${DEBUG_PORT}`;

interface CdpTarget {
	id: string;
	type: string;
	url: string;
	webSocketDebuggerUrl: string;
}

interface CdpPending {
	resolve: (result: Record<string, unknown>) => void;
	reject: (err: Error) => void;
}

interface NodeRequireFn {
	(mod: string): Record<string, unknown>;
}

function getNodeRequire(): NodeRequireFn {
	const req = (window as unknown as { require?: NodeRequireFn }).require;
	if (!req) {
		throw new Error("Node APIs are unavailable. This plugin is desktop-only.");
	}
	return req;
}

export class DdbAutomator {
	private ws: WebSocket | null = null;
	private nextCmdId = 1;
	private pending = new Map<number, CdpPending>();
	private browserProcess: { kill?: () => void } | null = null;

    /**
	 * Opens (or reuses) a real Chrome/Edge window with remote debugging,
	 * waits for login if needed, and lands on the Homebrew creation page.
	 */
	async openForStatblock(statblock: ParsedStatblock): Promise<void> {
		await this.ensureBrowserConnected();

		const targetUrl =
			statblock.kind === "item"
				? DDB_URLS.createMagicItem
				: DDB_URLS.createMonster;

		await this.navigateTo(targetUrl);
		await delay(2000);

		const currentUrl = await this.getCurrentUrl();
		const signedIn = await this.isLoggedIn();
		console.log("[DnDBeyond Exporter] After navigate:", {
			currentUrl,
			signedIn,
		});

		if (this.isAuthUrl(currentUrl) || !signedIn) {
			new Notice("Please log in to D&D Beyond in the browser window.");
			await this.waitUntilLoggedIn();

			const afterLogin = await this.getCurrentUrl();
			if (!afterLogin.startsWith(targetUrl)) {
				await this.navigateTo(targetUrl);
			}

		} 
        new Notice("clicking create from scratch.");
        const clicked = await this.clickButtonByText("CREATE FROM SCRATCH");
        if (clicked) {
            await this.waitForLoad();
            await delay(500);
			await this.dismissWelcomeModalIfPresent();
        }
	}

    async dismissWelcomeModalIfPresent(): Promise<void> {
		await this.evalInPage<void>(`(() => {
			const closeBtn = document.querySelector(
				".ui-dialog-titlebar-close, button[aria-label='Close'], .ddb-modal-close, .close"
			);
			if (closeBtn instanceof HTMLElement) {
				closeBtn.click();
				return;
			}

			// Fallback: click the dimmed backdrop or send Escape
			const backdrop = document.querySelector(
				".ui-widget-overlay, .modal-backdrop, .ddb-modal-overlay"
			);
			if (backdrop instanceof HTMLElement) {
				backdrop.click();
				return;
			}

			document.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
			);
		})()`);
	}

	async navigateTo(url: string): Promise<void> {
		await this.sendCommand("Page.navigate", { url });
		await this.waitForLoad();
	}

	async getCurrentUrl(): Promise<string> {
		return this.evalInPage<string>("window.location.href");
	}

	async waitForNavigation(
		predicate: (url: string) => boolean,
		timeoutMs = 120_000
	): Promise<string> {
		const start = Date.now();
		while (Date.now() - start < timeoutMs) {
			try {
				const url = await this.getCurrentUrl();
				if (predicate(url)) return url;
			} catch {
				// Page may be mid-navigation; retry
			}
			await delay(500);
		}
		throw new Error(`Timed out waiting for navigation after ${timeoutMs}ms`);
	}

	async waitForSelector(selector: string, timeoutMs = 20_000): Promise<void> {
		const start = Date.now();
		while (Date.now() - start < timeoutMs) {
			try {
				const exists = await this.evalInPage<boolean>(
					`Boolean(document.querySelector(${JSON.stringify(selector)}))`
				);
				if (exists) return;
			} catch {
				// Retry while page settles
			}
			await delay(250);
		}
		throw new Error(`Timed out waiting for selector: ${selector}`);
	}

	async setInputValue(selector: string, value: string): Promise<boolean> {
		return this.evalInPage<boolean>(`(() => {
			const el = document.querySelector(${JSON.stringify(selector)});
			if (!el) return false;
			const proto = el instanceof HTMLTextAreaElement
				? HTMLTextAreaElement.prototype
				: HTMLInputElement.prototype;
			const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
			if (setter) {
				setter.call(el, ${JSON.stringify(value)});
			} else {
				el.value = ${JSON.stringify(value)};
			}
			el.dispatchEvent(new Event("input", { bubbles: true }));
			el.dispatchEvent(new Event("change", { bubbles: true }));
			el.dispatchEvent(new Event("blur", { bubbles: true }));
			return true;
		})()`);
	}

	async selectOption(selector: string, target: string): Promise<boolean> {
		return this.evalInPage<boolean>(`(() => {
			const select = document.querySelector(${JSON.stringify(selector)});
			if (!select || !(select instanceof HTMLSelectElement)) return false;
			const needle = ${JSON.stringify(target)}.trim().toLowerCase();
			const option = Array.from(select.options).find(
				(o) =>
					o.value.trim().toLowerCase() === needle ||
					o.text.trim().toLowerCase() === needle
			);
			if (!option) return false;
			const setter = Object.getOwnPropertyDescriptor(
				HTMLSelectElement.prototype,
				"value"
			)?.set;
			if (setter) setter.call(select, option.value);
			else select.value = option.value;
			select.dispatchEvent(new Event("input", { bubbles: true }));
			select.dispatchEvent(new Event("change", { bubbles: true }));
			return true;
		})()`);
	}

	async setCheckbox(selector: string, checked: boolean): Promise<boolean> {
		return this.evalInPage<boolean>(`(() => {
			const el = document.querySelector(${JSON.stringify(selector)});
			if (!el || !(el instanceof HTMLInputElement)) return false;
			if (el.checked !== ${JSON.stringify(checked)}) {
				el.click();
			}
			return true;
		})()`);
	}

	async setRichText(selector: string, html: string): Promise<boolean> {
		return this.evalInPage<boolean>(`(() => {
			const target = document.querySelector(${JSON.stringify(selector)});
			if (!target) return false;

			const tinymce = window.tinymce;
			if (tinymce && target.id && tinymce.get(target.id)) {
				const editor = tinymce.get(target.id);
				editor.setContent(${JSON.stringify(html)});
				editor.save();
				editor.fire("change");
				return true;
			}

			if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
				const proto = target instanceof HTMLTextAreaElement
					? HTMLTextAreaElement.prototype
					: HTMLInputElement.prototype;
				const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
				if (setter) setter.call(target, ${JSON.stringify(html)});
				else target.value = ${JSON.stringify(html)};
				target.dispatchEvent(new Event("input", { bubbles: true }));
				target.dispatchEvent(new Event("change", { bubbles: true }));
				return true;
			}

			if (target.isContentEditable) {
				target.innerHTML = ${JSON.stringify(html)};
				target.dispatchEvent(new Event("input", { bubbles: true }));
				return true;
			}

			return false;
		})()`);
	}

	async clickElement(selector: string): Promise<boolean> {
		return this.evalInPage<boolean>(`(() => {
			const el = document.querySelector(${JSON.stringify(selector)});
			if (!el) return false;
			el.scrollIntoView({ behavior: "instant", block: "center" });
			el.click();
			return true;
		})()`);
	}

    async clickButtonByText(text: string): Promise<boolean> {
		return this.evalInPage<boolean>(`(() => {
			const needle = ${JSON.stringify(text)}.trim().toLowerCase();
			const candidates = Array.from(
				document.querySelectorAll("button, a, input[type='submit'], input[type='button']")
			);
			const match = candidates.find((el) => {
				const label = (
					el instanceof HTMLInputElement ? el.value : el.textContent || ""
				).trim().toLowerCase();
				return label === needle;
			});
			if (!match) return false;
			match.scrollIntoView({ behavior: "instant", block: "center" });
			match.click();
			return true;
		})()`);
	}

	async uploadFile(selector: string, absoluteFilePath: string): Promise<void> {
		const doc = (await this.sendCommand("DOM.getDocument")) as {
			root: { nodeId: number };
		};
		const res = (await this.sendCommand("DOM.querySelector", {
			nodeId: doc.root.nodeId,
			selector,
		})) as { nodeId: number };

		if (!res.nodeId) {
			throw new Error(`File input not found for selector: ${selector}`);
		}

		await this.sendCommand("DOM.setFileInputFiles", {
			nodeId: res.nodeId,
			files: [absoluteFilePath],
		});
	}

	async evalInPage<T>(expression: string): Promise<T> {
		const res = (await this.sendCommand("Runtime.evaluate", {
			expression,
			awaitPromise: true,
			returnByValue: true,
		})) as {
			result?: { value?: T; description?: string };
			exceptionDetails?: { text?: string };
		};

		if (res.exceptionDetails) {
			throw new Error(res.exceptionDetails.text ?? "Page evaluation error");
		}
		return res.result?.value as T;
	}

	close(): void {
		if (this.ws) {
			try {
				this.ws.close();
			} catch {
				// ignore
			}
			this.ws = null;
		}
		for (const [, p] of this.pending) {
			p.reject(new Error("CDP connection closed."));
		}
		this.pending.clear();
		// Intentionally do not force-kill the browser so the user keeps their session
		this.browserProcess = null;
	}

	// -----------------------------------------------------------------------
	// Browser launch & CDP plumbing
	// -----------------------------------------------------------------------

	private async ensureBrowserConnected(): Promise<void> {
		if (this.ws && this.ws.readyState === WebSocket.OPEN) {
			return;
		}

		// Try attaching to an already-running debug browser first
		let targets = await this.fetchTargets();
		if (!targets) {
			this.launchBrowser();
			targets = await this.waitForBrowserTargets(15_000);
		}

		const pageTarget =
			targets.find((t) => t.type === "page") ??
			(await this.createNewTab());

		await this.connectWebSocket(pageTarget.webSocketDebuggerUrl);
		await this.sendCommand("Page.enable");
		await this.sendCommand("DOM.enable");
		await this.sendCommand("Runtime.enable");
	}

	private launchBrowser(): void {
		const req = getNodeRequire();
		const fs = req("fs") as {
			existsSync(p: string): boolean;
			mkdirSync(p: string, opts?: { recursive?: boolean }): void;
		};
		const path = req("path") as { join(...parts: string[]): string };
		const os = req("os") as { homedir(): string; platform(): string };
		const childProcess = req("child_process") as {
			spawn(
				cmd: string,
				args: string[],
				opts: { detached?: boolean; stdio?: string }
			): { unref(): void; kill(): void };
		};

		const executable = findBrowserExecutable(fs, os.platform());
		if (!executable) {
			throw new Error(
				"Could not find Google Chrome or Microsoft Edge. Please install one and try again."
			);
		}

		const userDataDir = path.join(os.homedir(), ".obsidian-ddb-exporter");
		if (!fs.existsSync(userDataDir)) {
			fs.mkdirSync(userDataDir, { recursive: true });
		}

        const proc = childProcess.spawn(
			executable,
			[
				`--remote-debugging-port=${DEBUG_PORT}`,
				`--user-data-dir=${userDataDir}`,
				"--remote-allow-origins=*",
				"--no-first-run",
				"--no-default-browser-check",
				DDB_URLS.home,
			],
			{
				detached: true,
				stdio: "ignore",
			}
		);
		proc.unref();
		this.browserProcess = proc;
	}

    private async fetchTargets(): Promise<CdpTarget[] | null> {
		try {
			const res = await requestUrl({
				url: `${CDP_BASE}/json/list`,
				method: "GET",
			});
			if (res.status !== 200) return null;
			return res.json as CdpTarget[];
		} catch {
			return null;
		}
	}

	private async createNewTab(): Promise<CdpTarget> {
		const res = await requestUrl({
			url: `${CDP_BASE}/json/new`,
			method: "PUT",
		});
		if (res.status !== 200) {
			throw new Error("Could not open a new tab in the debug browser.");
		}
		return res.json as CdpTarget;
	}

	private async waitForBrowserTargets(timeoutMs: number): Promise<CdpTarget[]> {
		const start = Date.now();
		while (Date.now() - start < timeoutMs) {
			const targets = await this.fetchTargets();
			if (targets && targets.length > 0) return targets;
			await delay(300);
		}
		throw new Error(
			"Timed out waiting for Chrome/Edge remote debugging port (9222)."
		);
	}

	private connectWebSocket(wsUrl: string): Promise<void> {
		return new Promise((resolve, reject) => {
			const ws = new WebSocket(wsUrl);
			this.ws = ws;

			ws.onopen = () => resolve();
			ws.onerror = () => reject(new Error("Failed to connect to browser CDP socket."));
			ws.onclose = () => {
				if (this.ws === ws) this.ws = null;
				for (const [, p] of this.pending) {
					p.reject(new Error("Browser tab closed."));
				}
				this.pending.clear();
			};
			ws.onmessage = (evt) => {
				const msg = JSON.parse(String(evt.data)) as {
					id?: number;
					result?: Record<string, unknown>;
					error?: { message?: string };
				};
				if (msg.id === undefined) return;
				const handler = this.pending.get(msg.id);
				if (!handler) return;
				this.pending.delete(msg.id);
				if (msg.error) {
					handler.reject(new Error(msg.error.message ?? "CDP error"));
				} else {
					handler.resolve(msg.result ?? {});
				}
			};
		});
	}

	private sendCommand(
		method: string,
		params?: Record<string, unknown>
	): Promise<Record<string, unknown>> {
		if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
			return Promise.reject(new Error("Not connected to browser."));
		}
		const id = this.nextCmdId++;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.ws!.send(JSON.stringify({ id, method, params }));
		});
	}

	private async waitForLoad(timeoutMs = 20_000): Promise<void> {
		const start = Date.now();
		while (Date.now() - start < timeoutMs) {
			try {
				const state = await this.evalInPage<string>("document.readyState");
				if (state === "complete" || state === "interactive") {
					return;
				}
			} catch {
				// Page transitioning
			}
			await delay(250);
		}
	}

	private isAuthUrl(url: string): boolean {
		const lower = url.toLowerCase();
		return (
			lower.includes("/login") ||
			lower.includes("/sign-in") ||
			lower.includes("auth.dndbeyond.com") ||
			lower.includes("myaccounts.wizards.com") ||
			lower.includes("accounts.wizards.com") ||
			lower.includes("accounts.google.com")
		);
	}

private async isLoggedIn(): Promise<boolean> {
		try {
			return await this.evalInPage<boolean>(`(() => {
				// On D&D Beyond, logged-out pages typically show a Sign In link
				const links = Array.from(document.querySelectorAll("a, button"));
				const hasSignIn = links.some((el) => {
					const text = (el.textContent || "").trim().toLowerCase();
					return text === "sign in" || text === "log in";
				});
				return !hasSignIn;
			})()`);
		} catch {
			return false;
		}
	}

	private async waitUntilLoggedIn(): Promise<void> {
		const start = Date.now();
		const timeoutMs = 5 * 60_000;

		while (Date.now() - start < timeoutMs) {
			try {
				const url = await this.getCurrentUrl();
				if (
					url.startsWith("https://www.dndbeyond.com/") &&
					!this.isAuthUrl(url) &&
					(await this.isLoggedIn())
				) {
					return;
				}
			} catch {
				// Page may be mid-redirect; keep polling
			}
			await delay(1000);
		}

		throw new Error("Timed out waiting for D&D Beyond login.");
	}
}

function findBrowserExecutable(
	fs: { existsSync(p: string): boolean },
	platform: string
): string | null {
	const candidates: string[] =
		platform === "win32"
			? [
					"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
					"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
					"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
					"C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
			  ]
			: platform === "darwin"
			? [
					"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
					"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
			  ]
			: [
					"/usr/bin/google-chrome",
					"/usr/bin/chromium",
					"/usr/bin/chromium-browser",
					"/usr/bin/microsoft-edge",
			  ];

	return candidates.find((p) => fs.existsSync(p)) ?? null;
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}