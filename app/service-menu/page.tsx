"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, FileText, Plus, RotateCcw, Save, Search, Trash2, X } from "lucide-react";
import PageHeader from "../components/PageHeader";
import { MENU_LIMITS, cleanMenu, durationText, priceText } from "../utils/serviceMenu";
import type { MenuCategory } from "../utils/serviceMenu";
import "./service-menu.css";

/** The website's Services Menu page: the live site, or the local one under npm run dev */
const WEBSITE_MENU =
  process.env.NODE_ENV === "development" ? "http://localhost:3000/service1" : "https://www.rafidaham.com/service1";

type Row = { uid: string; id?: string; title: string; price: string; duration: string; description: string; open: boolean };
type Category = { uid: string; title: string; from?: string; items: Row[] };
type Msg = { text: string; error?: boolean; reload?: boolean };
type Loaded = { categories: MenuCategory[]; fingerprint: string };

let lastUid = 0;
const newUid = () => `sm${++lastUid}`;
const emptyRow = (): Row => ({ uid: newUid(), title: "", price: "", duration: "", description: "", open: false });
const toDrafts = (cats: MenuCategory[]): Category[] =>
  cats.map((c) => ({
    uid: newUid(),
    title: c.title,
    from: c.from,
    items: c.items.map((i) => ({ uid: newUid(), id: i.id, title: i.title, price: i.price, duration: i.duration, description: i.description, open: false })),
  }));
const plain = (cats: Category[]): MenuCategory[] =>
  cats.map((c) => ({
    title: c.title,
    ...(c.from !== undefined ? { from: c.from } : {}),
    items: c.items.map(({ id, title, price, duration, description }) => ({ ...(id ? { id } : {}), title, price, duration, description })),
  }));

/** The list with the entry at `from` moved to `to` (unchanged past either end). */
function moved<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = list.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

const typed = (r: Row) => !!(r.title.trim() || r.price.trim() || r.duration.trim() || r.description.trim());
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** What to fix in a row, once a save has been refused. */
const rowProblems = (r: Row) =>
  typed(r)
    ? { name: !r.title.trim(), price: priceText(r.price) === null, duration: durationText(r.duration) === null }
    : { name: false, price: false, duration: false };

/**
 * The services clients book on the website, by category, in the website's
 * order, with their prices. The booking page and the website's Services Menu
 * both show this list. Nothing changes on the website until Save.
 */
