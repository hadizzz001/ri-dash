/**
 * The services clients book on the website (collection "Product"), edited on
 * the dashboard's Services Menu page (/service-menu) as categories of
 * services in the order the website shows them. The booking page and the
 * website's Services Menu (/service1) both read this one list, so their
 * services and prices are always the same.
 *
 * Each service: name, price in USD (saved as text, as the Prisma model
 * wants), duration in minutes (optional), description (optional, shown on
 * the booking page). The order is saved as catOrder (the category's place)
 * and order (the service's place in its category).
 */

export type MenuService = { id?: string; title: string; price: string; duration: string; description: string };
export type MenuCategory = { title: string; from?: string; items: MenuService[] };

export const MENU_LIMITS = { categories: 60, items: 300, title: 120, description: 1000, maxPrice: 100000, maxDuration: 1440 };

/** One line of text: spaces tidied, cut at `max` characters. */
const line = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** A price as saved ("50", "12.5"), or null when it isn't a price. */
export const priceText = (v: unknown) => {
  const s = String(v ?? "").replace(/[$\s]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n <= MENU_LIMITS.maxPrice ? String(n) : null;
};

/** Minutes as saved, "" for none, or null when it isn't a whole number of minutes. */
export const durationText = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= MENU_LIMITS.maxDuration ? String(n) : null;
};

/**
 * The list as it is saved: text tidied, rows with nothing typed dropped, and
 * categories without services dropped (a category is just the name its
 * services share). `problem` says what has to be fixed before saving.
 */
export function cleanMenu(input: unknown): { categories: MenuCategory[]; problem: string | null } {
  if (!Array.isArray(input)) return { categories: [], problem: "Nothing to save: reload the page and try again." };
  const categories: MenuCategory[] = [];
  let problem: string | null = null;
  const flag = (text: string) => {
    if (!problem) problem = text;
  };
  const names = new Set<string>();

  for (const c of input) {
    const title = line(c?.title, MENU_LIMITS.title);
    const items: MenuService[] = [];
    for (const it of Array.isArray(c?.items) ? c.items : []) {
      const name = line(it?.title, MENU_LIMITS.title);
      const rawPrice = String(it?.price ?? "").trim();
      const rawDuration = String(it?.duration ?? "").trim();
      const description = String(it?.description ?? "").trim().slice(0, MENU_LIMITS.description);
      if (!name && !rawPrice && !rawDuration && !description) continue;
      const where = title || "a category without a name";
      const label = name || "a service without a name";
      if (!name) flag(`A service in “${where}” has no name: type it or delete the row.`);
      const price = priceText(rawPrice);
      if (price === null)
        flag(rawPrice ? `The price of “${label}” isn't a price: type a number such as 50 or 12.5.` : `Type a price for “${label}” (0 if it's free).`);
      const duration = durationText(rawDuration);
      if (duration === null) flag(`The duration of “${label}” must be whole minutes, from 1 to ${MENU_LIMITS.maxDuration}.`);
      items.push({
        ...(typeof it?.id === "string" && it.id ? { id: it.id } : {}),
        title: name,
        price: price ?? rawPrice,
        duration: duration ?? rawDuration,
        description,
      });
    }
    if (!items.length) continue;
    if (!title) flag("A category has services but no name: type its name.");
    else if (names.has(title.toLowerCase()))
      flag(`Two categories are called “${title}”: give them different names, or move the services into one.`);
    names.add(title.toLowerCase());
    if (items.length > MENU_LIMITS.items) flag(`“${title}” has more than ${MENU_LIMITS.items} services.`);
    const from = typeof c?.from === "string" ? c.from : undefined;
    categories.push({ title, ...(from !== undefined ? { from } : {}), items });
  }
  if (categories.length > MENU_LIMITS.categories) flag(`The list can have up to ${MENU_LIMITS.categories} categories.`);
  return { categories, problem };
}
