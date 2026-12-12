import { AppShell } from "@/components/app-shell"
import { LynxLauncher } from "@/components/lynx/lynx-launcher"
import { requireRole } from "@/lib/auth/require-role"

const nav = [
  { href: "/recruiter", label: "Home" },
  { href: "/recruiter/jobs", label: "Jobs" },
  { href: "/recruiter/search", label: "Candidates" },
  { href: "/recruiter/shortlists", label: "Shortlists" },
  { href: "/recruiter/company", label: "Company" },
  { href: "/recruiter/settings", label: "Settings" },
]

/** Recruiter area: only signed-in recruiters get past this layout. */
export default async function RecruiterLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("recruiter", "/recruiter")
  return (
    <AppShell
      area="recruiter"
      homeHref="/recruiter"
      nav={nav}
      notificationsHref="/recruiter/notifications"
      user={{ name: user.fullName ?? "", email: user.email }}
    >
      {children}
      <LynxLauncher area="recruiter" />
    </AppShell>
  )
}