export default function ServiceMenuPage() {
  const [cats, setCats] = useState<Category[] | null>(null);
  const [saved, setSaved] = useState("[]"); // the saved list as JSON, to tell unsaved changes
  const [loadedNames, setLoadedNames] = useState<Map<string, string>>(() => new Map()); // saved services: id → name
  const [fingerprint, setFingerprint] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const show = (data: Loaded) => {
    setCats(toDrafts(data.categories));
    setSaved(JSON.stringify(cleanMenu(data.categories).categories));
    setLoadedNames(new Map(data.categories.flatMap((c) => c.items.map((i) => [i.id || "", i.title] as [string, string]))));
    setFingerprint(data.fingerprint);
    setShowProblems(false);
  };

  const load = () => {
    setLoadFailed(false);
    fetch("/api/service-menu", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(show)
      .catch(() => setLoadFailed(true));
  };
  useEffect(() => load(), []);

  const current = useMemo(() => cleanMenu(plain(cats || [])), [cats]);
  const dirty = !!cats && JSON.stringify(current.categories) !== saved;

  // Closing or leaving the page with unsaved changes asks first
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // "Saved" goes away by itself; a problem stays until it is dealt with
  useEffect(() => {
    if (!msg || msg.error) return;
    const t = window.setTimeout(() => setMsg(null), 8000);
    return () => window.clearTimeout(t);
  }, [msg]);

  // A row or category just added (or the first thing to fix) gets the cursor
  useEffect(() => {
    if (!focusKey) return;
    document.querySelector<HTMLElement>(`[data-focus="${focusKey}"]`)?.focus();
    setFocusKey(null);
  }, [focusKey, cats]);

  const edit = (fn: (list: Category[]) => Category[]) => {
    setCats((prev) => (prev ? fn(prev) : prev));
    setMsg(null);
  };
  const setCat = (ci: number, patch: Partial<Category>) =>
    edit((list) => list.map((c, k) => (k === ci ? { ...c, ...patch } : c)));
  const setRows = (ci: number, fn: (rows: Row[]) => Row[]) =>
    edit((list) => list.map((c, k) => (k === ci ? { ...c, items: fn(c.items) } : c)));
  const setRow = (ci: number, ri: number, patch: Partial<Row>) =>
    setRows(ci, (rows) => rows.map((r, k) => (k === ri ? { ...r, ...patch } : r)));

  const addRow = (ci: number) => {
    const row = emptyRow();
    setRows(ci, (rows) => [...rows, row]);
    setFocusKey(row.uid);
  };
  const addCategory = () => {
    const cat: Category = { uid: newUid(), title: "", items: [emptyRow()] };
    edit((list) => [...list, cat]);
    setFocusKey(cat.uid);
  };
  const removeCategory = (ci: number) => {
    const c = cats?.[ci];
    if (!c) return;
    const n = c.items.filter(typed).length;
    if (
      n &&
      !window.confirm(
        `Delete “${c.title.trim() || "this category"}” and its ${plural(n, "service", "services")}?\n\nClients can no longer book them once you save.`
      )
    )
      return;
    edit((list) => list.filter((_, k) => k !== ci));
  };

  /** The first thing to fix, for the cursor */
  const firstProblem = (list: Category[]) => {
    const names = new Set<string>();
    for (const c of list) {
      const used = c.items.some(typed);
      const key = c.title.trim().toLowerCase();
      if (used && (!key || names.has(key))) return c.uid;
      if (used) names.add(key);
      for (const r of c.items) {
        const p = rowProblems(r);
        if (p.name) return r.uid;
        if (p.price) return `${r.uid}-price`;
        if (p.duration) return `${r.uid}-duration`;
      }
    }
    return null;
  };

  const save = async () => {
    if (!cats || saving) return;
    const { categories, problem } = cleanMenu(plain(cats));
    if (problem) {
      setShowProblems(true);
      setQuery("");
      setMsg({ text: problem, error: true });
      setFocusKey(firstProblem(cats));
      return;
    }
    // Deleting services that clients could book is asked once more
    const keptIds = new Set(categories.flatMap((c) => c.items.map((i) => i.id)));
    const gone = Array.from(loadedNames.entries()).filter(([id]) => id && !keptIds.has(id));
    if (gone.length) {
      const names = gone.slice(0, 6).map(([, name]) => `• ${name || "(no name)"}`);
      if (gone.length > 6) names.push(`• and ${gone.length - 6} more`);
      const ok = window.confirm(
        `Delete ${plural(gone.length, "service", "services")} for good?\n\n${names.join("\n")}\n\nClients can no longer book ${gone.length === 1 ? "it" : "them"}.`
      );
      if (!ok) return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/service-menu", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categories, fingerprint }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        show(data);
        const done = [
          data.changed && `${data.changed} changed`,
          data.added && `${data.added} added`,
          data.deleted && `${data.deleted} deleted`,
          data.moved && "new order",
        ].filter(Boolean);
        setMsg({
          text: `Saved${done.length ? ` (${done.join(", ")})` : ""}. The booking page and the Services Menu on the website show it now.`,
        });
      } else {
        setMsg({ text: data.error || "Could not save the services.", error: true, reload: res.status === 409 });
      }
    } catch {
      setMsg({ text: "Could not save the services: check the internet connection and try again.", error: true });
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    if (!window.confirm("Throw away the changes you haven't saved?")) return;
    show({ categories: JSON.parse(saved), fingerprint });
    setMsg(null);
  };

  // Searching shows the services (or categories) whose name has the words typed
  const q = query.trim().toLowerCase();
  const searching = !!q;
  const matches = (text: string) => text.toLowerCase().includes(q);

  const services = (cats || []).reduce((n, c) => n + c.items.filter((r) => r.title.trim()).length, 0);
  const saveButton = (
    <button type="button" className="rd-btn rd-btn--primary" onClick={save} disabled={!dirty || saving}>
      <Save size={16} /> {saving ? "Saving…" : "Save changes"}
    </button>
  );
  const discardButton = dirty && (
    <button type="button" className="rd-btn rd-btn--ghost" onClick={discard} disabled={saving}>
      <RotateCcw size={16} /> Discard
    </button>
  );

  // Category names used twice, once a save was refused for it
  const dupNames = new Set<string>();
  if (showProblems && cats) {
    const seen = new Set<string>();
    for (const c of cats) {
      const key = c.title.trim().toLowerCase();
      if (!key || !c.items.some(typed)) continue;
      if (seen.has(key)) dupNames.add(key);
      seen.add(key);
    }
  }

  return (
    <div className="rd-page smenu">
      <PageHeader
        title="Services Menu"
        subtitle="The services clients book on the website, with their prices. The booking page and the website's Services Menu page both show this list, in this order."
        actions={
          <>
            <a className="rd-btn rd-btn--ghost" href={WEBSITE_MENU} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} /> View on website
            </a>
            {discardButton}
            {saveButton}
          </>
        }
      />

      {loadFailed ? (
        <div className="rd-alert rd-alert--error" role="alert">
          <span>Could not load the services.</span>
          <button type="button" className="rd-btn rd-btn--ghost rd-btn--sm smenu-alert-btn" onClick={load}>
            Try again
          </button>
        </div>
      ) : !cats ? (
        <p className="rd-empty-note">Loading the services…</p>
      ) : (
        <>
          <div className="smenu-tools">
            <div className="rd-search smenu-search">
              <Search size={16} />
              <input
                type="search"
                className="rd-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search a service or category…"
                aria-label="Search a service or category"
              />
            </div>
            <p className="rd-hint">
              {plural(cats.length, "category", "categories")} · {plural(services, "service", "services")}.{" "}
              {searching
                ? "Clear the search to add or move services."
                : "Prices are in USD. A category without services disappears when you save."}
            </p>
          </div>

          {cats.map((c, ci) => {
            const name = c.title.trim() || "new category";
            const catHit = searching && matches(c.title);
            const visible = searching && !catHit ? c.items.filter((r) => matches(r.title)) : c.items;
            if (searching && !catHit && !visible.length) return null;
            const used = c.items.some(typed);
            const catBad = showProblems && used && (!c.title.trim() || dupNames.has(c.title.trim().toLowerCase()));
            return (
              <section className="rd-card smenu-cat" key={c.uid} aria-label={name}>
                <div className="smenu-cat__head">
                  <input
                    className={`rd-input smenu-cat__name ${catBad ? "is-bad" : ""}`}
                    value={c.title}
                    maxLength={MENU_LIMITS.title}
                    placeholder="Category name, e.g. Hair Cuts"
                    aria-label="Category name"
                    aria-invalid={catBad || undefined}
                    data-focus={c.uid}
                    onChange={(e) => setCat(ci, { title: e.target.value })}
                  />
                  <div className="rd-row-actions">
                    <button
                      type="button"
                      className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm"
                      onClick={() => edit((list) => moved(list, ci, ci - 1))}
                      disabled={searching || ci === 0}
                      aria-label={`Move ${name} up`}
                      title="Move category up"
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm"
                      onClick={() => edit((list) => moved(list, ci, ci + 1))}
                      disabled={searching || ci === cats.length - 1}
                      aria-label={`Move ${name} down`}
                      title="Move category down"
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      type="button"
                      className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm smenu-del"
                      onClick={() => removeCategory(ci)}
                      aria-label={`Delete ${name}`}
                      title="Delete category"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                {c.items.length > 0 ? (
                  <div className="smenu-cols" aria-hidden="true">
                    <span>Service</span>
                    <span>Price</span>
                    <span>Duration</span>
                  </div>
                ) : (
                  <p className="rd-hint smenu-none">No services: this category disappears when you save.</p>
                )}
                <ol className="smenu-rows">
                  {c.items.map((r, ri) => {
                    if (!visible.includes(r)) return null;
                    const label = r.title.trim() || `service ${ri + 1}`;
                    const bad = showProblems ? rowProblems(r) : { name: false, price: false, duration: false };
                    const hasText = !!r.description.trim();
                    return (
                      <li className={`smenu-row ${r.open ? "is-open" : ""}`} key={r.uid}>
                        <input
                          className={`rd-input rd-input--sm smenu-name ${bad.name ? "is-bad" : ""}`}
                          value={r.title}
                          maxLength={MENU_LIMITS.title}
                          placeholder="Service name"
                          aria-label={`Service ${ri + 1} in ${name}`}
                          aria-invalid={bad.name || undefined}
                          data-focus={r.uid}
                          onChange={(e) => setRow(ci, ri, { title: e.target.value })}
                        />
                        <label className="smenu-adorn smenu-adorn--before">
                          <span aria-hidden="true">$</span>
                          <input
                            className={`rd-input rd-input--sm ${bad.price ? "is-bad" : ""}`}
                            value={r.price}
                            inputMode="decimal"
                            maxLength={12}
                            placeholder="0"
                            aria-label={`Price of ${label} in USD`}
                            aria-invalid={bad.price || undefined}
                            data-focus={`${r.uid}-price`}
                            onChange={(e) => setRow(ci, ri, { price: e.target.value })}
                          />
                        </label>
                        <label className="smenu-adorn smenu-adorn--after">
                          <input
                            className={`rd-input rd-input--sm ${bad.duration ? "is-bad" : ""}`}
                            value={r.duration}
                            inputMode="numeric"
                            maxLength={4}
                            placeholder="–"
                            aria-label={`Duration of ${label} in minutes`}
                            aria-invalid={bad.duration || undefined}
                            data-focus={`${r.uid}-duration`}
                            onChange={(e) => setRow(ci, ri, { duration: e.target.value })}
                          />
                          <span aria-hidden="true">min</span>
                        </label>
                        <div className="rd-row-actions">
                          <button
                            type="button"
                            className={`rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm smenu-desc-btn ${hasText ? "has-text" : ""}`}
                            onClick={() => setRow(ci, ri, { open: !r.open })}
                            aria-expanded={r.open}
                            aria-label={`Description of ${label}`}
                            title={hasText ? "Description" : "Add a description"}
                          >
                            <FileText size={15} />
                          </button>
                          <button
                            type="button"
                            className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm"
                            onClick={() => setRows(ci, (rows) => moved(rows, ri, ri - 1))}
                            disabled={searching || ri === 0}
                            aria-label={`Move ${label} up`}
                            title="Move up"
                          >
                            <ArrowUp size={15} />
                          </button>
                          <button
                            type="button"
                            className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm"
                            onClick={() => setRows(ci, (rows) => moved(rows, ri, ri + 1))}
                            disabled={searching || ri === c.items.length - 1}
                            aria-label={`Move ${label} down`}
                            title="Move down"
                          >
                            <ArrowDown size={15} />
                          </button>
                          <button
                            type="button"
                            className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm smenu-del"
                            onClick={() => setRows(ci, (rows) => rows.filter((_, k) => k !== ri))}
                            aria-label={`Delete ${label}`}
                            title="Delete service"
                          >
                            <X size={16} />
                          </button>
                        </div>
                        {r.open && (
                          <div className="smenu-desc">
                            <textarea
                              className="rd-input"
                              rows={2}
                              value={r.description}
                              maxLength={MENU_LIMITS.description}
                              placeholder="Description (optional)"
                              aria-label={`Description of ${label}`}
                              onChange={(e) => setRow(ci, ri, { description: e.target.value })}
                            />
                            <span className="rd-hint">Shown under the service name on the booking page.</span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {!searching && (
                  <button
                    type="button"
                    className="rd-btn rd-btn--ghost rd-btn--sm"
                    onClick={() => addRow(ci)}
                    disabled={c.items.length >= MENU_LIMITS.items}
                  >
                    <Plus size={15} /> Add service
                  </button>
                )}
              </section>
            );
          })}

          {searching && !cats.some((c) => matches(c.title) || c.items.some((r) => matches(r.title))) && (
            <p className="rd-empty-note">No service or category matches “{query.trim()}”.</p>
          )}
          {!searching && cats.length === 0 && (
            <p className="rd-empty-note">No services yet: clients can&apos;t book anything. Add a category to start.</p>
          )}

          {!searching && (
            <button
              type="button"
              className="rd-btn rd-btn--ghost"
              onClick={addCategory}
              disabled={cats.length >= MENU_LIMITS.categories}
            >
              <Plus size={16} /> Add category
            </button>
          )}

          {/* Stays at the bottom of the screen: Save in reach on the long list,
              and what saving did right where it was clicked */}
          {(dirty || msg) && (
            <div className={`smenu-bar ${msg ? (msg.error ? "is-error" : "is-ok") : ""}`}>
              {msg ? (
                <span className="smenu-bar__text" key={msg.text} role={msg.error ? "alert" : "status"}>
                  {msg.text}
                </span>
              ) : (
                <span className="smenu-bar__text">You have unsaved changes</span>
              )}
              {(msg?.reload || dirty) && (
                <div className="rd-actions">
                  {msg?.reload && (
                    <button type="button" className="rd-btn rd-btn--ghost" onClick={() => window.location.reload()}>
                      <RotateCcw size={16} /> Reload
                    </button>
                  )}
                  {!msg?.reload && discardButton}
                  {dirty && !msg?.reload && saveButton}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
