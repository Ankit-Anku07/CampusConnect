import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, ExternalLink, Info, Megaphone, Pin, Send, Siren } from "lucide-react";
import api from "../api/client.js";
import { getSocket } from "../socket.js";
import { safeUrl } from "../utils/safeUrl.js";
import { Button, Card } from "./ui.jsx";

const TYPE = {
  info: { icon: Info, cls: "bg-sky-50 text-sky-700 border-sky-100" },
  event: { icon: Megaphone, cls: "bg-brand-50 text-brand-700 border-brand-100" },
  deadline: { icon: CalendarClock, cls: "bg-amber-50 text-amber-800 border-amber-100" },
  urgent: { icon: Siren, cls: "bg-rose-50 text-rose-700 border-rose-100" },
};

/** Campus announcements feed (live via the campus socket room). */
export function AnnouncementsFeed() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    api.get("/campus/announcements").then((r) => setItems(r.data.announcements)).catch(() => {});
    const socket = getSocket();
    const onNew = (a) => setItems((prev) => (prev.some((p) => p._id === a._id) ? prev : [a, ...prev]));
    socket.on("new_announcement", onNew);
    return () => socket.off("new_announcement", onNew);
  }, []);

  if (!items.length) return null;

  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-500"><Megaphone size={15} /> Campus updates</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {items.slice(0, 4).map((a) => {
          const t = TYPE[a.type] || TYPE.info;
          const Icon = t.icon;
          const link = safeUrl(a.link);
          return (
            <div key={a._id} className={`animate-fade-up rounded-2xl border p-4 ${t.cls}`}>
              <div className="flex items-start gap-3">
                <Icon size={18} className="mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-bold">
                    {a.pinned && <Pin size={12} />} {a.title}
                  </p>
                  <p className="mt-1 line-clamp-3 whitespace-pre-line text-xs opacity-90">{a.body}</p>
                  {link && (
                    <a href={link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-bold underline-offset-2 hover:underline">
                      Learn more <ExternalLink size={11} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Pending team invitations with one-click accept/decline. */
export function InvitationsPanel({ onChanged }) {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState("");

  const load = () => api.get("/invitations").then((r) => setItems(r.data.invitations)).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  async function act(inv, action) {
    setBusy(inv._id);
    setMsg("");
    try {
      await api.put(`/invitations/${inv._id}/${action}`);
      if (action === "accept") setMsg(`You joined "${inv.projectId.title}" 🎉`);
      load();
      onChanged?.();
    } catch (err) {
      setMsg(err.response?.data?.message || "Something went wrong");
      load();
    } finally {
      setBusy(null);
    }
  }

  if (!items.length && !msg) return null;

  return (
    <Card className="overflow-hidden">
      <div className="brand-gradient flex items-center gap-2 px-5 py-3 text-sm font-bold text-white">
        <Send size={15} /> Team invitations {items.length > 0 && <span className="rounded-full bg-white/25 px-2 text-xs">{items.length}</span>}
      </div>
      {msg && <p className="border-b border-slate-100 bg-emerald-50 px-5 py-2.5 text-xs font-semibold text-emerald-800">{msg}</p>}
      <ul className="divide-y divide-slate-100">
        {items.map((inv) => (
          <li key={inv._id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="min-w-0">
              <Link to={`/projects/${inv.projectId._id}`} className="text-sm font-bold text-slate-900 hover:text-brand-700">{inv.projectId.title}</Link>
              <p className="text-xs text-slate-500">
                {inv.inviterId?.name} invited you · {inv.projectId.category}
              </p>
              {inv.message && <p className="mt-1 text-xs italic text-slate-500">“{inv.message}”</p>}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="success" disabled={busy === inv._id} onClick={() => act(inv, "accept")}>Accept</Button>
              <Button size="sm" variant="secondary" disabled={busy === inv._id} onClick={() => act(inv, "decline")}>Decline</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
