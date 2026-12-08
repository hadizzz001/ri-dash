import { NextResponse } from "next/server";
import prisma from "../../../prisma";
import { normalizeSettings, scheduleProblem } from "../../utils/bookingSchedule";

export const dynamic = "force-dynamic";

/**
 * The online booking schedule (countries with their locked dates & hours,
 * each city's own schedule outside Lebanon, weekly days & hours, specific
 * dates). One document in the BookingSettings collection, read by the
 * website; absent = the defaults (every day open 08:00–24:00, Lebanon / KSA
 * / Kuwait). Saving refuses two cities of a country open at the same time.
 */
async function readRaw() {
  const res: any = await prisma.$runCommandRaw({ find: "BookingSettings", filter: {}, limit: 1 });
  return res?.cursor?.firstBatch?.[0] || null;
}

export async function GET() {
  try {
    return NextResponse.json(normalizeSettings(await readRaw()));
  } catch (e) {
    console.error("Booking settings read failed:", e);
    return NextResponse.json({ error: "Could not load the booking schedule" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const settings = normalizeSettings(await req.json());
    // Closing before opening, two cities of a country open at the same time…
    const problem = scheduleProblem(settings);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    await prisma.$runCommandRaw({
      update: "BookingSettings",
      updates: [{ q: {}, u: { $set: { ...settings, updatedAt: { $date: new Date().toISOString() } } }, upsert: true }],
    } as any);
    return NextResponse.json(settings);
  } catch (e) {
    console.error("Booking settings save failed:", e);
    return NextResponse.json({ error: "Could not save the booking schedule" }, { status: 500 });
  }
}
