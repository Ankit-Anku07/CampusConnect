import { useState } from "react";
import { UserButton } from "@clerk/react";
import { Building2, CheckCircle2, GraduationCap, Lock, ShieldOff, Users } from "lucide-react";
import api from "../api/client.js";
import { Button, Card, Field, inputClass, errorMessage } from "./ui.jsx";

const COPY = {
  SUSPENDED: {
    icon: ShieldOff,
    title: "Your account is suspended",
    body: "A campus administrator has paused your access. If you think this is a mistake, contact your campus admin.",
  },
  CAMPUS_SUSPENDED: {
    icon: Lock,
    title: "Your campus workspace is paused",
    body: "Your college's CampusConnect subscription is inactive. Your projects and chats are safe — access returns as soon as it's renewed.",
  },
  SEAT_LIMIT: {
    icon: Users,
    title: "Your campus is at capacity",
    body: "All seats on your college's plan are in use. Ask your campus admin to upgrade so more students can join.",
  },
};

function Shell({ children }) {
  return (
    <div className="brand-mesh min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5 font-extrabold text-slate-900">
          <span className="brand-gradient flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-glow">
            <GraduationCap size={20} />
          </span>
          CampusConnect
        </div>
        <UserButton />
      </header>
      <main className="mx-auto max-w-2xl px-6 pb-16 pt-6">{children}</main>
    </div>
  );
}

function RequestCampusForm({ emailDomain }) {
  const [form, setForm] = useState({ collegeName: "", emailDomain: emailDomain || "", role: "student", estimatedStudents: "", message: "" });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/campus/requests", form);
      setSent(true);
    } catch (err) {
      if (err.response?.status === 409) setSent(true);
      else setError(errorMessage(err, "Couldn't send your request"));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-emerald-50 p-5 text-emerald-800">
        <CheckCircle2 className="mt-0.5 shrink-0" size={20} />
        <div>
          <p className="font-bold">Request received!</p>
          <p className="mt-1 text-sm">
            We'll reach out to your college. The moment your campus goes live you'll be let in automatically — just sign in again.
          </p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="College name">
          <input className={inputClass} value={form.collegeName} onChange={set("collegeName")} required placeholder="e.g. National Institute of Technology" />
        </Field>
        <Field label="College email domain" hint="The part after @ in your college email">
          <input className={inputClass} value={form.emailDomain} onChange={set("emailDomain")} required placeholder="nitk.edu.in" />
        </Field>
        <Field label="You are a">
          <select className={inputClass} value={form.role} onChange={set("role")}>
            <option value="student">Student</option>
            <option value="club">Club / society lead</option>
            <option value="faculty">Faculty member</option>
            <option value="admin">College administrator</option>
          </select>
        </Field>
        <Field label="Approx. number of students">
          <input className={inputClass} type="number" min="0" value={form.estimatedStudents} onChange={set("estimatedStudents")} placeholder="2000" />
        </Field>
      </div>
      <Field label="Anything we should know? (optional)">
        <textarea className={inputClass} rows={3} value={form.message} onChange={set("message")} placeholder="Our coding club has 200 members looking for project teams…" />
      </Field>
      {error && <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
      <Button type="submit" size="lg" disabled={busy} className="w-full">
        {busy ? "Sending…" : "Bring CampusConnect to my college"}
      </Button>
    </form>
  );
}

export default function CampusGate({ status, message, emailDomain }) {
  const copy = COPY[status];

  if (copy) {
    const Icon = copy.icon;
    return (
      <Shell>
        <Card className="p-8 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <Icon size={26} />
          </span>
          <h1 className="mt-4 text-2xl font-extrabold text-slate-900">{copy.title}</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">{message || copy.body}</p>
        </Card>
      </Shell>
    );
  }

  // NO_CAMPUS
  return (
    <Shell>
      <div className="text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <Building2 size={26} />
        </span>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900">Your college isn't on CampusConnect yet</h1>
        <p className="mx-auto mt-2 max-w-lg text-sm text-slate-500">
          Every campus gets its own private space — only verified students from your college can see your projects.
          {emailDomain ? (
            <>
              {" "}We couldn't find a campus for <strong className="text-slate-700">@{emailDomain}</strong>.
            </>
          ) : null}
        </p>
      </div>
      <Card className="mt-8 p-6 sm:p-8">
        <RequestCampusForm emailDomain={emailDomain} />
      </Card>
      <p className="mt-4 text-center text-xs text-slate-400">
        Signed in with a personal email? Sign out and use your college email instead.
      </p>
    </Shell>
  );
}
