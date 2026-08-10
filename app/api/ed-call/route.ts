import postgres from "postgres";

const scheduleUrl = "https://lblite.lightning-bolt.com/public/a9f987ad-cf59-4b9f-872d-5183f30c31b2?browserTz=America%2FDetroit";
const ourPhysicians = ["oppat", "maringo", "reddy"];
const otherPhysicians = ["patel", "iljas", "bazzi"];

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return postgres(process.env.DATABASE_URL, { ssl: "require", max: 1 });
}

async function recordEdCoverage(status: "yes" | "no" | "unknown") {
  const name = status === "yes" ? "Comprehensive Vascular Care" : status === "no" ? "Vascular Associates of Michigan" : null;
  if (!name) return;
  const sql = db();
  try {
    const [previous] = await sql<{ name: string }[]>`SELECT name FROM call_changes WHERE role = 'ed_call' ORDER BY id DESC LIMIT 1`;
    if (previous?.name !== name) await sql`INSERT INTO call_changes (role, name, previous_name, changed_by) VALUES ('ed_call', ${name}, ${previous?.name ?? null}, 'Lightning Bolt schedule')`;
  } finally { await sql.end(); }
}

function scheduleDate() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  if (Number(values.hour) < 5) {
    const prior = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric" }).format(prior);
  }
  return `${values.month} ${Number(values.day)}, ${values.year}`;
}

function coverageStatus(physician: string | null): "yes" | "no" | "unknown" {
  const surname = physician?.split(" ").at(-1)?.toLowerCase() ?? "";
  return ourPhysicians.includes(surname) ? "yes" : otherPhysicians.includes(surname) ? "no" : "unknown";
}

function nextCoverageFor(html: string, date: string, currentStatus: "yes" | "no" | "unknown") {
  const slots = html.match(/<div class="Slot"[^>]*>/g) ?? [];
  const currentIndex = slots.findIndex(slot => slot.includes(`data-date="${date}"`) && slot.includes('data-assign="PHN PHS Vascular Surgery Call"'));
  if (currentIndex < 0) return null;
  for (const slot of slots.slice(currentIndex + 1)) {
    if (!slot.includes('data-assign="PHN PHS Vascular Surgery Call"')) continue;
    const physician = slot.match(/data-emp="([^"]+)"/)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
    const status = coverageStatus(physician);
    if (status !== "unknown" && status !== currentStatus) {
      return { status, date: slot.match(/data-date="([^"]+)"/)?.[1] ?? null };
    }
  }
  return null;
}

export async function GET() {
  const date = scheduleDate();
  try {
    const response = await fetch(scheduleUrl, { next: { revalidate: 60 } });
    if (!response.ok) throw new Error("Schedule source unavailable");
    const html = await response.text();
    const slots = html.match(/<div class="Slot"[^>]*>/g) ?? [];
    const tag = slots.find(slot => slot.includes(`data-date="${date}"`) && slot.includes('data-assign="PHN PHS Vascular Surgery Call"'));
    const physician = tag?.match(/data-emp="([^"]+)"/)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
    const status = coverageStatus(physician);
    const nextCoverage = nextCoverageFor(html, date, status);
    try { await recordEdCoverage(status); } catch { /* The live display remains available if change-log storage is unavailable. */ }
    return Response.json({ status, physician, date, nextCoverage, checkedAt: new Date().toISOString() }, { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=120" } });
  } catch {
    return Response.json({ status: "unknown", physician: null, date, nextCoverage: null, checkedAt: new Date().toISOString() });
  }
}
