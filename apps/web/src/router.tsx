import { createRootRoute, createRoute, createRouter, Navigate } from "@tanstack/react-router";
import { Layout } from "./components/layout.tsx";
import { Spinner } from "./components/ui.tsx";
import { useAppSettings } from "./lib/queries.ts";
import { AnswersPage } from "./pages/answers.tsx";
import { DocumentsPage } from "./pages/documents.tsx";
import { InboxPage } from "./pages/inbox.tsx";
import { JobsPage } from "./pages/jobs.tsx";
import { OnboardingPage } from "./pages/onboarding.tsx";
import { ProfilePage } from "./pages/profile.tsx";
import { SettingsPage } from "./pages/settings.tsx";
import { SourcesPage } from "./pages/sources.tsx";

function Home() {
  const { query } = useAppSettings();
  if (!query.data) return <Spinner />;
  return <Navigate to={query.data.onboardingCompleted ? "/profile" : "/onboarding"} replace />;
}

const root = createRootRoute({ component: Layout });
const getParentRoute = () => root;

const routeTree = root.addChildren([
  createRoute({ getParentRoute, path: "/", component: Home }),
  createRoute({ getParentRoute, path: "/onboarding", component: OnboardingPage }),
  createRoute({ getParentRoute, path: "/profile", component: ProfilePage }),
  createRoute({ getParentRoute, path: "/jobs", component: JobsPage }),
  createRoute({ getParentRoute, path: "/inbox", component: InboxPage }),
  createRoute({ getParentRoute, path: "/sources", component: SourcesPage }),
  createRoute({ getParentRoute, path: "/answers", component: AnswersPage }),
  createRoute({ getParentRoute, path: "/documents", component: DocumentsPage }),
  createRoute({ getParentRoute, path: "/settings", component: SettingsPage }),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
