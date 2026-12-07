import { Link, Outlet } from "@tanstack/react-router";
import { Briefcase, FileText, Inbox, ListChecks, MessageSquareText, Radar, Settings, UserRound } from "lucide-react";
import { useLiveUpdates } from "../lib/live-updates.ts";
import { useOpenQuestionCount } from "../lib/queries.ts";

const nav = [
  { to: "/jobs", label: "Jobs", icon: ListChecks },
  { to: "/inbox", label: "Inbox", icon: Inbox },
  { to: "/sources", label: "Sources", icon: Radar },
  { to: "/profile", label: "Profile", icon: UserRound },
  { to: "/answers", label: "Answer bank", icon: MessageSquareText },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function Layout() {
  useLiveUpdates();
  const openQuestions = useOpenQuestionCount().data?.open ?? 0;
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-border bg-surface md:w-56 md:border-r md:border-b-0">
        <div className="flex items-center gap-2 px-4 py-4 font-semibold">
          <Briefcase className="size-5 text-accent" /> Auto Job Applier
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col">
          {nav.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap text-muted hover:bg-bg"
              activeProps={{ className: "bg-bg font-medium !text-[var(--color-text)]" }}
            >
              <Icon className="size-4" /> {label}
              {to === "/inbox" && openQuestions > 0 && (
                <span className="ml-auto rounded-full bg-accent px-1.5 text-xs text-accent-fg">{openQuestions}</span>
              )}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="flex-1 px-4 py-6 md:px-8">
        <div className="mx-auto max-w-4xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
