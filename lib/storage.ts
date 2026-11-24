import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { imageLayout, outline, type Design } from "./domain";
import { RequestError } from "./security";

export const maxPhoto = 10 * 1024 * 1024;
export const maxReceipt = 5 * 1024 * 1024;
const formats: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export interface PrivateStorage {
  put(bytes: Buffer): Promise<string>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

function storageRoot() {
  const root = resolve(/*turbopackIgnore: true*/ process.env.PRIVATE_STORAGE_DIR || "private-data");
  const publicPath = relative(resolve("public"), root);
  if (!publicPath || (!publicPath.startsWith("..") && !isAbsolute(publicPath))) {
    throw new Error("Private storage must be outside public/.");
  }
  return root;
}
function filePath(key: string) {
  if (!/^[a-f0-9-]{36}$/.test(key)) throw new Error("Invalid storage key.");
  return join(/*turbopackIgnore: true*/ storageRoot(), key);
}

export const storage: PrivateStorage = {
  async put(bytes) {
    const key = randomUUID();
    await mkdir(storageRoot(), { recursive: true, mode: 0o700 });
    await writeFile(filePath(key), bytes, { mode: 0o600, flag: "wx" });
    return key;
  },
  read: key => readFile(/*turbopackIgnore: true*/ filePath(key)),
  async remove(key) {
    await unlink(filePath(key)).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
  },
};

async function fileBytes(value: FormDataEntryValue | null, maximum: number) {
  if (!(value instanceof File) || !value.size) throw new RequestError(400, "Choose a file.");
  if (value.size > maximum) throw new RequestError(413, "Upload is too large.");
  return Buffer.from(await value.arrayBuffer());
}

export async function decodePhoto(bytes: Buffer) {
  try {
    const source = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" });
    const meta = await source.metadata();
    const type = formats[meta.format ?? ""];
    if (!type || (meta.pages ?? 1) > 1) throw new Error("Unsupported format");
    const normalized = await source.rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#111111" }).jpeg({ quality: 94 }).toBuffer({ resolveWithObject: true });
    return { type, ...normalized };
  } catch {
    throw new RequestError(400, "Upload a valid JPG, PNG or WEBP photograph up to 40 megapixels.");
  }
}

export async function saveDesign(file: FormDataEntryValue | null, size: number, design: Design, track: string[]) {
  const original = await fileBytes(file, maxPhoto);
  const photo = await decodePhoto(original);
  const position = imageLayout(photo.info.width, photo.info.height, design);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1800" viewBox="0 0 160 240">
    <defs><clipPath id="pad"><path d="${outline(size)}"/></clipPath></defs>
    <g clip-path="url(#pad)">
      <path d="${outline(size)}" fill="#111111"/>
      <image href="data:image/jpeg;base64,${photo.data.toString("base64")}"
        x="${position.x - position.width / 2}" y="${position.y - position.height / 2}"
        width="${position.width}" height="${position.height}"
        transform="rotate(${design.rotation} ${position.x} ${position.y})"/>
    </g></svg>`;
  const production = await sharp(Buffer.from(svg)).png().toBuffer();
  const preview = await sharp(production).resize(400).webp({ quality: 88 }).toBuffer();
  async function put(data: Buffer) {
    const key = await storage.put(data);
    track.push(key);
    return key;
  }
  return {
    originalImageKey: await put(original),
    originalImageType: photo.type,
    previewImageKey: await put(preview),
    productionImageKey: await put(production),
  };
}

export async function receiptFile(file: FormDataEntryValue | null) {
  const bytes = await fileBytes(file, maxReceipt);
  if (bytes.subarray(0, 5).toString() === "%PDF-" && /%%EOF\s*$/.test(bytes.subarray(-1024).toString())) {
    return { bytes, type: "application/pdf" };
  }
  const { type } = await decodePhoto(bytes);
  if (type === "image/webp") throw new RequestError(400, "Choose a PDF, JPG or PNG receipt.");
  return { bytes, type };
}

export async function publicPhoto(file: FormDataEntryValue | null) {
  const photo = await decodePhoto(await fileBytes(file, maxPhoto));
  return storage.put(photo.data);
}

export async function fileResponse(key: string, type: string, download?: string) {
  return new Response(new Uint8Array(await storage.read(key)), {
    headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      ...(download ? { "Content-Disposition": `attachment; filename="${download}"` } : {}),
    },
  });
}
