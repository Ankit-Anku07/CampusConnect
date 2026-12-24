import { useState } from "react";
import { Flag } from "lucide-react";
import api from "../api/client.js";
import { Button, Field, Modal, errorMessage, inputClass } from "./ui.jsx";

const REASONS = [
  ["spam", "Spam or self-promotion"],
  ["harassment", "Harassment or bullying"],
  ["inappropriate", "Inappropriate content"],
  ["plagiarism", "Plagiarism / academic dishonesty"],
  ["fake", "Fake profile or project"],
  ["other", "Something else"],
];

/** Lets any student flag a user, project or message for campus admins. */
export default function ReportModal({ targetType, targetId, targetLabel, onClose }) {
  const [reason, setReason] = useState("spam");
  const [details, setDetails] = useState("");
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const res = await api.post("/reports", { targetType, targetId, reason, details });
      setDone(res.data.message);
    } catch (err) {
      if (err.response?.status === 409) setDone(errorMessage(err));
      else setError(errorMessage(err, "Couldn't send report"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Report ${targetType}`}
      onClose={onClose}
      footer={
        done ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="danger" onClick={submit} disabled={busy}><Flag size={13} /> {busy ? "Sending…" : "Send report"}</Button>
          </>
        )
      }
    >
      {done ? (
        <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">{done}</p>
      ) : (
        <div className="space-y-4">
          {targetLabel && <p className="text-sm text-slate-600">Reporting <strong className="text-slate-900">{targetLabel}</strong>. Only your campus admins will see this.</p>}
          <Field label="Reason">
            <select className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field label="Details (optional)">
            <textarea className={inputClass} rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} />
          </Field>
          {error && <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
