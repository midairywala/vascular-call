"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Role = "resident" | "attending";
type CoverageRole = Role | "pe_call";
type Assignment = { id: number; role: CoverageRole; name: string; updatedAt: string; changedBy: string };
type Change = Assignment & { previousName: string | null };
type Person = { name: string; phone: string | null };
type People = Record<Role, Person[]>;
type EdCall = { status: "yes" | "no" | "unknown"; physician: string | null; date: string | null; checkedAt: string };
type LiveCoverage = { attending: string | null; pe: string | null; nextPe: string | null; checkedAt: string };

const defaultPeople: People = {
  resident: [
    { name: "Zachary Adkins", phone: "901-413-4721" },
    { name: "Mohammed Dairywala", phone: "713-572-7863" },
    { name: "Jake Presto", phone: null }, { name: "Shourya Verma", phone: null }, { name: "Caiden Walter", phone: null },
  ],
  attending: [{ name: "William Oppat", phone: null }, { name: "Pritham Reddy", phone: null }, { name: "Alison Maringo", phone: null }],
};

function peCoverageFor(monthOffset = 0) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", year: "numeric", month: "numeric" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const monthIndex = Number(values.year) * 12 + Number(values.month) - (2026 * 12 + 7);
  const rotation = ["Interventional Radiology", "Vascular Surgery", "Interventional Cardiology"];
  return rotation[(((monthIndex + monthOffset) % 3) + 3) % 3];
}

const roleLabel = (role: CoverageRole) => role === "resident" ? "Resident" : role === "attending" ? "Attending" : "PE Call";

function PinInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, index) => value[index] ?? "");

  function setDigit(index: number, next: string) {
    const digit = next.replace(/\D/g, "").slice(-1);
    const updated = [...digits]; updated[index] = digit;
    onChange(updated.join("").slice(0, 6));
    if (digit && index < 5) refs.current[index + 1]?.focus();
  }

  return <div className="pinField" onPaste={event => {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    event.preventDefault(); onChange(pasted); refs.current[Math.min(pasted.length, 6) - 1]?.focus();
  }}>
    <div className="pinLabel"><span>Your personal update PIN</span><small>6 digits</small></div>
    <div className="pinBoxes">
      {digits.map((digit, index) => <input key={index} ref={element => { refs.current[index] = element; }} type="password" inputMode="numeric" autoComplete="one-time-code" maxLength={1} value={digit} placeholder=" " aria-label={`PIN digit ${index + 1}`} onChange={event => setDigit(index, event.target.value)} onKeyDown={event => {
        if (event.key === "Backspace" && !digit && index > 0) { event.preventDefault(); const updated = [...digits]; updated[index - 1] = ""; onChange(updated.join("")); refs.current[index - 1]?.focus(); }
        if (event.key === "ArrowLeft" && index > 0) refs.current[index - 1]?.focus();
        if (event.key === "ArrowRight" && index < 5) refs.current[index + 1]?.focus();
      }} />)}
    </div>
  </div>;
}

