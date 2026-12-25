import { NextResponse } from "next/server";
import prisma from "../../../prisma";
import { DEFAULT_SERVICE_MENU, cleanMenu } from "../../utils/serviceMenu";

export const dynamic = "force-dynamic";

/**
 * The Services Menu (the website's /service1 price list): one ServiceMenu
 * document, _id "menu", with its categories and a version number that goes
 * up at every save. The first read saves the menu that was hardcoded on the
 * website, so nothing on it is lost. Saving sends back the version it
 * started from, so two people (or two tabs) can't overwrite each other.
 */
const ID = "menu";
const now = () => ({ $date: new Date().toISOString() });

async function readMenu() {
  const res: any = await prisma.$runCommandRaw({ find: "ServiceMenu", filter: { _id: ID }, limit: 1 });
  return res?.cursor?.firstBatch?.[0] || null;
}

/** A number from a raw command's reply, which can come as {$numberInt: "3"}. */
const num = (v: any) => Number(typeof v === "object" && v ? v.$numberInt ?? v.$numberLong ?? v.$numberDouble : v);
const versionOf = (doc: any) => {
  const n = num(doc?.version);
  return Number.isInteger(n) && n > 0 ? n : 1;
};

export async function GET() {
  try {
    let doc = await readMenu();
    if (!doc) {
      // Inserted only if it is still missing, so two first visits don't add it twice
      await prisma.$runCommandRaw({
        update: "ServiceMenu",
        updates: [
          {
            q: { _id: ID },
            u: { $setOnInsert: { categories: DEFAULT_SERVICE_MENU, version: 1, createdAt: now(), updatedAt: now() } },
            upsert: true,
          },
        ],
      } as any);
      doc = await readMenu();
    }
    return NextResponse.json({ categories: cleanMenu(doc?.categories ?? []).categories, version: versionOf(doc) });
  } catch (e) {
    console.error("Services menu read failed:", e);
    return NextResponse.json({ error: "Could not load the services menu" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const { categories, problem } = cleanMenu(body?.categories);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    const version = Number(body?.version);
    if (!Number.isInteger(version) || version < 1) {
      return NextResponse.json({ error: "Reload the page, then make your changes again." }, { status: 400 });
    }

    // Saved only if nobody saved since this page loaded the menu
    const sameVersion = version === 1 ? { $or: [{ version: 1 }, { version: { $exists: false } }] } : { version };
    const res: any = await prisma.$runCommandRaw({
      update: "ServiceMenu",
      updates: [{ q: { _id: ID, ...sameVersion }, u: { $set: { categories, version: version + 1, updatedAt: now() } } }],
    } as any);
    if (!num(res?.n)) {
      return NextResponse.json(
        {
          error:
            "Someone saved the menu in another tab or on another device after you opened this page. Reload to see their changes, then make yours again.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json({ categories, version: version + 1 });
  } catch (e) {
    console.error("Services menu save failed:", e);
    return NextResponse.json({ error: "Could not save the services menu" }, { status: 500 });
  }
}
