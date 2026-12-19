/**
 * "Your appointment was updated" message sent from the dashboard on WhatsApp.
 * Same layout as the website's booking message (my-app/app/lib/bookingMessage.js)
 * so the client sees every detail of the booking, in their language.
 */
import { LEBANON, computeTotals, discountPercentOf, paymentFeePercentFor } from "./appointments";
import { whatsappNumber } from "./phoneNumbers";

type Lang = "en" | "ar" | "fr";

const T = {
  en: {
    updated: "Your booking at Rafi Daham Hair Beauty Salon has been updated.",
    cancelledMsg: "Your booking at Rafi Daham Hair Beauty Salon has been cancelled.",
    details: "Booking Details:",
    reference: "Booking reference",
    name: "Name",
    phone: "Phone",
    email: "Email",
    location: "Location",
    staff: "Preference",
    staffs: { hijab: "Hijab", rafi: "Rafi", regular: "General" } as Record<string, string>,
    serviceType: "Service type",
    serviceTypes: { salon: "Salon service", home: "Home service" } as Record<string, string>,
    paymentMethod: "Payment method",
    paymentMethods: { whish: "Whish", card: "Visa / Mastercard", bank: "Bank transfer", cash: "Cash" } as Record<string, string>,
    date: "Date",
    time: "Time",
    duration: "Duration",
    services: "Services",
    subtotal: "Subtotal",
    homeFee: "Home service (×2)",
    discount: "Discount",
    tax: "Tax",
    paymentFee: "Payment fee",
    total: "Total",
    deposit: "Deposit to confirm (25%)",
    notes: "Notes",
    status: "Status",
    statuses: {
      pending: "Booked",
      confirmed: "Confirmed",
      cancelled: "Cancelled",
    } as Record<string, string>,
    paid: "Payment",
    paidYes: "Paid ✓",
    mins: "mins",
    welcome: "We look forward to welcoming you and providing you with an exceptional experience.",
    thanks: "Thank you for choosing Rafi Daham.",
  },
  ar: {
    updated: "تم تعديل حجزك لدى صالون رافي دهام للشعر والتجميل.",
    cancelledMsg: "تم إلغاء حجزك لدى صالون رافي دهام للشعر والتجميل.",
    details: "تفاصيل الحجز:",
    reference: "رقم الحجز",
    name: "الاسم",
    phone: "الهاتف",
    email: "البريد الإلكتروني",
    location: "الموقع",
    staff: "التفضيل",
    staffs: { hijab: "محجبة", rafi: "رافي", regular: "عام" } as Record<string, string>,
    serviceType: "نوع الخدمة",
    serviceTypes: { salon: "خدمة في الصالون", home: "خدمة منزلية" } as Record<string, string>,
    paymentMethod: "طريقة الدفع",
    paymentMethods: { whish: "Whish", card: "Visa / Mastercard", bank: "تحويل مصرفي", cash: "نقداً" } as Record<string, string>,
    date: "التاريخ",
    time: "الوقت",
    duration: "المدة",
    services: "الخدمات",
    subtotal: "المجموع الفرعي",
    homeFee: "خدمة منزلية (ضعف السعر)",
    discount: "الخصم",
    tax: "الضريبة",
    paymentFee: "رسوم الدفع",
    total: "الإجمالي",
    deposit: "العربون للتأكيد (25%)",
    notes: "ملاحظات",
    status: "الحالة",
    statuses: { pending: "محجوز", confirmed: "مؤكد", cancelled: "ملغى" } as Record<string, string>,
    paid: "الدفع",
    paidYes: "مدفوع ✓",
    mins: "دقيقة",
    welcome: "نتطلّع إلى استقبالك وتقديم تجربة استثنائية لك.",
    thanks: "شكراً لاختيارك رافي دهام.",
  },
  fr: {
    updated: "Votre réservation au salon Rafi Daham Hair Beauty a été modifiée.",
    cancelledMsg: "Votre réservation au salon Rafi Daham Hair Beauty a été annulée.",
    details: "Détails de la réservation :",
    reference: "Référence",
    name: "Nom",
    phone: "Téléphone",
    email: "E-mail",
    location: "Lieu",
    staff: "Préférence",
    staffs: { hijab: "Hijab", rafi: "Rafi", regular: "Général" } as Record<string, string>,
    serviceType: "Type de service",
    serviceTypes: { salon: "Au salon", home: "À domicile" } as Record<string, string>,
    paymentMethod: "Mode de paiement",
    paymentMethods: { whish: "Whish", card: "Visa / Mastercard", bank: "Virement bancaire", cash: "Espèces" } as Record<string, string>,
    date: "Date",
    time: "Heure",
    duration: "Durée",
    services: "Services",
    subtotal: "Sous-total",
    homeFee: "Service à domicile (×2)",
    discount: "Remise",
    tax: "Taxe",
    paymentFee: "Frais de paiement",
    total: "Total",
    deposit: "Acompte de confirmation (25 %)",
    notes: "Remarques",
    status: "Statut",
    statuses: { pending: "Réservé", confirmed: "Confirmé", cancelled: "Annulé" } as Record<string, string>,
    paid: "Paiement",
    paidYes: "Payé ✓",
    mins: "min",
    welcome: "Nous avons hâte de vous accueillir et de vous offrir une expérience exceptionnelle.",
    thanks: "Merci d’avoir choisi Rafi Daham.",
  },
};

