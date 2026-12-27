import { useEffect, useState } from "react";
import { MessageSquare, Send, ShieldCheck } from "lucide-react";
import type { StudentDashboardResponse } from "@/types/api";
import { askStudentMentor } from "@/lib/api";

interface StudentMentorChatProps {
  studentId: string;
  studentName: string;
  dashboard: StudentDashboardResponse;
  activeRole: string;
}

interface ChatMessage {
  id: string;
  sender: "user" | "mentor";
  text: string;
  facts?: string[];
  outOfScope?: boolean;
}

const STARTER_PROMPTS = [
  "What should I learn next?",
  "What are my biggest gaps?",
  "What are my top strengths?",
  "How is my progress trending?",
];

export function StudentMentorChat({
  studentId,
  studentName, dashboard,
  activeRole,
}: StudentMentorChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      sender: "mentor",
      text: `Ask me about ${studentName}'s skills, gaps, role fit or next step. I answer only from their own records.`,
      facts: [`Scoped to ${studentId}`],
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMessages([
      {
        id: `welcome-${studentId}`,
        sender: "mentor",
        text: `Ask me about ${studentName}'s skills, gaps, role fit or next step. I answer only from their own records.`,
        facts: [`Scoped to ${studentId}`],
      },
    ]);
  }, [studentId, studentName]);

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);
    setError(null);

    try {
      const res = await askStudentMentor(studentId, trimmed, activeRole);
      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          sender: "mentor",
          text: res.reply,
          facts: res.grounded_facts,
          outOfScope: res.out_of_scope,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mentor request failed.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="grid gap-6 lg:grid-cols-[2fr_1fr] lg:items-start">
      <div className="panel min-w-0 p-5 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-[#232C3A] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#3FD8C2]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Data-Grounded Local Mentor · No API Key Required</span>
          </div>
          <h2 className="mt-1 font-display text-3xl text-[#F3EFE6]">SkillOrbit Data Mentor</h2>
          <p className="mt-1 text-sm text-[#9AA5B5]">
            Answers exclusively from {studentName}&apos;s assessed skills, role match, path, and
            progress timeline; refuses unrelated or cross-student queries.
          </p>
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="mt-4 flex flex-wrap gap-2">
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={sending}
            onClick={() => sendPrompt(prompt)}
            className="well px-3 py-1.5 text-xs text-[#F3EFE6] hover:border-[#FFB547]"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Chat Transcript */}
      <div
        data-testid="mentor-messages"
        className="mt-4 h-[360px] space-y-3 overflow-y-auto well p-4"
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${
              msg.sender === "user" ? "items-end" : "items-start"
            }`}
          >
            <div
              className={`max-w-[90%] rounded-xl border px-4 py-3 text-xs leading-relaxed sm:max-w-[78%] ${
                msg.sender === "user"
                  ? "border-[#FFB547]/40 bg-[#FFB547]/15 text-[#F3EFE6]"
                  : msg.outOfScope
                    ? "border-[#FF6B6B]/40 bg-[#FF6B6B]/10 text-[#F3EFE6]"
                    : "border-[#232C3A] bg-[#121822] text-[#F3EFE6]"
              }`}
            >
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#9AA5B5]">
                <MessageSquare className="h-3 w-3" aria-hidden="true" />
                <span>{msg.sender === "user" ? studentName : "SkillOrbit Mentor"}</span>
                {msg.outOfScope && (
                  <span className="rounded bg-[#FF6B6B]/20 px-1.5 py-0.5 text-xs text-[#FF6B6B]">
                    Out of scope
                  </span>
                )}
              </div>
              <p>{msg.text}</p>
              {msg.facts && msg.facts.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {msg.facts.map((fact) => (
                    <span
                      key={fact}
                      className="rounded border border-[#232C3A] bg-[#0A0E14] px-2 py-0.5 font-mono-tabular text-xs text-[#3FD8C2]"
                    >
                      {fact}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-3 text-xs text-[#FF6B6B]">
          {error}
        </p>
      )}

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendPrompt(input);
        }}
        className="mt-4 flex gap-2"
      >
        <label htmlFor="mentor-input" className="sr-only">
          Ask SkillOrbit mentor about your data
        </label>
        <input
          id="mentor-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about your gaps, role fit, Python score, or next study step..."
          className="h-10 flex-1 well px-3 text-xs text-[#F3EFE6] placeholder:text-[#9AA5B5]/60"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex h-10 items-center gap-1.5 btn-primary px-4 text-xs disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{sending ? "Sending..." : "Ask"}</span>
        </button>
      </form>
      </div>
      <aside aria-labelledby="mentor-facts" className="panel p-5 sm:p-6">
        <h3 id="mentor-facts" className="font-display text-3xl">What the mentor knows</h3>
        <dl className="mt-4 space-y-4 text-sm">
          <div><dt className="text-muted">Aiming for</dt><dd className="mt-0.5 font-medium">{dashboard.active_role_match.role_name}, {dashboard.active_role_match.match_pct.toFixed(1)}% match</dd></div>
          <div><dt className="text-muted">Strongest skills</dt><dd className="mt-0.5 font-medium">{dashboard.strengths.slice(0, 3).map((s) => `${s.skill_name} (${Math.round(s.proficiency)})`).join(", ") || "None measured yet"}</dd></div>
          <div><dt className="text-muted">Biggest gaps</dt><dd className="mt-0.5 font-medium">{dashboard.gaps.slice(0, 3).map((g) => g.skill_name).join(", ") || "None left"}</dd></div>
          <div><dt className="text-muted">Next step</dt><dd className="mt-0.5 font-medium">{dashboard.learning_path[0]?.skill_name ?? "Path finished"}</dd></div>
          <div><dt className="text-muted">Study time left</dt><dd className="mt-0.5 font-medium">{dashboard.total_path_hours} hours over {dashboard.learning_path.length} steps</dd></div>
        </dl>
      </aside>
    </section>
  );
}
