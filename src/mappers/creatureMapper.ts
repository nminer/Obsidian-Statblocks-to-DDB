import { DdbAutomator } from "../ddbAutomator";
import { DDB_SELECTORS } from "../ddbSelectors";
import {
	cleanupTempFile,
	createResizedImageTempFile,
} from "../imageUploader";
import { NamedFeature, ParsedCreatureStatblock } from "../parser";

const S = DDB_SELECTORS.monster;

const SAVING_THROW_MAP: Record<string, string> = {
	str: "STR",
	strength: "STR",
	dex: "DEX",
	dexterity: "DEX",
	con: "CON",
	constitution: "CON",
	int: "INT",
	intelligence: "INT",
	wis: "WIS",
	wisdom: "WIS",
	cha: "CHA",
	charisma: "CHA",
};

export async function fillAndSaveMonsterForm(
	automator: DdbAutomator,
	creature: ParsedCreatureStatblock,
	absoluteImagePath: string | null
): Promise<void> {
	await automator.waitForSelector(S.name, 20_000);
	await automator.dismissWelcomeModalIfPresent();
	await delay(300);

	// 1. Core identity
	await automator.selectOption(S.statBlockType, "0"); // 5e
	await automator.setInputValue(S.name, creature.name);
	await automator.setInputValue(S.version, "1.0");

	if (creature.baseType) {
		await automator.selectOption(S.monsterType, creature.baseType);
	}
	if (creature.subtype) {
		await selectMultipleByText(automator, S.subType, [creature.subtype]);
	}
	if (creature.size) {
		await automator.selectOption(S.size, creature.size);
	}
	if (creature.alignment) {
		await automator.selectOption(S.alignment, creature.alignment);
	}
	if (creature.cr !== undefined) {
		await automator.selectOption(S.challengeRating, creature.cr);
	}

	// 2. Defenses, HP & Passive Perception
	if (creature.ac !== undefined) {
		await automator.setInputValue(S.armorClass, String(creature.ac));
	}
	if (creature.acNotes) {
		await automator.setInputValue(S.armorClassType, creature.acNotes);
	}

	const passiveMatch = creature.senses?.match(/passive\s+perception\s+(\d+)/i);
	if (passiveMatch?.[1] !== undefined) {
		await automator.setInputValue(S.passivePerception, passiveMatch[1]);
	}

	if (creature.hp !== undefined) {
		await automator.setInputValue(S.averageHp, String(creature.hp));
	}
	if (creature.hitDice) {
		const hd = parseHitDice(creature.hitDice);
		if (hd) {
			await automator.setInputValue(S.hpDieCount, hd.count);
			await automator.selectOption(S.hpDieValue, hd.die);
			if (hd.modifier) {
				await automator.setInputValue(S.hpModifier, hd.modifier);
			}
		}
	}

	// 3. Ability scores
	if (creature.stats) {
		await automator.setInputValue(S.str, String(creature.stats.str));
		await automator.setInputValue(S.dex, String(creature.stats.dex));
		await automator.setInputValue(S.con, String(creature.stats.con));
		await automator.setInputValue(S.int, String(creature.stats.int));
		await automator.setInputValue(S.wis, String(creature.stats.wis));
		await automator.setInputValue(S.cha, String(creature.stats.cha));
	}

	// 4. Saving throws (Select2 multi-select)
	const saveLabels = Object.keys(creature.savingThrows)
		.map((k) => SAVING_THROW_MAP[k.trim().toLowerCase()])
		.filter((v): v is string => Boolean(v));
	if (saveLabels.length > 0) {
		await selectMultipleByText(automator, S.savingThrows, saveLabels);
	}

	// 5. Damage vulnerabilities / resistances / immunities (Select2 multi-select)
	const damageLabels: string[] = [
		...creature.damageVulnerabilities.map((d) => `${d} - Vulnerability`),
		...creature.damageResistances.map((d) => `${d} - Resistance`),
		...creature.damageImmunities.map((d) => `${d} - Immunity`),
	];
	if (damageLabels.length > 0) {
		await selectMultipleByText(automator, S.damageAdjustments, damageLabels);
	}

	// 6. Condition immunities (Select2 multi-select)
	if (creature.conditionImmunities.length > 0) {
		await selectMultipleByText(
			automator,
			S.conditionImmunities,
			creature.conditionImmunities
		);
	}

	// 7. Languages note
	if (creature.languages && creature.languages !== "—") {
		await automator.setInputValue(S.languagesNote, creature.languages);
	}

    // 8. Rich-text sections (TinyMCE) — always overwrite so boilerplate text is cleared
	await setRichTextWithFallback(
		automator,
		S.traitsWysiwyg,
		S.traitsFallback,
		creature.traits.length > 0 ? featuresToHtml(creature.traits) : ""
	);

	await setRichTextWithFallback(
		automator,
		S.actionsWysiwyg,
		S.actionsFallback,
		creature.actions.length > 0 ? featuresToHtml(creature.actions) : ""
	);

	await setRichTextWithFallback(
		automator,
		S.bonusActionsWysiwyg,
		S.bonusActionsFallback,
		creature.bonusActions.length > 0
			? featuresToHtml(creature.bonusActions)
			: ""
	);

	await setRichTextWithFallback(
		automator,
		S.reactionsWysiwyg,
		S.reactionsFallback,
		creature.reactions.length > 0 ? featuresToHtml(creature.reactions) : ""
	);

	if (creature.legendaryActions.length > 0) {
		await automator.setCheckbox(S.isLegendary, true);
		await delay(300);
		await setRichTextWithFallback(
			automator,
			S.legendaryActionsWysiwyg,
			S.legendaryActionsFallback,
			featuresToHtml(creature.legendaryActions)
		);
	} else {
		await setRichTextWithFallback(
			automator,
			S.legendaryActionsWysiwyg,
			S.legendaryActionsFallback,
			""
		);
	}
    if (creature.mythicActions && creature.mythicActions.length > 0) {
		await automator.setCheckbox(S.isMythic, true);
		await delay(300);
		await setRichTextWithFallback(
			automator,
			S.mythicActionsWysiwyg,
			S.mythicActionsFallback,
			featuresToHtml(creature.mythicActions)
		);
	} else {
		await setRichTextWithFallback(
			automator,
			S.mythicActionsWysiwyg,
			S.mythicActionsFallback,
			""
		);
	}

	if (creature.lairActions && creature.lairActions.length > 0) {
		await automator.setCheckbox(S.hasLair, true);
		await delay(300);
		await setRichTextWithFallback(
			automator,
			S.lairDescriptionWysiwyg,
			S.lairDescriptionFallback,
			featuresToHtml(creature.lairActions)
		);
	} else {
		await setRichTextWithFallback(
			automator,
			S.lairDescriptionWysiwyg,
			S.lairDescriptionFallback,
			""
		);
	}
	// 9. Upload resized Avatar + Large Avatar (keeps combined request under 5 MB)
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
				maxBytes: 4 * 1024 * 1024,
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
			console.warn("[DnDBeyond Exporter] Monster image resize/upload failed:", err);
		}
	}

	// 10. Save Changes
	const saved =
		(await automator.clickElement(S.saveChanges)) ||
		(await automator.clickButtonByText("Save Changes"));
	console.log("[DnDBeyond Exporter] Clicked Monster Save Changes:", saved);

	if (tempFilesToClean.length > 0) {
		await delay(2000);
		for (const tmp of tempFilesToClean) {
			cleanupTempFile(tmp);
		}
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function setRichTextWithFallback(
	automator: DdbAutomator,
	wysiwygSelector: string,
	fallbackSelector: string,
	html: string
): Promise<void> {
	const ok = await automator.setRichText(wysiwygSelector, html);
	if (!ok) {
		await automator.setRichText(fallbackSelector, html);
	}
}

function featuresToHtml(features: NamedFeature[]): string {
	return features
		.map((f) => {
			const name = escapeHtml(f.name);
			const desc = escapeHtml(f.desc)
				.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
				.replace(/\*([^*]+)\*/g, "<em>$1</em>");
			return `<p><strong><em>${name}.</em></strong> ${desc}</p>`;
		})
		.join("\n");
}

/**
 * Matches multiple options in a Select2 <select multiple> element by case-insensitive text.
 */
async function selectMultipleByText(
	automator: DdbAutomator,
	selector: string,
	targets: string[]
): Promise<string[]> {
	return automator.evalInPage<string[]>(`(() => {
		const select = document.querySelector(${JSON.stringify(selector)});
		if (!select || !(select instanceof HTMLSelectElement)) return [];

		const wanted = ${JSON.stringify(targets.map((t) => t.trim().toLowerCase()))};
		const matchedValues = [];

		for (const option of Array.from(select.options)) {
			const text = option.text.trim().toLowerCase();
			if (wanted.includes(text)) {
				option.selected = true;
				matchedValues.push(option.value);
			}
		}

		if (matchedValues.length > 0) {
			select.dispatchEvent(new Event("input", { bubbles: true }));
			select.dispatchEvent(new Event("change", { bubbles: true }));
			if (window.jQuery) {
				window.jQuery(select).trigger("change");
			}
		}

		return matchedValues;
	})()`);
}

function parseHitDice(
	raw: string
): { count: string; die: string; modifier?: string } | null {
	const match = raw.replace(/\s+/g, "").match(/^(\d+)(d\d+)([+-]\d+)?$/i);
	if (!match) return null;
	return {
		count: match[1]!,
		die: match[2]!.toLowerCase(),
		modifier: match[3] ? match[3].replace(/^\+/, "") : undefined,
	};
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