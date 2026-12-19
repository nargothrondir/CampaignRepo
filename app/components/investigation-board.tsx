"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Eye, History, Link2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { CampaignGraphNode } from "@/lib/types";
import { categoryLabel } from "@/lib/ui-category";
import { usePreferences } from "./ui-preferences";

type Content = {
  source: string;
  target?: string;
  kind: "note" | "theory" | "clue";
  text: string;
  tags: string[];
  audience: "all" | "author" | "selected";
  recipients: number[];
};
type Entry = Content & {
  id: string;
  revision: number;
  authorId: number;
  author: string;
  updatedAt: string;
  updatedBy?: string;
};
type Change = { id: number; entryId: string; actor: string; action: "create" | "update" | "delete"; at: string; entry: Entry };
type Snapshot = {
  nodes: CampaignGraphNode[];
  viewerId: number;
  manager: boolean;
  members: { id: number; name: string }[];
  entries: Entry[];
  history: Change[];
};
type Draft = Omit<Content, "tags"> & { tags: string; original?: Entry };
type Props = { campaignId: number; focus?: string };

function Portrait({ node, campaignId }: { node: CampaignGraphNode; campaignId: number }) {
  const [failed, setFailed] = useState("");
  if (node.image?.startsWith(`/campaign-media/${campaignId}/`) && failed !== node.image) {
    // The media route checks membership and publication on every request.
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt="" src={node.image} onError={() => setFailed(node.image!)} />;
  }
  return <span className="case-monogram" aria-hidden>{node.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("")}</span>;
}

function uniqueTags(input: string) {
  return [...new Set(input.split(",").map(tag => tag.trim()).filter(Boolean))];
}

export default function InvestigationBoard(props: Props) {
  return <Board key={props.campaignId} {...props} />;
}

