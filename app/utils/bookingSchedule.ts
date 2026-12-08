/**
 * Online booking schedule, managed from the dashboard's "Booking Schedule"
 * page (/app1) and read by the website (my-app/app/lib/bookingOptions.js
 * keeps the same defaults and rules). Stored as one document in the
 * BookingSettings collection:
 *
 *  - countries: where an appointment can be booked, with their cities and
 *    time zone (used for the 1-hour reminder emails). A schedule is:
 *      locked       — online booking is paused (the website says it isn't
 *                     available right now and gives the salon's phone);
 *      mode         — "weekly": the weekly hours and specific dates below,
 *                     "dates":  only the dates of its own calendar (`dates`),
 *                               e.g. the days the team travels to KSA;
 *      unavailable  — its locked dates & hours: times the team isn't
 *                     available there, { date, from, until } (all day =
 *                     00:00 to 24:00, a date can have several). The website
 *                     hides them in either mode.
 *    Lebanon has one schedule for all its cities (on the country). Every
 *    other country gives each of its cities its own (`citySchedules`, by the
 *    city's English name), and a date and time can only be open in one city
 *    of a country: the team can't be in two cities at once (cityClashes).
 *    The country itself can still be locked as a whole; its own mode, dates
 *    and unavailable are then only read by a website older than citySchedules.
 *  - weekly:    7 entries, Sunday first (JS getDay()), { open, from, until }.
 *  - overrides: specific dates { date, closed, from, until, note } that
 *    replace the weekly hours of that day (a holiday, a late opening…).
 *
 * Nothing saved yet = every day open, 08:00 to midnight, Lebanon / KSA / Kuwait.
 */

import { LEBANON } from "./appointments";

export type City = [string, string];
export type CountryDate = { date: string; from: string; until: string };
export type CountryMode = "weekly" | "dates";
/** Hours of a date the team isn't available in a place (all day = 00:00 to 24:00). */
export type LockedTime = { date: string; from: string; until: string };
/** When a place (a country, or a city abroad) can be booked. */
export type PlaceSchedule = { locked: boolean; mode: CountryMode; dates: CountryDate[]; unavailable: LockedTime[] };
/** A city's own schedule (every country but Lebanon); `city` is its English name. */
export type CitySchedule = PlaceSchedule & { city: string };
export type Country = PlaceSchedule & {
  name: string;
  ar: string;
  timeZone: string;
  cities: City[];
  /** One per city, in the order of `cities`; absent for Lebanon */
  citySchedules?: CitySchedule[];
};
export type DayHours = { open: boolean; from: string; until: string };
export type Override = { date: string; closed: boolean; from: string; until: string; note?: string };
export type BookingSettings = { countries: Country[]; weekly: DayHours[]; overrides: Override[] };

