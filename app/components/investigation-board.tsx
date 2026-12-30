"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Tags, X, Eye, History, Link2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { CampaignGraphNode } from "@/lib/types";
import { tagKey, parseTags } from "@/lib/board-tags";
import { filterBoard, tagOptions, threadColors, threadColor, type Placement, type Thread } from "@/lib/board-layout";
import BoardTagEditor from "./board-tag-editor";
import InvestigationMap from "./investigation-map";
import { maintenanceWriteRejected, usePreferences } from "./ui-preferences";

type Content = Thread & {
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
  history: (Change | {id:number; actor:string; at:string; action:"move"; entry:Omit<Placement,"revision">})[];
  positions?: Placement[];
};
type Draft = Omit<Content, "tags"> & { tags: string; original?: Entry };
type Props = { campaignId: number; focus?: string; local?: boolean };

export default function InvestigationBoard(props: Props) {
  return <Board key={props.campaignId} {...props} />;
}

function Board({ campaignId, focus, local }: Props) {
  const { t, locale, readOnlyFailure } = usePreferences();
  const path = `/api/campaigns/${campaignId}/investigation`;
  const [data, setData] = useState<Snapshot>();
  const [slug, setSlug] = useState(focus ?? "");
  const [filters, setFilters] = useState<string[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [locate, setLocate] = useState<{slug: string}>();
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [privacy, setPrivacy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<"maintenance" | "moved" | "load" | "conflict" | "save" | "access" | "unknown" | "invalid">();
  const request = useRef<AbortController | null>(null);
  const viewer = useRef<number | undefined>(undefined);
  const editor = useRef<HTMLTextAreaElement>(null);
  const nodes = useMemo(() => data?.nodes ?? [], [data]);
  const directory = useMemo(() => new Map(nodes.map(node => [node.slug, node])), [nodes]);
  const authorized = useMemo(() => filterBoard(nodes, data?.entries ?? [], []).records, [nodes, data]);
  const options = useMemo(() => tagOptions(nodes, authorized), [nodes, authorized]);
  const active = filters.filter(key => options.has(key));
  const {cards, records: evidence} = filterBoard(nodes, authorized, active);
  const current = cards.find(n => n.slug === slug) ?? cards[0];
  const colors = {red:t("Red","Красный"), amber:t("Amber","Янтарный"), green:t("Green","Зелёный"),
    blue:t("Blue","Синий"), violet:t("Violet","Фиолетовый")};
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
    maintenance: readOnlyFailure,
    moved: t("Someone moved this card. The saved layout is shown. Move it again if needed.",
      "Карточку уже переместили. Показана сохранённая раскладка. При необходимости передвиньте её ещё раз."),
    load: t("Could not load the board. Refresh to try again.", "Не удалось загрузить доску. Попробуйте обновить её."),
    conflict: t("This record changed. Refresh and compare before editing again. Your draft is still here.", "Запись изменилась. Обновите доску и сравните версии. Ваш черновик остался в форме."),
    save: t("Change rejected. Check the fields and refresh.", "Изменение отклонено. Проверьте поля и обновите доску."),
    unknown: t("Result unknown. Refresh and check the board before trying again.", "Результат неизвестен. Обновите доску и проверьте запись перед повторной попыткой."),
    access: t("Access changed. Reopen the campaign to continue.", "Доступ изменился. Откройте кампанию заново."),
    invalid: t("Select a recipient, check the tags and add text, tags or a connection.", "Проверьте получателей и метки. Добавьте текст, метки или связь.")
  };
  const discard = t("Discard this draft?", "Отменить изменения в черновике?");
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" }), [locale]);

  const refresh = useCallback(async (quiet = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (!quiet) setLoading(true);
    try {
      const response = await fetch(path, { signal: controller.signal, cache: "no-store" });
      if (controller.signal.aborted) return;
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
      // A manager may lose permission to see another author's draft between reads.
      // Keep the draft for a benign revision conflict while the editor still has access.
      setDraft(previous => {
        const entry = previous?.original;
        if (!entry) return previous;
        const latest = next.entries.find(e => e.id === entry.id);
        return latest && (next.manager || latest.authorId === next.viewerId) ? previous : undefined;
      });
      viewer.current = next.viewerId;
      setData(next);
      if (!quiet) setError(undefined);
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

  // Remote repositories can require a network request per document. Only
  // refresh active local boards periodically, and stay out of draft editing.
  useEffect(() => {
    if (!local || dirty || saving || loading || error || !data) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") void refresh(true);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [local, dirty, saving, loading, error, data, refresh]);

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
  const records = evidence.filter(e => e.source === current?.slug || e.target === current?.slug);

  function filterBy(key: string) {
    setFilters(active.includes(key) ? active.filter(k => k !== key) : [...active, key]);
    setConnecting(false);
    setShowHistory(false);
    setLocate(undefined);
  }

  const conflict = original && data && !data.entries.some(entry => entry.id === original.id && entry.revision === original.revision);
  const recipients = data?.members.filter(member => member.id !== (original?.authorId ?? data.viewerId)) ?? [];

  function select(next: string) {
    if (saving || (dirty && !window.confirm(discard))) return;
    if (data) setError(undefined);
    setDraft(undefined);
    setSlug(next);
    setConnecting(false);
    setShowHistory(false);
  }

  function start(entry?: Entry, target?: string) {
    if (!current || !data) return;
    setConnecting(false);
    setFilterOpen(false);
    setDraft(entry ? {
      source: entry.source, target: entry.target, kind: entry.kind, color: entry.color, text: entry.text, tags: entry.tags.length ? entry.tags.join(",") + "," : "",
      audience: entry.audience, recipients: entry.recipients.filter(id => data.members.some(member => member.id === id)), original: entry
    } : { source: current.slug, target, kind: "note", text: "", tags: "", audience: "all", recipients: [] });
    setPrivacy(false);
    setShowHistory(false);
    setError(undefined);
  }

  async function mutate(method: "POST" | "PUT" | "DELETE", body: object) {
    if (saving || loading || !data) return;
    request.current?.abort();
    setSaving(true);
    setError(undefined);
    try {
      const response = await fetch(path, {
        method, headers: { "Content-Type": "application/json", "X-Board-Viewer": String(data.viewerId) },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        if (maintenanceWriteRejected(response)) {
          setError("maintenance");
        } else if ([401, 403, 404].includes(response.status)) {
          setError("access");
          setData(undefined);
        } else if ("action" in body && response.status === 409) {
          await refresh();
          setError(old => old ?? "moved");
        } else setError(response.status === 409 ? "conflict" : response.status >= 500 ? "unknown" : "save");
        return;
      }
      if (!("action" in body)) {
        setDraft(undefined);
        setFilters([]);
        if ("source" in body && typeof body.source === "string") setSlug(body.source);
      }
      await refresh();
    } catch { setError("unknown"); }
    finally { setSaving(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || conflict || !directory.has(draft.source) || (draft.target && !directory.has(draft.target))) return;
    const tags = parseTags(draft.tags);
    if ((!draft.target && !tags.length && !draft.text.trim()) || tags.length > 8 || tags.some(tag => tag.length > 32)
      || (draft.audience === "selected" && !draft.recipients.length)) {
      setError("invalid");
      return;
    }
    await mutate(original ? "PUT" : "POST", {
      ...(original && { id: original.id, revision: original.revision }),
      source: draft.source, target: draft.target || undefined, kind: draft.kind, color: draft.target ? threadColor({...draft, tags}) : undefined, text: draft.text,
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
        {entry.target && <i data-thread={threadColor(entry)} aria-label={colors[threadColor(entry)]} role="img" title={colors[threadColor(entry)]} />}
        {directory.get(entry.source)?.name}
        {entry.target && <> → {directory.get(entry.target)?.name}</>}
      </div>}
      {entry.text && <p>{entry.text}</p>}
      {!!entry.tags.length && <div className="case-tags">{entry.tags.map(tag => <button type="button" key={tag}
        disabled={dirty || !options.has(tagKey(tag))} aria-pressed={active.includes(tagKey(tag))}
        onClick={() => filterBy(tagKey(tag))}>#{tag}</button>)}</div>}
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

  return <section className="case-board" data-dirty={dirty} aria-label={t("Investigation board", "Доска расследования")}>
    <div className="case-tools">
      <label>{t("Active card", "Выбранная карточка")}
        <select name="source" value={current?.slug ?? ""} disabled={!current || saving || dirty} onChange={e => { select(e.target.value); setLocate({slug:e.target.value}); }}>
          {cards.map(node => <option key={node.slug} value={node.slug}>{node.name}</option>)}
        </select>
      </label>
      <button type="button" disabled={saving || loading} onClick={() => void refresh()}>
        <RefreshCw size={15} />{t("Refresh", "Обновить")}
      </button>
      <button type="button" className="case-filter" aria-expanded={filterOpen} disabled={dirty || !options.size}
        onClick={() => {setFilterOpen(!filterOpen); setQuery("");}}>
        <Tags size={16} />{t("Tags","Метки")}{active.length ? " · " + active.length : ""}
      </button>
      <button type="button" className="case-history" aria-pressed={showHistory} disabled={!data || dirty || saving}
        onClick={() => { setConnecting(false); setFilters([]); setFilterOpen(false); setShowHistory(!showHistory); }}>
        <History size={16} />{showHistory ? t("Back to notes", "К записям") : t("History", "История")}
      </button>
      {current && data && !dirty && <button type="button" className="case-primary case-create"
        disabled={loading || saving} onClick={() => start()}>
        <Plus size={16} />{t("New entry", "Новая запись")}
      </button>}
    </div>
    {data && (filterOpen || active.length > 0) && <div className="case-filter-panel">
      {filterOpen && <input type="search" value={query} aria-label={t("Search tags","Поиск меток")}
        placeholder={t("Search tags","Поиск меток")} onChange={e => setQuery(e.target.value)} />}
      <div className="case-tags">
        {Array.from(options).filter(([key]) => active.includes(key) || (filterOpen && key.includes(tagKey(query))))
          .sort((a,b) => a[1].localeCompare(b[1],locale)).map(([key,name]) =>
            <button type="button" key={key} aria-pressed={active.includes(key)} disabled={dirty}
              onClick={() => filterBy(key)}>#{name}{active.includes(key) && <X size={12}/>}</button>)}
        {filterOpen && !Array.from(options.keys()).some(key => key.includes(tagKey(query))) &&
          <small>{t("No matching tags","Метки не найдены")}</small>}
      </div>
      {active.length > 0 && <button type="button" disabled={dirty} onClick={() => {setFilters([]);setQuery("");setFilterOpen(false);}}>
        {t("Clear","Сбросить")}</button>}
    </div>}
    {loading && !data && <p role="status">{t("Loading the board…", "Загружаем доску…")}</p>}
    {error && !(error === "maintenance" && draft) && <p className="case-alert" role="alert">{errors[error]}</p>}
    {!current && data && <p>{t("No published cards yet.", "Пока нет опубликованных карточек.")}</p>}
    {current && data && <div className="case-layout">
      <InvestigationMap key={JSON.stringify(active)} campaignId={campaignId} nodes={nodes} cards={cards}
        entries={evidence} positions={data.positions} selected={current.slug} locked={saving || loading || dirty}
        saving={saving} connecting={connecting} locate={locate}
        select={next => {
          if (!connecting) select(next);
          else if (next !== current.slug) start(undefined,next);
        }}
        move={pin => mutate("POST",{action:"move",...pin})} />
      <div className="case-notebook">
        <h2>{showHistory ? t("Board history", "История доски") : current.name}</h2>
        {!dirty && <div className="case-links">
          <a className="case-center" href={`/campaigns/${campaignId}/player#${encodeURIComponent(current.slug)}`}>
            {t("Open card", "Открыть карточку")} <ArrowUpRight size={14} />
          </a>
          {!showHistory && cards.length > 1 && <button type="button" className="case-connect" disabled={saving || loading}
            aria-pressed={connecting} onClick={() => setConnecting(!connecting)}>
            <Link2 size={15}/>{connecting ? t("Cancel","Отмена") : t("Connect","Связать")}
          </button>}
        </div>}
        {connecting && <p role="status">{t("Select another card on the board.", "Выберите вторую карточку на доске.")}</p>}
        {!showHistory && !dirty && !!current.tags?.length && <div className="case-tags">
          {current.tags.map(tag => <button type="button" key={tag} aria-pressed={active.includes(tagKey(tag))}
            onClick={() => filterBy(tagKey(tag))}>#{tag}</button>)}
        </div>}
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
            {draft.target && <fieldset className="case-colors">
              <legend>{t("Thread color","Цвет нити")}</legend>
              {threadColors.map(color => <label key={color} title={colors[color]} data-thread={color}>
                <input type="radio" name="color" value={color} aria-label={colors[color]}
                  checked={threadColor({...draft,tags:[]}) === color} onChange={() => setDraft({...draft,color})}/>
              </label>)}
            </fieldset>}
            <BoardTagEditor value={draft.tags} suggestions={Array.from(options.values())} onChange={tags => setDraft({...draft,tags})}/>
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
            {error === "maintenance" && <p className="case-alert" role="alert">{errors.maintenance}</p>}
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
          {data.history.map(change => change.action === "move" ?
            directory.has(change.entry.source) && <article key={change.id} className="case-record">
              <strong>{t("Moved","Перемещение")} · {directory.get(change.entry.source)?.name}</strong>
              {stamp(change.actor,change.at)}
              <small>X {change.entry.x} · Y {change.entry.y}</small>
            </article> : known(change.entry) && record(change.entry, change))}
          {!data.history.length && <p>{t("No changes yet.", "Изменений пока нет.")}</p>}
        </> : <>
          {records.map(entry => record(entry))}
          {!records.length && !dirty && <p>{t("No entries yet. Add a clue or connect two cards with a theory.", "Здесь пока нет записей. Добавьте улику или свяжите две карточки теорией.")}</p>}
        </>}
      </div>
    </div>}
  </section>;
}
