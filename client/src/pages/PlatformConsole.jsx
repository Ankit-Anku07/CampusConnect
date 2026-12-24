import { useCallback, useEffect, useState } from "react";
import { Building2, Globe2, Inbox, Plus, Users, FolderKanban } from "lucide-react";
import api from "../api/client.js";
import Loader from "../components/Loader.jsx";
import { Badge, Button, Card, Empty, Field, Modal, SectionHeader, StatCard, Tabs, errorMessage, inputClass } from "../components/ui.jsx";

const PLAN_TONE = { trial: "amber", standard: "sky", premium: "brand" };
const REQ_TONE = { new: "brand", contacted: "amber", approved: "emerald", rejected: "rose" };

function CampusForm({ initial, onClose, onSaved }) {
  const editing = Boolean(initial?._id);
  const [form, setForm] = useState({
    name: initial?.name || "",
    emailDomains: (initial?.emailDomains || []).join(", "),
    plan: initial?.plan || "trial",
    seatLimit: initial?.seatLimit || 0,
    status: initial?.status || "active",
    openEnrollment: Boolean(initial?.openEnrollment),
    adminEmail: "",
    primaryColor: initial?.branding?.primaryColor || "#4f46e5",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function save() {
    setBusy(true);
    setError("");
    const body = {
      ...form,
      emailDomains: form.emailDomains.split(",").map((d) => d.trim()).filter(Boolean),
      seatLimit: Number(form.seatLimit) || 0,
      adminEmail: form.adminEmail || undefined,
    };
    try {
      const res = editing ? await api.put(`/platform/campuses/${initial._id}`, body) : await api.post("/platform/campuses", body);
      onSaved(res.data.admin);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      wide
      title={editing ? `Edit ${initial.name}` : "Onboard a new campus"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Create campus"}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!editing && <Field label="College name"><input className={inputClass} value={form.name} onChange={set("name")} /></Field>}
        <Field label="Email domains" hint="Comma-separated, e.g. college.edu"><input className={inputClass} value={form.emailDomains} onChange={set("emailDomains")} /></Field>
        <Field label="Plan">
          <select className={inputClass} value={form.plan} onChange={set("plan")}>
            <option value="trial">Trial</option>
            <option value="standard">Standard</option>
            <option value="premium">Premium</option>
          </select>
        </Field>
        <Field label="Seat limit" hint="0 = unlimited"><input type="number" min={0} className={inputClass} value={form.seatLimit} onChange={set("seatLimit")} /></Field>
        <Field label={editing ? "Add a campus admin (email)" : "Campus admin email"} hint="Becomes admin on first sign-in">
          <input className={inputClass} value={form.adminEmail} onChange={set("adminEmail")} placeholder="dean@college.edu" />
        </Field>
        {editing ? (
          <Field label="Status">
            <select className={inputClass} value={form.status} onChange={set("status")}>
              <option value="active">Active</option>
              <option value="suspended">Suspended (subscription lapsed)</option>
            </select>
          </Field>
        ) : (
          <Field label="Brand color"><input type="color" className="h-10 w-20 rounded-lg border border-slate-200" value={form.primaryColor} onChange={set("primaryColor")} /></Field>
        )}
      </div>
      <label className="mt-4 flex items-center gap-2 text-xs font-semibold text-slate-700">
        <input type="checkbox" checked={form.openEnrollment} onChange={set("openEnrollment")} className="accent-brand-600" />
        Open enrollment — anyone without a matching campus joins this one (single-college installs / demos)
      </label>
      {error && <p className="mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
    </Modal>
  );
}

export default function PlatformConsole() {
  const [tab, setTab] = useState("campuses");
  const [overview, setOverview] = useState(null);
  const [campuses, setCampuses] = useState(null);
  const [requests, setRequests] = useState(null);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    Promise.all([api.get("/platform/overview"), api.get("/platform/campuses"), api.get("/platform/requests")])
      .then(([o, c, r]) => {
        setOverview(o.data);
        setCampuses(c.data.campuses);
        setRequests(r.data.requests);
      })
      .catch((e) => setError(errorMessage(e, "Failed to load platform data")));
  }, []);
  useEffect(load, [load]);

  async function updateRequest(r, status) {
    try {
      const res = await api.put(`/platform/requests/${r._id}`, { status });
      if (res.data.campus) setNotice(`Campus "${res.data.campus.name}" is live. Students from @${r.emailDomain} are let in automatically.`);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (error) return <div className="rounded-2xl bg-rose-50 p-8 text-center text-rose-700">{error}</div>;
  if (!overview) return <Loader label="Loading platform…" />;

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Platform owner"
        title="CampusConnect platform"
        description="Onboard colleges, manage plans and seats, and turn inbound demand into new campuses."
        actions={<Button onClick={() => setEditing({})}><Plus size={14} /> New campus</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Building2} label="Campuses" value={overview.campuses} hint={overview.byPlan.map((p) => `${p.count} ${p.plan}`).join(" · ")} />
        <StatCard icon={Users} label="Students" value={overview.users} tone="emerald" />
        <StatCard icon={FolderKanban} label="Projects" value={overview.projects} tone="sky" />
        <StatCard icon={Inbox} label="New campus requests" value={overview.newRequests} tone="amber" />
      </div>

      {notice && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <Tabs
        tabs={[
          { id: "campuses", label: "Campuses", icon: Globe2 },
          { id: "requests", label: "Requests", icon: Inbox, count: overview.newRequests },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === "campuses" &&
        (campuses.length === 0 ? (
          <Empty icon={Building2} title="No campuses yet">Create your first campus to start onboarding students.</Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {campuses.map((c) => (
              <Card key={c._id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="h-10 w-10 shrink-0 rounded-xl" style={{ background: c.branding?.primaryColor || "#4f46e5" }} />
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-900">{c.name}</p>
                      <p className="truncate text-xs text-slate-500">{c.emailDomains.join(", ") || "open enrollment"}</p>
                    </div>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => setEditing(c)}>Manage</Button>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Badge tone={PLAN_TONE[c.plan]} className="capitalize">{c.plan}</Badge>
                  {c.status === "suspended" && <Badge tone="rose">Suspended</Badge>}
                  {c.openEnrollment && <Badge tone="amber">Open enrollment</Badge>}
                  <span className="text-xs text-slate-500">
                    {c.userCount} student{c.userCount !== 1 ? "s" : ""}{c.seatLimit ? ` / ${c.seatLimit} seats` : ""}
                  </span>
                </div>
                {c.seatLimit > 0 && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full ${c.userCount >= c.seatLimit ? "bg-rose-500" : "bg-brand-500"}`} style={{ width: `${Math.min(100, (c.userCount / c.seatLimit) * 100)}%` }} />
                  </div>
                )}
              </Card>
            ))}
          </div>
        ))}

      {tab === "requests" &&
        (requests.length === 0 ? (
          <Empty icon={Inbox} title="No requests yet">Requests from the landing page and from students at unlisted colleges appear here.</Empty>
        ) : (
          <div className="grid gap-3">
            {requests.map((r) => (
              <Card key={r._id} className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-slate-900">{r.collegeName}</p>
                    <Badge tone={REQ_TONE[r.status]}>{r.status}</Badge>
                    {r.waitingStudents > 0 && <Badge tone="emerald">{r.waitingStudents} student{r.waitingStudents > 1 ? "s" : ""} already waiting</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    @{r.emailDomain} · {r.contactName} ({r.role}) · <a className="text-brand-700 hover:underline" href={`mailto:${r.contactEmail}`}>{r.contactEmail}</a>
                    {r.estimatedStudents ? ` · ~${r.estimatedStudents.toLocaleString()} students` : ""}
                  </p>
                  {r.message && <p className="mt-2 max-w-2xl text-xs text-slate-600">“{r.message}”</p>}
                  <p className="mt-1 text-[11px] text-slate-400">{new Date(r.createdAt).toLocaleString()}</p>
                </div>
                {!["approved", "rejected"].includes(r.status) && (
                  <div className="flex flex-wrap gap-1.5">
                    {r.status === "new" && <Button size="sm" variant="secondary" onClick={() => updateRequest(r, "contacted")}>Mark contacted</Button>}
                    <Button size="sm" variant="success" onClick={() => updateRequest(r, "approved")}>Approve & create campus</Button>
                    <Button size="sm" variant="ghost" onClick={() => updateRequest(r, "rejected")}>Reject</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        ))}

      {editing && (
        <CampusForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={(admin) => {
            setEditing(null);
            if (admin === "pending") setNotice("Saved. The admin will be promoted the first time they sign in.");
            else if (admin === "granted") setNotice("Saved. Admin access granted.");
            load();
          }}
        />
      )}
    </div>
  );
}
