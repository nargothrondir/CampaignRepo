// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BoardTagEditor, { PageTagEditor } from "@/app/components/board-tag-editor";
import { UiProvider } from "@/app/components/ui-preferences";
import { cleanTag, parseTags, tagKey } from "@/lib/board-tags";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

it("matches hashtags across Cyrillic, case, spacing and NFC while keeping the first spelling", () => {
  expect(cleanTag(" ## #Ночная  улица ")).toBe("Ночная улица");
  expect(tagKey(" #ЛЕВ ")).toBe("лев");
  expect(parseTags(" #Свет, свет, e\u0301, É, e, , #,Ключ")).toEqual(["Свет", "é", "e", "Ключ"]);
});

let root: Root;
let host: HTMLElement;
let input: HTMLInputElement;
let draft: string;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function Form({ suggestions }: { suggestions: string[] }) {
  const [value, onChange] = useState("");
  draft = value;
  return createElement(BoardTagEditor, { value, onChange, suggestions });
}

function render(suggestions: string[] = []) {
  act(() => root.render(createElement(UiProvider, {
    locale: "ru", appearance: "light", children: createElement(Form, { suggestions })
  })));
  input = host.querySelector("input[name=tags]")!;
  act(() => input.focus());
}

function fill(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function key(key: string) {
  act(() => { input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

function paste(text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
  act(() => { input.dispatchEvent(event); });
}

it("includes a pending final tag on submit and supports controlled keyboard and pointer edits", () => {
  render();
  fill("Полночь, тест");
  expect(parseTags(draft)).toEqual(["Полночь", "тест"]);
  key("Enter");
  fill("#тест");
  key(",");
  expect(draft).toBe("Полночь,тест,");
  key("Backspace");
  fill("Новый");
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Удалить метку Полночь"]')!.click());
  expect(document.activeElement).toBe(input);
  expect(draft).toBe("Новый");
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Добавить метку"]')!.click());
  expect(draft).toBe("Новый,");
});

it("immediately drops revoked suggestions including the active keyboard choice", () => {
  render(["Ключ", "ключ", "Книга"]);
  fill("к");
  expect(host.querySelectorAll('[role="option"]')).toHaveLength(2);
  key("ArrowDown");
  expect(document.getElementById(input.getAttribute("aria-activedescendant")!)?.textContent).toBe("#Ключ");
  render(["Книга"]);
  expect(host.textContent).not.toContain("Ключ");
  expect(input.hasAttribute("aria-activedescendant")).toBe(false);
  key("ArrowDown");
  key("Enter");
  expect(draft).toBe("Книга,");
  expect(input.getAttribute("aria-expanded")).toBe("false");
});

it("accepts multiline tags and rejects an oversized paste without dropping the old draft", () => {
  render();
  paste("one\r\ntwo, #TWO, Three");
  expect(draft).toBe("one,two,Three,");
  paste("four,five,six,seven,eight,nine");
  expect(draft).toBe("one,two,Three,");
  expect(host.querySelector(".board-tag-error")).toBeTruthy();
  fill("ф".repeat(33));
  expect(input.getAttribute("aria-invalid")).toBe("true");
  fill("ф".repeat(32));
  key("Enter");
  paste("5,6,7,8");
  expect(parseTags(draft)).toHaveLength(8);
  expect(input.readOnly).toBe(true);
  key("Backspace");
  expect(input.readOnly).toBe(false);
});

it("preserves legacy page tags with commas while accepting multiple new tags and the final partial input", () => {
  const legacy = ["old, name", "#Another", "x".repeat(40), ...Array.from("abcdefg")];
  let saved = legacy;
  function PageForm() {
    const [value, onChange] = useState(legacy);
    saved = value;
    return createElement(PageTagEditor, {value, onChange, suggestions: ["Двор"]});
  }
  act(() => root.render(createElement(UiProvider, {
    locale: "ru", appearance: "light", children: createElement(PageForm)
  })));
  input = host.querySelector("input[name=tags]")!;
  fill("Свидетель");
  key("Enter");
  fill("another, место");
  expect(saved).toEqual([...legacy, "Свидетель", "место"]);
  key("Enter");
  expect(host.querySelectorAll(".board-tag-chips button")).toHaveLength(legacy.length + 2);
});
