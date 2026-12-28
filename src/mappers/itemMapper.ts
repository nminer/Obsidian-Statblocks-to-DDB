import { DdbAutomator } from "../ddbAutomator";
import { DDB_SELECTORS } from "../ddbSelectors";
import { ParsedItemStatblock } from "../parser";
import {
	cleanupTempFile,
	createResizedImageTempFile,
} from "../imageUploader";

const S = DDB_SELECTORS.magicItem;

const DDB_MAGIC_ITEM_TYPE_VALUES: Record<string, string> = {
	Potion: "3",
	Ring: "4",
	Rod: "5",
	Scroll: "6",
	Staff: "7",
	Wand: "8",
	"Wondrous Item": "10",
};

export async function fillMagicItemCreateForm(
	automator: DdbAutomator,
	item: ParsedItemStatblock
): Promise<void> {
	await automator.waitForSelector(S.name, 20_000);

	// Name & Version
	await automator.setInputValue(S.name, item.name);
	await automator.setInputValue(S.version, "1.0");

	// Rarity
	if (item.rarity) {
		await automator.selectOption(S.rarity, item.rarity);
	}

	// 1. Select Base Item Type FIRST ("Item", "Weapon", or "Armor")
	const normalizedType = normalizeDdbMagicItemType(item.baseType);
	const baseTypeOption =
		normalizedType === "Weapon" || normalizedType === "Armor"
			? normalizedType
			: "Item";

	await automator.selectOption(S.itemBaseType, baseTypeOption);
	await delay(400);

	// 2. Now fill the dependent dropdown that D&D Beyond enables/requires
	if (baseTypeOption === "Weapon") {
		if (item.subtype) {
			await automator.selectOption(S.baseWeapon, item.subtype);
		}
	} else if (baseTypeOption === "Armor") {
		if (item.subtype) {
			await automator.selectOption(S.baseArmor, item.subtype);
		}
	} else {
		// Magic Item Type is required when Base Item Type is "Item"
		const typeValue = DDB_MAGIC_ITEM_TYPE_VALUES[normalizedType] ?? "10";
		const selected =
			(await automator.selectOption(S.magicItemType, typeValue)) ||
			(await automator.selectOption(S.magicItemType, normalizedType));

		if (!selected) {
			console.warn(
				`[DnDBeyond Exporter] Could not select Magic Item Type: "${normalizedType}"`
			);
		}
	}

	// Attunement & Attunement Description
	await automator.setCheckbox(S.requiresAttunement, item.attunement);
	if (item.attunement && item.attunementDescription) {
		await delay(200); // wait for D&D Beyond to enable the text field
		await automator.setInputValue(
			S.attunementDescription,
			item.attunementDescription
		);
	}

	// Description (TinyMCE WYSIWYG editor)
	const html = buildDescriptionHtml(item);
	const setWysiwyg = await automator.setRichText(S.descriptionWysiwyg, html);
	if (!setWysiwyg) {
		await automator.setRichText(S.descriptionFallback, html);
	}
}

/**
 * Submits the Create form, waits for redirect to the edit page,
 * dismisses the created popup, fills additional info, uploads resized images, and saves.
 */
