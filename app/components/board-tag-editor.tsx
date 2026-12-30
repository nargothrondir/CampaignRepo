"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { cleanTag, parseTags, tagKey } from "@/lib/board-tags";
import { usePreferences } from "./ui-preferences";

type Props = { value: string; onChange: (value: string) => void; suggestions: string[] };

// The text after the last comma is part of the draft even before Enter.
// Saving the parent form and editing another field must both retain it.
export default function BoardTagEditor({ value, onChange, suggestions }: Props) {
  const split = value.lastIndexOf(",") + 1;
  return <TagFields tags={parseTags(value.slice(0, split))} pending={value.slice(split)} suggestions={suggestions}
    change={(tags, text) => onChange([...tags, text].join(","))} />;
}

// Imported page tags may contain commas and can exceed board limits. Leave
// existing array elements intact when adding a new tag or editing another field.
function append(tags: string[], text: string) {
  const known = new Set(tags.map(tagKey));
  return [...tags, ...parseTags(text).filter(tag => !known.has(tagKey(tag)))];
}

type PageProps = {value: string[]; onChange: (value: string[]) => void; suggestions: string[]};
export function PageTagEditor({ value, onChange, suggestions }: PageProps) {
  const [draft, setDraft] = useState<{value: string[]; chips: string[]; text: string}>();
  const current = draft?.value === value ? draft : undefined;
  return <TagFields page tags={current?.chips ?? value} pending={current?.text ?? ""} suggestions={suggestions}
    change={(chips, text) => {
      const next = append(chips, text);
      setDraft({value: next, chips, text});
      onChange(next);
    }} />;
}

type Fields = {page?: boolean; tags: string[]; pending: string; suggestions: string[]; change: (values: string[], pending: string) => void};
function TagFields({page, tags, pending, suggestions, change}: Fields) {
  const { t } = usePreferences();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState("");
  const [dismissed, setDismissed] = useState(false);
  const [pasteError, setPasteError] = useState(false);
  const query = tagKey(pending);
  const all = append(tags,pending);
  const invalid = !page && (all.length > 8 || all.some(tag => tag.length > 32));
  const limit = !page && tags.length >= 8;
  const options: string[] = [];
  if (!dismissed && !limit) {
    const known = new Set(tags.map(tagKey));
    for (const raw of suggestions) {
      const tag = cleanTag(raw);
      const key = tagKey(tag);
      if (!tag || tag.includes(",") || tag.length > 32 || known.has(key) || !key.includes(query)) continue;
      known.add(key);
      options.push(tag);
      if (options.length === 5) break;
    }
  }
  const index = options.indexOf(active);

  function update(chips: string[], text = "") {
    setActive("");
    setDismissed(false);
    setPasteError(false);
    change(chips, text);
  }

  function add(text: string) {
    const next = append(tags, text);
    if (!page && (next.length > 8 || next.some(tag => tag.length > 32))) {
      setPasteError(true);
      return;
    }
    update(next);
    input.current?.focus();
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      if (index >= 0 || query) add(index >= 0 ? options[index] : pending);
    } else if (event.key === "Backspace" && !pending && tags.length) {
      event.preventDefault();
      if (!event.repeat) update(tags.slice(0, -1));
    } else if (event.key === "Escape" && options.length) {
      event.stopPropagation();
      event.preventDefault();
      setDismissed(true);
      setActive("");
    } else if (options.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? index + 1 : (index <= 0 ? options.length : index) - 1;
      setActive(options[next % options.length]);
    }
  }

  return <div className="board-tag-editor">
    <label htmlFor={id}>{t("Tags", "Метки")} <span>{all.length}{!page && "/8"}</span></label>
    {!!tags.length && <div className="board-tag-chips">
      {tags.map((tag, i) => <button key={i + tagKey(tag)} type="button"
        aria-label={t(`Remove tag ${tag}`, `Удалить метку ${tag}`)}
        onClick={() => {
          update(tags.filter((_, n) => i !== n), pending);
          input.current?.focus();
        }}>
        <span>#{tag}</span><X size={14} aria-hidden />
      </button>)}
    </div>}
    <div className="board-tag-input">
      <input id={id} name="tags" type="text" autoComplete="off" role="combobox"
        aria-autocomplete="list" aria-expanded={!!options.length} aria-invalid={invalid}
        aria-controls={options.length ? id + "-options" : undefined}
        aria-activedescendant={index >= 0 ? id + "-option-" + index : undefined}
        aria-describedby={id + "-hint"} ref={input} value={pending}
        placeholder={limit ? t("Tag limit reached", "Достигнут лимит меток") : t("Find or add a tag", "Найти или добавить метку")}
        readOnly={limit && !pending} maxLength={320}
        onFocus={() => setDismissed(false)} onBlur={() => setActive("")}
        onKeyDown={keyDown}
        onChange={event => {
          const raw = event.target.value;
          const end = raw.lastIndexOf(",") + 1;
          update(end ? append(tags, raw.slice(0, end)) : tags, raw.slice(end));
        }}
        onPaste={event => {
          const text = event.clipboardData.getData("text");
          if (!/[,\r\n]/.test(text)) return;
          event.preventDefault();
          if (text.length > 1024) return setPasteError(true);
          const { selectionStart, selectionEnd } = event.currentTarget;
          add(pending.slice(0, selectionStart ?? 0) + text.replace(/[\r\n]+/g, ",") + pending.slice(selectionEnd ?? 0));
        }} />
      <button type="button" aria-label={t("Add tag", "Добавить метку")} disabled={!query || invalid}
        onClick={() => add(pending)}><Plus size={17} aria-hidden /></button>
    </div>
    <small id={id + "-hint"} aria-live="polite" className={invalid || pasteError ? "board-tag-error" : undefined}>
      {page ? (pasteError ? t("Paste a shorter list.", "Вставьте более короткий список.") :
        t("Enter or comma to add", "Enter или запятая для добавления")) : invalid || pasteError
        ? t("Use up to 8 tags of 32 characters each.", "Не больше 8 меток по 32 символа.")
        : t("Enter or comma to add · 32 characters per tag", "Enter или запятая для добавления · до 32 символов")}
    </small>
    {!!options.length && <div className="board-tag-options" role="listbox" id={id + "-options"}
      aria-label={t("Suggested tags", "Предложенные метки")}>
      {options.map((tag, i) => <button type="button" key={tagKey(tag)} role="option" tabIndex={-1}
        aria-selected={i === index} id={id + "-option-" + i}
        onMouseDown={event => event.preventDefault()} onClick={() => add(tag)}>#{tag}</button>)}
    </div>}
  </div>;
}
