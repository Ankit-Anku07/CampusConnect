import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FolderKanban,
  Megaphone,
  Palette,
  Pin,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { useAuth } from "@clerk/react";
import api from "../api/client.js";
import Loader from "../components/Loader.jsx";
import { useCampus } from "../context/CampusContext.jsx";
import { applyBrand } from "../theme.js";
import {
  Badge,
  BarList,
  Button,
  Card,
  ColumnChart,
  Empty,
  Field,
  Modal,
  SectionHeader,
  StatCard,
  Tabs,
  errorMessage,
  inputClass,
} from "../components/ui.jsx";

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—");
const relative = (d) => {
  if (!d) return "never";
  const days = Math.floor((Date.now() - new Date(d)) / 864e5);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days}d ago`;
};

// ── Overview ───────────────────────────────────────────────────────────────
function OverviewTab({ data, goTo }) {
  const m = data.metrics;
  const weeks = data.signupsByWeek.map((w) => ({
    label: new Date(w.week).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    value: w.count,
  }));
  return (
    <div className="space-y-6">
      {(m.pendingApprovals > 0 || m.openReports > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {m.pendingApprovals > 0 && (
            <button onClick={() => goTo("projects")} className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-left hover:bg-amber-100">
              <FolderKanban className="text-amber-600" size={20} />
              <span className="text-sm font-semibold text-amber-900">
                {m.pendingApprovals} project{m.pendingApprovals > 1 ? "s" : ""} waiting for approval →
              </span>
            </button>
          )}
          {m.openReports > 0 && (
            <button onClick={() => goTo("reports")} className="flex items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-left hover:bg-rose-100">
              <AlertTriangle className="text-rose-600" size={20} />
              <span className="text-sm font-semibold text-rose-900">
                {m.openReports} open report{m.openReports > 1 ? "s" : ""} to review →
              </span>
            </button>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Users} label="Students" value={m.totalUsers} hint={data.seats.limit ? `${data.seats.used} / ${data.seats.limit} seats used` : "Unlimited seats"} />
        <StatCard icon={Activity} label="Active this week" value={m.activeUsers7d} hint={`${m.engagementRate}% engagement`} tone="emerald" />
        <StatCard icon={FolderKanban} label="Projects" value={m.totalProjects} hint={`${m.openProjects} recruiting now`} tone="sky" />
        <StatCard icon={CheckCircle2} label="Tasks completed" value={m.tasksCompleted} hint="Across all teams" tone="amber" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <h3 className="text-sm font-bold text-slate-900">New students per week</h3>
          <p className="text-xs text-slate-400">Last 8 weeks</p>
          <div className="mt-5">
            <ColumnChart items={weeks} />
          </div>
        </Card>
        <Card className="p-6">
          <h3 className="text-sm font-bold text-slate-900">Projects by category</h3>
          <div className="mt-4">
            <BarList items={data.projectsByCategory.map((c) => ({ label: c.category, value: c.count }))} />
          </div>
        </Card>
      </div>

      <Card className="p-6">
        <h3 className="text-sm font-bold text-slate-900">Top skills on campus</h3>
        <p className="text-xs text-slate-400">Useful for planning workshops and hackathon tracks</p>
        <div className="mt-4 grid gap-x-10 gap-y-2 sm:grid-cols-2">
          <BarList items={data.topSkills.map((s) => ({ label: s.skill, value: s.count }))} empty="Students haven't added skills yet" />
        </div>
      </Card>
    </div>
  );
}

// ── Members ────────────────────────────────────────────────────────────────
function MembersTab({ myId }) {
  const { getToken } = useAuth();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const params = new URLSearchParams({ page, q });
    if (filter === "admins") params.set("role", "campus_admin");
    if (filter === "suspended") params.set("status", "suspended");
    api.get(`/admin/users?${params}`).then((r) => setData(r.data)).catch((e) => setError(errorMessage(e)));
  }, [page, q, filter]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  async function update(user, body) {
    setError("");
    try {
      await api.put(`/admin/users/${user._id}`, body);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function exportCsv() {
    let token = null;
    try {
      token = await getToken();
    } catch {
      return setError("You appear to be offline. Reconnect and try again.");
    }
    const res = await fetch(`${api.defaults.baseURL}/admin/export/users.csv`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return setError("Export failed");
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: "campus-members.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className={`${inputClass} pl-9`} placeholder="Search name, email or branch…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <select className={`${inputClass} w-auto`} value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}>
          <option value="">All members</option>
          <option value="admins">Admins</option>
          <option value="suspended">Suspended</option>
        </select>
        <Button variant="secondary" onClick={exportCsv}>
          <Download size={14} /> Export CSV
        </Button>
      </div>
      {error && <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}

      {!data ? (
        <Loader label="Loading members…" />
      ) : data.users.length === 0 ? (
        <Empty icon={Users} title="No members match" />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Branch / Year</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Last active</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.users.map((u) => (
                  <tr key={u._id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <p className="font-semibold text-slate-900">{u.name || "Student"}</p>
                      <p className="text-xs text-slate-400">{u.email}</p>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600">
                      {[u.branch, u.year].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="px-5 py-3">
                      {u.isSuspended ? (
                        <Badge tone="rose">Suspended</Badge>
                      ) : u.role === "campus_admin" ? (
                        <Badge tone="brand"><ShieldCheck size={11} /> Admin</Badge>
                      ) : (
                        <Badge>Student</Badge>
                      )}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500">{relative(u.lastActiveAt)}</td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1.5">
                        {u._id !== myId && (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => update(u, { role: u.role === "campus_admin" ? "student" : "campus_admin" })}>
                              {u.role === "campus_admin" ? "Remove admin" : "Make admin"}
                            </Button>
                            {u.isSuspended ? (
                              <Button size="sm" variant="success" onClick={() => update(u, { isSuspended: false })}>
                                <UserCheck size={13} /> Restore
                              </Button>
                            ) : (
                              <Button size="sm" variant="danger" onClick={() => { setSuspendTarget(u); setReason(""); }}>
                                Suspend
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            <span>{data.total} member{data.total !== 1 ? "s" : ""}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        </Card>
      )}

      {suspendTarget && (
        <Modal
          title={`Suspend ${suspendTarget.name}?`}
          onClose={() => setSuspendTarget(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setSuspendTarget(null)}>Cancel</Button>
              <Button variant="danger" onClick={() => { update(suspendTarget, { isSuspended: true, suspendedReason: reason }); setSuspendTarget(null); }}>
                Suspend account
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">They'll be signed out of live sessions and blocked until you restore them.</p>
          <div className="mt-4">
            <Field label="Reason (shown to the student)">
              <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Repeated spam in team chats" />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── Projects ───────────────────────────────────────────────────────────────
function ProjectsTab({ onChanged }) {
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (status) params.set("approvalStatus", status);
    api.get(`/admin/projects?${params}`).then((r) => setData(r.data)).catch((e) => setError(errorMessage(e)));
  }, [status]);
  useEffect(load, [load]);

  async function update(p, body) {
    try {
      await api.put(`/admin/projects/${p._id}`, body);
      load();
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const tone = { approved: "emerald", pending: "amber", rejected: "rose" };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[["pending", "Awaiting approval"], ["approved", "Live"], ["rejected", "Rejected / hidden"], ["", "All"]].map(([v, l]) => (
          <Button key={v} size="sm" variant={status === v ? "primary" : "secondary"} onClick={() => setStatus(v)}>{l}</Button>
        ))}
      </div>
      {error && <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
      {!data ? (
        <Loader label="Loading projects…" />
      ) : data.projects.length === 0 ? (
        <Empty icon={FolderKanban} title={status === "pending" ? "Nothing waiting for approval 🎉" : "No projects here"}>
          {status === "pending" && "Turn on approvals in Settings if you want to review projects before they go live."}
        </Empty>
      ) : (
        <div className="grid gap-3">
          {data.projects.map((p) => (
            <Card key={p._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/projects/${p._id}`} className="truncate text-sm font-bold text-slate-900 hover:text-brand-700">{p.title}</Link>
                  <Badge tone={tone[p.approvalStatus]}>{p.approvalStatus}</Badge>
                  {p.featured && <Badge tone="brand"><Star size={11} /> Featured</Badge>}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {p.category} · by {p.creatorId?.name || "Student"} · {(p.members?.length || 0) + (p.existingMembersCount || 0)}/{p.teamSize} members · created {fmtDate(p.createdAt)}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.approvalStatus !== "approved" && (
                  <Button size="sm" variant="success" onClick={() => update(p, { approvalStatus: "approved" })}>Approve</Button>
                )}
                {p.approvalStatus !== "rejected" && (
                  <Button size="sm" variant="danger" onClick={() => update(p, { approvalStatus: "rejected" })}>
                    {p.approvalStatus === "approved" ? "Hide" : "Reject"}
                  </Button>
                )}
                {p.approvalStatus === "approved" && (
                  <Button size="sm" variant="secondary" onClick={() => update(p, { featured: !p.featured })}>
                    <Star size={13} /> {p.featured ? "Unfeature" : "Feature"}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Reports ────────────────────────────────────────────────────────────────
const ACTIONS = {
  user: [["suspend_user", "Suspend this user"]],
  project: [["hide_project", "Hide project"], ["suspend_user", "Suspend project owner"]],
  message: [["delete_message", "Delete message"], ["suspend_user", "Suspend sender"]],
};

function ReportsTab({ onChanged }) {
  const [status, setStatus] = useState("open");
  const [data, setData] = useState(null);
  const [active, setActive] = useState(null);
  const [action, setAction] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.get(`/admin/reports?status=${status}`).then((r) => setData(r.data)).catch((e) => setError(errorMessage(e)));
  }, [status]);
  useEffect(load, [load]);

  async function decide(nextStatus) {
    try {
      await api.put(`/admin/reports/${active._id}`, { status: nextStatus, action: nextStatus === "resolved" ? action || undefined : undefined, resolutionNote: note });
      setActive(null);
      load();
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {[["open", "Open"], ["resolved", "Resolved"], ["dismissed", "Dismissed"]].map(([v, l]) => (
          <Button key={v} size="sm" variant={status === v ? "primary" : "secondary"} onClick={() => setStatus(v)}>{l}</Button>
        ))}
      </div>
      {error && <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
      {!data ? (
        <Loader label="Loading reports…" />
      ) : data.reports.length === 0 ? (
        <Empty icon={ShieldCheck} title={status === "open" ? "No open reports — all clear" : "Nothing here"} />
      ) : (
        <div className="grid gap-3">
          {data.reports.map((r) => (
            <Card key={r._id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="rose">{r.reason}</Badge>
                    <Badge>{r.targetType}</Badge>
                    <span className="text-xs text-slate-400">{fmtDate(r.createdAt)}</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-slate-900">
                    {r.targetType === "project" ? (
                      <Link className="hover:text-brand-700" to={`/projects/${r.targetId}`}>{r.target.label}</Link>
                    ) : (
                      r.target.label
                    )}
                  </p>
                  <p className="text-xs text-slate-500">{r.target.sub}</p>
                  {r.details && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">“{r.details}”</p>}
                  <p className="mt-2 text-[11px] text-slate-400">Reported by {r.reporterId?.name || "a student"}</p>
                  {r.resolutionNote && <p className="mt-1 text-[11px] text-slate-500">Resolution: {r.resolutionNote} — {r.resolvedBy?.name}</p>}
                </div>
                {r.status === "open" && (
                  <Button size="sm" onClick={() => { setActive(r); setAction(""); setNote(""); }}>Review</Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {active && (
        <Modal
          title="Review report"
          onClose={() => setActive(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => decide("dismissed")}>Dismiss</Button>
              <Button onClick={() => decide("resolved")}>Resolve{action ? " & apply action" : ""}</Button>
            </>
          }
        >
          <p className="text-sm font-semibold text-slate-900">{active.target.label}</p>
          <p className="text-xs text-slate-500">{active.target.sub}</p>
          <div className="mt-4 space-y-3">
            <Field label="Action (optional)">
              <select className={inputClass} value={action} onChange={(e) => setAction(e.target.value)}>
                <option value="">No action — just resolve</option>
                {(ACTIONS[active.targetType] || []).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </Field>
            <Field label="Note to record (optional)">
              <textarea className={inputClass} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── Announcements ──────────────────────────────────────────────────────────
const TYPE_TONE = { info: "sky", event: "brand", deadline: "amber", urgent: "rose" };

function AnnouncementsTab() {
  const [list, setList] = useState(null);
  const [form, setForm] = useState({ title: "", body: "", type: "info", link: "", pinned: false, notify: false, expiresAt: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api.get("/admin/announcements").then((r) => setList(r.data.announcements));
  useEffect(() => {
    load();
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const res = await api.post("/admin/announcements", { ...form, expiresAt: form.expiresAt || undefined });
      setForm({ title: "", body: "", type: "info", link: "", pinned: false, notify: false, expiresAt: "" });
      setMsg(res.data.notified ? `Posted and sent to ${res.data.notified} students.` : "Posted.");
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(a) {
    await api.delete(`/admin/announcements/${a._id}`);
    load();
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card className="p-6 lg:col-span-2">
        <h3 className="text-sm font-bold text-slate-900">New announcement</h3>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <Field label="Title"><input className={inputClass} value={form.title} onChange={set("title")} required maxLength={150} placeholder="Hackathon registrations open" /></Field>
          <Field label="Message"><textarea className={inputClass} rows={4} value={form.body} onChange={set("body")} required maxLength={3000} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <select className={inputClass} value={form.type} onChange={set("type")}>
                <option value="info">Info</option>
                <option value="event">Event</option>
                <option value="deadline">Deadline</option>
                <option value="urgent">Urgent</option>
              </select>
            </Field>
            <Field label="Expires (optional)"><input type="date" className={inputClass} value={form.expiresAt} onChange={set("expiresAt")} /></Field>
          </div>
          <Field label="Link (optional)"><input className={inputClass} value={form.link} onChange={set("link")} placeholder="https://…" /></Field>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={form.pinned} onChange={set("pinned")} className="accent-brand-600" /> Pin to top of dashboards
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={form.notify} onChange={set("notify")} className="accent-brand-600" /> Also send as a notification to every student
          </label>
          {msg && <p className="rounded-xl bg-slate-50 p-2.5 text-xs text-slate-600">{msg}</p>}
          <Button type="submit" disabled={busy} className="w-full"><Megaphone size={14} /> {busy ? "Posting…" : "Post announcement"}</Button>
        </form>
      </Card>
      <div className="space-y-3 lg:col-span-3">
        {!list ? (
          <Loader />
        ) : list.length === 0 ? (
          <Empty icon={Megaphone} title="No announcements yet">Share hackathons, deadlines and events with your whole campus.</Empty>
        ) : (
          list.map((a) => (
            <Card key={a._id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={TYPE_TONE[a.type]}>{a.type}</Badge>
                    {a.pinned && <Badge tone="brand"><Pin size={11} /> Pinned</Badge>}
                    {a.expiresAt && new Date(a.expiresAt) < new Date() && <Badge>Expired</Badge>}
                  </div>
                  <p className="mt-2 text-sm font-bold text-slate-900">{a.title}</p>
                  <p className="mt-1 whitespace-pre-line text-xs text-slate-600">{a.body}</p>
                  <p className="mt-2 text-[11px] text-slate-400">{a.authorId?.name} · {fmtDate(a.createdAt)}</p>
                </div>
                <button onClick={() => remove(a)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Delete">
                  <Trash2 size={15} />
                </button>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

// ── Settings & branding ────────────────────────────────────────────────────
const PRESETS = ["#4f46e5", "#0f766e", "#b91c1c", "#1d4ed8", "#7c3aed", "#c2410c", "#0e7490", "#15803d", "#be185d", "#1e293b"];

function SettingsTab() {
  const { refresh, isSuperAdmin } = useCampus();
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  // Colour picks preview live; leaving without saving restores the saved theme
  useEffect(() => () => refresh(), [refresh]);

  useEffect(() => {
    api.get("/admin/settings").then(({ data: { campus } }) =>
      setForm({
        name: campus.name,
        primaryColor: campus.branding?.primaryColor || "#4f46e5",
        logoUrl: campus.branding?.logoUrl || "",
        tagline: campus.branding?.tagline || "",
        requireProjectApproval: Boolean(campus.settings?.requireProjectApproval),
        maxTeamSize: campus.settings?.maxTeamSize || 12,
        emailDomains: (campus.emailDomains || []).join(", "),
        openEnrollment: Boolean(campus.openEnrollment),
        plan: campus.plan,
        seatLimit: campus.seatLimit,
      })
    );
  }, []);

  if (!form) return <Loader />;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      await api.put("/admin/settings", {
        name: form.name,
        branding: { primaryColor: form.primaryColor, logoUrl: form.logoUrl, tagline: form.tagline },
        settings: { requireProjectApproval: form.requireProjectApproval, maxTeamSize: Number(form.maxTeamSize) },
        emailDomains: form.emailDomains.split(",").map((d) => d.trim()).filter(Boolean),
        ...(isSuperAdmin ? { openEnrollment: form.openEnrollment } : {}),
      });
      setMsg("Saved — everyone on campus sees the new look instantly.");
      refresh();
    } catch (err) {
      setMsg(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-3">
        <Card className="space-y-4 p-6">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Palette size={16} /> Branding</h3>
          <Field label="Campus name"><input className={inputClass} value={form.name} onChange={set("name")} required /></Field>
          <Field label="Tagline" hint="Shown under your name in the header"><input className={inputClass} value={form.tagline} onChange={set("tagline")} maxLength={120} placeholder="Build. Ship. Together." /></Field>
          <Field label="Logo URL" hint="Square image, https:// link"><input className={inputClass} value={form.logoUrl} onChange={set("logoUrl")} placeholder="https://yourcollege.edu/logo.png" /></Field>
          <Field label="Brand color">
            <div className="flex flex-wrap items-center gap-2">
              {PRESETS.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => { setForm({ ...form, primaryColor: c }); applyBrand(c); }}
                  className={`h-8 w-8 rounded-full ring-offset-2 transition ${form.primaryColor === c ? "ring-2 ring-slate-900" : "hover:scale-110"}`}
                  style={{ background: c }}
                  aria-label={c}
                />
              ))}
              <input
                type="color"
                value={form.primaryColor}
                onChange={(e) => { setForm({ ...form, primaryColor: e.target.value }); applyBrand(e.target.value); }}
                className="h-8 w-12 cursor-pointer rounded-lg border border-slate-200"
              />
              <code className="rounded-lg bg-slate-100 px-2 py-1 text-xs">{form.primaryColor}</code>
            </div>
          </Field>
        </Card>

        <Card className="space-y-4 p-6">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><Settings size={16} /> Policies</h3>
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={form.requireProjectApproval} onChange={set("requireProjectApproval")} className="mt-1 accent-brand-600" />
            <span>
              <span className="block text-sm font-semibold text-slate-800">Require admin approval for new projects</span>
              <span className="text-xs text-slate-500">Projects stay hidden from Browse until an admin approves them.</span>
            </span>
          </label>
          <Field label="Maximum team size"><input type="number" min={2} max={50} className={`${inputClass} w-32`} value={form.maxTeamSize} onChange={set("maxTeamSize")} /></Field>
          <Field label="Verified email domains" hint="Comma-separated. Students signing up with these domains join your campus automatically.">
            <input className={inputClass} value={form.emailDomains} onChange={set("emailDomains")} placeholder="college.edu, students.college.edu" />
          </Field>
          {isSuperAdmin && (
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={form.openEnrollment} onChange={set("openEnrollment")} className="accent-brand-600" /> Open enrollment (anyone can join — demos only)
            </label>
          )}
        </Card>
        {msg && <p className="rounded-xl bg-slate-100 p-3 text-xs text-slate-700">{msg}</p>}
        <Button type="submit" size="lg" disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>
      </div>

      <div className="lg:col-span-2">
        <Card className="sticky top-24 overflow-hidden">
          <div className="brand-gradient p-6 text-white">
            <p className="text-[11px] font-bold uppercase tracking-wider opacity-80">Live preview</p>
            <p className="mt-2 text-xl font-extrabold">{form.name}</p>
            <p className="text-sm opacity-80">{form.tagline || "Powered by CampusConnect"}</p>
          </div>
          <div className="space-y-3 p-6">
            <div className="flex gap-2">
              <span className="rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white">Primary button</span>
              <span className="rounded-xl bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700">Active tab</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full w-2/3 rounded-full bg-brand-500" /></div>
            <p className="text-xs text-slate-500">Plan: <strong className="capitalize text-slate-700">{form.plan}</strong>{form.seatLimit ? ` · ${form.seatLimit} seats` : " · unlimited seats"}</p>
          </div>
        </Card>
      </div>
    </form>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────
export default function AdminConsole() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "overview";
  const [overview, setOverview] = useState(null);
  const [me, setMe] = useState(null);
  const [error, setError] = useState("");

  const loadOverview = useCallback(() => {
    api.get("/admin/overview").then((r) => setOverview(r.data)).catch((e) => setError(errorMessage(e, "Failed to load admin console")));
  }, []);

  useEffect(() => {
    loadOverview();
    api.get("/users/me").then((r) => setMe(r.data.user)).catch(() => {});
  }, [loadOverview]);

  if (error) return <div className="rounded-2xl bg-rose-50 p-8 text-center text-rose-700">{error}</div>;
  if (!overview) return <Loader label="Loading admin console…" />;

  const goTo = (id) => setParams({ tab: id });
  const tabs = [
    { id: "overview", label: "Overview", icon: BarChart3 },
    { id: "members", label: "Members", icon: Users },
    { id: "projects", label: "Projects", icon: FolderKanban, count: overview.metrics.pendingApprovals },
    { id: "reports", label: "Reports", icon: AlertTriangle, count: overview.metrics.openReports },
    { id: "announcements", label: "Announcements", icon: Megaphone },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Campus admin"
        title={overview.campus.name}
        description="Monitor engagement, moderate content, broadcast announcements and customise how CampusConnect looks for your students."
        actions={<Badge tone="brand" className="px-3 py-1 text-xs capitalize">{overview.campus.plan} plan</Badge>}
      />
      <Tabs tabs={tabs} active={tab} onChange={goTo} />
      <div className="animate-fade-up" key={tab}>
        {tab === "overview" && <OverviewTab data={overview} goTo={goTo} />}
        {tab === "members" && <MembersTab myId={me?._id} />}
        {tab === "projects" && <ProjectsTab onChanged={loadOverview} />}
        {tab === "reports" && <ReportsTab onChanged={loadOverview} />}
        {tab === "announcements" && <AnnouncementsTab />}
        {tab === "settings" && <SettingsTab />}
      </div>
    </div>
  );
}
