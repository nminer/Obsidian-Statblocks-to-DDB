import { App, Modal, Setting } from "obsidian";
import { ParsedStatblock } from "./parser";

export class StatblockPickerModal extends Modal {
	private selectedIndex = 0;

	constructor(
		app: App,
		private readonly statblocks: ParsedStatblock[],
		private readonly onSelect: (statblock: ParsedStatblock) => void
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl("h2", { text: "Export statblock to D&D Beyond" });
		contentEl.createEl("p", {
			text: `This note contains ${this.statblocks.length} statblocks. Choose which one to export:`,
		});

		new Setting(contentEl)
			.setName("Statblock")
			.setDesc("Select the item or creature to send to D&D Beyond Homebrew.")
			.addDropdown((dropdown) => {
				this.statblocks.forEach((sb, i) => {
					dropdown.addOption(String(i), formatOptionLabel(sb, i));
				});

				dropdown.setValue(String(this.selectedIndex));
				dropdown.onChange((value) => {
					this.selectedIndex = Number(value);
				});
			});

		new Setting(contentEl)
			.addButton((btn) =>
				btn.setButtonText("Cancel").onClick(() => {
					this.close();
				})
			)
			.addButton((btn) =>
				btn
					.setButtonText("Export to D&D Beyond")
					.setCta()
					.onClick(() => {
						const chosen = this.statblocks[this.selectedIndex];
						this.close();
						if (chosen) {
							this.onSelect(chosen);
						}
					})
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

function formatOptionLabel(sb: ParsedStatblock, position: number): string {
	const num = position + 1;

	if (sb.kind === "item") {
		const details = [sb.rarity, sb.baseType].filter(Boolean).join(" ");
		return `#${num} — ${sb.name} [Item: ${details}]`;
	}

	const crPart = sb.cr ? ` CR ${sb.cr}` : "";
	return `#${num} — ${sb.name} [Creature:${crPart} ${sb.baseType}]`;
}