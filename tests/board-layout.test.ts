import { expect, it } from "vitest";
import { filterBoard, layout, tagOptions, threadColor, type Thread } from "@/lib/board-layout";

it("places unpinned cards independently of reader order and avoids a moved card", () => {
  const nodes = ["а", "б", "в", "г", "д"];
  const original = layout(nodes, []);
  expect(layout([...nodes].reverse(), [])).toEqual(original);
  const moved = { ...original.get("б")!, source: "а", revision: 31 };
  const next = layout(nodes, [moved]);
  expect(next.get("а")).toEqual(moved);
  expect(next.get("б")!.y).not.toBe(moved.y);
  expect(next.get("г")).toEqual(original.get("г"));
  expect(layout(nodes.slice(1), [moved]).has("а")).toBe(false);
});

it("combines linked evidence with published card tags and excludes unknown endpoints", () => {
  const nodes = ["a", "b", "c"].map(slug => ({slug, tags:slug === "a" ? ["#Город"] : []}));
  const records: Thread[] = [
    {source:"b",target:"c",tags:["Улика"],kind:"clue",color:"green"},
    {source:"b",tags:["Город"],kind:"note"},
    {source:"c",target:"hidden",tags:["Secret"],kind:"theory"}
  ];
  const {records: safe} = filterBoard(nodes,records,[]);
  expect([...tagOptions(nodes,safe).values()]).toEqual(["Город","Улика"]);
  expect(filterBoard(nodes,safe,["улика"]).cards).toEqual(nodes.slice(1));
  expect(filterBoard(nodes,safe,["город","улика"]).cards).toEqual(nodes);
  expect(filterBoard(nodes,safe,["город"]).records).toEqual([records[1]]);
  expect(threadColor(records[0])).toBe("green");
  expect(threadColor(records[1])).toBe("amber");
});