const LOCALES: Record<Lang, string> = { en: "en-GB", ar: "ar-EG", fr: "fr-FR" };
const money = (n: any) => `$${(Number(n) || 0).toFixed(2)}`;

export const messageLang = (lang?: string | null): Lang =>
  lang === "ar" || lang === "fr" ? lang : "en";

const longDate = (iso: string, lang: Lang) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return iso || "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALES[lang], {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
};

export function buildUpdateMessage(b: any, langIn?: string | null): string {
  const lang = messageLang(langIn);
  const t = T[lang];
  const cart = (b.cart || []).map((c: any) => ({
    title: String(c.title || ""),
    price: Number(c.price) || 0,
    qty: Math.max(1, Number(c.qty) || 1),
    duration: c.duration ? Number(c.duration) : null,
  }));
  const totals = computeTotals(cart, {
    country: b.country,
    city: b.city,
    serviceType: b.serviceType,
    taxPercent: Number(b.taxPercent) || 0,
    discountPercent: discountPercentOf(b),
    paymentFeePercent: paymentFeePercentFor(b.paymentMethod, b),
  });
  const minutes = cart.reduce((a: number, c: any) => a + (c.duration || 0) * c.qty, 0);

  const services = cart.map(
    (i: any) =>
      `• ${i.title}${i.qty > 1 ? ` x${i.qty}` : ""} — ${money(i.price * i.qty)}${
        i.duration ? ` (${i.duration} ${t.mins})` : ""
      }`
  );
  const extra = totals.homeFee || totals.tax || totals.discount || totals.paymentFee
    ? [
        `${t.subtotal}: ${money(totals.subtotal)}`,
        totals.homeFee ? `${t.homeFee}: ${money(totals.homeFee)}` : null,
        totals.discount ? `${t.discount} (${totals.discountPercent}%): -${money(totals.discount)}` : null,
        totals.tax ? `${t.tax} (${totals.taxPercent}%): ${money(totals.tax)}` : null,
        totals.paymentFee ? `${t.paymentFee} (${totals.paymentFeePercent}%): ${money(totals.paymentFee)}` : null,
      ]
    : [];
  const payment = t.paymentMethods[b.paymentMethod];
  const status = t.statuses[b.status || "pending"];
  const deposit = b.country && b.country !== LEBANON ? totals.deposit : 0;

  return [
    b.status === "cancelled" ? t.cancelledMsg : t.updated,
    "",
    `*${t.details}*`,
    b.reference ? `${t.reference}: ${b.reference}` : null,
    status ? `${t.status}: ${status}` : null,
    `${t.name}: ${b.name}`,
    // kept left to right in Arabic, or +961 71 123 456 shows its groups reversed
    b.phone ? `${t.phone}: ${lang === "ar" ? `\u2066${b.phone}\u2069` : b.phone}` : null,
    b.email ? `${t.email}: ${b.email}` : null,
    b.city || b.country ? `${t.location}: ${[b.city, b.country].filter(Boolean).join(", ")}` : null,
    t.staffs[b.staff] ? `${t.staff}: ${t.staffs[b.staff]}` : null,
    t.serviceTypes[b.serviceType] ? `${t.serviceType}: ${t.serviceTypes[b.serviceType]}` : null,
    payment ? `${t.paymentMethod}: ${payment}` : null,
    `${t.date}: ${longDate(b.date, lang)}`,
    `${t.time}: ${b.hour}`,
    minutes ? `${t.duration}: ${minutes} ${t.mins}` : null,
    "",
    `${t.services}:`,
    ...services,
    "",
    ...extra,
    `${t.total}: ${money(totals.total)}`,
    deposit && !b.paid ? `${t.deposit}: ${money(deposit)}` : null,
    b.paid ? `${t.paid}: ${t.paidYes}` : null,
    b.notes ? `${t.notes}: ${b.notes}` : null,
    "",
    b.status === "cancelled" ? null : t.welcome,
    b.status === "cancelled" ? null : "",
    t.thanks,
  ]
    .filter((l) => l !== null)
    .join("\n");
}

/** wa.me link with the message pre-filled (a phone saved without its code is taken as Lebanese, see whatsappNumber). */
export const whatsappLink = (phone: string, text: string) =>
  `https://wa.me/${whatsappNumber(String(phone || ""))}?text=${encodeURIComponent(text)}`;
