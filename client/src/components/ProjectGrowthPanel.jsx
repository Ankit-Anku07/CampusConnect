import { useEffect, useState } from "react";
import { Clock, Copy, ExternalLink, Flag, Globe, Send, Sparkles, UserPlus, X } from "lucide-react";
import api from "../api/client.js";
import SkillBadges from "./SkillBadges.jsx";
import ReportModal from "./ReportModal.jsx";
import { Badge, Button, Card, Field, inputClass, errorMessage } from "./ui.jsx";

/** Owner: skill-matched students on campus + invite with a personal note. */
function InvitePanel({ project }) {
  const [data, setData] = useState(null);
  const [invites, setInvites] = useState([]);
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState({});
  const [msg, setMsg] = useState("");

  const load = () => {
    api.get(`/projects/${project._id}/suggested-members`).then((r) => setData(r.data)).catch(() => {});
    api.get(`/projects/${project._id}/invitations`).then((r) => setInvites(r.data.invitations)).catch(() => {});
  };
  useEffect(() => {
    if (open) load();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function invite(s) {
    setMsg("");
    try {
      await api.post(`/projects/${project._id}/invitations`, { inviteeId: s.user._id, message: notes[s.user._id] || "" });
      setMsg(`Invitation sent to ${s.user.name}.`);
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  async function cancel(inv) {
    await api.delete(`/projects/${project._id}/invitations/${inv._id}`);
    load();
  }

  const pending = invites.filter((i) => i.status === "pending");

  return (
    <Card className="overflow-hidden">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 p-5 text-left">
        <span className="flex items-center gap-3">
          <span className="brand-gradient flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-glow"><Sparkles size={18} /></span>
          <span>
            <span className="block text-sm font-bold text-slate-900">Find teammates</span>
            <span className="text-xs text-slate-500">Students on your campus ranked by skill match and availability — invite them directly.</span>
          </span>
        </span>
        <span className="text-xs font-bold text-brand-700">{open ? "Hide" : "Show matches"}</span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-slate-100 p-5">
          {msg && <p className="rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700">{msg}</p>}
          {pending.length > 0 && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Pending invitations</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {pending.map((i) => (
                  <span key={i._id} className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                    <Clock size={12} /> {i.inviteeId?.name}
                    <button onClick={() => cancel(i)} className="hover:text-amber-950" aria-label="Cancel invitation"><X size={12} /></button>
                  </span>
                ))}
              </div>
            </div>
          )}
          {!data ? (
            <p className="text-xs text-slate-400">Finding matches…</p>
          ) : data.spotsLeft === 0 ? (
            <p className="text-sm text-slate-500">Your team is full. Increase the team size to invite more people.</p>
          ) : data.suggestions.length === 0 ? (
            <p className="text-sm text-slate-500">No matching students yet. Try adding fewer or broader required skills.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {data.suggestions.map((s) => (
                <div key={s.user._id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">{s.user.name}</p>
                      <p className="text-xs text-slate-500">
                        {[s.user.branch, s.user.year].filter(Boolean).join(" · ") || "Student"}
                        {s.user.availability?.hoursPerWeek ? ` · ${s.user.availability.hoursPerWeek} h/week` : ""}
                      </p>
                    </div>
                    <Badge tone={s.matchScore >= 70 ? "emerald" : s.matchScore >= 40 ? "amber" : "slate"}>{s.matchScore}% match</Badge>
                  </div>
                  <div className="mt-2"><SkillBadges skills={s.matchedSkills} /></div>
                  <input
                    className={`${inputClass} mt-3 py-2 text-xs`}
                    placeholder="Add a personal note (optional)"
                    value={notes[s.user._id] || ""}
                    onChange={(e) => setNotes({ ...notes, [s.user._id]: e.target.value })}
                    maxLength={500}
                  />
                  <Button size="sm" className="mt-2 w-full" onClick={() => invite(s)}><UserPlus size={13} /> Invite</Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** Owner: publish a public portfolio page for the project. */
function ShowcasePanel({ project, onChanged }) {
  const [form, setForm] = useState({
    isPublic: Boolean(project.showcase?.isPublic),
    repoUrl: project.showcase?.repoUrl || "",
    demoUrl: project.showcase?.demoUrl || "",
    summary: project.showcase?.summary || "",
  });
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const publicUrl = `${window.location.origin}/showcase/${project._id}`;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    setMsg("");
    try {
      await api.put(`/projects/${project._id}`, { showcase: form });
      setMsg(form.isPublic ? "Showcase is live!" : "Saved (private).");
      onChanged?.();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  return (
    <Card className="p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><Globe size={18} /></span>
        <div>
          <p className="text-sm font-bold text-slate-900">Public showcase page</p>
          <p className="text-xs text-slate-500">A shareable portfolio page for résumés and LinkedIn. Emails and chats are never shown.</p>
        </div>
      </div>
      <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Repository URL"><input className={inputClass} value={form.repoUrl} onChange={set("repoUrl")} placeholder="https://github.com/…" /></Field>
        <Field label="Live demo URL"><input className={inputClass} value={form.demoUrl} onChange={set("demoUrl")} placeholder="https://…" /></Field>
        <div className="sm:col-span-2">
          <Field label="What did you build?"><textarea className={inputClass} rows={3} value={form.summary} onChange={set("summary")} maxLength={2000} /></Field>
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 sm:col-span-2">
          <input type="checkbox" checked={form.isPublic} onChange={set("isPublic")} className="accent-brand-600" /> Make this page public
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Button type="submit">Save showcase</Button>
          {project.showcase?.isPublic && (
            <>
              <Button type="button" variant="secondary" onClick={() => { navigator.clipboard?.writeText(publicUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                <Copy size={13} /> {copied ? "Copied!" : "Copy link"}
              </Button>
              <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
                Open <ExternalLink size={12} />
              </a>
            </>
          )}
          {msg && <span className="text-xs text-slate-600">{msg}</span>}
        </div>
      </form>
    </Card>
  );
}

/**
 * Extra project tools shown under the project header:
 * approval status, owner growth tools, and reporting for everyone else.
 */
export default function ProjectGrowthPanel({ project, isOwner, onChanged }) {
  const [reporting, setReporting] = useState(false);
  const status = project.approvalStatus || "approved";

  return (
    <div className="space-y-4">
      {status === "pending" && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <Clock size={18} className="shrink-0 text-amber-600" />
          This project is waiting for campus admin approval. It's hidden from Browse until then.
        </div>
      )}
      {status === "rejected" && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <Flag size={18} className="shrink-0 text-rose-600" />
          Campus admins haven't approved this project, so it isn't visible to other students.
        </div>
      )}

      {isOwner && status === "approved" && project.isOpen && <InvitePanel project={project} />}
      {isOwner && <ShowcasePanel project={project} onChanged={onChanged} />}

      {!isOwner && (
        <div className="flex justify-end">
          <button onClick={() => setReporting(true)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-rose-600">
            <Flag size={12} /> Report project
          </button>
        </div>
      )}
      {reporting && <ReportModal targetType="project" targetId={project._id} targetLabel={project.title} onClose={() => setReporting(false)} />}
    </div>
  );
}

export function InvitationBanner({ invitation, onAccept, onDecline, busy }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1.5 rounded-xl bg-brand-50 px-3 py-2 text-xs font-bold text-brand-700">
        <Send size={13} /> You're invited!
      </span>
      <Button size="sm" variant="success" disabled={busy} onClick={onAccept}>Accept & join</Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={onDecline}>Decline</Button>
      {invitation?.message && <p className="w-full text-xs italic text-slate-500">“{invitation.message}”</p>}
    </div>
  );
}
