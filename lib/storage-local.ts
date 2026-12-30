import fs from "node:fs/promises";
import { checkedPath } from "@/lib/local-path";
import { commitLocal, contentHash, readVersion } from "@/lib/local-write";
import nodePath from "node:path";

import type { Campaign, GameType } from "@/lib/types";
import type { StorageAdapter, StorageChange, StorageCommit, StorageDirEntry, StorageTextEntry } from "@/lib/storage";
import { StorageError } from "@/lib/storage";
import { campaignYaml, repoReadme, starterPages, templateDirName } from "@/lib/templates";
import { packFor } from "@/lib/template-packs";
import { serializePage } from "@/lib/markdown";
function mimeFromPath(p: string): string | undefined {
  const ext = nodePath.extname(p).toLowerCase();
  const map: Record<string, string> = {
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
    ".pdf": "application/pdf", ".mp3": "audio/mpeg", ".wav": "audio/wav",
    ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".flac": "audio/flac",
    ".md": "text/markdown", ".json": "application/json",
    ".yaml": "application/yaml", ".txt": "text/plain"
  };
  return map[ext];
}

// Preserve directory order without opening a campaign's entire media library at once.
async function mapFiles<T, R>(items: T[], read: (item: T) => Promise<R>) {
  const output: R[] = [];
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      output[index] = await read(items[index]);
    }
  }
  await Promise.all(Array.from({length: Math.min(8, items.length)}, worker));
  return output;
}

export class LocalFolderAdapter implements StorageAdapter {
  readonly isLocal = true;
  private readonly observed = new Map<string, string>();

  private async read<T>(work: () => Promise<T>) {
    const version = readVersion(this.basePath, this.campaignId);
    const result = await work();
    if (version !== readVersion(this.basePath, this.campaignId)) {
      throw new StorageError("Campaign changed during read. Retry.", 503);
    }
    return result;
  }

  private remember(filePath: string, content: string | Buffer) {
    const sha = contentHash(content);
    this.observed.set(filePath, sha);
    return sha;
  }

  constructor(private readonly basePath: string, private readonly campaignId?: number) {}

  private resolve(filePath: string): string {
    return checkedPath(this.basePath, filePath);
  }

  async getContent(filePath: string): Promise<{ content: string; sha: string; type: string }> {
    return this.read(async () => {
      const full = this.resolve(filePath);
      try {
        const stat = await fs.stat(full);
        if (stat.isDirectory()) return { content: "", sha: "", type: "dir" };
        const bytes = await fs.readFile(full);
        return { content: bytes.toString("base64"), sha: this.remember(filePath, bytes), type: "file" };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new StorageError(`Not found: ${filePath}`, 404);
        throw e;
      }
    });
  }

  async getTextFile(filePath: string): Promise<{ sha: string; text: string }> {
    return this.read(async () => {
      const full = this.resolve(filePath);
      try {
        const raw = await fs.readFile(full);
        return { sha: this.remember(filePath, raw), text: raw.toString("utf8") };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new StorageError(`Not found: ${filePath}`, 404);
        throw e;
      }
    });
  }

  async getRawFile(filePath: string, maxBytes?: number): Promise<{ bytes: ArrayBuffer; contentType?: string }> {
    return this.read(async () => {
      const full = this.resolve(filePath);
      try {
        if (maxBytes !== undefined && (await fs.stat(full)).size > maxBytes) throw new RangeError("File exceeds byte budget");
        const buffer = await fs.readFile(full);
        const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
        return { bytes, contentType: mimeFromPath(filePath) };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new StorageError(`Not found: ${filePath}`, 404);
        throw e;
      }
    });
  }

