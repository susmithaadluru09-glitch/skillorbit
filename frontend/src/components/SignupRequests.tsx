import { useEffect, useState } from "react";
import { decideSignup, fetchSignups } from "@/lib/api";
import type { SignupRequest } from "@/types/api";

function RecordCheck({ r }: { r: SignupRequest }) {
  if (r.role === "faculty") return <span className="text-[#FFCB7D]">Will be able to view and edit every student</span>;
  if (r.in_use_by) return <span className="text-[#FF8F8F]">{r.student_id} already has an account in use ({r.in_use_by})</span>;
  if (r.record_name) return <span className="text-[#FFCB7D]">Opens the existing record {r.student_id}, {r.record_name}. Check that it&apos;s the same person</span>;
  return <span className="text-muted">Starts a new, empty record for {r.student_id}</span>;
}

/** People waiting for an account. Nobody new gets in until faculty say yes here. */
export function SignupRequests({ onApproved }: { onApproved: () => Promise<void> | void }) {
  const [requests, setRequests] = useState<SignupRequest[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetchSignups().then(setRequests).catch((e: Error) => setMessage({ ok: false, text: e.message }));
  }, []);

  const decide = async (r: SignupRequest, approve: boolean) => {
    setBusy(true);
    setMessage(null);
    try {
      setRequests(await decideSignup(r.id, approve));
      setMessage({ ok: true, text: approve ? `${r.name} can now sign in with ${r.email}.` : `${r.name}'s request was declined.` });
      if (approve) await onApproved();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "That wasn't saved. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="signups-heading" data-testid="signup-requests" className="panel p-5 sm:p-6">
      <h2 id="signups-heading" className="font-display text-3xl">Sign-up requests{requests?.length ? ` (${requests.length})` : ""}</h2>
      <p className="mt-1 text-sm text-muted">
        {requests?.length === 0
          ? "Nobody is waiting. New students and faculty appear here when they create an account."
          : "Approve only people you recognise. They can't see anything until you do."}
      </p>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-4 text-sm ${message.ok ? "text-[#3FD8C2]" : "text-[#FF8F8F]"}`}>{message.text}</p>}
      {requests && requests.length > 0 && (
        <ul className="mt-4 divide-y divide-[#232C3A]">
          {requests.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 py-4 text-sm">
              <span className="w-full min-w-0 sm:w-60">
                <span className="font-medium">{r.name}</span><span className="block break-words text-muted">{r.email}</span>
              </span>
              <span className="min-w-0 flex-1 basis-64">
                {r.role === "faculty" ? `Faculty, ${r.program}` : `Student, ${r.program}, semester ${r.semester}`}
                <span className="block"><RecordCheck r={r} /></span>
              </span>
              <span className="flex gap-2">
                <button type="button" disabled={busy || Boolean(r.in_use_by)} onClick={() => decide(r, true)} aria-label={`Approve ${r.name}`} className="btn-primary h-10 px-5 text-sm">Approve</button>
                <button type="button" disabled={busy} onClick={() => decide(r, false)} aria-label={`Decline ${r.name}`} className="btn-ghost h-10 px-5 text-sm">Decline</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
