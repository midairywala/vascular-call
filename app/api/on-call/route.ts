import postgres from "postgres";
import { timingSafeEqual } from "node:crypto";

const defaults = {
  resident: ["Zachary Adkins", "Mohammed Dairywala", "Jake Presto", "Shourya Verma", "Caiden Walter"],
  attending: ["William Oppat", "Pritham Reddy", "Alison Maringo"],
};

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return postgres(process.env.DATABASE_URL, { ssl: "require", max: 1 });
}

let schemaReady: Promise<void> | null = null;

async function initializeSchema(sql: ReturnType<typeof postgres>) {
  await sql`CREATE TABLE IF NOT EXISTS call_changes (id BIGSERIAL PRIMARY KEY, role TEXT NOT NULL, name TEXT NOT NULL, previous_name TEXT, changed_by TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`CREATE TABLE IF NOT EXISTS call_people (id BIGSERIAL PRIMARY KEY, role TEXT NOT NULL, name TEXT NOT NULL, phone TEXT, sort_order INTEGER NOT NULL, UNIQUE(role, name))`;
  await sql`ALTER TABLE call_people ADD COLUMN IF NOT EXISTS phone TEXT`;
  await sql`CREATE INDEX IF NOT EXISTS call_changes_role_id_idx ON call_changes (role, id DESC)`;
  const [{ count }] = await sql<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM call_people`;
  if (!count) for (const role of ["resident", "attending"] as const) for (const [index, name] of defaults[role].entries()) await sql`INSERT INTO call_people (role, name, sort_order) VALUES (${role}, ${name}, ${index})`;
  await sql`UPDATE call_people SET phone = '901-413-4721' WHERE role = 'resident' AND name = 'Zachary Adkins' AND phone IS NULL`;
  await sql`UPDATE call_people SET phone = '713-572-7863' WHERE role = 'resident' AND name = 'Mohammed Dairywala' AND phone IS NULL`;
  const [{ changeCount }] = await sql<{ changeCount: number }[]>`SELECT COUNT(*)::int AS "changeCount" FROM call_changes`;
  if (!changeCount) {
    await sql`INSERT INTO call_changes (role, name, changed_by) VALUES ('resident', ${defaults.resident[0]}, 'Call office')`;
    await sql`INSERT INTO call_changes (role, name, changed_by) VALUES ('attending', ${defaults.attending[0]}, 'Call office')`;
  }
}

function ensureTables(sql: ReturnType<typeof postgres>) {
  schemaReady ??= initializeSchema(sql).catch(error => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

type PinIdentity = { name: string; pin: string };

function configuredIdentities(): PinIdentity[] {
  const identities: PinIdentity[] = [];
  if (process.env.ADMIN_PIN) identities.push({ name: "Call Office", pin: process.env.ADMIN_PIN });
  if (process.env.MOHAMMED_PIN) identities.push({ name: "Mohammed Dairywala", pin: process.env.MOHAMMED_PIN });
  if (process.env.ZACHARY_PIN) identities.push({ name: "Zachary Adkins", pin: process.env.ZACHARY_PIN });
  return identities;
}

function pinMatches(candidate: string, configured: string) {
  const left = Buffer.from(candidate);
  const right = Buffer.from(configured);
  return left.length === right.length && timingSafeEqual(left, right);
}

function authenticatedIdentity(request: Request) {
  const pin = request.headers.get("x-admin-pin") ?? "";
  return configuredIdentities().find(identity => pinMatches(pin, identity.pin))?.name ?? null;
}

export async function GET() {
  const sql = db();
  try {
    await ensureTables(sql);
    const changes = await sql`SELECT id::int, role, name, previous_name AS "previousName", changed_by AS "changedBy", updated_at AS "updatedAt" FROM call_changes ORDER BY id DESC LIMIT 20`;
    const latestByRole = new Map<string, (typeof changes)[number]>();
    for (const change of changes) {
      if (!latestByRole.has(change.role)) latestByRole.set(change.role, change);
    }
    const assignments = [...latestByRole.values()];
    const rows = await sql`SELECT role, name, phone FROM call_people ORDER BY role, sort_order, id`;
    const people = { resident: rows.filter(row => row.role === "resident").map(row => ({ name: row.name, phone: row.phone })), attending: rows.filter(row => row.role === "attending").map(row => ({ name: row.name, phone: row.phone })) };
    return Response.json({ assignments, changes, people });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to load schedule" }, { status: 500 }); }
  finally { await sql.end(); }
}

export async function POST(request: Request) {
  const changedBy = authenticatedIdentity(request);
  if (!changedBy) return Response.json({ error: "Invalid PIN" }, { status: 401 });
  const sql = db();
  try {
    await ensureTables(sql);
    const body = await request.json() as { role?: string; name?: string };
    const role = body.role?.trim(), name = body.name?.trim();
    if (role !== "resident" || !name) return Response.json({ error: "Only the resident on-call assignment can be updated here." }, { status: 400 });
    const [person] = await sql`SELECT name FROM call_people WHERE role = ${role} AND name = ${name}`;
    if (!person) return Response.json({ error: "That person is not on the current roster." }, { status: 400 });
    const [previous] = await sql`SELECT name FROM call_changes WHERE role = ${role} ORDER BY id DESC LIMIT 1`;
    const [created] = await sql`INSERT INTO call_changes (role, name, previous_name, changed_by) VALUES (${role}, ${name}, ${previous?.name ?? null}, ${changedBy}) RETURNING id::int, role, name, previous_name AS "previousName", changed_by AS "changedBy", updated_at AS "updatedAt"`;
    return Response.json(created, { status: 201 });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to update schedule" }, { status: 500 }); }
  finally { await sql.end(); }
}

export async function PUT(request: Request) {
  if (!authenticatedIdentity(request)) return Response.json({ error: "Invalid PIN" }, { status: 401 });
  const sql = db();
  try {
    await ensureTables(sql);
    const body = await request.json() as { people?: Record<"resident" | "attending", Array<{ name: string; phone: string | null }>> };
    if (!body.people?.resident?.length || !body.people?.attending?.length) return Response.json({ error: "Each roster needs at least one person." }, { status: 400 });
    if (body.people.resident.some(person => !/^\d{3}-\d{3}-\d{4}$/.test(person.phone ?? ""))) return Response.json({ error: "Every resident requires a valid phone number." }, { status: 400 });
    await sql.begin(async transaction => {
      await transaction`DELETE FROM call_people`;
      for (const role of ["resident", "attending"] as const) for (const [index, person] of body.people![role].entries()) if (person.name.trim()) await transaction`INSERT INTO call_people (role, name, phone, sort_order) VALUES (${role}, ${person.name.trim().slice(0, 80)}, ${person.phone?.trim() || null}, ${index})`;
    });
    return Response.json({ people: body.people });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to update roster" }, { status: 500 }); }
  finally { await sql.end(); }
}
