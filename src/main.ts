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
import {
	fillMagicItemCreateForm,
	submitAndUploadItemImage,
} from "./mappers/itemMapper";
import { resolveVaultImagePath } from "./imageUploader";
import { fillAndSaveMonsterForm } from "./mappers/creatureMapper";

interface ExportOptions {
	unidentified?: boolean;
}

export default class DndBeyondExporterPlugin extends Plugin {
	private automator = new DdbAutomator();

	async onload(): Promise<void> {
		// 1. Right-click inside an open note's editor
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor) => {
				const content = editor.getValue();
				if (!hasStatblocks(content)) return;

				const file = this.app.workspace.getActiveFile();
				const sourcePath = file?.path ?? "";

				menu.addItem((item) => {
					item
						.setTitle("Export statblock to D&D Beyond")
						.setIcon("upload")
						.onClick(() => {
							this.exportFromMarkdown(content, sourcePath);
						});
				});

				menu.addItem((item) => {
					item
						.setTitle("Export item as Unidentified to D&D Beyond")
						.setIcon("help-circle")
						.onClick(() => {
							this.exportFromMarkdown(content, sourcePath, {
								unidentified: true,
							});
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
					item
						.setTitle("Export statblock to D&D Beyond")
						.setIcon("upload")
						.onClick(async () => {
							const content = await this.app.vault.cachedRead(file);
							this.exportFromMarkdown(content, file.path);
						});
				});

				menu.addItem((item) => {
					item
						.setTitle("Export item as Unidentified to D&D Beyond")
						.setIcon("help-circle")
						.onClick(async () => {
							const content = await this.app.vault.cachedRead(file);
							this.exportFromMarkdown(content, file.path, {
								unidentified: true,
							});
						});
				});
			})
		);

		// 3. Command Palette commands
		this.addCommand({
			id: "export-statblock-to-dndbeyond",
			name: "Export statblock to D&D Beyond",
			editorCallback: (editor: Editor) => {
				const file = this.app.workspace.getActiveFile();
				this.exportFromMarkdown(editor.getValue(), file?.path ?? "");
			},
		});

		this.addCommand({
			id: "export-statblock-unidentified-to-ddb",
			name: "Export item statblock as Unidentified to D&D Beyond",
			editorCallback: (editor: Editor, view) => {
				const content = editor.getValue();
				const sourcePath = view.file?.path ?? "";
				this.exportFromMarkdown(content, sourcePath, { unidentified: true });
			},
		});
	}

	onunload(): void {
		this.automator.close();
	}

	private exportFromMarkdown(
		markdown: string,
		sourcePath: string,
		options: ExportOptions = {}
	): void {
		const statblocks = parseStatblocks(markdown);

		if (statblocks.length === 0) {
			new Notice("No statblocks found in this note.");
			return;
		}

		// When exporting as Unidentified, only allow item statblocks
		const candidates = options.unidentified
			? statblocks.filter((sb) => sb.kind === "item")
			: statblocks;

		if (candidates.length === 0) {
			new Notice("No item statblocks found to export as Unidentified.");
			return;
		}

		// Single statblock on the page -> export immediately
		if (candidates.length === 1) {
			void this.handleExport(candidates[0]!, sourcePath, options);
			return;
		}

		// Multiple statblocks -> open picker and forward options
		new StatblockPickerModal(this.app, candidates, (chosen) => {
			void this.handleExport(chosen, sourcePath, options);
		}).open();
	}

	private async handleExport(
		statblock: ParsedStatblock,
		sourcePath: string,
		options: ExportOptions = {}
	): Promise<void> {
		console.log("[DnDBeyond Exporter] Ready to export:", statblock, options);

		try {
			await this.automator.openForStatblock(statblock);

			const imagePath = resolveVaultImagePath(
				this.app,
				statblock.image,
				sourcePath
			);

			if (statblock.kind === "item") {
				await fillMagicItemCreateForm(this.automator, statblock, options);
				await submitAndUploadItemImage(
					this.automator,
					statblock,
					imagePath,
					options
				);
				const label = options.unidentified ? " (Unidentified)" : "";
				new Notice(`Created & saved Magic Item "${statblock.name}"${label}`);
			} else {
				await fillAndSaveMonsterForm(this.automator, statblock, imagePath);
				new Notice(`Created & saved Monster "${statblock.name}"`);
			}
		} catch (err) {
			console.error("[DnDBeyond Exporter]", err);
			new Notice(`Export failed: ${(err as Error).message}`);
		}
	}
}