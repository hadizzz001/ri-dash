"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import PageHeader from "../components/PageHeader";
import { MENU_LIMITS, cleanMenu } from "../utils/serviceMenu";
import type { MenuCategory } from "../utils/serviceMenu";
import "./service-menu.css";

/** The website's Services Menu page: the live site, or the local one under npm run dev */
const WEBSITE_MENU =
  process.env.NODE_ENV === "development" ? "http://localhost:3000/service1" : "https://www.rafidaham.com/service1";

type Row = { uid: string; title: string; price: string };
type Category = { uid: string; title: string; items: Row[] };
type Msg = { text: string; error?: boolean; reload?: boolean };

let lastUid = 0;
const newUid = () => `sm${++lastUid}`;
const emptyRow = (): Row => ({ uid: newUid(), title: "", price: "" });
const toDrafts = (cats: MenuCategory[]): Category[] =>
  cats.map((c) => ({
    uid: newUid(),
    title: c.title,
    items: c.items.map((i) => ({ uid: newUid(), title: i.title, price: i.price })),
  }));
const plain = (cats: Category[]): MenuCategory[] =>
  cats.map((c) => ({ title: c.title, items: c.items.map((i) => ({ title: i.title, price: i.price })) }));

/** The list with the entry at `from` moved to `to` (unchanged past either end). */
function moved<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = list.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

const filled = (r: Row) => !!(r.title.trim() || r.price.trim());
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The website's Services Menu (/service1): every category and service with
 * its price, as one list saved in the ServiceMenu document. Names and prices
 * can be changed, rows and categories added, deleted and moved; nothing
 * changes on the website until Save.
 */