export const SLOT_MINUTES = 30;
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const LEBANON_CITIES: City[] = [
  ['Beirut', 'بيروت'],
  ['Adma', 'أدما'],
  ['Ajaltoun', 'عجلتون'],
  ['Aley', 'عاليه'],
  ['Amchit', 'عمشيت'],
  ['Amioun', 'أميون'],
  ['Anfeh', 'أنفه'],
  ['Anjar', 'عنجر'],
  ['Antelias', 'أنطلياس'],
  ['Aramoun', 'عرمون'],
  ['Arsal', 'عرسال'],
  ['Baabda', 'بعبدا'],
  ['Baakleen', 'بعقلين'],
  ['Baalbek', 'بعلبك'],
  ['Bar Elias', 'برالياس'],
  ['Barja', 'برجا'],
  ['Batroun', 'البترون'],
  ['Bchamoun', 'بشامون'],
  ['Bcharre', 'بشري'],
  ['Bebnine', 'ببنين'],
  ['Beit Mery', 'بيت مري'],
  ['Beiteddine', 'بيت الدين'],
  ['Bhamdoun', 'بحمدون'],
  ['Bikfaya', 'بكفيا'],
  ['Bint Jbeil', 'بنت جبيل'],
  ['Bourj el Barajneh', 'برج البراجنة'],
  ['Bourj Hammoud', 'برج حمود'],
  ['Broummana', 'برمانا'],
  ['Byblos (Jbeil)', 'جبيل'],
  ['Chebaa', 'شبعا'],
  ['Chekka', 'شكا'],
  ['Chhim', 'شحيم'],
  ['Chiyah', 'الشياح'],
  ['Chmestar', 'شمسطار'],
  ['Choueifat', 'الشويفات'],
  ['Chtaura', 'شتورة'],
  ['Damour', 'الدامور'],
  ['Dbayeh', 'ضبية'],
  ['Deir el Ahmar', 'دير الأحمر'],
  ['Deir el Qamar', 'دير القمر'],
  ['Dekwaneh', 'الدكوانة'],
  ['Dhour el Choueir', 'ضهور الشوير'],
  ['Douma', 'دوما'],
  ['Ehden', 'إهدن'],
  ['El Mina', 'الميناء'],
  ['Fanar', 'الفنار'],
  ['Faraya', 'فاريا'],
  ['Furn el Chebbak', 'فرن الشباك'],
  ['Ghazieh', 'الغازية'],
  ['Ghazir', 'غزير'],
  ['Ghobeiry', 'الغبيري'],
  ['Hadath', 'الحدث'],
  ['Halba', 'حلبا'],
  ['Hammana', 'حمانا'],
  ['Haret Hreik', 'حارة حريك'],
  ['Harissa', 'حريصا'],
  ['Hasbaya', 'حاصبيا'],
  ['Hasroun', 'حصرون'],
  ['Hazmieh', 'الحازمية'],
  ['Hermel', 'الهرمل'],
  ['Jal el Dib', 'جل الديب'],
  ['Jdeideh', 'الجديدة'],
  ['Jezzine', 'جزين'],
  ['Jiyeh', 'الجية'],
  ['Joub Jannine', 'جب جنين'],
  ['Jounieh', 'جونية'],
  ['Kahaleh', 'الكحالة'],
  ['Kfar Roummane', 'كفررمان'],
  ['Kfardebian', 'كفرذبيان'],
  ['Kfarshima', 'كفرشيما'],
  ['Khiam', 'الخيام'],
  ['Kousba', 'كوسبا'],
  ['Machghara', 'مشغرة'],
  ['Maghdoucheh', 'مغدوشة'],
  ['Majdal Anjar', 'مجدل عنجر'],
  ['Mansourieh', 'المنصورية'],
  ['Marjayoun', 'مرجعيون'],
  ['Minieh', 'المنية'],
  ['Moukhtara', 'المختارة'],
  ['Naameh', 'الناعمة'],
  ['Nabatieh', 'النبطية'],
  ['Naqoura', 'الناقورة'],
  ['Qab Elias', 'قب الياس'],
  ['Qana', 'قانا'],
  ['Qaraoun', 'القرعون'],
  ['Qartaba', 'قرطبا'],
  ['Qobayat', 'القبيات'],
  ['Rabieh', 'الرابية'],
  ['Ras Baalbek', 'رأس بعلبك'],
  ['Rashaya', 'راشيا'],
  ['Rayak', 'رياق'],
  ['Saadnayel', 'سعدنايل'],
  ['Saghbine', 'صغبين'],
  ['Sarafand', 'الصرفند'],
  ['Sidon (Saida)', 'صيدا'],
  ['Sin el Fil', 'سن الفيل'],
  ['Sir el Danniyeh', 'سير الضنية'],
  ['Sofar', 'صوفر'],
  ['Tabarja', 'طبرجا'],
  ['Tannourine', 'تنورين'],
  ['Tebnine', 'تبنين'],
  ['Tripoli', 'طرابلس'],
  ['Tyre (Sour)', 'صور'],
  ['Zahle', 'زحلة'],
  ['Zalka', 'الزلقا'],
  ['Zgharta', 'زغرتا'],
  ['Zouk Mikael', 'ذوق مكايل'],
  ['Zouk Mosbeh', 'ذوق مصبح'],
];

/** Open for booking on the weekly hours (a new or default country). */
export const bookable = () => ({
  locked: false,
  mode: "weekly" as CountryMode,
  dates: [] as CountryDate[],
  unavailable: [] as LockedTime[],
});

/** Lebanon keeps one schedule for all its cities; every other country gives each city its own. */
export const schedulesByCity = (country: string) => country.trim() !== LEBANON;

/** The same city name, whatever the spaces and letter case. */
export const sameCity = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A new city abroad: clients can't book it until its dates are chosen (or it opens every day). */
export const newCitySchedule = (city: string): CitySchedule => ({
  city,
  locked: false,
  mode: "dates",
  dates: [],
  unavailable: [],
});

