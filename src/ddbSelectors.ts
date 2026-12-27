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
	},
} as const;