function Board({ campaignId, focus }: Props) {
  const { t, locale } = usePreferences();
  const path = `/api/campaigns/${campaignId}/investigation`;
  const [data, setData] = useState<Snapshot>();
  const [slug, setSlug] = useState(focus ?? "");
  const [page, setPage] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [privacy, setPrivacy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<"load" | "conflict" | "save" | "access" | "unknown" | "invalid">();
  const request = useRef<AbortController | null>(null);
  const viewer = useRef<number | undefined>(undefined);
  const editor = useRef<HTMLTextAreaElement>(null);
  const nodes = useMemo(() => data?.nodes ?? [], [data]);
  const directory = useMemo(() => new Map(nodes.map(node => [node.slug, node])), [nodes]);
  const current = directory.get(slug) ?? nodes[0];
  const original = draft?.original;
  const dirty = Boolean(draft);
  const kinds = { note: t("Note", "Заметка"), theory: t("Theory", "Теория"), clue: t("Clue", "Улика") };
  const audiences = {
    all: t("Everyone", "Все участники"),
    author: t("Author and GMs", "Автор и мастера"),
    selected: t("Selected players", "Выбранные игроки")
  };
  const actions = { create: t("Added", "Добавление"), update: t("Edited", "Изменение"), delete: t("Deleted", "Удаление") };
  const errors = {
    load: t("Could not load the board. Refresh to try again.", "Не удалось загрузить доску. Попробуйте обновить её."),
    conflict: t("This record changed. Refresh and compare before editing again. Your draft is still here.", "Запись изменилась. Обновите доску и сравните версии. Ваш черновик остался в форме."),
    save: t("Change rejected. Check the fields and refresh.", "Изменение отклонено. Проверьте поля и обновите доску."),
    unknown: t("Result unknown. Refresh and check the board before trying again.", "Результат неизвестен. Обновите доску и проверьте запись перед повторной попыткой."),
    access: t("Access changed. Reopen the campaign to continue.", "Доступ изменился. Откройте кампанию заново."),
    invalid: t("Select a recipient, check the tags and add text, tags or a connection.", "Проверьте получателей и метки. Добавьте текст, метки или связь.")
  };
  const discard = t("Discard this draft?", "Отменить изменения в черновике?");
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" }), [locale]);

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const response = await fetch(path, { signal: controller.signal, cache: "no-store" });
      if ([401, 403, 404].includes(response.status)) {
        setData(undefined);
        setError("access");
        return;
      }
      if (!response.ok) throw new Error();
      const next: Snapshot = await response.json();
      if (controller.signal.aborted) return;
      if (!Array.isArray(next.nodes)) throw new Error();
      if (viewer.current !== undefined && next.viewerId !== viewer.current) {
        setData(undefined);
        setError("access");
        return;
      }
      viewer.current = next.viewerId;
      setData(next);
      setError(undefined);
    } catch {
      if (!controller.signal.aborted) {
        setData(undefined);
        setError("load");
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void refresh();
    return () => request.current?.abort();
  }, [refresh]);

  useEffect(() => {
    function resume() {
      if (!saving && document.visibilityState === "visible") void refresh();
    }
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [refresh, saving]);

  useEffect(() => {
    if (!dirty) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function follow(event: MouseEvent) {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element && event.target.closest("a[href]");
      if (link && link.getAttribute("target") !== "_blank" && !window.confirm(discard)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", follow, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", follow, true);
    };
  }, [dirty, discard]);

  useEffect(() => {
    if (dirty) editor.current?.focus();
  }, [dirty]);

  const known = (entry: Entry) => directory.has(entry.source) && (!entry.target || directory.has(entry.target));
  const records = (data?.entries ?? []).filter(entry =>
    known(entry) && (entry.source === current?.slug || entry.target === current?.slug));
  const links = new Map<string, Entry>();
  for (const entry of records) {
    if (!entry.target) continue;
    const neighbor = entry.source === current.slug ? entry.target : entry.source;
    if (!links.has(neighbor)) links.set(neighbor, entry);
  }
  // Use only the party's own evidence for threads. Unlinked cards never imply a relationship.
  const others = nodes.filter(node => node.slug !== current?.slug);
  const neighbors = [...others.filter(node => links.has(node.slug)), ...others.filter(node => !links.has(node.slug))];
  const pageCount = Math.max(1, Math.ceil(neighbors.length / 4));
  const index = Math.min(pageCount - 1, page);
  const pins = neighbors.slice(index * 4, index * 4 + 4);
  const conflict = original && data && !data.entries.some(entry => entry.id === original.id && entry.revision === original.revision);
  const recipients = data?.members.filter(member => member.id !== (original?.authorId ?? data.viewerId)) ?? [];

  function select(next: string) {
    if (saving || (dirty && !window.confirm(discard))) return;
    if (data) setError(undefined);
    setDraft(undefined);
    setSlug(next);
    setPage(0);
    setShowHistory(false);
  }

  function start(entry?: Entry, target?: string) {
    if (!current || !data) return;
    setDraft(entry ? {
      source: entry.source, target: entry.target, kind: entry.kind, text: entry.text, tags: entry.tags.join(", "),
      audience: entry.audience, recipients: entry.recipients.filter(id => data.members.some(member => member.id === id)), original: entry
    } : { source: current.slug, target, kind: "note", text: "", tags: "", audience: "all", recipients: [] });
    setPrivacy(false);
    setShowHistory(false);
    setError(undefined);
  }

  async function mutate(method: "POST" | "PUT" | "DELETE", body: object) {
    if (saving || loading || !data) return;
    setSaving(true);
    setError(undefined);
    try {
      const response = await fetch(path, {
        method, headers: { "Content-Type": "application/json", "X-Board-Viewer": String(data.viewerId) },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        if ([401, 403, 404].includes(response.status)) {
          setError("access");
          setData(undefined);
        } else setError(response.status === 409 ? "conflict" : response.status >= 500 ? "unknown" : "save");
        return;
      }
      setDraft(undefined);
      setPage(0);
      await refresh();
    } catch { setError("unknown"); }
    finally { setSaving(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || conflict || !directory.has(draft.source) || (draft.target && !directory.has(draft.target))) return;
    const tags = uniqueTags(draft.tags);
    if ((!draft.target && !tags.length && !draft.text.trim()) || tags.length > 8 || tags.some(tag => tag.length > 32)
      || (draft.audience === "selected" && !draft.recipients.length)) {
      setError("invalid");
      return;
    }
    await mutate(original ? "PUT" : "POST", {
      ...(original && { id: original.id, revision: original.revision }),
      source: draft.source, target: draft.target || undefined, kind: draft.kind, text: draft.text,
      tags, audience: draft.audience, recipients: draft.audience === "selected" ? draft.recipients : []
    });
  }

  function stamp(name: string, at: string) {
    return <small className="case-stamp">{name} · <time dateTime={at}>{dates.format(new Date(at))}</time></small>;
  }

  function record(entry: Entry, event?: Change) {
    const editable = !event && (data?.manager || data?.viewerId === entry.authorId);
    return <article key={event?.id ?? entry.id} className="case-record">
      <header><strong>{event && actions[event.action] + " · "}{kinds[entry.kind]}</strong>
        <span>{audiences[entry.audience]}</span></header>
      {stamp(event?.actor ?? entry.updatedBy ?? entry.author, event?.at ?? entry.updatedAt)}
      {entry.updatedBy && entry.updatedBy !== entry.author && <small>{t("Author", "Автор")} · {entry.author}</small>}
      {(event || entry.target) && <div className="case-pair">
        {directory.get(entry.source)?.name}
        {entry.target && <> → {directory.get(entry.target)?.name}</>}
      </div>}
      {entry.text && <p>{entry.text}</p>}
      {!!entry.tags.length && <div className="case-tags">{entry.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>}
      {entry.audience === "selected" && !!entry.recipients?.length &&
        <small>{t("Shared with", "Видят также")} · {data?.members.filter(m => entry.recipients.includes(m.id)).map(m => m.name).join(", ")}</small>}
      {editable && !dirty && <footer>
        <button type="button" disabled={saving || loading} onClick={() => start(entry)}><Pencil size={14} />{t("Edit", "Изменить")}</button>
        <button type="button" disabled={saving || loading} onClick={() => {
          if (window.confirm(t("Delete this entry? GMs and the author will retain the history.", "Удалить запись? История сохранится у мастеров и автора.")))
            void mutate("DELETE", { id: entry.id, revision: entry.revision });
        }}><Trash2 size={14} />{t("Delete", "Удалить")}</button>
      </footer>}
    </article>;
  }

  function card(node: CampaignGraphNode) {
    return <>
      <Portrait campaignId={campaignId} node={node} />
      <strong>{node.name}</strong>
      <small>{categoryLabel(node.category, locale)}</small>
    </>;
  }

  return <section className="case-board" data-dirty={dirty} aria-label={t("Investigation board", "Доска расследования")}>
    <div className="case-tools">
      <label>{t("Active card", "Выбранная карточка")}
        <select name="source" value={current?.slug ?? ""} disabled={!current || saving} onChange={e => select(e.target.value)}>
          {nodes.map(node => <option key={node.slug} value={node.slug}>{node.name}</option>)}
        </select>
      </label>
      <button type="button" disabled={saving || loading} onClick={() => void refresh()}>
        <RefreshCw size={15} />{t("Refresh", "Обновить")}
      </button>
      <button type="button" className="case-history" aria-pressed={showHistory} disabled={!data || dirty || saving}
        onClick={() => setShowHistory(!showHistory)}>
        <History size={16} />{showHistory ? t("Back to notes", "К записям") : t("History", "История")}
      </button>
      {current && data && !dirty && <button type="button" className="case-primary case-create"
        disabled={loading || saving} onClick={() => start()}>
        <Plus size={16} />{t("New entry", "Новая запись")}
      </button>}
    </div>
    {loading && !data && <p role="status">{t("Loading the board…", "Загружаем доску…")}</p>}
    {error && <p className="case-alert" role="alert">{errors[error]}</p>}
    {!current && data && <p>{t("No published cards yet.", "Пока нет опубликованных карточек.")}</p>}
    {current && data && <div className="case-layout">
      <div className="case-field">
        <div className="case-map">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="case-threads" aria-hidden>
            {pins.map((node, i) => links.has(node.slug) &&
              <line key={node.slug} x1="50" y1="50" x2={i % 2 ? 75 : 25} y2={i < 2 ? 16 : 84} vectorEffect="non-scaling-stroke" />)}
          </svg>
          {pins.map((node, i) => {
            const edge = links.get(node.slug);
            const label = edge && (edge.tags[0] || edge.text.trim() || kinds[edge.kind]);
            return <div className={`case-corner case-corner-${i}`} key={node.slug}>
              <button type="button" className="case-pin" disabled={saving} onClick={() => select(node.slug)}>{card(node)}</button>
              {edge ? <div className="case-caption" title={label}><Link2 size={14} /><span>{label}</span></div>
                : <button type="button" className="case-connect" disabled={saving || loading || dirty}
                  onClick={() => start(undefined, node.slug)}><Plus size={13} />{t("Connect", "Связать")}</button>}
            </div>;
          })}
          <a className="case-pin case-center" href={`/campaigns/${campaignId}/player#${encodeURIComponent(current.slug)}`}>
            {card(current)}<span>{t("Open card", "Открыть карточку")} <ArrowUpRight size={14} /></span>
          </a>
        </div>
        <div className="case-pager">
          <span>{t("Linked cards", "Связанные карточки")} · {links.size}</span>
          {pageCount > 1 && <>
            <button type="button" aria-label={t("Previous cards", "Предыдущие карточки")} disabled={!index} onClick={() => setPage(index - 1)}><ChevronLeft size={16} /></button>
            <span>{index + 1} / {pageCount}</span>
            <button type="button" aria-label={t("Next cards", "Следующие карточки")} disabled={index === pageCount - 1} onClick={() => setPage(index + 1)}><ChevronRight size={16} /></button>
          </>}
        </div>
      </div>
      <div className="case-notebook">
        <h2>{showHistory ? t("Board history", "История доски") : current.name}</h2>
        {draft && <form className="case-form" onSubmit={submit}>
          <fieldset disabled={saving || loading}>
            <legend>{original ? t("Edit entry", "Изменение записи") : t("New entry", "Новая запись")}</legend>
            <label>{t("Type", "Тип записи")}
              <select name="kind" value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as Content["kind"] })}>
                {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label>{t("Connection from", "Связь от")} · {directory.get(draft.source)?.name}
              <select name="target" value={draft.target || ""} onChange={e => setDraft({ ...draft, target: e.target.value })}>
                <option value="">{t("No connection", "Без связи")}</option>
                {nodes.filter(node => node.slug !== draft.source).map(node => <option key={node.slug} value={node.slug}>{node.name}</option>)}
              </select>
            </label>
            <label>{t("Text", "Текст")}
              <textarea ref={editor} name="text" maxLength={2000} rows={4} value={draft.text} onChange={e => setDraft({ ...draft, text: e.target.value })} />
            </label>
            <label>{t("Tags separated by commas", "Метки через запятую")}
              <input name="tags" maxLength={320} value={draft.tags} onChange={e => setDraft({ ...draft, tags: e.target.value })} />
              <small>{t("Up to 8 tags, 32 characters each", "До 8 меток по 32 символа")}</small>
            </label>
            <button type="button" className="case-privacy" aria-expanded={privacy} onClick={() => setPrivacy(!privacy)}>
              <Eye size={16} />{t("Visibility", "Видимость")} · {audiences[draft.audience]}
            </button>
            {privacy && <div className="case-audiences">
              {(["all", "author", "selected"] as const).map(value => <label key={value}>
                <input type="radio" name="audience" value={value} checked={draft.audience === value}
                  onChange={() => setDraft({ ...draft, audience: value })} />{audiences[value]}
              </label>)}
              {draft.audience === "selected" && <div className="case-recipients">
                {!recipients.length && <small>{t("No other players yet.", "Других игроков пока нет.")}</small>}
                {recipients.map(member => <label key={member.id}>
                  <input type="checkbox" disabled={draft.recipients.length >= 100 && !draft.recipients.includes(member.id)} checked={draft.recipients.includes(member.id)}
                    onChange={e => setDraft({ ...draft, recipients: e.target.checked ? [...draft.recipients, member.id] : draft.recipients.filter(id => id !== member.id) })} />
                  {member.name}
                </label>)}
              </div>}
            </div>}
            <small>{t("The author, campaign owner and GMs can always read the entry and its history.", "Автор, владелец и мастера всегда видят запись и её историю.")}</small>
            {conflict && <p className="case-alert" role="alert">{errors.conflict}</p>}
            <footer>
              <button type="submit" disabled={!!conflict} className="case-primary">{saving ? t("Saving…", "Сохранение…") : t("Save", "Сохранить")}</button>
              <button type="button" onClick={() => {
                if (window.confirm(discard)) {
                  setDraft(undefined);
                  setError(undefined);
                }
              }}>{t("Cancel", "Отмена")}</button>
            </footer>
          </fieldset>
        </form>}
        {showHistory ? <>
          <small>{t("Up to 100 recent changes visible to you", "До 100 последних доступных изменений")}</small>
          {data.history.filter(change => known(change.entry)).map(change => record(change.entry, change))}
          {!data.history.length && <p>{t("No changes yet.", "Изменений пока нет.")}</p>}
        </> : <>
          {records.map(entry => record(entry))}
          {!records.length && !dirty && <p>{t("No entries yet. Add a clue or connect two cards with a theory.", "Здесь пока нет записей. Добавьте улику или свяжите две карточки теорией.")}</p>}
        </>}
      </div>
    </div>}
  </section>;
}