export const DEFAULT_COUNTRIES: Country[] = [
  { name: "Lebanon", ar: "لبنان", timeZone: "Asia/Beirut", cities: LEBANON_CITIES, ...bookable() },
  { name: "KSA", ar: "السعودية", timeZone: "Asia/Riyadh", cities: [["Riyadh", "الرياض"], ["Jeddah", "جدة"]], ...bookable() },
  { name: "Kuwait", ar: "الكويت", timeZone: "Asia/Kuwait", cities: [["Kuwait City", "مدينة الكويت"]], ...bookable() },
];

export const DEFAULT_WEEKLY: DayHours[] = Array.from({ length: 7 }, () => ({ open: true, from: "08:00", until: "24:00" }));

export const TIME_ZONES = [
  "Asia/Beirut", "Asia/Riyadh", "Asia/Kuwait", "Asia/Dubai", "Asia/Qatar", "Asia/Bahrain", "Asia/Muscat",
  "Asia/Amman", "Asia/Damascus", "Asia/Baghdad", "Africa/Cairo", "Europe/Istanbul", "Europe/London",
  "Europe/Paris", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "America/Toronto", "Australia/Sydney",
];

const isTime = (v: any) => typeof v === "string" && /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(v);
const isIso = (v: any) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** A place's own calendar: one entry per date, oldest first. */
export function normalizeDates(list: any): CountryDate[] {
  const byDate = new Map<string, CountryDate>();
  (Array.isArray(list) ? list : [])
    .filter((d: any) => isIso(d?.date))
    .forEach((d: any) =>
      byDate.set(d.date, {
        date: d.date,
        from: isTime(d.from) ? d.from : "08:00",
        until: isTime(d.until) ? d.until : "24:00",
      })
    );
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export const ALL_DAY = { from: "00:00", until: "24:00" };
export const isAllDay = (t: { from: string; until: string }) => t.from === ALL_DAY.from && t.until === ALL_DAY.until;

/** A place's locked dates & hours, by date then start; a missing time means the whole day. */
export function normalizeUnavailable(list: any): LockedTime[] {
  const byKey = new Map<string, LockedTime>();
  (Array.isArray(list) ? list : [])
    .filter((t: any) => isIso(t?.date))
    .forEach((t: any) => {
      const lock = {
        date: t.date,
        from: isTime(t.from) ? t.from : ALL_DAY.from,
        until: isTime(t.until) ? t.until : ALL_DAY.until,
      };
      byKey.set(`${lock.date} ${lock.from} ${lock.until}`, lock);
    });
  return Array.from(byKey.values()).sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from));
}

/**
 * Each city's own schedule, in the order of the cities. Saved before cities
 * had their own (no list yet): every city keeps the country's schedule, as
 * the website applied it to all of them. A city missing from a saved list
 * (added since) starts like a new city.
 */
function normalizeCitySchedules(list: any, c: Country): CitySchedule[] {
  if (!Array.isArray(list)) {
    return c.cities.map(([city]) => ({
      city,
      locked: false,
      mode: c.mode,
      dates: c.dates.map((d) => ({ ...d })),
      unavailable: c.unavailable.map((t) => ({ ...t })),
    }));
  }
  return c.cities.map(([city]) => {
    const own = list.find((x: any) => typeof x?.city === "string" && sameCity(x.city, city));
    if (!own) return newCitySchedule(city);
    return {
      city,
      locked: own.locked === true,
      mode: (own.mode === "weekly" ? "weekly" : "dates") as CountryMode,
      dates: normalizeDates(own.dates),
      unavailable: normalizeUnavailable(own.unavailable),
    };
  });
}

/** One appointment country cleaned up; outside Lebanon each city gets its own schedule. */
function normalizeCountry(c: any): Country {
  const country: Country = {
    name: String(c?.name || "").trim(),
    ar: String(c?.ar || "").trim(),
    timeZone: String(c?.timeZone || "Asia/Beirut").trim(),
    cities: (Array.isArray(c?.cities) ? c.cities : [])
      .map((x: any) =>
        Array.isArray(x) ? [String(x[0] || "").trim(), String(x[1] || "").trim()] : [String(x || "").trim(), ""]
      )
      .filter((x: City) => x[0]) as City[],
    locked: c?.locked === true,
    mode: (c?.mode === "dates" ? "dates" : "weekly") as CountryMode,
    dates: normalizeDates(c?.dates),
    unavailable: normalizeUnavailable(c?.unavailable),
  };
  if (schedulesByCity(country.name)) country.citySchedules = normalizeCitySchedules(c?.citySchedules, country);
  return country;
}

