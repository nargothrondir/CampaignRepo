import sharp from "sharp";
import { isNotFoundError, type StorageAdapter } from "./storage";

export async function playerMediaPaths(storage: StorageAdapter): Promise<Set<string>> {
  const result = new Set<string>();
  let text: string;
  try {
    ({ text } = await storage.getTextFile("wiki/media/media.json"));
  } catch (err) {
    if (isNotFoundError(err)) return result;
    throw err;
  }
  const grants = JSON.parse(text) as Record<string, { playerVisible?: boolean; publishedSha?: string }>;
  for (const [path, grant] of Object.entries(grants)) {
    if (grant?.playerVisible !== true || !grant.publishedSha || !path.startsWith("wiki/media/") || path === "wiki/media/media.json") continue;
    try {
      const file = await storage.getContent(path);
      if (file.type === "file" && file.sha === grant.publishedSha) result.add(path);
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  }
  return result;
}

export async function validUpload(name: string, base64: string) {
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length || bytes.length > 8 * 1024 * 1024 || bytes.toString("base64") !== base64) return false;
  const ext = name.split(".").pop()?.toLowerCase();
  const starts = (s: string, i = 0) => bytes.subarray(i, i + s.length).toString("latin1") === s;
  switch (ext) {
    case "pdf": return starts("%PDF-");
    case "wav": return starts("RIFF") && starts("WAVE", 8);
    case "ogg": return starts("OggS");
    case "mp3": return starts("ID3") || (bytes[0] === 255 && (bytes[1] & 224) === 224);
    case "m4a": return starts("ftyp", 4);
    case "flac": return starts("fLaC");
    case "png": case "gif": case "jpg": case "jpeg": case "webp":
      try {
        const image = await sharp(bytes, { limitInputPixels: 24000000 }).metadata();
        return image.format === (ext === "jpg" ? "jpeg" : ext) && image.width * image.height * (image.pages || 1) <= 24000000;
      } catch { return false; }
    default: return false;
  }
}
