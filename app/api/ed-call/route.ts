const scheduleUrl = "https://lblite.lightning-bolt.com/public/a9f987ad-cf59-4b9f-872d-5183f30c31b2?browserTz=America%2FDetroit";
const ourPhysicians = ["oppat", "maringo", "reddy"];
const otherPhysicians = ["patel", "iljas", "bazzi"];

function scheduleDate() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  if (Number(values.hour) < 8) {
    const prior = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "long", day: "numeric" }).format(prior);
  }
  return `${values.month} ${Number(values.day)}, ${values.year}`;
}

export async function GET() {
  const date = scheduleDate();
  try {
    const response = await fetch(scheduleUrl, { next: { revalidate: 300 } });
    if (!response.ok) throw new Error("Schedule source unavailable");
    const html = await response.text();
    const slots = html.match(/<div class="Slot"[^>]*>/g) ?? [];
    const tag = slots.find(slot => slot.includes(`data-date="${date}"`) && slot.includes('data-assign="PHN PHS Vascular Surgery Call"'));
    const physician = tag?.match(/data-emp="([^"]+)"/)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
    const surname = physician?.split(" ").at(-1)?.toLowerCase() ?? "";
    const status = ourPhysicians.includes(surname) ? "yes" : otherPhysicians.includes(surname) ? "no" : "unknown";
    return Response.json({ status, physician, date, checkedAt: new Date().toISOString() }, { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch {
    return Response.json({ status: "unknown", physician: null, date, checkedAt: new Date().toISOString() });
  }
}
