import { createHash } from "crypto";
import { NextResponse } from "next/server";
import prisma from "../../../prisma";
import { cleanMenu } from "../../utils/serviceMenu";
import type { MenuCategory, MenuService } from "../../utils/serviceMenu";

export const dynamic = "force-dynamic";

/**
 * The services clients book (collection "Product"), for the dashboard's
 * Services Menu page: every service grouped by category, in the order the
 * website shows them (catOrder, then order). Read and written raw, because
 * seeded services have readable string ids that the Prisma model can't load,
 * and duration / catOrder / order aren't in the model.
 *
 * Saving sends the whole list back with the fingerprint it was loaded with:
 * if anything changed since (another tab, Add Item, a category renamed), the
 * save is refused instead of overwriting it. Services keep their ids, so a
 * client's booking in progress still finds them.
 */

type Doc = {
  id: string;
  raw: any;
  title: string;
  cat: string;
  price: string;
  duration: string;
  description: string;
  catOrder: number;
  order: number;
};

/** A number from a raw reply, which can come as {$numberInt: "3"}; NaN when there is none. */
const num = (v: any) =>
  Number(typeof v === "object" && v ? v.$numberInt ?? v.$numberLong ?? v.$numberDouble ?? v.$numberDecimal : v);
/** The id as text: an ObjectId's hex, or a readable id as stored. */
const idOf = (raw: any) => (typeof raw === "object" && raw?.$oid ? raw.$oid : String(raw));

async function readServices(db: any = prisma): Promise<Doc[]> {
  const res: any = await db.$runCommandRaw({
    find: "Product",
    filter: {},
    sort: { catOrder: 1, order: 1, _id: 1 },
    limit: 5000,
    batchSize: 5000,
  });
  const docs: any[] = res?.cursor?.firstBatch || [];
  return docs.map((d) => {
    const duration = num(d.duration);
    return {
      id: idOf(d._id),
      raw: d._id,
      title: String(d.title ?? ""),
      cat: String(d.cat ?? ""),
      price: d.price == null ? "" : String(typeof d.price === "object" ? num(d.price) : d.price),
      duration: Number.isFinite(duration) && duration > 0 ? String(duration) : "",
      description: typeof d.description === "string" ? d.description : "",
      catOrder: num(d.catOrder),
      order: num(d.order),
    };
  });
}

/** Categories in the order their first service comes, as the booking page groups them. */
function group(docs: Doc[]): MenuCategory[] {
  const list: MenuCategory[] = [];
  const byName = new Map<string, MenuCategory>();
  for (const d of docs) {
    let c = byName.get(d.cat);
    if (!c) {
      c = { title: d.cat, from: d.cat, items: [] };
      byName.set(d.cat, c);
      list.push(c);
    }
    c.items.push({ id: d.id, title: d.title, price: d.price, duration: d.duration, description: d.description });
  }
  return list;
}

const fingerprintOf = (docs: Doc[]) =>
  createHash("sha1")
    .update(
      JSON.stringify(
        docs
          .map((d) => [d.id, d.title, d.cat, d.price, d.duration, d.description, d.catOrder, d.order])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      )
    )
    .digest("hex");

const CHANGED_ELSEWHERE =
  "The services were changed somewhere else (another tab, Add Item or Add Category) after you opened this page. Reload to see the latest list, then make your changes again.";

export async function GET() {
  try {
    const docs = await readServices();
    return NextResponse.json({ categories: group(docs), fingerprint: fingerprintOf(docs) });
  } catch (e) {
    console.error("Services read failed:", e);
    return NextResponse.json({ error: "Could not load the services" }, { status: 500 });
  }
}

class Conflict extends Error {}

