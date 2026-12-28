# Statblock to D&D Beyond Exporter

A **desktop-only** Obsidian plugin that parses [Fantasy Statblocks](https://github.com/javalent/obsidian-statblocks) YAML blocks (`statblock` code fences) and automates creating **Magic Items** and **Monsters** in D&D Beyond Homebrew.

It drives a standalone Chrome or Microsoft Edge window via the Chrome DevTools Protocol (CDP), preserving your D&D Beyond login session between exports.

---

## Features

- **Right-click & Command Palette export:** Export from the active editor, File Explorer, or Command Palette with **Export statblock to D&D Beyond**.
- **Unidentified Magic Item export:** Use **Export item as Unidentified to D&D Beyond** to create an item with selected details concealed, including a `?`-watermarked image when an image is supplied.
- **Multi-statblock picker:** Notes with multiple statblocks open a modal so you can pick which entry to export.
- **Magic Item pipeline:**
  - Automatically clicks **Create from Scratch** and dismisses first-time/confirmation popups.
  - Selects **Base Item Type** before dependent dropdowns (**Magic Item Type**, **Base Weapon**, **Base Armor**) to satisfy D&D Beyond validation.
  - Converts Markdown `effect` and `flavor` fields into HTML for the TinyMCE editor.
  - Resizes and uploads your vault image to both `#field-avatar` and `#field-large-avatar`, then saves.
- **Monster pipeline:**
  - Fills core identity (`#field-Name`, version, type, subtype, size, alignment, CR), AC, passive perception, HP/hit dice, ability scores, and languages.
  - Populates Select2 multi-selects for saving throws, damage vulnerabilities/resistances/immunities, and condition immunities.
  - Overwrites **Traits**, **Actions**, **Bonus Actions**, **Reactions**, **Legendary Actions**, **Mythic Actions**, and **Lair** TinyMCE fields—clearing D&D Beyond's prefilled placeholder text whenever a section is empty.
  - Resizes and uploads your vault image to both `#field-avatar` and `#field-large-avatar`, then saves.
- **Automatic image resizing:** Shrinks images using an offscreen HTML5 `<canvas>` (`#field-avatar` capped at 512 px; `#field-large-avatar` resized when over approximately 4 MB) to stay under D&D Beyond's 5 MB upload cap. Temporary JPEG files are deleted after saving.

---

## Requirements

- **Obsidian Desktop** (Windows, macOS, or Linux — `isDesktopOnly: true`).
- **Google Chrome** or **Microsoft Edge** installed locally for CDP automation.
- A **D&D Beyond** account (signed in inside the automated browser window on first run).
- For building from source: **Node.js** and **Git**.

---

## Installation

### From a built plugin folder

1. Create a folder named `statblock-to-dndb` inside your vault's `.obsidian/plugins/` directory.
2. Copy `main.js`, `manifest.json`, and `styles.css` (if present) into that folder.
3. Open Obsidian → **Settings → Community plugins**, reload plugins, and enable **Statblock to D&D Beyond Exporter**.

### Building from source

```bash
git clone <your-repo-url>
cd statblock-to-dndb
npm install
npm run build
```

For active development, run `npm run dev` and optionally pair it with the Hot Reload community plugin in a test vault.

---

## Usage

1. Open or right-click a note containing one or more `statblock` YAML code fences.
2. Choose **Export statblock to D&D Beyond** from the editor menu, File Explorer menu, or Command Palette.
3. If the note has multiple statblocks, select the one you want in the picker modal.
4. On your first run, the plugin launches a standalone Chrome or Edge window using `--remote-debugging-port=9222` and a persistent profile directory at `~/.obsidian-ddb-exporter`.
5. Log in to D&D Beyond inside that window when prompted.
   Your session stays saved for future exports.
6. Wait for the plugin to fill the form, upload resized images (if an `image:` file is found in your vault), and click **Save Changes**.

To create an unidentified Magic Item, choose **Export item as Unidentified to D&D Beyond** from a note's context menu or the Command Palette command **Export item statblock as Unidentified to D&D Beyond**. Only item statblocks are eligible; if a note contains multiple items, choose one in the picker. The exported name gets an `(Unidentified)` suffix, rarity is set to Unknown (or Common if unavailable), and attunement and charges are disabled. The description shows `?` for rarity, value, attunement, and charges; effect lines with a label followed by a colon have their values replaced with `?`. Weapon damage and item weight are retained, and flavor text and unlabeled effect prose remain visible. If the statblock has an image, the uploaded avatars are watermarked with `?`.

---

## Statblock Notes

### Magic Items

```yaml
layout: 5e Item
name: Pulsing Wisp Heart
type: Wondrous Item
rarity: Uncommon
attunement: "No"
image: Wisp Heart.jpg
effect: |
  A translucent, pale-blue sphere of condensed spiritual energy.
```

- `image:` supports plain filenames (`Wisp Heart.jpg`) and wikilinks (`[[Wisp Heart.jpg]]`). Files are resolved through Obsidian's metadata cache relative to the source note.
- Standard **Base Item Type** handling maps Weapon and Armor to their subtypes; other types default to Item plus the matching **Magic Item Type** (for example, Wondrous Item, Potion, Scroll, Ring, Rod, Staff, or Wand).

### Monsters

Parsed with standard Fantasy Statblocks YAML fields:

- `name`
- `size`
- `type` and subtype
- `alignment`
- `CR`
- `AC`
- `HP` and hit dice
- Ability scores
- Saving throws
- Damage and condition adjustments
- Languages
- Traits
- Actions
- Bonus actions
- Reactions
- Legendary actions
- Mythic actions
- Lair actions

Empty sections are intentionally cleared so D&D Beyond's default template text is not saved onto your monster.

---

## Project Structure

~~~text
main.ts                        # Plugin entry point, menus, Command Palette, export orchestration
src/
  parser.ts                    # Parses statblock YAML into item or creature models
  pickerModal.ts               # Modal to select a statblock when a note has multiple
  ddbAutomator.ts              # Chrome/Edge CDP connection, navigation, form & TinyMCE helpers
  ddbSelectors.ts              # CSS selectors for D&D Beyond Magic Item and Monster forms
  imageUploader.ts             # Vault path resolution & offscreen <canvas> image resizer
  mappers/
    itemMapper.ts              # Magic Item form filler, image uploader, and save logic
    creatureMapper.ts          # Monster form filler, Select2 multi-selects, boilerplate clearing
~~~

---

## Troubleshooting

### Image not found in vault

Obsidian console: `Ctrl+Shift+I` on Windows/Linux or `Cmd+Option+I` on macOS.

Confirm that the image file exists inside the vault and matches the exact filename in the statblock's `image:` field, including its spelling and extension.

### D&D Beyond 500 Internal Server Error on save

This is usually caused by a multipart upload exceeding the 5 MB limit or submitting before image processing finishes.

- Verify that resized temporary files are being generated in `src/imageUploader.ts`.
- Increase the post-upload delay in the mapper if your connection is slow.

### Browser won't connect or login prompt loops

Close any stray Chrome or Edge window using port `9222`, then re-run the export.

Session cookies are stored in `~/.obsidian-ddb-exporter`.

### Transparent PNG backgrounds turn black

The canvas resizer exports temporary files as JPEG (`image/jpeg`), which does not preserve alpha transparency.

Switch the output format to PNG if you need transparent avatars.
