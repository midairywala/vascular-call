const attendingScheduleUrl = "https://lblite.lightning-bolt.com/public/5b6aa66a-9d99-41f1-a601-0abaee2d29b4?browserTz=America%2FDetroit";
const peScheduleUrl = "https://lblite.lightning-bolt.com/public/f7a9a327-d438-4a21-97c6-f818e480de95?browserTz=America%2FDetroit";

function detroitDate(monthOffset = 0) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  if (monthOffset) {
    const firstOfMonth = new Date(Date.UTC(Number(values.year), Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", month: "numeric" }).format(now)) - 1 + monthOffset, 1, 12));
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric" }).format(firstOfMonth);
  }
  if (Number(values.hour) < 8) {
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric" }).format(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  }
  return `${values.month} ${Number(values.day)}, ${values.year}`;
}

function employeeFor(html: string, date: string, assignment: string) {
  const slots = html.match(/<div class="Slot"[^>]*>/g) ?? [];
  const slot = slots.find(item => item.includes(`data-date="${date}"`) && item.includes(`data-assign="${assignment}"`));
  return slot?.match(/data-emp="([^"]+)"/)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

function peSpecialty(assignment: string | null) {
  if (!assignment) return null;
  const normalized = assignment.toLowerCase();
  if (normalized.includes("radiology")) return "Interventional Radiology";
  if (normalized.includes("comprehensive vascular")) return "Vascular Surgery";
  if (normalized.includes("cardiology")) return "Interventional Cardiology";
  return assignment;
}

export async function GET() {
  const today = detroitDate();
  const nextMonth = detroitDate(1);
  try {
    const [attendingResponse, peResponse] = await Promise.all([
      fetch(attendingScheduleUrl, { next: { revalidate: 300 } }),
      fetch(peScheduleUrl, { next: { revalidate: 300 } }),
    ]);
    if (!attendingResponse.ok || !peResponse.ok) throw new Error("Schedule source unavailable");
    const [attendingHtml, peHtml] = await Promise.all([attendingResponse.text(), peResponse.text()]);
    return Response.json({
      attending: employeeFor(attendingHtml, today, "PHN PHS Comp Vascular Care Call"),
      pe: peSpecialty(employeeFor(peHtml, today, "PHN PHS PE Response Team")),
      nextPe: peSpecialty(employeeFor(peHtml, nextMonth, "PHN PHS PE Response Team")),
      checkedAt: new Date().toISOString(),
    }, { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch {
    return Response.json({ attending: null, pe: null, nextPe: null, checkedAt: new Date().toISOString() });
  }
}
