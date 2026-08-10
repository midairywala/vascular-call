import postgres from "postgres";

const attendingScheduleUrl = "https://lblite.lightning-bolt.com/public/5b6aa66a-9d99-41f1-a601-0abaee2d29b4?browserTz=America%2FDetroit";
const peScheduleUrl = "https://lblite.lightning-bolt.com/public/f7a9a327-d438-4a21-97c6-f818e480de95?browserTz=America%2FDetroit";

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return postgres(process.env.DATABASE_URL, { ssl: "require", max: 1 });
}

async function recordScheduleChange(sql: ReturnType<typeof postgres>, role: "attending" | "pe_call", name: string | null) {
  if (!name) return;
  const [previous] = await sql<{ name: string }[]>`SELECT name FROM call_changes WHERE role = ${role} ORDER BY id DESC LIMIT 1`;
  if (previous?.name === name) return;
  await sql`INSERT INTO call_changes (role, name, previous_name, changed_by) VALUES (${role}, ${name}, ${previous?.name ?? null}, 'Lightning Bolt schedule')`;
}

function detroitDate(monthOffset = 0) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  if (monthOffset) {
    const firstOfMonth = new Date(Date.UTC(Number(values.year), Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", month: "numeric" }).format(now)) - 1 + monthOffset, 1, 12));
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric" }).format(firstOfMonth);
  }
  if (Number(values.hour) < 5) {
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric" }).format(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  }
  return `${values.month} ${Number(values.day)}, ${values.year}`;
}

function employeeFor(html: string, date: string, assignment: string) {
  const slots = html.match(/<div class="Slot"[^>]*>/g) ?? [];
  const slot = slots.find(item => item.includes(`data-date="${date}"`) && item.includes(`data-assign="${assignment}"`));
  return slot?.match(/data-emp="([^"]+)"/)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

function nextEmployeeFor(html: string, date: string, assignment: string, current: string | null) {
  const slots = html.match(/<div class="Slot"[^>]*>/g) ?? [];
  const currentIndex = slots.findIndex(item => item.includes(`data-date="${date}"`) && item.includes(`data-assign="${assignment}"`));
  if (currentIndex < 0) return null;
  for (const slot of slots.slice(currentIndex + 1)) {
    if (!slot.includes(`data-assign="${assignment}"`)) continue;
    const name = slot.match(/data-emp="([^"]+)"/)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
    const nextDate = slot.match(/data-date="([^"]+)"/)?.[1] ?? null;
    if (name && name !== current) return { name, date: nextDate };
  }
  return null;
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
      fetch(attendingScheduleUrl, { next: { revalidate: 60 } }),
      fetch(peScheduleUrl, { next: { revalidate: 60 } }),
    ]);
    if (!attendingResponse.ok || !peResponse.ok) throw new Error("Schedule source unavailable");
    const [attendingHtml, peHtml] = await Promise.all([attendingResponse.text(), peResponse.text()]);
    const attending = employeeFor(attendingHtml, today, "PHN PHS Comp Vascular Care Call");
    const nextAttending = nextEmployeeFor(attendingHtml, today, "PHN PHS Comp Vascular Care Call", attending);
    const pe = peSpecialty(employeeFor(peHtml, today, "PHN PHS PE Response Team"));
    const nextPe = peSpecialty(employeeFor(peHtml, nextMonth, "PHN PHS PE Response Team"));
    try {
      const sql = db();
      try {
        await recordScheduleChange(sql, "attending", attending);
        await recordScheduleChange(sql, "pe_call", pe);
      } finally { await sql.end(); }
    } catch { /* The live display remains available if change-log storage is unavailable. */ }
    return Response.json({
      attending,
      nextAttending,
      pe,
      nextPe,
      checkedAt: new Date().toISOString(),
    }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } });
  } catch {
    return Response.json({ attending: null, nextAttending: null, pe: null, nextPe: null, checkedAt: new Date().toISOString() });
  }
}
