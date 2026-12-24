import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BellOff, CheckCircle2, MailX } from "lucide-react";
import { publicApi } from "../api/client.js";
import Loader from "../components/Loader.jsx";

const LABELS = {
  digest: "weekly digest emails",
  reminders: "deadline & meeting reminder emails",
  mentions: "@mention emails",
  all: "all CampusConnect emails",
};

/** Landing page for the unsubscribe link in every email (works without signing in). */
export default function UnsubscribePage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const type = LABELS[params.get("type")] ? params.get("type") : "all";
  const [state, setState] = useState("loading"); // loading | ready | done | invalid | error
  const [name, setName] = useState("");
  const [prefs, setPrefs] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    publicApi
      .get(`/public/email-preferences`, { params: { token } })
      .then((r) => {
        setName(r.data.name);
        setPrefs(r.data.emailPrefs);
        setState("ready");
      })
      .catch(() => setState("invalid"));
  }, [token]);

  async function unsubscribe(which) {
    setBusy(true);
    try {
      const r = await publicApi.post(`/public/unsubscribe`, { token, type: which });
      setPrefs(r.data.emailPrefs);
      setState("done");
    } catch {
      setState("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="brand-mesh flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl">
        {state === "loading" && <Loader />}

        {state === "invalid" && (
          <>
            <MailX className="mx-auto text-slate-400" size={40} />
            <h1 className="mt-4 text-lg font-bold text-slate-900">This link isn't valid</h1>
            <p className="mt-2 text-sm text-slate-500">
              It may be incomplete. You can always manage emails from your profile settings.
            </p>
          </>
        )}

        {state === "ready" && (
          <>
            <BellOff className="mx-auto text-indigo-600" size={40} />
            <h1 className="mt-4 text-lg font-bold text-slate-900">
              {name ? `${name}, unsubscribe` : "Unsubscribe"} from {LABELS[type]}?
            </h1>
            <p className="mt-2 text-sm text-slate-500">You'll still see notifications inside CampusConnect.</p>
            <div className="mt-6 flex flex-col gap-2">
              <button
                onClick={() => unsubscribe(type)}
                disabled={busy}
                className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {busy ? "Saving…" : `Unsubscribe from ${LABELS[type]}`}
              </button>
              {type !== "all" && (
                <button
                  onClick={() => unsubscribe("all")}
                  disabled={busy}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Unsubscribe from everything
                </button>
              )}
            </div>
          </>
        )}

        {state === "done" && (
          <>
            <CheckCircle2 className="mx-auto text-emerald-500" size={40} />
            <h1 className="mt-4 text-lg font-bold text-slate-900">You're unsubscribed</h1>
            <ul className="mx-auto mt-4 max-w-xs space-y-1 text-left text-sm text-slate-600">
              {["digest", "reminders", "mentions"].map((k) => (
                <li key={k} className="flex justify-between">
                  <span className="capitalize">{k === "mentions" ? "@mentions" : k}</span>
                  <span className={prefs?.[k] ? "font-semibold text-emerald-600" : "text-slate-400"}>{prefs?.[k] ? "On" : "Off"}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-slate-500">Changed your mind? Turn emails back on in your profile settings.</p>
          </>
        )}

        {state === "error" && <p className="text-sm text-red-600">Something went wrong. Please try again.</p>}

        <Link to="/" className="mt-6 inline-block text-xs font-semibold text-indigo-600 hover:underline">
          ← Back to CampusConnect
        </Link>
      </div>
    </div>
  );
}