export async function submitAndUploadItemImage(
	automator: DdbAutomator,
	item: ParsedItemStatblock,
	absoluteImagePath: string | null
): Promise<void> {
	// 1. Click Create Magic Item
	const clickedCreate =
		(await automator.clickButtonByText("Create Magic Item")) ||
		(await automator.clickButtonByText("Create")) ||
		(await automator.clickElement(S.createSubmit));

	if (!clickedCreate) {
		throw new Error("Could not find the Create Magic Item submit button.");
	}

	// 2. Wait until D&D Beyond redirects to the newly created item's edit page
	const editUrl = await automator.waitForNavigation(
		(url) =>
			url.includes("/homebrew/creations/magic-items/") &&
			!url.endsWith("/create"),
		30_000
	);
	console.log("[DnDBeyond Exporter] Landed on edit page:", editUrl);

	await delay(1000);
	await automator.dismissWelcomeModalIfPresent();
	await delay(500);

	// 3. Fill Attunement & Additional Information (Weight & Charges)
	await automator.setCheckbox(S.requiresAttunement, item.attunement);
	if (item.attunement && item.attunementDescription) {
		await delay(200);
		await automator.setInputValue(
			S.attunementDescription,
			item.attunementDescription
		);
	}

	if (item.weight) {
		const numericWeight = item.weight.match(/(\d+(?:\.\d+)?)/)?.[1];
		if (numericWeight) {
			await automator.setInputValue(S.weight, numericWeight);
		}
	}

	if (item.charges && item.charges > 0) {
		await automator.setCheckbox(S.hasCharges, true);
		await delay(300); // wait for charge fields to unlock
		await automator.setInputValue(S.numberOfCharges, String(item.charges));

		if (item.chargeResetCondition) {
			await automator.selectOption(
				S.chargeResetCondition,
				item.chargeResetCondition
			);
		}
		if (item.chargeResetDescription) {
			await automator.setInputValue(
				S.chargeResetDescription,
				item.chargeResetDescription
			);
		}
	}

	// 4. Upload resized Avatar + Large Avatar (keeps combined request under 5 MB)
	const tempFilesToClean: string[] = [];

	if (absoluteImagePath) {
		try {
			const smallAvatar = await createResizedImageTempFile(absoluteImagePath, {
				maxDimension: 512,
				quality: 0.85,
			});
			if (smallAvatar.isTemp) tempFilesToClean.push(smallAvatar.path);

			const largeAvatar = await createResizedImageTempFile(absoluteImagePath, {
				maxDimension: 1400,
				quality: 0.85,
				maxBytes: 4 * 1024 * 1024, // leave room for the small avatar
			});
			if (largeAvatar.isTemp) tempFilesToClean.push(largeAvatar.path);

			const targets = [
				{ selector: S.avatarFileInput, filePath: smallAvatar.path, waitMs: 2000 },
				{ selector: S.largeAvatarFileInput, filePath: largeAvatar.path, waitMs: 5000 },
			];

			for (const { selector, filePath, waitMs } of targets) {
				try {
					await automator.waitForSelector(selector, 10_000);
					await automator.uploadFile(selector, filePath);
					await automator.evalInPage(`(() => {
						const el = document.querySelector(${JSON.stringify(selector)});
						if (el) {
							el.dispatchEvent(new Event("change", { bubbles: true }));
							el.dispatchEvent(new Event("input", { bubbles: true }));
						}
					})()`);
					console.log(`[DnDBeyond Exporter] Uploaded ${selector}:`, filePath);
					await delay(waitMs);
				} catch (err) {
					console.warn(`[DnDBeyond Exporter] Failed uploading ${selector}:`, err);
				}
			}
		} catch (err) {
			console.warn("[DnDBeyond Exporter] Image resize/upload failed:", err);
		}
	} else {
		console.log("[DnDBeyond Exporter] Skipping image upload (no vault path resolved)");
	}

	// 5. Click Save Changes & clean up temp files
	const saved =
		(await automator.clickButtonByText("Save Changes")) ||
		(await automator.clickButtonByText("Save"));

	console.log("[DnDBeyond Exporter] Clicked Save Changes:", saved);
	if (!saved) {
		console.warn("[DnDBeyond Exporter] Could not auto-click Save Changes.");
	}

	if (tempFilesToClean.length > 0) {
		await delay(2000);
		for (const tmp of tempFilesToClean) {
			cleanupTempFile(tmp);
		}
	}
}

function normalizeDdbMagicItemType(baseType: string): string {
	const lower = baseType.trim().toLowerCase();
	if (lower === "adventuring gear") return "Wondrous Item";
	if (lower === "weapon") return "Weapon";
	if (lower === "armor") return "Armor";
	if (lower === "potion") return "Potion";
	if (lower === "scroll") return "Scroll";
	if (lower === "ring") return "Ring";
	if (lower === "rod") return "Rod";
	if (lower === "staff") return "Staff";
	if (lower === "wand") return "Wand";
	return "Wondrous Item";
}

function buildDescriptionHtml(item: ParsedItemStatblock): string {
	const sections: string[] = [];

	if (item.value) {
		sections.push(`<p><strong>Value:</strong> ${escapeHtml(item.value)}</p>`);
	}

	if (item.damage) {
		sections.push(`<p><strong>Damage:</strong> ${escapeHtml(item.damage)}</p>`);
	}

	if (item.effect) {
		sections.push(markdownToSimpleHtml(item.effect));
	}

	if (item.flavor) {
		sections.push(`<hr />`);
		sections.push(`<em>${markdownToSimpleHtml(item.flavor)}</em>`);
	}

	return sections.join("\n");
}

function markdownToSimpleHtml(md: string): string {
	const lines = md.replace(/\r\n/g, "\n").split("\n");
	const out: string[] = [];
	let inList = false;

	const closeList = () => {
		if (inList) {
			out.push("</ul>");
			inList = false;
		}
	};

	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (!line) {
			closeList();
			continue;
		}

		const bulletMatch = line.match(/^[-*]\s+(.*)$/);
		if (bulletMatch) {
			if (!inList) {
				out.push("<ul>");
				inList = true;
			}
			out.push(`<li>${formatInlineMarkdown(bulletMatch[1])}</li>`);
			continue;
		}

		closeList();
		out.push(`<p>${formatInlineMarkdown(line)}</p>`);
	}

	closeList();
	return out.join("\n");
}

function formatInlineMarkdown(text: string): string {
	return escapeHtml(text)
		.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
		.replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}