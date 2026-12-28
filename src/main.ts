import {
	Editor,
	MarkdownView,
	Menu,
	Notice,
	Plugin,
	TAbstractFile,
	TFile,
} from "obsidian";
import { DdbAutomator } from "./ddbAutomator";
import { hasStatblocks, parseStatblocks, ParsedStatblock } from "./parser";
import { StatblockPickerModal } from "./pickerModal";
import { fillMagicItemCreateForm } from "./mappers/itemMapper";
import { submitAndUploadItemImage } from "./mappers/itemMapper";
import { resolveVaultImagePath } from "./imageUploader";
import { fillAndSaveMonsterForm } from "./mappers/creatureMapper";

export default class DndBeyondExporterPlugin extends Plugin {
	private automator = new DdbAutomator();

	async onload(): Promise<void> {
		// 1. Right-click inside an open note's editor
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor) => {
				if (!hasStatblocks(editor.getValue())) return;

				menu.addItem((item) => {
					item.setTitle("Export statblock to D&D Beyond")
						.setIcon("upload")
						.onClick(() => {
							const file = this.app.workspace.getActiveFile();
							this.exportFromMarkdown(editor.getValue(), file?.path ?? "");
						});
				});
			})
		);

		// 2. Right-click on a note in the File Explorer or tab bar
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
				if (!(file instanceof TFile) || file.extension !== "md") return;

				// If the file is already open in the active view, we can check synchronously
				const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (
					activeView?.file?.path === file.path &&
					!hasStatblocks(activeView.editor.getValue())
				) {
					return;
				}

				menu.addItem((item) => {
					item.setTitle("Export statblock to D&D Beyond")
						.setIcon("upload")
						.onClick(async () => {
							const content = await this.app.vault.cachedRead(file);
							this.exportFromMarkdown(content, file.path);
						});
				});
			})
		);

		// 3. Optional Command Palette command
		this.addCommand({
			id: "export-statblock-to-dndbeyond",
			name: "Export statblock to D&D Beyond",
			editorCallback: (editor: Editor) => {
				const file = this.app.workspace.getActiveFile();
				this.exportFromMarkdown(editor.getValue(), file?.path ?? "");
			},
		});
	}

	onunload(): void {
		this.automator.close();
	}

	private exportFromMarkdown(markdown: string): void {
		const statblocks = parseStatblocks(markdown);

		if (statblocks.length === 0) {
			new Notice("No statblocks found in this note.");
			return;
		}

		if (statblocks.length === 1) {
			this.handleExport(statblocks[0]);
			return;
		}

		new StatblockPickerModal(this.app, statblocks, (chosen) => {
			this.handleExport(chosen);
		}).open();
	}

	private exportFromMarkdown(markdown: string, sourcePath: string): void {
		const statblocks = parseStatblocks(markdown);

		if (statblocks.length === 0) {
			new Notice("No statblocks found in this note.");
			return;
		}

		if (statblocks.length === 1) {
			this.handleExport(statblocks[0], sourcePath);
			return;
		}

		new StatblockPickerModal(this.app, statblocks, (chosen) => {
			this.handleExport(chosen, sourcePath);
		}).open();
	}

private async handleExport(
		statblock: ParsedStatblock,
		sourcePath: string
	): Promise<void> {
		console.log("[DnDBeyond Exporter] Ready to export:", statblock);

		try {
			await this.automator.openForStatblock(statblock);

			const imagePath = resolveVaultImagePath(
				this.app,
				statblock.image,
				sourcePath
			);

			if (statblock.kind === "item") {
				await fillMagicItemCreateForm(this.automator, statblock);
				await submitAndUploadItemImage(this.automator, statblock, imagePath);
				new Notice(`Created & saved Magic Item "${statblock.name}"`);
			} else {
				await fillAndSaveMonsterForm(this.automator, statblock, imagePath);
				new Notice(`Created & saved Monster "${statblock.name}"`);
			}
		} catch (err) {
			console.error("[DnDBeyond Exporter]", err);
			new Notice(`Export failed: ${(err as Error).message}`);
		}
	}s
}