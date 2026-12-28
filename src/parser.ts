import { parseYaml } from "obsidian";

export type StatblockKind = "item" | "creature";

export interface NamedFeature {
	name: string;
	desc: string;
}

export interface AbilityScores {
	str: number;
	dex: number;
	con: number;
	int: number;
	wis: number;
	cha: number;
}

export interface BaseStatblock {
	kind: StatblockKind;
	/** 0-based position in the note (useful if a note has duplicate names) */
	index: number;
	name: string;
	image?: string;
	rawYaml: string;
}

export interface ParsedItemStatblock extends BaseStatblock {
kind: "item";
	name: string;
	baseType: string;
	subtype?: string;
	rarity?: string;
	attunement: boolean;
	attunementDescription?: string;
	weight?: string;
	value?: string;
	damage?: string;
	charges?: number;
	chargeResetCondition?: string;
	chargeResetDescription?: string;
	effect?: string;
	flavor?: string;
	source?: string;
	image?: string;
    layout?: string;
	rawType: string;
	weightValue?: number;
}

export interface ParsedCreatureStatblock extends BaseStatblock {
	kind: "creature";
	size?: string;
	rawType: string;
	baseType: string;
	subtype?: string;
	alignment?: string;
	ac?: number;
	acNotes?: string;
	hp?: number;
	hitDice?: string;
	speed?: string;
	stats?: AbilityScores;
	savingThrows: Record<string, number>;
	skills: Record<string, number>;
	damageVulnerabilities: string[];
	damageResistances: string[];
	damageImmunities: string[];
	conditionImmunities: string[];
	senses?: string;
	languages?: string;
	cr?: string;
	xp?: number;
	pb?: number;
	traits: NamedFeature[];
	actions: NamedFeature[];
	bonusActions: NamedFeature[];
	reactions: NamedFeature[];
    legendaryActions: NamedFeature[];
	mythicActions?: NamedFeature[];
	lairActions?: NamedFeature[];
}

export type ParsedStatblock = ParsedItemStatblock | ParsedCreatureStatblock;

const STATBLOCK_REGEX = /```statblock\s*\r?\n([\s\S]*?)\r?\n```/gi;

/**
 * Checks quickly whether a note contains at least one ```statblock block
 * (handy for conditionally showing the right-click menu item).
 */
export function hasStatblocks(markdown: string): boolean {
	STATBLOCK_REGEX.lastIndex = 0;
	return STATBLOCK_REGEX.test(markdown);
}

/**
 * Extracts and normalizes all ```statblock code blocks in a note.
 */
export function parseStatblocks(markdown: string): ParsedStatblock[] {
	const results: ParsedStatblock[] = [];
	STATBLOCK_REGEX.lastIndex = 0;

	let match: RegExpExecArray | null;
	let index = 0;

	while ((match = STATBLOCK_REGEX.exec(markdown)) !== null) {
		const rawYaml = match[1]?.trim() ?? "";
		if (!rawYaml) continue;

		try {
			const data = parseYaml(rawYaml) as Record<string, unknown> | null;
			if (!data || typeof data !== "object") continue;

			const kind = detectKind(data);
			const parsed =
				kind === "item"
					? normalizeItem(data, index, rawYaml)
					: normalizeCreature(data, index, rawYaml);

			results.push(parsed);
			index++;
		} catch (err) {
			console.warn(
				`[DnDBeyond Exporter] Failed to parse statblock #${index}:`,
				err
			);
		}
	}

	return results;
}

// ---------------------------------------------------------------------------
// Classification & Normalizers
// ---------------------------------------------------------------------------

function detectKind(data: Record<string, unknown>): StatblockKind {
	const layout = asString(data.layout)?.toLowerCase() ?? "";
	if (layout.includes("item")) return "item";
	if (layout.includes("monster") || layout.includes("creature")) {
		return "creature";
	}

	// Fallback heuristic when `layout` is omitted
	const hasCreatureFields =
		"cr" in data ||
		"ac" in data ||
		"hp" in data ||
		"stats" in data ||
		"actions" in data;
	if (hasCreatureFields) return "creature";

	return "item";
}