export default function ServiceMenuPage() {
  const [cats, setCats] = useState<Category[] | null>(null);
  const [saved, setSaved] = useState("[]"); // the saved menu as JSON, to tell unsaved changes
  const [version, setVersion] = useState(1);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  const show = (data: { categories: MenuCategory[]; version: number }) => {
    setCats(toDrafts(data.categories));
    setSaved(JSON.stringify(data.categories));
    setVersion(data.version);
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

  // A row or category just added (or one to fix) gets the cursor
  useEffect(() => {
    if (!focusKey) return;
    document.querySelector<HTMLInputElement>(`[data-focus="${focusKey}"]`)?.focus();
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
    const n = c.items.filter(filled).length;
    if (
      n &&
      !window.confirm(
        `Delete “${c.title.trim() || "this category"}” and its ${plural(n, "service", "services")}?\n\nNothing changes on the website until you save.`
      )
    )
      return;
    edit((list) => list.filter((_, k) => k !== ci));
  };

  const save = async () => {
    if (!cats || saving) return;
    const { categories, problem } = cleanMenu(plain(cats));
    if (problem) {
      setShowProblems(true);
      setMsg({ text: problem, error: true });
      // the cursor goes to the first name to fill in
      const cat = cats.find((c) => !c.title.trim() && c.items.some(filled));
      const row = cats.flatMap((c) => c.items).find((r) => !r.title.trim() && r.price.trim());
      setFocusKey(row?.uid || cat?.uid || null);
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/service-menu", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categories, version }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        show(data);
        setMsg({ text: "Saved. The Services Menu on the website shows it now." });
      } else {
        setMsg({ text: data.error || "Could not save the services menu.", error: true, reload: res.status === 409 });
      }
    } catch {
      setMsg({ text: "Could not save the services menu: check the internet connection and try again.", error: true });
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    if (!window.confirm("Throw away the changes you haven't saved?")) return;
    show({ categories: JSON.parse(saved), version });
    setMsg(null);
  };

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

  return (
    <div className="rd-page rd-page--narrow smenu">
      <PageHeader
        title="Services Menu"
        subtitle="The price list on the website's Services Menu page. Change names and prices, add, delete or move services and categories, then save."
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

      {msg && (
        <div className={`rd-alert ${msg.error ? "rd-alert--error" : "rd-alert--success"}`} role={msg.error ? "alert" : "status"}>
          <span>{msg.text}</span>
          {msg.reload && (
            <button type="button" className="rd-btn rd-btn--ghost rd-btn--sm smenu-alert-btn" onClick={() => window.location.reload()}>
              Reload
            </button>
          )}
        </div>
      )}

      {loadFailed ? (
        <div className="rd-alert rd-alert--error" role="alert">
          <span>Could not load the services menu.</span>
          <button type="button" className="rd-btn rd-btn--ghost rd-btn--sm smenu-alert-btn" onClick={load}>
            Try again
          </button>
        </div>
      ) : !cats ? (
        <p className="rd-empty-note">Loading the menu…</p>
      ) : (
        <>
          <p className="rd-hint smenu-hint">
            {plural(cats.length, "category", "categories")} · {plural(services, "service", "services")}. Prices show on the
            website exactly as you type them, e.g. 50$, 120$ – 170$ or From 170$. A category without services isn&apos;t
            shown.
          </p>

          {cats.map((c, ci) => {
            const name = c.title.trim() || "new category";
            const catBad = showProblems && !c.title.trim() && c.items.some(filled);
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
                      disabled={ci === 0}
                      aria-label={`Move ${name} up`}
                      title="Move category up"
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm"
                      onClick={() => edit((list) => moved(list, ci, ci + 1))}
                      disabled={ci === cats.length - 1}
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
                  </div>
                ) : (
                  <p className="rd-hint smenu-none">No services yet, so the website doesn&apos;t show this category.</p>
                )}
                <ol className="smenu-rows">
                  {c.items.map((r, ri) => {
                    const label = r.title.trim() || `service ${ri + 1}`;
                    const bad = showProblems && !r.title.trim() && !!r.price.trim();
                    return (
                      <li className="smenu-row" key={r.uid}>
                        <input
                          className={`rd-input rd-input--sm smenu-name ${bad ? "is-bad" : ""}`}
                          value={r.title}
                          maxLength={MENU_LIMITS.title}
                          placeholder="Service name"
                          aria-label={`Service ${ri + 1} in ${name}`}
                          aria-invalid={bad || undefined}
                          data-focus={r.uid}
                          onChange={(e) => setRow(ci, ri, { title: e.target.value })}
                        />
                        <input
                          className="rd-input rd-input--sm smenu-price"
                          value={r.price}
                          maxLength={MENU_LIMITS.price}
                          placeholder="Price, e.g. 50$"
                          aria-label={`Price of ${label}`}
                          onChange={(e) => setRow(ci, ri, { price: e.target.value })}
                        />
                        <div className="rd-row-actions">
                          <button
                            type="button"
                            className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm"
                            onClick={() => setRows(ci, (rows) => moved(rows, ri, ri - 1))}
                            disabled={ri === 0}
                            aria-label={`Move ${label} up`}
                            title="Move up"
                          >
                            <ArrowUp size={15} />
                          </button>
                          <button
                            type="button"
                            className="rd-btn rd-btn--quiet rd-btn--icon rd-btn--sm"
                            onClick={() => setRows(ci, (rows) => moved(rows, ri, ri + 1))}
                            disabled={ri === c.items.length - 1}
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
                      </li>
                    );
                  })}
                </ol>
                <button
                  type="button"
                  className="rd-btn rd-btn--ghost rd-btn--sm"
                  onClick={() => addRow(ci)}
                  disabled={c.items.length >= MENU_LIMITS.items}
                >
                  <Plus size={15} /> Add service
                </button>
              </section>
            );
          })}

          {cats.length === 0 && (
            <p className="rd-empty-note">The menu is empty, so the website shows only its title and note. Add a category to start.</p>
          )}

          <button
            type="button"
            className="rd-btn rd-btn--ghost"
            onClick={addCategory}
            disabled={cats.length >= MENU_LIMITS.categories}
          >
            <Plus size={16} /> Add category
          </button>

          {/* the long list keeps Save in reach while there is something to save */}
          {dirty && (
            <div className="smenu-bar">
              <span>You have unsaved changes</span>
              <div className="rd-actions">
                {discardButton}
                {saveButton}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