  async listDirectory(dir: string, includeHashes = true): Promise<StorageDirEntry[]> {
    return this.read(async () => {
      const full = this.resolve(dir);
      try {
        const entries = (await fs.readdir(full, { withFileTypes: true })).filter(e => !e.name.startsWith(".campaignrepo-tmp-"));
        return mapFiles(entries, async (entry) => {
          const entryPath = `${dir}/${entry.name}`;
          const checked = this.resolve(entryPath);
          if (entry.isDirectory()) return { name: entry.name, path: entryPath, sha: "", type: "dir" };
          if (!includeHashes) {
            const stat = await fs.stat(checked);
            return {name: entry.name, path: entryPath, sha: "", type: "file", size:stat.size};
          }
          try {
            const bytes = await fs.readFile(checked);
            return { name: entry.name, path: entryPath, sha: this.remember(entryPath, bytes), type: "file", size: bytes.length };
          } catch {
            return { name: entry.name, path: entryPath, sha: "", type: "file" };
          }
        });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw e;
      }
    });
  }

  async listDirectoryTextFiles(dir: string, extension = ".md"): Promise<StorageTextEntry[]> {
    return this.read(async () => {
      const full = this.resolve(dir);
      try {
        const entries = (await fs.readdir(full, { withFileTypes: true })).filter(e => !e.name.startsWith(".campaignrepo-tmp-"));
        return mapFiles(entries.filter(e => e.name.endsWith(extension) && !e.isDirectory()), async (entry) => {
          const filePath = `${dir}/${entry.name}`;
          const checked = this.resolve(filePath);
          try {
            const text = await fs.readFile(checked, "utf-8");
            return { name: entry.name, path: filePath, sha: this.remember(filePath, text), text };
          } catch {
            return { name: entry.name, path: filePath, sha: "", text: null };
          }
        });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw e;
      }
    });
  }

  async putFile(filePath: string, content: string, message: string, sha?: string, operationId?: string) {
    await this.commitFiles([{ path: filePath, content, expectedSha: sha }], message, operationId);
    return { sha: contentHash(content) };
  }

  async putBase64File(filePath: string, content: string, message: string, sha?: string, operationId?: string) {
    await this.commitFiles([{ path: filePath, content, encoding: "base64", expectedSha: sha }], message, operationId);
    return { sha: contentHash(Buffer.from(content, "base64")) };
  }

  async deleteFile(filePath: string, message: string, sha: string, operationId?: string) {
    await this.commitFiles([{ path: filePath, delete: true, expectedSha: sha }], message, operationId);
  }

  async commitFiles(files: StorageChange[], _message: string, operationId?: string) {
    if (!files.length) return null;
    await commitLocal(this.basePath, this.campaignId, files, this.observed, operationId);
    return { commit: operationId || "local", files: files.length };
  }

  async ensureFile(filePath: string, content: string, message: string) {
    try {
      await fs.access(this.resolve(filePath));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await this.commitFiles([{path:filePath, content, expectedSha:null}], message);
    }
  }

  async listFileCommits(_filePath: string, _perPage?: number): Promise<StorageCommit[]> {
    return [];
  }

  async listRecentCommits(_perPage?: number): Promise<StorageCommit[]> {
    return [];
  }

  async initializeRepo(campaign: Campaign): Promise<void> {
    await this.ensureFile("README.md", repoReadme(campaign.name, campaign.gameType), "");
    await this.ensureFile("wiki/campaign.yaml", campaignYaml(campaign.name, campaign.gameType as GameType), "");
    await this.ensureFile("wiki/pages/.gitkeep", "", "");
    await this.ensureFile("wiki/search/index.json", "[]\n", "");
    await this.ensureFile("wiki/media/.gitkeep", "", "");
    await this.ensureFile("wiki/media/media.json", "{}\n", "");
    await this.ensureFile("wiki/imports/characters/.gitkeep", "", "");
    for (const def of packFor(campaign.gameType)) {
      await this.ensureFile(
        `wiki/templates/${templateDirName(campaign.gameType)}/${def.slug}.md`,
        serializePage(def.frontmatter, def.body),
        ""
      );
    }
    for (const page of starterPages(campaign.name)) {
      await this.ensureFile(
        `wiki/pages/${page.slug}.md`,
        serializePage(page.frontmatter, page.body),
        ""
      );
    }
  }
}