function normalizeItem(
	data: Record<string, unknown>,
	index: number,
	rawYaml: string
): ParsedItemStatblock {
	const rawType = asString(data.type) ?? "Wondrous Item";
	const { base, sub } = splitParenthetical(rawType);
	const weight = asString(data.weight);
	const attunementInfo = parseAttunement(data.attunement);

	return {
		kind: "item",
		index,
		name: asString(data.name) ?? "Unnamed Item",
		image: asString(data.image),
		rawYaml,
		layout: asString(data.layout),
		rawType,
		baseType: base,
		subtype: sub,
		rarity: asString(data.rarity) ?? "Common",
		attunement: attunementInfo.attunement,
		attunementDescription: attunementInfo.attunementDescription,
		source: asString(data.source),
		weight,
		weightValue: parseLeadingNumber(weight),
		value: asString(data.value),
		damage: asString(data.damage),
		charges: asNumber(data.charges),
		chargeResetCondition: asString(
			data.chargeResetCondition ?? data.charge_reset_condition
		),
		chargeResetDescription: asString(
			data.chargeResetDescription ?? data.charge_reset_description
		),
		effect: asString(data.effect) ?? "",
		flavor: asString(data.flavor),
	};
}

function normalizeCreature(
	data: Record<string, unknown>,
	index: number,
	rawYaml: string
): ParsedCreatureStatblock {
	const rawType = asString(data.type) ?? "humanoid";
	const { base, sub } = splitParenthetical(rawType);
	const { ac, acNotes } = parseAc(data.ac);

	return {
		kind: "creature",
		index,
		name: asString(data.name) ?? "Unnamed Creature",
		image: asString(data.image),
		rawYaml,
		size: asString(data.size),
		rawType,
		baseType: base,
		subtype: sub,
		alignment: asString(data.alignment),
		ac,
		acNotes,
		hp: asNumber(data.hp),
		hitDice: asString(data.hit_dice),
		speed: asString(data.speed),
		stats: parseStats(data.stats),
		savingThrows: parseKeyBonusMap(data.saving_throws),
		skills: {
			...parseKeyBonusMap(data.skills),
			...parseKeyBonusMap(data.skillsaves),
		},
		damageVulnerabilities: asStringList(data.damage_vulnerabilities),
		damageResistances: asStringList(data.damage_resistances),
		damageImmunities: asStringList(data.damage_immunities),
		conditionImmunities: asStringList(data.condition_immunities),
		senses: asString(data.senses),
		languages: asString(data.languages),
		cr: data.cr !== undefined ? String(data.cr).trim() : undefined,
		xp: asNumber(data.xp),
		pb: asNumber(data.pb),
		traits: asFeatureList(data.traits),
		actions: asFeatureList(data.actions),
		bonusActions: asFeatureList(data.bonus_actions),
		reactions: asFeatureList(data.reactions),
		legendaryActions: asFeatureList(data.legendary_actions),
        mythicActions: parseNamedFeatures(data.mythic_actions ?? data.mythicActions),
	    lairActions: parseNamedFeatures(data.lair_actions ?? data.lairActions),
	};
}

// ---------------------------------------------------------------------------
// Field Helpers
// ---------------------------------------------------------------------------

function splitParenthetical(value: string): { base: string; sub?: string } {
	const match = value.match(/^([^(]+?)(?:\s*\(([^)]+)\))?$/);
	if (!match) return { base: value.trim() };
	return {
		base: match[1]?.trim() ?? value.trim(),
		sub: match[2]?.trim(),
	};
}

function parseAc(raw: unknown): { ac?: number; acNotes?: string } {
	if (typeof raw === "number") return { ac: raw };
	if (typeof raw === "string") {
		const match = raw.match(/^\s*(\d+)(?:\s*\(([^)]+)\))?/);
		if (match) {
			return {
					ac: Number(match[1] ?? 0),
				acNotes: match[2]?.trim(),
			};
		}
	}
	return {};
}

function parseStats(raw: unknown): AbilityScores | undefined {
	if (!Array.isArray(raw) || raw.length < 6) return undefined;
	const nums = raw.map((n) => Number(n));
	if (nums.some((n) => Number.isNaN(n))) return undefined;
	return {
		str: nums[0]!,
		dex: nums[1]!,
		con: nums[2]!,
		int: nums[3]!,
		wis: nums[4]!,
		cha: nums[5]!,
	};
}

