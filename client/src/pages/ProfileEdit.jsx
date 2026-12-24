import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../api/client.js";
import SkillPicker from "../components/SkillPicker.jsx";
import Loader from "../components/Loader.jsx";
import { YEAR_OPTIONS, PROJECT_CATEGORIES } from "../constants/skills.js";

const emptyForm = {
  name: "",
  college: "",
  branch: "",
  year: "",
  bio: "",
  skills: [],
  interests: "",
  github: "",
  linkedin: "",
  experienceLevel: "Intermediate",
  preferredCategories: [],
  learningGoals: "",
  hoursPerWeek: 0,
  preferredTime: "",
  openToInvites: true,
  emailDigest: true,
  emailReminders: true,
  emailMentions: true,
};

const EMAIL_PREFS = [
  { key: "emailDigest", title: "Weekly digest", desc: "Monday summary: tasks due, invitations, new projects matching your skills." },
  { key: "emailReminders", title: "Deadline & meeting reminders", desc: "24h before a task or milestone is due, when it's overdue, and before team meetings." },
  { key: "emailMentions", title: "@mentions", desc: "When a teammate mentions you and you're not online." },
];

export default function ProfileEdit() {
  const navigate = useNavigate();
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/users/me")
      .then((res) => {
        const user = res.data.user;
        setForm({
          name: user.name || "",
          college: user.college || "",
          branch: user.branch || "",
          year: user.year || "",
          bio: user.bio || "",
          skills: user.skills || [],
          interests: (user.interests || []).join(", "),
          github: user.github || "",
          linkedin: user.linkedin || "",
          experienceLevel: user.experienceLevel || "Intermediate",
          preferredCategories: user.preferredCategories || [],
          learningGoals: (user.learningGoals || []).join(", "),
          hoursPerWeek: user.availability?.hoursPerWeek || 0,
          preferredTime: user.availability?.preferredTime || "",
          openToInvites: user.openToInvites !== false,
          emailDigest: user.emailPrefs?.digest !== false,
          emailReminders: user.emailPrefs?.reminders !== false,
          emailMentions: user.emailPrefs?.mentions !== false,
        });
      })
      .catch((err) => setError(err.response?.data?.message || "Failed to load profile"))
      .finally(() => setLoading(false));
  }, []);

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function toggleCategory(cat) {
    setForm((prev) => {
      const exists = prev.preferredCategories.includes(cat);
      const updated = exists
        ? prev.preferredCategories.filter((c) => c !== cat)
        : [...prev.preferredCategories, cat];
      return { ...prev, preferredCategories: updated };
    });
  }

  async function onSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.put("/users/profile", {
        ...form,
        interests: form.interests,
        learningGoals: form.learningGoals,
        availability: { hoursPerWeek: Number(form.hoursPerWeek) || 0, preferredTime: form.preferredTime },
        openToInvites: form.openToInvites,
        emailPrefs: { digest: form.emailDigest, reminders: form.emailReminders, mentions: form.emailMentions },
      });
      navigate("/profile");
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save profile");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loader label="Loading profile..." />;

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-3xl font-bold text-slate-900">Edit Profile & Preferences</h1>
      <p className="mt-1 text-sm text-slate-500">
        Your skills, experience level, and preferred categories power our personalized project recommendation engine.
      </p>

      <form onSubmit={onSubmit} className="mt-6 space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        {error ? <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p> : null}

        <Input label="Name" value={form.name} onChange={(v) => update("name", v)} />
        <Input label="College" value={form.college} onChange={(v) => update("college", v)} />
        <Input label="Branch / Department" value={form.branch} onChange={(v) => update("branch", v)} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Year of Study</span>
            <select
              className="w-full rounded-xl border border-slate-200 p-2.5 text-sm outline-none focus:border-indigo-500"
              value={form.year}
              onChange={(e) => update("year", e.target.value)}
            >
              <option value="">Select year</option>
              {YEAR_OPTIONS.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Experience Level</span>
            <select
              className="w-full rounded-xl border border-slate-200 p-2.5 text-sm outline-none focus:border-indigo-500"
              value={form.experienceLevel}
              onChange={(e) => update("experienceLevel", e.target.value)}
            >
              <option value="Beginner">Beginner (Looking to learn)</option>
              <option value="Intermediate">Intermediate (Built personal projects)</option>
              <option value="Advanced">Advanced (Experienced builder)</option>
            </select>
          </label>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-700">Bio</span>
          <textarea
            rows={3}
            className="w-full rounded-xl border border-slate-200 p-2.5 text-sm outline-none focus:border-indigo-500"
            value={form.bio}
            placeholder="Introduce yourself, your coding passions, and what you want to build..."
            onChange={(e) => update("bio", e.target.value)}
          />
        </label>

        {/* Skills Picker */}
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-700">Technical Skills</p>
          <SkillPicker selected={form.skills} onChange={(skills) => update("skills", skills)} />
        </div>

        {/* Preferred Categories */}
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-700">
            Preferred Project Domains (Select all that interest you)
          </p>
          <div className="flex flex-wrap gap-2">
            {PROJECT_CATEGORIES.map((cat) => {
              const selected = form.preferredCategories.includes(cat);
              return (
                <button
                  type="button"
                  key={cat}
                  onClick={() => toggleCategory(cat)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
                    selected
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        <Input
          label="Learning Goals (comma separated)"
          value={form.learningGoals}
          onChange={(v) => update("learningGoals", v)}
          placeholder="e.g. Master GraphQL, Learn Docker, Build full-stack mobile apps"
        />

        <Input
          label="Interests (comma separated)"
          value={form.interests}
          onChange={(v) => update("interests", v)}
          placeholder="Hackathons, AI research, Open Source, Startups"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="GitHub Profile URL" value={form.github} onChange={(v) => update("github", v)} placeholder="https://github.com/..." />
          <Input label="LinkedIn Profile URL" value={form.linkedin} onChange={(v) => update("linkedin", v)} placeholder="https://linkedin.com/in/..." />
        </div>

        {/* Availability — helps project leads find committed teammates */}
        <div className="rounded-2xl border border-brand-100 bg-brand-50/50 p-4">
          <p className="text-sm font-bold text-slate-900">Availability</p>
          <p className="text-xs text-slate-500">Project leads see this when looking for teammates.</p>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Hours per week: {form.hoursPerWeek || 0}</span>
              <input
                type="range"
                min="0"
                max="40"
                step="1"
                value={form.hoursPerWeek}
                onChange={(e) => update("hoursPerWeek", e.target.value)}
                className="w-full accent-brand-600"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Usually available</span>
              <select
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm outline-none focus:border-indigo-500"
                value={form.preferredTime}
                onChange={(e) => update("preferredTime", e.target.value)}
              >
                <option value="">Not specified</option>
                <option value="mornings">Mornings</option>
                <option value="afternoons">Afternoons</option>
                <option value="evenings">Evenings</option>
                <option value="weekends">Weekends</option>
                <option value="flexible">Flexible</option>
              </select>
            </label>
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={form.openToInvites}
              onChange={(e) => update("openToInvites", e.target.checked)}
              className="accent-brand-600"
            />
            Let project leads invite me to their teams
          </label>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900">Email notifications</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            In-app notifications are always on. Choose what we also send to your inbox.
          </p>
          <div className="mt-4 divide-y divide-slate-100">
            {EMAIL_PREFS.map((p) => (
              <label key={p.key} className="flex cursor-pointer items-start justify-between gap-4 py-3">
                <span>
                  <span className="block text-xs font-semibold text-slate-800">{p.title}</span>
                  <span className="block text-[11px] text-slate-500">{p.desc}</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={form[p.key]}
                  onChange={(e) => update(p.key, e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-brand-600"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="pt-2 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate("/profile")}
            className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save Profile & Preferences"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Input({ label, value, onChange, placeholder }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-slate-700">{label}</span>
      <input
        className="w-full rounded-xl border border-slate-200 p-2.5 text-sm outline-none focus:border-indigo-500"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
