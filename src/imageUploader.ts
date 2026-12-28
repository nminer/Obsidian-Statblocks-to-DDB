import { App, FileSystemAdapter, TFile } from "obsidian";

/**
 * Resolves a vault image reference (e.g. "Blood-Drinker.png" or "[[Blood-Drinker.png]]")
 * to an absolute filesystem path for CDP file upload.
 */
export function resolveVaultImagePath(
	app: App,
	rawImageRef: string | undefined,
	sourceNotePath: string
): string | null {
	if (!rawImageRef) return null;

	// Strip optional wikilink brackets and display alias
	const cleaned = rawImageRef
		.replace(/^!\[\[/, "")
		.replace(/^\[\[/, "")
		.replace(/\]\]$/, "")
		.split("|")[0]?.trim() ?? "";

	if (!cleaned) return null;

	const file = app.metadataCache.getFirstLinkpathDest(cleaned, sourceNotePath);
	if (!(file instanceof TFile)) {
		console.warn(`[DnDBeyond Exporter] Image not found in vault: "${cleaned}"`);
		return null;
	}

	const adapter = app.vault.adapter;
	if (!(adapter instanceof FileSystemAdapter)) {
		console.warn("[DnDBeyond Exporter] Vault adapter is not a FileSystemAdapter.");
		return null;
	}

	return adapter.getFullPath(file.path);
}

export interface ResizeOptions {
	/** Maximum width or height in pixels (preserves aspect ratio) */
	maxDimension?: number;
	/** JPEG quality from 0 to 1 */
	quality?: number;
	/** Returns the original path unchanged when already below maxBytes (skipped if watermarkText is set) */
	maxBytes?: number;
	/** Optional text watermark drawn centered over the image (e.g. "?") */
	watermarkText?: string;
}

/**
 * Resizes an image using an offscreen <canvas>, optionally draws a watermark,
 * writes a temporary JPEG file, and returns its absolute path.
 * Call cleanupTempFile() after uploading.
 */
export async function createResizedImageTempFile(
	absoluteImagePath: string,
	options: ResizeOptions = {}
): Promise<{ path: string; isTemp: boolean }> {
	const {
		maxDimension = 512,
		quality = 0.85,
		maxBytes = 0,
		watermarkText,
	} = options;

	const req = (window as unknown as {
		require?: (mod: string) => Record<string, unknown>;
	}).require;
	if (!req) {
		return { path: absoluteImagePath, isTemp: false };
	}

	const fs = req("fs") as {
		statSync(p: string): { size: number };
		readFileSync(p: string): Buffer;
		writeFileSync(p: string, data: Buffer): void;
	};
	const os = req("os") as { tmpdir(): string };
	const path = req("path") as {
		join(...parts: string[]): string;
		extname(p: string): string;
	};

	// Only skip re-encoding when no watermark is requested
	if (
		!watermarkText &&
		maxBytes > 0 &&
		fs.statSync(absoluteImagePath).size <= maxBytes
	) {
		return { path: absoluteImagePath, isTemp: false };
	}

	const ext = path.extname(absoluteImagePath).toLowerCase();
	const mimeMap: Record<string, string> = {
		".jpg": "image/jpeg",
		".jpeg": "image/jpeg",
		".png": "image/png",
		".webp": "image/webp",
		".gif": "image/gif",
	};
	const mime = mimeMap[ext] ?? "image/png";

	const buffer = fs.readFileSync(absoluteImagePath);
	const dataUrl = `data:${mime};base64,${buffer.toString("base64")}`;

	const img = await loadImage(dataUrl);
	const { width, height } = fitInside(img.naturalWidth, img.naturalHeight, maxDimension);

	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;

	const ctx = canvas.getContext("2d");
	if (!ctx) {
		return { path: absoluteImagePath, isTemp: false };
	}

	ctx.drawImage(img, 0, 0, width, height);

	if (watermarkText) {
		drawWatermark(ctx, width, height, watermarkText);
	}

	const outDataUrl = canvas.toDataURL("image/jpeg", quality);
	const base64Data = outDataUrl.replace(/^data:image\/jpeg;base64,/, "");
	const tempPath = path.join(
		os.tmpdir(),
		`ddb-upload-${Date.now()}-${Math.round(Math.random() * 1e5)}.jpg`
	);

	fs.writeFileSync(tempPath, Buffer.from(base64Data, "base64"));
	return { path: tempPath, isTemp: true };
}

export function cleanupTempFile(filePath: string): void {
	try {
		const req = (window as unknown as {
			require?: (mod: string) => Record<string, unknown>;
		}).require;
		if (!req) return;
		const fs = req("fs") as {
			existsSync(p: string): boolean;
			unlinkSync(p: string): void;
		};
		if (fs.existsSync(filePath)) {
			fs.unlinkSync(filePath);
		}
	} catch {
		// Ignore cleanup errors
	}
}

function drawWatermark(
	ctx: CanvasRenderingContext2D,
	width: number,
	height: number,
	text: string
): void {
	const fontSize = Math.round(Math.min(width, height) * 0.65);

	ctx.save();
	ctx.font = `bold ${fontSize}px sans-serif`;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";

	const x = width / 2;
	const y = height / 2;

	// Dark outline so the "?" stays readable on light backgrounds
	ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.06));
	ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
	ctx.strokeText(text, x, y);

	// Translucent white fill
	ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
	ctx.fillText(text, x, y);
	ctx.restore();
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error("Failed to decode image for resizing."));
		img.src = src;
	});
}

function fitInside(
	width: number,
	height: number,
	maxDimension: number
): { width: number; height: number } {
	if (width <= maxDimension && height <= maxDimension) {
		return { width, height };
	}
	const ratio = Math.min(maxDimension / width, maxDimension / height);
	return {
		width: Math.max(1, Math.round(width * ratio)),
		height: Math.max(1, Math.round(height * ratio)),
	};
}