/**
 * Handles all three Fantasy Statblocks formats:
 * - Object map: `{ Perception: "+3", Stealth: "+4" }`
 * - Array of strings: `["Stealth +4", "Perception +3"]`
 * - Array of single-key objects: `[{ Strength: 9 }, { Wisdom: 7 }]`
 */
function parseKeyBonusMap(raw: unknown): Record<string, number> {
	const out: Record<string, number> = {};
	if (!raw) return out;

	if (Array.isArray(raw)) {
		for (const entry of raw) {
			if (typeof entry === "string") {
				const match = entry.match(/^(.+?)\s*([+-]?\d+)\s*$/);
				if (match) {
					out[match[1]?.trim() ?? ""] = Number(match[2] ?? 0);
				}
			} else if (entry && typeof entry === "object") {
				for (const [k, v] of Object.entries(entry)) {
					const num = asSignedNumber(v);
					if (num !== undefined) out[k.trim()] = num;
				}
			}
		}
	} else if (typeof raw === "object") {
		for (const [k, v] of Object.entries(raw)) {
			const num = asSignedNumber(v);
			if (num !== undefined) out[k.trim()] = num;
		}
	}

	return out;
}

function asFeatureList(raw: unknown): NamedFeature[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
		.map((item) => ({
			name: asString(item.name) ?? "Unnamed",
			desc: asString(item.desc) ?? "",
		}));
}

function asStringList(raw: unknown): string[] {
	if (Array.isArray(raw)) {
		return raw.map((v) => String(v).trim()).filter(Boolean);
	}
	if (typeof raw === "string") {
		return raw
			.split(/[,;]/)
			.map((v) => v.trim())
			.filter(Boolean);
	}
	return [];
}

function parseBoolean(raw: unknown): boolean {
	if (typeof raw === "boolean") return raw;
	if (typeof raw === "string") {
		return ["yes", "true", "required", "1"].includes(raw.trim().toLowerCase());
	}
	return false;
}

function parseLeadingNumber(raw?: string): number | undefined {
	if (!raw) return undefined;
	const match = raw.match(/[\d.]+/);
	return match ? Number(match[0]) : undefined;
}

function asSignedNumber(raw: unknown): number | undefined {
	if (typeof raw === "number" && !Number.isNaN(raw)) return raw;
	if (typeof raw === "string") {
		const cleaned = raw.replace(/\s+/g, "");
		const num = Number(cleaned);
		return Number.isNaN(num) ? undefined : num;
	}
	return undefined;
}

function asNumber(raw: unknown): number | undefined {
	if (typeof raw === "number" && !Number.isNaN(raw)) return raw;
	if (typeof raw === "string") {
		const num = Number(raw.trim());
		return Number.isNaN(num) ? undefined : num;
	}
	return undefined;
}

function asString(raw: unknown): string | undefined {
	if (raw === undefined || raw === null) return undefined;
	const s = String(raw).trim();
	return s.length > 0 ? s : undefined;
}

function parseAttunement(raw: unknown): {
	attunement: boolean;
	attunementDescription?: string;
} {
	if (typeof raw === "boolean") {
		return { attunement: raw };
	}
	if (typeof raw !== "string") {
		return { attunement: false };
	}

	const text = raw.trim();
	if (!text || /^(no|false|none|-|—)$/i.test(text)) {
		return { attunement: false };
	}

	// Matches "Yes (by a spellcaster)" or "Yes by a spellcaster"
	const match = text.match(/^(?:yes|true|required)\s*\(?\s*(.+?)\s*\)?$/i);
	if (match && match[1]) {
		return {
			attunement: true,
			attunementDescription: match[1].trim(),
		};
	}

	return { attunement: true };
}

function parseNamedFeatures(raw: unknown): NamedFeature[] {
	if (!Array.isArray(raw)) return [];

	return raw
		.filter((entry): entry is Record<string, unknown> => {
			return typeof entry === "object" && entry !== null;
		})
		.map((entry) => ({
			name: String(entry.name ?? "").trim(),
			desc: String(entry.desc ?? "").trim(),
		}))
		.filter((feature) => feature.name.length > 0 || feature.desc.length > 0);
}