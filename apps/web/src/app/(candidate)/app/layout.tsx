import { AppShell } from "@/components/app-shell"
import { LynxLauncher } from "@/components/lynx/lynx-launcher"
import { requireRole } from "@/lib/auth/require-role"
import { getMemberships } from "@/lib/customers/api"

const nav = [
  { href: "/app", label: "Home" },
  { href: "/app/opportunities", label: "Opportunities" },
  { href: "/app/applications", label: "Applications" },
  { href: "/app/interviews", label: "Interviews" },
  { href: "/app/profile", label: "Profile" },
  { href: "/app/cv", label: "CV" },
  { href: "/app/settings", label: "Settings" },
]

/** Candidate area: only signed-in candidates get past this layout. */
export default async function CandidateLayout({ children }: { children: React.ReactNode }) {
  const [user, memberships] = await Promise.all([
    requireRole("candidate", "/app"),
    getMemberships(),
  ])
  const [home, ...rest] = nav
  const program = { href: "/app/program", label: "Core Program" }
  return (
    <AppShell
      area="candidate"
      homeHref="/app"
      // Only customers have a programme to see.
      nav={memberships.length ? [home!, program, ...rest] : nav}
      notificationsHref="/app/notifications"
      user={{ name: user.fullName ?? "", email: user.email }}
    >
      {children}
      <LynxLauncher area="candidate" />
    </AppShell>
  )
}