/** Cleans what the page sends / what is stored; anything missing falls back to the defaults. */
export function normalizeSettings(raw: any): BookingSettings {
  const countries: Country[] = (Array.isArray(raw?.countries) ? raw.countries : [])
    .map(normalizeCountry)
    .filter((c: Country) => c.name && c.cities.length);
  const weekly: DayHours[] = DEFAULT_WEEKLY.map((def, i) => {
    const w = Array.isArray(raw?.weekly) ? raw.weekly[i] : null;
    if (!w) return { ...def };
    return { open: w.open !== false, from: isTime(w.from) ? w.from : def.from, until: isTime(w.until) ? w.until : def.until };
  });
  const byDate = new Map<string, Override>();
  (Array.isArray(raw?.overrides) ? raw.overrides : [])
    .filter((o: any) => isIso(o?.date))
    .forEach((o: any) =>
      byDate.set(o.date, {
        date: o.date,
        closed: !!o.closed,
        from: isTime(o.from) ? o.from : "08:00",
        until: isTime(o.until) ? o.until : "24:00",
        note: o.note ? String(o.note).slice(0, 120) : "",
      })
    );
  return {
    countries: countries.length ? countries : DEFAULT_COUNTRIES.map(normalizeCountry),
    weekly,
    overrides: Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
const toMin = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** Start times between two "HH:MM" (until excluded), every 30 minutes. */
export function slotsBetween(from: string, until: string): string[] {
  const out: string[] = [];
  for (let m = toMin(from); m + SLOT_MINUTES <= toMin(until); m += SLOT_MINUTES) out.push(hhmm(m));
  return out;
}

/** Start times as ranges, each lasting 30 minutes: ["10:00", "10:30", "14:00"] → "10:00–11:00, 14:00–14:30". */
export function hoursLabel(hours: string[]): string {
  const ranges: [number, number][] = [];
  hours
    .map(toMin)
    .sort((a, b) => a - b)
    .forEach((m) => {
      const last = ranges[ranges.length - 1];
      if (last && last[1] === m) last[1] = m + SLOT_MINUTES;
      else if (!last || last[1] < m) ranges.push([m, m + SLOT_MINUTES]);
    });
  return ranges.map(([a, b]) => `${hhmm(a)}–${hhmm(b)}`).join(", ");
}

/** Does the 30-minute start time `hour` fall in one of these locked hours? */
export const isLockedAt = (locks: { from: string; until: string }[], hour: string) =>
  locks.some((t) => toMin(hour) < toMin(t.until) && toMin(hour) + SLOT_MINUTES > toMin(t.from));

/** The weekly hours and specific dates: what a schedule set to "weekly" follows. */
type Rules = Pick<BookingSettings, "weekly" | "overrides">;

/** Start times of a date before a schedule's locked hours: its own calendar, else the specific date or weekday. */
function openHours(settings: Rules, iso: string, p?: Pick<PlaceSchedule, "mode" | "dates">): string[] {
  if (p?.mode === "dates") {
    const own = p.dates.find((x) => x.date === iso);
    return own ? slotsBetween(own.from, own.until) : [];
  }
  const o = settings.overrides.find((x) => x.date === iso);
  if (o) return o.closed ? [] : slotsBetween(o.from, o.until);
  const [y, m, d] = iso.split("-").map(Number);
  const day = settings.weekly[new Date(y, m - 1, d).getDay()];
  return day?.open ? slotsBetween(day.from, day.until) : [];
}

/**
 * The start times a schedule (a country's or a city's) opens on a date,
 * minus its locked dates & hours. Its Lock switch isn't applied here.
 */
export function scheduleHours(
  settings: Rules,
  iso: string,
  p: Pick<PlaceSchedule, "mode" | "dates" | "unavailable">
): string[] {
  const open = openHours(settings, iso, p);
  const locks = p.unavailable.filter((t) => t.date === iso);
  return locks.length ? open.filter((h) => !isLockedAt(locks, h)) : open;
}

/**
 * The open start times of a date ("YYYY-MM-DD") under these settings, in an
 * appointment country and city when given: none if the country or the city
 * is locked, else the schedule's own calendar or the specific date or
 * weekday, minus its locked dates & hours. A country whose cities have their
 * own schedules, without a city: the times any of its cities is open.
 */
export function hoursFor(settings: BookingSettings, iso: string, country?: string, city?: string): string[] {
  const c = country ? settings.countries.find((x) => x.name === country) : undefined;
  if (!c) return openHours(settings, iso);
  if (c.locked) return [];
  const places: PlaceSchedule[] = !c.citySchedules
    ? [c]
    : city
      ? c.citySchedules.filter((x) => sameCity(x.city, city))
      : c.citySchedules;
  const open = new Set(places.filter((p) => !p.locked).flatMap((p) => scheduleHours(settings, iso, p)));
  return Array.from(open).sort();
}

/** Two cities of a country open at the same time: on every open day (both follow the weekly hours), or on `date` at `hours`. */
export type CityClash<T extends CitySchedule = CitySchedule> = {
  a: T;
  b: T;
  everyDay?: boolean;
  date?: string;
  hours?: string[];
};

/**
 * When two cities of a country are open at the same time, from date `from`
 * on. The team can't be in two cities at once, so a date and time belongs to
 * one city only. Locking a city (or its country) pauses its bookings without
 * giving its dates away, so locked cities count too.
 */
export function cityClashes<T extends CitySchedule>(settings: Rules, cities: T[], from = ""): CityClash<T>[] {
  const weeklyOpen = settings.weekly.some((w) => w.open && slotsBetween(w.from, w.until).length > 0);
  const out: CityClash<T>[] = [];
  cities.forEach((a, i) =>
    cities.slice(i + 1).forEach((b) => {
      if (a.mode === "weekly" && b.mode === "weekly" && weeklyOpen) {
        out.push({ a, b, everyDay: true });
        return;
      }
      // the dates either one opens on its own calendar (two "weekly" ones: the specific dates)
      const days = new Set<string>();
      [a, b].forEach((p) => p.mode === "dates" && p.dates.forEach((d) => days.add(d.date)));
      if (a.mode === "weekly" && b.mode === "weekly") settings.overrides.forEach((o) => days.add(o.date));
      Array.from(days)
        .filter((d) => d >= from)
        .sort()
        .forEach((date) => {
          const theirs = new Set(scheduleHours(settings, date, b));
          const hours = scheduleHours(settings, date, a).filter((h) => theirs.has(h));
          if (hours.length) out.push({ a, b, date, hours });
        });
    })
  );
  return out;
}

/** What is wrong with a clash, for a message (`day` formats its date). */
export const clashText = (country: string, x: CityClash, day: (iso: string) => string = (d) => d) =>
  x.everyDay
    ? `${country}: ${x.a.city} and ${x.b.city} are both open on every open day. A date and time can only belong to one city, so set one of them to “Only chosen dates”.`
    : `${country}: ${x.a.city} and ${x.b.city} are both open on ${day(x.date!)}, ${hoursLabel(x.hours!)}. A date and time can only belong to one city.`;

/**
 * Why one country's schedule can't be saved (the first problem found), or
 * null: a date closing before it opens, locked hours ending before they
 * start, or, abroad, two cities of the same name or open at the same time.
 * `day` formats dates in the messages.
 */
export function countryProblem(settings: Rules, c: Country, day: (iso: string) => string = (d) => d): string | null {
  const places: { label: string; p: PlaceSchedule }[] = c.citySchedules
    ? c.citySchedules.map((p) => ({ label: `${c.name}, ${p.city}`, p }))
    : [{ label: c.name, p: c }];
  for (const { label, p } of places) {
    // its own calendar: every date needs its closing time after its opening time
    const bad = p.mode === "dates" && p.dates.find((d) => d.from >= d.until);
    if (bad) return `${label}, ${day(bad.date)}: the closing time must be after the opening time.`;
    // locked hours: each one has to end after it starts
    const badLock = p.unavailable.find((t) => t.from >= t.until);
    if (badLock) return `${label}, ${day(badLock.date)}: the locked hours must end after they start.`;
  }
  if (!c.citySchedules) return null;
  const twin = c.cities.find(([en], i) => c.cities.findIndex(([x]) => sameCity(x, en)) !== i);
  if (twin) return `${c.name} has two cities called ${twin[0]}. Give each city its own name.`;
  const clash = cityClashes(settings, c.citySchedules)[0];
  return clash ? clashText(c.name, clash, day) : null;
}

/**
 * Why a schedule can't be saved (the first problem found), or null: an open
 * day of the weekly hours or specific dates closing before it opens, or a
 * country's problem (countryProblem). `day` formats dates in the messages.
 */
export function scheduleProblem(settings: BookingSettings, day: (iso: string) => string = (d) => d): string | null {
  for (const d of [...settings.weekly, ...settings.overrides]) {
    if (("closed" in d ? !d.closed : d.open) && d.from >= d.until) {
      return "Each open day needs its closing time after its opening time.";
    }
  }
  for (const c of settings.countries) {
    const problem = countryProblem(settings, c, day);
    if (problem) return problem;
  }
  return null;
}
