export const DDB_SELECTORS = {
	magicItem: {
		name: "#field-name",
		version: "#field-version",
		rarity: "#field-rarity",
		itemBaseType: "#field-item-base-type", // e.g. Item, Weapon, Armor
		magicItemType: "#field-type", // e.g. Wondrous Item, Potion, Scroll, Weapon, Armor
		baseArmor: "#field-base-armor",
		dexModifier: "#field-dexterity-modifier",
		strRequirement: "#field-strength-requirement",
		stealthCheck: "#field-stealth-check",
		baseWeapon: "#field-base-weapon",
		requiresAttunement: "#field-requires-attunement",
		attunementDescription: "#field-attunement-description",
		descriptionWysiwyg: "#field-item-description-wysiwyg",
		descriptionFallback: "#field-item-description",

		// Create submit & post-create edit page
		createSubmit: 'button[type="submit"], input[type="submit"]',
		avatarFileInput: "#field-avatar",
		largeAvatarFileInput: "#field-large-avatar",
		saveChangesSubmit: 'button[type="submit"], input[type="submit"]',

        // Post-create edit page (under Additional Information)
		hasCharges: "#field-has-charges",
		numberOfCharges: "#field-number-of-charges",
		chargeResetCondition: "#field-charge-reset-condition",
		chargeResetDescription: "#field-charge-reset-description",
		weight: "#field-weight",
	},
	monster: {
		statBlockType: "#field-stat-block-type", // "0" = 5e, "1" = 5.5e
		name: "#field-Name", // capital N
		version: "#field-version",
		monsterType: "#field-monster-type",
		subType: "#field-monster-sub-type",
		size: "#field-size",
		alignment: "#field-alignment",
		challengeRating: "#field-challenge-rating",

		armorClass: "#field-armor-class",
		armorClassType: "#field-armor-class-type",
		initiativeBonus: "#field-initiative-bonus",
		passivePerception: "#field-passive-perception",

		averageHp: "#field-average-hit-points",
		hpDieCount: "#field-hit-points-die-count",
		hpDieValue: "#field-hit-points-die-value",
		hpModifier: "#field-hit-points-modifier",

		str: "#field-strength",
		dex: "#field-dexterity",
		con: "#field-constitution",
		int: "#field-intelligence",
		wis: "#field-wisdom",
		cha: "#field-charisma",

		savingThrows: "#field-monster-saving-throw",
		damageAdjustments: "#field-damage-adjustment",
		conditionImmunities: "#field-condition-immunity",
		languagesNote: "#field-languages-note",

		traitsWysiwyg: "#field-special-traits-description-wysiwyg",
		traitsFallback: "#field-special-traits-description",
		actionsWysiwyg: "#field-actions-description-wysiwyg",
		actionsFallback: "#field-actions-description",
		bonusActionsWysiwyg: "#field-bonus-actions-description-wysiwyg",
		bonusActionsFallback: "#field-bonus-actions-description",
		reactionsWysiwyg: "#field-reactions-description-wysiwyg",
		reactionsFallback: "#field-reactions-description",

		isLegendary: "#field-is-legendary",
		legendaryActionsWysiwyg: "#field-legendary-actions-description-wysiwyg",
		legendaryActionsFallback: "#field-legendary-actions-description",

		avatarFileInput: "#field-avatar",
		largeAvatarFileInput: "#field-large-avatar",
		saveChanges: "#save-changes",

        isMythic: "#field-is-mythic",
		mythicActionsWysiwyg: "#field-mythic-actions-description-wysiwyg",
		mythicActionsFallback: "#field-mythic-actions-description",

		hasLair: "#field-has-lair",
		lairChallengeRating: "#field-lair-challenge-rating", // Note: options are XP values (e.g. "10", "450", "5000")
		lairDescriptionWysiwyg: "#field-lair-description-wysiwyg",
		lairDescriptionFallback: "#field-lair-description",
	},
} as const;