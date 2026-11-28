import { createFileRoute } from "@tanstack/react-router";
import { SplashPage } from "@/features/auth/components/SplashPage";

export const Route = createFileRoute("/")({
  validateSearch: (s: Record<string, unknown>) => ({
    redirect: typeof s.redirect === "string" ? s.redirect : undefined,
  }),
  head: () => ({
    meta: [
      { title: "M I M O — Creator Studio" },
      { name: "description", content: "Design on 3D blanks, publish to the marketplace and track your earnings." },
    ],
  }),
  component: IndexPage,
});

function IndexPage() {
  const { redirect } = Route.useSearch();
  return <SplashPage redirect={redirect} />;
}
