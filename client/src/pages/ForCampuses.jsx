import { useState } from "react";
import { Link } from "react-router-dom";
import {
  BarChart3,
  Check,
  CheckCircle2,
  GraduationCap,
  Lock,
  Megaphone,
  Palette,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { publicApi } from "../api/client.js";
import { Button, Card, Field, inputClass, errorMessage } from "../components/ui.jsx";

const FEATURES = [
  { icon: Lock, title: "Private, verified campus", body: "Only students with your college email domain get in. Every campus is fully isolated." },
  { icon: Sparkles, title: "Skill-matched teams", body: "Students find teammates by skills and availability; project leads invite the best matches." },
  { icon: ShieldCheck, title: "Moderation built in", body: "Reports queue, project approvals, suspensions — your admins stay in control." },
  { icon: Megaphone, title: "Campus announcements", body: "Push hackathons, deadlines and events to every student's dashboard and inbox." },
  { icon: BarChart3, title: "Engagement analytics", body: "Active students, projects by category, top skills, tasks shipped — exportable to CSV." },
  { icon: Palette, title: "Your brand", body: "Your logo, colours and name across the whole app. Students see your college, not ours." },
];

const PLANS = [
  { name: "Pilot", price: "Free", period: "for 60 days", seats: "Up to 200 students", features: ["All core features", "1 campus admin", "Email support"], cta: "Start a pilot" },
  { name: "Standard", price: "₹25", period: "per student / year", seats: "Unlimited students", features: ["Everything in Pilot", "Unlimited admins", "Project approvals & moderation", "Announcements & CSV export"], cta: "Talk to us", highlight: true },
  { name: "Premium", price: "Custom", period: "for universities", seats: "Multiple campuses", features: ["Everything in Standard", "Custom branding & domain", "SSO / LMS integration", "Dedicated success manager"], cta: "Contact sales" },
];

function LeadForm() {
  const [form, setForm] = useState({ contactName: "", contactEmail: "", collegeName: "", emailDomain: "", role: "admin", estimatedStudents: "", message: "", website: "" });
  const [state, setState] = useState({ busy: false, done: false, error: "" });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setState({ busy: true, done: false, error: "" });
    try {
      await publicApi.post("/public/campus-requests", form);
      setState({ busy: false, done: true, error: "" });
    } catch (err) {
      setState({ busy: false, done: false, error: errorMessage(err, "Couldn't send. Please try again.") });
    }
  }

  if (state.done) {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-emerald-50 p-6 text-emerald-800">
        <CheckCircle2 className="mt-0.5 shrink-0" />
        <div>
          <p className="font-bold">Thanks — we'll be in touch within one working day.</p>
          <p className="mt-1 text-sm">We'll set up a private pilot campus for {form.collegeName || "your college"}.</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Your name"><input className={inputClass} value={form.contactName} onChange={set("contactName")} required /></Field>
      <Field label="Work email"><input type="email" className={inputClass} value={form.contactEmail} onChange={set("contactEmail")} required /></Field>
      <Field label="College / university"><input className={inputClass} value={form.collegeName} onChange={set("collegeName")} required /></Field>
      <Field label="Student email domain" hint="e.g. college.edu.in"><input className={inputClass} value={form.emailDomain} onChange={set("emailDomain")} required /></Field>
      <Field label="Your role">
        <select className={inputClass} value={form.role} onChange={set("role")}>
          <option value="admin">Administration / placement cell</option>
          <option value="faculty">Faculty</option>
          <option value="club">Club / society</option>
          <option value="student">Student</option>
        </select>
      </Field>
      <Field label="Number of students"><input type="number" min="0" className={inputClass} value={form.estimatedStudents} onChange={set("estimatedStudents")} /></Field>
      <div className="sm:col-span-2">
        <Field label="What would you like to achieve? (optional)"><textarea rows={3} className={inputClass} value={form.message} onChange={set("message")} /></Field>
      </div>
      {/* Honeypot — hidden from humans */}
      <input type="text" name="website" value={form.website} onChange={set("website")} className="hidden" tabIndex={-1} autoComplete="off" />
      {state.error && <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 sm:col-span-2">{state.error}</p>}
      <Button type="submit" size="lg" disabled={state.busy} className="sm:col-span-2">{state.busy ? "Sending…" : "Request a free pilot"}</Button>
    </form>
  );
}

export default function ForCampuses() {
  return (
    <div className="min-h-screen bg-white text-slate-800">
      <header className="brand-mesh">
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <Link to="/" className="flex items-center gap-2.5 font-extrabold text-slate-900">
            <span className="brand-gradient flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-glow"><GraduationCap size={20} /></span>
            CampusConnect
          </Link>
          <div className="flex items-center gap-3 text-sm font-semibold">
            <a href="#pricing" className="hidden text-slate-600 hover:text-slate-900 sm:block">Pricing</a>
            <Link to="/sign-in" className="text-slate-600 hover:text-slate-900">Sign in</Link>
            <a href="#demo" className="rounded-xl bg-brand-600 px-4 py-2 text-white hover:bg-brand-700">Get a demo</a>
          </div>
        </nav>
        <div className="mx-auto max-w-4xl px-6 pb-20 pt-12 text-center">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-bold text-brand-700 ring-1 ring-brand-100">
            <Users size={13} /> For colleges, universities & placement cells
          </p>
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-6xl">
            Turn your campus into a <span className="text-brand-600">project-building</span> community
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
            A private, branded collaboration platform where your students form skill-matched teams, ship real projects and build portfolios — with the analytics and moderation your administration needs.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a href="#demo" className="rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white shadow-glow hover:bg-brand-700">Start a free pilot</a>
            <a href="#features" className="rounded-xl bg-white px-6 py-3 text-sm font-bold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50">See what's included</a>
          </div>
        </div>
      </header>

      <section id="features" className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-center text-3xl font-extrabold tracking-tight text-slate-900">Everything a campus needs</h2>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <Card key={title} className="card-hover p-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Icon size={20} /></span>
              <h3 className="mt-4 font-bold text-slate-900">{title}</h3>
              <p className="mt-1.5 text-sm text-slate-500">{body}</p>
            </Card>
          ))}
        </div>
      </section>

      <section id="pricing" className="bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-center text-3xl font-extrabold tracking-tight text-slate-900">Simple, per-student pricing</h2>
          <p className="mt-2 text-center text-sm text-slate-500">Start free. Upgrade when your students love it.</p>
          <div className="mt-12 grid gap-5 lg:grid-cols-3">
            {PLANS.map((p) => (
              <Card key={p.name} className={`flex flex-col p-7 ${p.highlight ? "ring-2 ring-brand-600" : ""}`}>
                {p.highlight && <span className="mb-3 w-fit rounded-full bg-brand-600 px-3 py-1 text-[11px] font-bold text-white">Most popular</span>}
                <h3 className="text-lg font-bold text-slate-900">{p.name}</h3>
                <p className="mt-3"><span className="text-4xl font-extrabold text-slate-900">{p.price}</span> <span className="text-sm text-slate-500">{p.period}</span></p>
                <p className="mt-1 text-sm font-semibold text-brand-700">{p.seats}</p>
                <ul className="mt-6 flex-1 space-y-2.5 text-sm text-slate-600">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-emerald-500" /> {f}</li>
                  ))}
                </ul>
                <a href="#demo" className={`mt-8 rounded-xl px-4 py-3 text-center text-sm font-bold ${p.highlight ? "bg-brand-600 text-white hover:bg-brand-700" : "bg-slate-100 text-slate-800 hover:bg-slate-200"}`}>{p.cta}</a>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section id="demo" className="mx-auto max-w-3xl px-6 py-20">
        <h2 className="text-center text-3xl font-extrabold tracking-tight text-slate-900">Bring CampusConnect to your college</h2>
        <p className="mt-2 text-center text-sm text-slate-500">Tell us about your campus — we'll set up a private pilot within a day.</p>
        <Card className="mt-10 p-6 sm:p-8"><LeadForm /></Card>
      </section>

      <footer className="border-t border-slate-100 py-8 text-center text-xs text-slate-400">© {new Date().getFullYear()} CampusConnect</footer>
    </div>
  );
}