export default function Home() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [changes, setChanges] = useState<Change[]>([]);
  const [people, setPeople] = useState<People>(defaultPeople);
  const [loading, setLoading] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [role, setRole] = useState<Role>("resident");
  const [name, setName] = useState(defaultPeople.resident[0].name);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [lastSeenId, setLastSeenId] = useState(0);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [draftPeople, setDraftPeople] = useState<People>(defaultPeople);
  const [adminPin, setAdminPin] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [edCall, setEdCall] = useState<EdCall | null>(null);
  const [liveCoverage, setLiveCoverage] = useState<LiveCoverage | null>(null);

  const load = useCallback(async (quiet = false) => {
    try {
      const response = await fetch("/api/on-call", { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load schedule");
      const data = await response.json() as { assignments: Assignment[]; changes: Change[]; people: People };
      setAssignments(data.assignments);
      setChanges(data.changes);
      if (data.people) { setPeople(data.people); setDraftPeople(data.people); }
      const edResponse = await fetch("/api/ed-call", { cache: "no-store" });
      if (edResponse.ok) setEdCall(await edResponse.json() as EdCall);
      const coverageResponse = await fetch("/api/live-coverage", { cache: "no-store" });
      if (coverageResponse.ok) setLiveCoverage(await coverageResponse.json() as LiveCoverage);
      const newest = data.changes[0];
      if (quiet && newest && lastSeenId && newest.id > lastSeenId) {
        setMessage(`${newest.changedBy} changed the on-call ${roleLabel(newest.role).toLowerCase()} to ${newest.name}.`);
        if (Notification.permission === "granted") {
          new Notification("Vascular call schedule updated", { body: `${roleLabel(newest.role)}: ${newest.name}` });
        }
      }
      if (newest) setLastSeenId(newest.id);
    } catch {
      if (!quiet) setMessage("The schedule could not be loaded. Please try again.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [lastSeenId]);

  useEffect(() => {
    window.localStorage.removeItem("vascular-call-name");
    window.localStorage.removeItem("vascular-call-pin");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => void load(true), 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const byRole = useMemo(() => Object.fromEntries(assignments.map(item => [item.role, item])) as Partial<Record<CoverageRole, Assignment>>, [assignments]);

  function choicesFor(nextRole: Role) { return people[nextRole]; }

  function openUpdate(nextRole: Role) {
    setRole(nextRole);
    setAdminPin("");
    const choices = choicesFor(nextRole);
    setName(byRole[nextRole]?.name ?? choices[0]?.name ?? "");
    setMessage("");
    setPanelOpen(true);
  }

  async function save(nextName = name) {
    if (!nextName) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/on-call", {
        method: "POST",
        headers: { "content-type": "application/json", "x-admin-pin": adminPin },
        body: JSON.stringify({ role, name: nextName }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error);
      setPanelOpen(false);
      setMessage(`${roleLabel(role)} updated to ${nextName}. Everyone viewing the board will see the change.`);
      await load(true);
    } catch (error) {
      setMessage(error instanceof Error && error.message === "Invalid PIN" ? "The internal update PIN is incorrect." : "That change did not go through. Please try again.");
    } finally {
      setAdminPin("");
      setSaving(false);
    }
  }

  async function saveRoster() {
    const cleaned = Object.fromEntries(Object.entries(draftPeople).map(([key, entries]) => [key, entries.map(person => ({ name: person.name.trim(), phone: person.phone?.trim() || null })).filter(person => person.name)])) as People;
    if (!cleaned.resident.length || !cleaned.attending.length) return setMessage("Each roster needs at least one person.");
    if (cleaned.resident.some(person => !/^\d{3}-\d{3}-\d{4}$/.test(person.phone ?? ""))) return setMessage("Every resident needs a phone number in 555-555-5555 format.");
    setSaving(true);
    try {
      const response = await fetch("/api/on-call", { method: "PUT", headers: { "content-type": "application/json", "x-admin-pin": adminPin }, body: JSON.stringify({ people: cleaned }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error);
      setPeople(cleaned); setRosterOpen(false); setMessage("The internal rosters have been updated.");
    } catch (error) {
      setMessage(error instanceof Error && error.message === "Invalid PIN" ? "The internal update PIN is incorrect." : "The roster could not be saved.");
    } finally { setAdminPin(""); setSaving(false); }
  }

  async function enableAlerts() {
    if (!("Notification" in window)) return setMessage("Alerts are not supported on this device.");
    const result = await Notification.requestPermission();
    setMessage(result === "granted" ? "Change alerts are on for this device." : "Alerts were not enabled. The board will still update automatically.");
  }

  function updateDraftPerson(itemRole: Role, index: number, field: keyof Person, value: string) {
    const formatted = field === "phone" ? value.replace(/\D/g, "").slice(0, 10).replace(/^(\d{3})(\d)/, "$1-$2").replace(/^(\d{3}-\d{3})(\d)/, "$1-$2") : value;
    setDraftPeople(current => ({ ...current, [itemRole]: current[itemRole].map((person, personIndex) => personIndex === index ? { ...person, [field]: formatted } : person) }));
  }

  function removeDraftPerson(itemRole: Role, index: number) {
    setDraftPeople(current => ({ ...current, [itemRole]: current[itemRole].filter((_, personIndex) => personIndex !== index) }));
  }

  function addDraftPerson(itemRole: Role) {
    setDraftPeople(current => ({ ...current, [itemRole]: [...current[itemRole], { name: "", phone: null }] }));
  }

  const selectablePeople = choicesFor(role);
  const peCoverage = liveCoverage?.pe ?? peCoverageFor();
  const nextPeCoverage = liveCoverage?.nextPe ?? peCoverageFor(1);

  return (
    <main>
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Vascular Call home">
          <span className="brandMark" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M6.5 16H11l2 6.5 3-13.5 3 10.5 2-5 1.5 1.5h3" /></svg></span><span>Vascular Call</span>
        </a>
        <div className="live"><span /> Live schedule</div>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow">TODAY · {new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date())}</div>
        <h1>Who’s on call?</h1>
        <p>Vascular Surgery · 24-hour call coverage</p>
      </section>

      {message && <div className="notice" role="status">{message}<button onClick={() => setMessage("")} aria-label="Dismiss">×</button></div>}

      <section className="cards" aria-busy={loading}>
        {(["resident", "attending"] as Role[]).map((itemRole) => {
          const item = byRole[itemRole];
          const displayName = itemRole === "attending" ? liveCoverage?.attending ?? item?.name : item?.name;
          const phone = people[itemRole].find(person => person.name === item?.name)?.phone;
          return <article className={`callCard ${itemRole}`} key={itemRole}>
            <div className="cardLabel"><span className="roleIcon">{itemRole === "resident" ? "R" : "A"}</span> ON-CALL {roleLabel(itemRole).toUpperCase()}</div>
            <h2>{loading ? "Loading…" : displayName ?? "Not assigned"}</h2>
            <p className="status"><span /> On call now</p>
            {itemRole === "resident" && phone && <a className="callResident" href={`tel:${phone.replace(/\D/g, "")}`} aria-label={`Call ${item?.name} at ${phone}`}><span>☎</span> Call resident <small>{phone}</small></a>}
            <div className="cardFooter">
              <span>{itemRole === "attending" && liveCoverage?.attending ? "Live from Lightning Bolt" : item ? `Updated ${new Date(item.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Needs assignment"}</span>
              {itemRole === "attending" ? <a href="https://lblite.lightning-bolt.com/public/5b6aa66a-9d99-41f1-a601-0abaee2d29b4?browserTz=America%2FDetroit" target="_blank" rel="noreferrer">View schedule ↗</a> : <button onClick={() => openUpdate(itemRole)}>Change</button>}
            </div>
          </article>;
        })}
      </section>

      <section className="peSection">
        <article className="peCard">
          <div className="peIdentity"><span className="peIcon" aria-hidden="true"><svg viewBox="0 0 64 64"><path className="lungOutline" d="M30 22c-5-8-12-10-17-4C6 25 6 40 10 51c1 4 5 6 9 5l7-2c3-1 4-4 4-8V22Z"/><path className="lungOutline" d="M34 22c5-8 12-10 17-4 7 7 7 22 3 33-1 4-5 6-9 5l-7-2c-3-1-4-4-4-8V22Z"/><path className="airway" d="M32 8v14M32 22c-6 2-9 6-11 10m11-10c6 2 9 6 11 10M22 31l-6 2m7 3-6 4m6 2-5 5m23-16 7 2m-7 3 6 4m-6 2 5 5"/></svg></span><div><div className="cardLabel">PULMONARY EMBOLISM COVERAGE</div><h2>{peCoverage}</h2><p className="status"><span /> On call this month</p></div></div>
          <div className="peAction"><span className="autoSync"><i /> Live schedule</span><small>Next month: {nextPeCoverage}</small></div>
        </article>
      </section>

      <section className="edSection">
        <article className={`edCard ${edCall?.status ?? "unknown"}`}>
          <div className="edBadge" aria-label="Emergency department"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17h12l-1-7a5 5 0 0 0-10 0l-1 7Z"/><path d="M4 20h16M12 3v2M5 7l1.5 1.5M19 7l-1.5 1.5"/></svg></div>
          <div className="edCopy"><div className="cardLabel">SOUTHFIELD / NOVI ER COVERAGE</div><h2>{!edCall ? "Checking schedule…" : edCall.status === "yes" ? "Comprehensive Vascular Care is on call for the ER" : edCall.status === "no" ? "Vascular Associates of Michigan is on call for the ER" : "ED call unavailable"}</h2><p>{!edCall ? "The public schedule is being checked." : edCall.status === "yes" ? "Drs. Oppat, Reddy, and Maringo Group" : edCall.status === "no" ? "Drs. Iljas, Patel, and Bazzi Group" : "The public schedule could not be confirmed right now."}</p></div>
          <div className="edMeta"><span className="autoSync"><i /> Auto-updated</span><a href="https://lblite.lightning-bolt.com/public/a9f987ad-cf59-4b9f-872d-5183f30c31b2?browserTz=America%2FDetroit" target="_blank" rel="noreferrer">View source schedule ↗</a></div>
        </article>
      </section>

      <section className="actions">
        <button className="primary" onClick={() => openUpdate("resident")}><span>↻</span> Update who’s on call</button>
        <button className="secondary" onClick={enableAlerts}>◌ Get change alerts</button>
        <button className="textAction" onClick={() => { setAdminPin(""); setDraftPeople(people); setRosterOpen(true); }}>Manage internal rosters</button>
        <p>No account needed · Updates appear automatically</p>
      </section>

      <section className="history">
        <div><span className="sectionIcon">↗</span><div><h3>Recent changes</h3><p>A simple record of schedule updates</p></div></div>
        <ul>
          {changes.filter(change => change.role !== "pe_call").slice(0, 4).map(change => <li key={change.id}>
            <span className={`dot ${change.role}`} />
            <div><strong>{change.name}</strong> became on-call {roleLabel(change.role).toLowerCase()}<small>Changed by {change.changedBy}</small></div>
            <time>{new Date(change.updatedAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</time>
          </li>)}
          {!changes.length && !loading && <li className="empty">No changes yet.</li>}
        </ul>
      </section>

      <footer>For clinical coordination only. For emergencies, use your hospital’s established paging system.</footer>

      {panelOpen && <div className="modalBackdrop" onMouseDown={() => setPanelOpen(false)}>
        <section className="modal" role="dialog" aria-modal="true" aria-labelledby="update-title" onMouseDown={event => event.stopPropagation()}>
          <button className="close" onClick={() => setPanelOpen(false)} aria-label="Close">×</button>
          <div className="modalIcon">↻</div>
          <h2 id="update-title">Update on-call coverage</h2>
          <p>Choose the role and the person taking call.</p>
          <div className="roleTabs">
            {(["resident", "attending"] as Role[]).map(option => <button key={option} className={role === option ? "active" : ""} onClick={() => { setRole(option); setName(choicesFor(option)[0]?.name ?? ""); setPickerOpen(false); }}>{roleLabel(option)}</button>)}
          </div>
          <div className="fieldLabel">Who is taking call?</div>
          <div className={`personPicker ${pickerOpen ? "open" : ""}`}>
            <button className="pickerTrigger" type="button" aria-haspopup="listbox" aria-expanded={pickerOpen} onClick={() => setPickerOpen(current => !current)}>
              <span className="personAvatar">{name.split(" ").map(part => part[0]).slice(0,2).join("")}</span>
              <span><strong>{name}</strong><small>{roleLabel(role)}</small></span>
              <span className="chevron">⌄</span>
            </button>
            {pickerOpen && <div className="pickerMenu" role="listbox" aria-label="Select who is taking call">
              {selectablePeople.map(person => <button key={person.name} type="button" role="option" aria-selected={name === person.name} className={name === person.name ? "selected" : ""} onClick={() => { setName(person.name); setPickerOpen(false); }}>
                <span className="personAvatar">{person.name.split(" ").map(part => part[0]).slice(0,2).join("")}</span><span>{person.name}</span>{name === person.name && <span className="check">✓</span>}
              </button>)}
            </div>}
          </div>
          <PinInput value={adminPin} onChange={setAdminPin} />
          <p className="identityHint">Your PIN securely identifies who made this change. It is cleared immediately after every attempt.</p>
          <button className="confirm" disabled={saving || adminPin.length !== 6} onClick={() => void save()}>{saving ? "Updating…" : `Confirm ${roleLabel(role).toLowerCase()}`}</button>
        </section>
      </div>}
      {rosterOpen && <div className="modalBackdrop" onMouseDown={() => setRosterOpen(false)}>
        <section className="modal rosterModal" role="dialog" aria-modal="true" aria-labelledby="roster-title" onMouseDown={event => event.stopPropagation()}>
          <button className="close" onClick={() => setRosterOpen(false)} aria-label="Close">×</button>
          <div className="modalIcon">✎</div><h2 id="roster-title">Manage internal rosters</h2>
          <p>Edit individual team members below. Changes update the on-call menus everywhere.</p>
          {(["resident", "attending"] as Role[]).map(itemRole => <section className="rosterGroup" key={itemRole}>
            <div className="rosterHeading"><div><span className={`rosterRole ${itemRole}`}>{itemRole === "resident" ? "R" : "A"}</span><strong>{roleLabel(itemRole)}s</strong></div><span>{draftPeople[itemRole].length} people</span></div>
            <div className="rosterList">
              {draftPeople[itemRole].map((person, index) => <div className={`personRow ${itemRole === "resident" ? "withPhone" : ""}`} key={`${itemRole}-${index}`}>
                <span className="dragHandle" aria-hidden="true">⋮⋮</span>
                <span className="personAvatar">{person.name ? person.name.split(" ").map(part => part[0]).slice(0,2).join("") : "+"}</span>
                <div className="personFields"><input value={person.name} onChange={event => updateDraftPerson(itemRole, index, "name", event.target.value)} placeholder="Full name" aria-label={`${roleLabel(itemRole)} ${index + 1} name`} />
                {itemRole === "resident" && <input className="phoneInput" value={person.phone ?? ""} inputMode="tel" onChange={event => updateDraftPerson(itemRole, index, "phone", event.target.value)} placeholder="Phone · required" aria-label={`${person.name || "Resident"} phone number`} />}</div>
                <button className="removePerson" type="button" onClick={() => removeDraftPerson(itemRole, index)} aria-label={`Remove ${person.name || "person"}`}>×</button>
              </div>)}
            </div>
            <button className="addPerson" type="button" onClick={() => addDraftPerson(itemRole)}>＋ Add {roleLabel(itemRole).toLowerCase()}</button>
          </section>)}
          <PinInput value={adminPin} onChange={setAdminPin} />
          <button className="confirm" disabled={saving || adminPin.length !== 6} onClick={() => void saveRoster()}>{saving ? "Saving…" : "Save rosters"}</button>
        </section>
      </div>}
    </main>
  );
}
