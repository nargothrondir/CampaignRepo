import { describe, expect, it } from "vitest";
import { parsePage, stripGmBlocks } from "@/lib/markdown";
import { projectPlayerPages } from "@/lib/player-pages";

describe("publication", () => {
  it("accepts only explicit approval, and keeps only visible endpoints and permitted media", () => {
    const body = [
      "---", "visibility: players", "approvalStatus: approved", "name: Ночь",
      "keyLinks: [Private, Contact]", "hiddenExtra: Private", "parent: Private",
      "relationships:", "  - {type: ally, target: Contact}",
      "  - {type: enemy, target: Private}", "  - {type: Private, target: Contact, hidden: true}",
      "---", "Visit [[Contact]]. ![[Private]]", "![Safe](/wiki/media/a.png)",
      "![Private](/wiki/media/private.png)", ":::gm Private :::"
    ].join("\n");
    const pages = projectPlayerPages([
      parsePage("main", body, "Private", true),
      parsePage("Private", "---\nvisibility: players\n---\nSecret", "", true),
      parsePage("Contact", "---\nvisibility: players\napprovalStatus: approved\n---\nHi", "", true)
    ], undefined, new Set(["wiki/media/a.png"]));
    expect(pages.map(p => p.slug)).toEqual(["main", "Contact"]);
    expect(pages[0].frontmatter.relationships).toEqual([{ type: "ally", target: "Contact" }]);
    expect(pages[0].content).toContain("a.png");
    expect(JSON.stringify(pages)).not.toMatch(/Private|Secret|hiddenExtra/i);
  });

  it("keeps nested, malformed and unfinished secret blocks private", () => {
    const groups = new Set(["Council"]);
    expect(stripGmBlocks('Hi:::gm :::secret group="Council"inner::: outer:::!', groups)).toBe("Hi!");
    expect(stripGmBlocks('Hi:::secret group="Council"OK:::!', groups)).toBe("HiOK!");
    expect(stripGmBlocks("Hi:::secret invalid", groups)).toBe("Hi");
    expect(stripGmBlocks("Hi:::gm hidden", groups)).toBe("Hi");
  });

  it("reads YAML with CRLF and BOM, without inferring alternate languages", () => {
    expect(parsePage("x", "\uFEFF---\r\nname: Граф\r\n---\r\nBody").frontmatter.name).toBe("Граф");
    expect(parsePage("x", "---custom\nname: Wrong\n---\nHello").frontmatter.name).toBe("x");
    expect(() => parsePage("x", "---\nname: A")).toThrow("Unterminated");
  });
});

describe("masked identities", () => {
  const id = "person-3f60478b-22c0-41f3-bf46-d3995a460aea";
  const source = parsePage("secret-slug", [
    "---", "name: Альбрехт", "aliases: [Князь]", "tags: [Носферату]",
    "visibility: players", "approvalStatus: approved", "playerName: Тень",
    "playerDescription: У моста", "playerId: " + id, "cover: wiki/media/secret.jpg",
    "---", "secret motives"
  ].join("\n"));
  it("projects every wiki spelling and custom label without publishing the source address or media name", () => {
    const links = ["secret-slug", "Альбрехт", "Князь", "Тень", id];
    const related = parsePage("location", [
      "---", "name: Мост", "visibility: players", "approvalStatus: approved",
      "summary: '[[Князь|Альбрехт]]'", "---",
      ...links.map(key => `[[${key}|Альбрехт]]`)
    ].join("\n"));
    const pages = projectPlayerPages([source, related], undefined, new Set(["wiki/media/secret.jpg"]));
    expect(JSON.stringify(pages)).not.toMatch(/secret|Альбрехт|Князь|Носферату/);
    expect(pages[0].frontmatter).toMatchObject({ name: "Тень", summary: "У моста", cover: `~portrait/${id}.jpg` });
    expect(pages[1].content.trim().split("\n")).toEqual(links.map(() => `[[${id}|Тень]]`));
    expect(projectPlayerPages([source])[0].frontmatter.cover).toBeUndefined();
  });
  it("fails closed for missing or ambiguous public IDs", () => {
    expect(projectPlayerPages([{...source, frontmatter: {...source.frontmatter, playerId: undefined}}])).toEqual([]);
    expect(() => projectPlayerPages([source, {...source, slug: "other"}])).toThrow("Ambiguous");
  });
});