export async function PUT(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const { categories, problem } = cleanMenu(body?.categories);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });

    const counts = await prisma.$transaction(
      async (tx: any) => {
        const docs = await readServices(tx);
        if (body?.fingerprint !== fingerprintOf(docs)) throw new Conflict();
        const byId = new Map(docs.map((d) => [d.id, d]));
        // The saved services tidied as the page tidies them, so only a service
        // really changed on the page is written ("50.00" stays as it is)
        const before = new Map<string, MenuService & { cat: string }>();
        for (const c of cleanMenu(group(docs)).categories)
          for (const it of c.items) if (it.id) before.set(it.id, { ...it, cat: c.title });
        const kept = new Set<string>();
        const updates: any[] = [];
        const inserts: any[] = [];
        let changed = 0;

        categories.forEach((c, ci) => {
          c.items.forEach((s, si) => {
            const fields = { title: s.title, cat: c.title, price: s.price, description: s.description, catOrder: ci + 1, order: si + 1 };
            const duration = s.duration ? Number(s.duration) : 0;
            if (!s.id) {
              inserts.push({ ...fields, ...(duration ? { duration } : {}), active: true });
              return;
            }
            const d = byId.get(s.id);
            if (!d || kept.has(s.id)) throw new Conflict();
            kept.add(s.id);
            const b = before.get(s.id);
            const sameText =
              !!b &&
              b.cat === c.title &&
              b.title === s.title &&
              b.price === s.price &&
              b.duration === s.duration &&
              b.description === s.description;
            const samePlace = d.catOrder === ci + 1 && d.order === si + 1;
            if (!sameText) {
              changed++;
              updates.push({
                q: { _id: d.raw },
                u: duration ? { $set: { ...fields, duration } } : { $set: fields, $unset: { duration: "" } },
              });
            } else if (!samePlace) {
              // only its place: the rest stays exactly as saved
              updates.push({ q: { _id: d.raw }, u: { $set: { catOrder: ci + 1, order: si + 1 } } });
            }
          });
        });
        const deletes = docs.filter((d) => !kept.has(d.id)).map((d) => ({ q: { _id: d.raw }, limit: 1 }));

        if (updates.length) await tx.$runCommandRaw({ update: "Product", updates });
        if (inserts.length) await tx.$runCommandRaw({ insert: "Product", documents: inserts });
        if (deletes.length) await tx.$runCommandRaw({ delete: "Product", deletes });

        // A renamed category is renamed in the Categories list too (Add Item's
        // choices). In two steps, so two categories can swap names; a name the
        // list already has isn't added twice.
        const renames = categories.filter((c) => c.from && c.from !== c.title);
        if (renames.length) {
          const stamp = Date.now();
          const parked = renames.map((_, i) => `__renaming ${i} ${stamp}__`);
          await tx.$runCommandRaw({
            update: "Cat",
            updates: renames.map((c, i) => ({ q: { title: c.from }, u: { $set: { title: parked[i] } }, multi: true })),
          });
          for (let i = 0; i < renames.length; i++) {
            const title = renames[i].title;
            const taken: any = await tx.$runCommandRaw({ find: "Cat", filter: { title }, limit: 1 });
            if (taken?.cursor?.firstBatch?.length)
              await tx.$runCommandRaw({ delete: "Cat", deletes: [{ q: { title: parked[i] }, limit: 0 }] });
            else
              await tx.$runCommandRaw({ update: "Cat", updates: [{ q: { title: parked[i] }, u: { $set: { title } }, multi: true }] });
          }
        }
        // A category made on this page is offered by Add Item too
        for (const c of categories.filter((c) => c.from === undefined)) {
          const has: any = await tx.$runCommandRaw({ find: "Cat", filter: { title: c.title }, limit: 1 });
          if (!has?.cursor?.firstBatch?.length) await tx.$runCommandRaw({ insert: "Cat", documents: [{ title: c.title }] });
        }

        // moved: services only put in a new place (moving a category moves all of its services)
        return { changed, moved: updates.length - changed, added: inserts.length, deleted: deletes.length };
      },
      { timeout: 20000 }
    );

    const fresh = await readServices();
    return NextResponse.json({ categories: group(fresh), fingerprint: fingerprintOf(fresh), ...counts });
  } catch (e) {
    if (e instanceof Conflict) return NextResponse.json({ error: CHANGED_ELSEWHERE }, { status: 409 });
    console.error("Services save failed:", e);
    return NextResponse.json({ error: "Could not save the services" }, { status: 500 });
  }
}
