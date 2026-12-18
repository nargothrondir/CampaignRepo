import { describe, expect, it } from "vitest";
import { categories } from "@/lib/templates";
import { categoryLabel } from "@/lib/ui-category";

describe("category labels", () => {
  it.each(categories)("localizes the built-in $id default", ({ id, label }) => {
    expect(categoryLabel(id, "en")).toBe(label);
    expect(categoryLabel(id, "ru", label)).toMatch(/[а-яё]/i);
  });

  it("keeps authored names and unknown ids intact", () => {
    expect(categoryLabel("npc", "ru", "Kindred")).toBe("Kindred");
    expect(categoryLabel("npc", "en", "Сородичи")).toBe("Сородичи");
    expect(categoryLabel("clan", "ru", "Characters")).toBe("Characters");
    expect(categoryLabel("clan", "ru")).toBe("clan");
    expect(categoryLabel("__proto__", "ru")).toBe("__proto__");
  });
});
