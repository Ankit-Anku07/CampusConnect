import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CheckCircle2, Circle, ExternalLink, Github, GraduationCap, Linkedin, Users } from "lucide-react";
import { publicApi } from "../api/client.js";
import { applyBrand } from "../theme.js";
import { safeUrl } from "../utils/safeUrl.js";
import SkillBadges from "../components/SkillBadges.jsx";
import Loader from "../components/Loader.jsx";
import { Card } from "../components/ui.jsx";

/** Public, shareable portfolio page for a project (no sign-in required). */
export default function ShowcasePage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    publicApi
      .get(`/public/showcase/${id}`)
      .then((r) => {
        setData(r.data);
        applyBrand(r.data.project.campus?.branding?.primaryColor);
        document.title = `${r.data.project.title} · CampusConnect Showcase`;
      })
      .catch(() => setError("This showcase isn't public or doesn't exist."));
  }, [id]);

  if (error)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center">
        <p className="text-lg font-bold text-slate-800">{error}</p>
        <Link to="/" className="text-sm font-semibold text-brand-700 hover:underline">Go to CampusConnect →</Link>
      </div>
    );
  if (!data) return <Loader label="Loading showcase…" />;

  const { project, stats, milestones } = data;
  const progress = stats.totalTasks ? Math.round((stats.completedTasks / stats.totalTasks) * 100) : 0;
  const repo = safeUrl(project.showcase?.repoUrl);
  const demo = safeUrl(project.showcase?.demoUrl);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="brand-gradient text-white">
        <div className="mx-auto max-w-4xl px-6 pb-16 pt-6">
          <div className="flex items-center justify-between text-sm font-semibold opacity-90">
            <span className="flex items-center gap-2"><GraduationCap size={18} /> {project.campus?.name || "CampusConnect"}</span>
            <Link to="/" className="hover:underline">Built on CampusConnect</Link>
          </div>
          <p className="mt-12 text-xs font-bold uppercase tracking-wider opacity-80">{project.category} · student project</p>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight sm:text-5xl">{project.title}</h1>
          <p className="mt-4 max-w-2xl whitespace-pre-line text-base opacity-90">{project.showcase?.summary || project.description}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {repo && (
              <a href={repo} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-slate-900 hover:bg-slate-100">
                <Github size={16} /> View code
              </a>
            )}
            {demo && (
              <a href={demo} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-bold text-white ring-1 ring-white/40 hover:bg-white/25">
                <ExternalLink size={16} /> Live demo
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto -mt-8 max-w-4xl space-y-6 px-6 pb-16">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="p-5"><p className="text-xs font-semibold text-slate-500">Team</p><p className="mt-1 text-2xl font-extrabold">{project.members.length} members</p></Card>
          <Card className="p-5"><p className="text-xs font-semibold text-slate-500">Tasks shipped</p><p className="mt-1 text-2xl font-extrabold">{stats.completedTasks}<span className="text-base text-slate-400"> / {stats.totalTasks}</span></p></Card>
          <Card className="p-5">
            <p className="text-xs font-semibold text-slate-500">Progress</p>
            <p className="mt-1 text-2xl font-extrabold">{progress}%</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${progress}%` }} /></div>
          </Card>
        </div>

        <Card className="p-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">Tech stack</h2>
          <div className="mt-3"><SkillBadges skills={project.requiredSkills} /></div>
        </Card>

        <Card className="p-6">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-500"><Users size={15} /> The team</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {project.members.map((m) => (
              <div key={m._id} className="flex items-center justify-between rounded-xl border border-slate-100 p-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">
                    {(m.name || "S").slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{m.name}{project.creatorId?._id === m._id ? " · Lead" : ""}</p>
                    <p className="text-xs text-slate-500">{[m.branch, m.year].filter(Boolean).join(" · ")}</p>
                  </div>
                </div>
                <div className="flex gap-2 text-slate-400">
                  {safeUrl(m.github) && <a href={safeUrl(m.github)} target="_blank" rel="noreferrer" className="hover:text-slate-900" aria-label="GitHub"><Github size={16} /></a>}
                  {safeUrl(m.linkedin) && <a href={safeUrl(m.linkedin)} target="_blank" rel="noreferrer" className="hover:text-slate-900" aria-label="LinkedIn"><Linkedin size={16} /></a>}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {milestones.length > 0 && (
          <Card className="p-6">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">Milestones</h2>
            <ol className="mt-4 space-y-3">
              {milestones.map((m) => (
                <li key={m._id} className="flex items-center gap-3 text-sm">
                  {m.status === "completed" ? <CheckCircle2 size={18} className="text-emerald-500" /> : <Circle size={18} className="text-slate-300" />}
                  <span className={m.status === "completed" ? "font-semibold text-slate-900" : "text-slate-600"}>{m.title}</span>
                  <span className="ml-auto text-xs text-slate-400">{new Date(m.completedAt || m.dueDate).toLocaleDateString()}</span>
                </li>
              ))}
            </ol>
          </Card>
        )}
      </main>
    </div>
  );
}
