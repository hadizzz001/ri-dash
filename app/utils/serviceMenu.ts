/**
 * The Services Menu: the price list on the website's /service1 page, kept in
 * one ServiceMenu document (_id "menu") and edited on the dashboard's
 * Services Menu page (/service-menu). Prices are text, shown on the website
 * exactly as typed ("50$", "120$ – 170$", "From 170$-220$").
 *
 * DEFAULT_SERVICE_MENU is the menu as it was hardcoded on the website. It is
 * saved to the database the first time the dashboard page opens; the website
 * shows its own copy of it (my-app/app/lib/serviceMenu.js) until then.
 */

export type MenuItem = { title: string; price: string };
export type MenuCategory = { title: string; items: MenuItem[] };

export const MENU_LIMITS = { categories: 60, items: 200, title: 120, price: 60 };

const rows = (list: [string, string][]): MenuItem[] => list.map(([title, price]) => ({ title, price }));

export const DEFAULT_SERVICE_MENU: MenuCategory[] = [
  {
    title: "Hair",
    items: rows([
      ["Hair Wash", "10$"],
      ["Blow Dry", "25$"],
      ["Blow Dry With (EX)", "35$"],
    ]),
  },
  {
    title: "Hair Cuts Service",
    items: rows([
      ["Hair Cut", "50$"],
      ["Fringe Cut", "25$"],
      ["Kid’s Cut", "35$"],
      ["Hair Trim", "35$"],
    ]),
  },
  {
    title: "Hair Normal",
    items: rows([
      ["Simple Hairstyle", "35$"],
      ["Wave Hair", "35$"],
      ["Wave – Long", "45$"],
    ]),
  },
  {
    title: "Hair Coloring Service",
    items: rows([
      ["Igora Roots", "60$"],
      ["Inoa Roots", "70$"],
      ["Igora Full Color", "70$"],
      ["Igora Full Color – Long", "80$"],
      ["Inoa Full Color – Long", "90$"],
      ["Face Framing", "100$"],
      ["Toner / Rinsage – Short", "35$"],
      ["Toner / Rinsage – Long", "50$"],
      ["Scalp Bleach", "100$"],
      ["Color Project – Short", "250$"],
      ["Color Project – Long", "400$"],
      ["Balayage with Toner", "120$ – 170$"],
    ]),
  },
  {
    title: "(Healthy) Hair Treatments",
    items: rows([
      ["RAFI DAHAM Collagen", "100$ – 160$"],
      ["Caviar Treatment", "25$ – 50$"],
      ["GTOX Treatment", "From 170$-220$"],
      ["CRESTAL Treatment – Short", "150$"],
      ["CRESTAL Treatment – Long", "220$"],
      ["EXTE BB Cream – Short", "35$"],
      ["EXTE BB Cream – Long", "45$"],
      ["BLOWOUT Treatment – Short", "200$"],
      ["BLOWOUT Treatment – Long", "300$"],
    ]),
  },
  {
    title: "Hair Styles",
    items: rows([
      ["Curly Hair Style", "45$"],
      ["Wedding Up Do / Hairstyle", "70$"],
      ["Half Up", "50$"],
      ["Ponytail", "50$"],
      ["Wet Look Style", "35$"],
      ["Retro Classic Style", "90$"],
      ["Bride`s Hair (In Salon)", "600$"],
      ["Bride`s Hair (Outside)", "1300$"],
      ["ENGAGEMENT Hair (In Salon)", "300$"],
      ["ENGAGEMENT Hair (Outside)", "700$"],
    ]),
  },
  {
    title: "HAIR EXTENSION",
    items: rows([
      ["Micro Extension", "1.5$- 3$ (1 pc.)"],
      ["Tape Extension (Planted)", "320$"],
      ["Tape Extension (Normal)", "250$"],
      ["Front Wigs Full lase", "800$. 1300$"],
      ["bangs half haed", "350$ 500$"],
    ]),
  },
];

/** One line of text: spaces tidied, cut at `max` characters. */
const line = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * The menu as it is saved: names and prices tidied, rows with neither a name
 * nor a price dropped, and categories with no name and no services dropped.
 * `problem` says what has to be fixed before saving (a price without a
 * service name, services without a category name, too many rows).
 */
export function cleanMenu(input: unknown): { categories: MenuCategory[]; problem: string | null } {
  if (!Array.isArray(input)) return { categories: [], problem: "Nothing to save: reload the page and try again." };
  const categories: MenuCategory[] = [];
  let problem: string | null = null;
  const flag = (text: string) => {
    if (!problem) problem = text;
  };

  for (const c of input) {
    const title = line(c?.title, MENU_LIMITS.title);
    const items: MenuItem[] = [];
    for (const it of Array.isArray(c?.items) ? c.items : []) {
      const name = line(it?.title, MENU_LIMITS.title);
      const price = line(it?.price, MENU_LIMITS.price);
      if (!name && !price) continue;
      if (!name) flag(`A price in “${title || "a category without a name"}” has no service name: type the name or delete the row.`);
      items.push({ title: name, price });
    }
    if (!title && !items.length) continue;
    if (!title) flag("A category has services but no name: type its name.");
    if (items.length > MENU_LIMITS.items) flag(`“${title}” has more than ${MENU_LIMITS.items} services.`);
    categories.push({ title, items });
  }
  if (categories.length > MENU_LIMITS.categories) flag(`The menu can have up to ${MENU_LIMITS.categories} categories.`);
  return { categories, problem };
}
