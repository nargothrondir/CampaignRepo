import type { Campaign } from "@/lib/types";
import type { StorageAdapter, StorageCommit, StorageDirEntry, StorageTextEntry } from "@/lib/storage";
import {
  getContent, getTextFile, getRawFile, putFile, putBase64File, deleteFile,
  listDirectory, listDirectoryTextFiles, commitFiles, ensureFile,
  listFileCommits, listRecentCommits, initializeRepo,
  clearRepositoryTreeCache,
  type CommitFile
} from "@/lib/github";

export class GitHubAdapter implements StorageAdapter {
  readonly isLocal = false;
  private observed = new Map<string, string>();

  constructor(private readonly token: string, private readonly campaign: Campaign) {}

  async getContent(filePath: string) {
    const result = await getContent(this.token, this.campaign, filePath);
    this.observed.set(filePath, result.sha);
    return result;
  }

  async getTextFile(filePath: string) {
    const result = await getTextFile(this.token, this.campaign, filePath);
    this.observed.set(filePath, result.sha);
    return result;
  }

  async getRawFile(filePath: string) {
    return getRawFile(this.token, this.campaign, filePath);
  }

  async listDirectory(dir: string): Promise<StorageDirEntry[]> {
    const entries = await listDirectory(this.token, this.campaign, dir);
    for (const entry of entries) if (entry.type === "file") this.observed.set(entry.path, entry.sha);
    return entries.map((e) => ({ name: e.name, path: e.path, sha: e.sha, type: e.type, size: e.size }));
  }

  async listDirectoryTextFiles(dir: string, extension = ".md"): Promise<StorageTextEntry[]> {
    const entries = await listDirectoryTextFiles(this.token, this.campaign, dir, extension);
    for (const entry of entries) this.observed.set(entry.path, entry.sha);
    return entries;
  }

  async putFile(filePath: string, content: string, message: string, sha?: string): Promise<{ sha: string }> {
    const result = (await putFile(this.token, this.campaign, filePath, content, message, sha ?? this.observed.get(filePath))) as any;
    if (result?.content?.sha) this.observed.set(filePath, result.content.sha);
    clearRepositoryTreeCache(this.campaign);
    return { sha: result?.content?.sha || "" };
  }

  async putBase64File(filePath: string, base64Content: string, message: string, sha?: string): Promise<{ sha: string }> {
    const result = (await putBase64File(this.token, this.campaign, filePath, base64Content, message, sha ?? this.observed.get(filePath))) as any;
    if (result?.content?.sha) this.observed.set(filePath, result.content.sha);
    clearRepositoryTreeCache(this.campaign);
    return { sha: result?.content?.sha || "" };
  }

  async deleteFile(filePath: string, message: string, sha: string): Promise<void> {
    await deleteFile(this.token, this.campaign, filePath, message, sha);
    clearRepositoryTreeCache(this.campaign);
  }

  async commitFiles(files: CommitFile[], message: string) {
    const checked = files.map(file => file.expectedSha === undefined
      ? { ...file, expectedSha: this.observed.get(file.path) } : file);
    const result = await commitFiles(this.token, this.campaign, checked, message);
    for (const file of files) this.observed.delete(file.path);
    clearRepositoryTreeCache(this.campaign);
    return result;
  }

  async ensureFile(filePath: string, content: string, message: string): Promise<void> {
    await ensureFile(this.token, this.campaign, filePath, content, message);
  }

  async listFileCommits(filePath: string, perPage = 20): Promise<StorageCommit[]> {
    const commits = await listFileCommits(this.token, this.campaign, filePath, perPage);
    return commits.map((c) => ({
      sha: c.sha,
      url: c.html_url,
      message: c.commit.message.split("\n")[0],
      author: c.commit.author.name,
      date: c.commit.author.date
    }));
  }

  async listRecentCommits(perPage = 30): Promise<StorageCommit[]> {
    const commits = await listRecentCommits(this.token, this.campaign, perPage);
    return commits.map((c) => ({
      sha: c.sha,
      url: c.html_url,
      message: c.commit.message.split("\n")[0],
      author: c.commit.author.name,
      date: c.commit.author.date
    }));
  }

  async initializeRepo(campaign: Campaign): Promise<void> {
    await initializeRepo(this.token, campaign);
  }
}
