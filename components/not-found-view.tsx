"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { ArrowLeft, Calendar, ClipboardList, Home, LayoutDashboard, SearchX, Users } from "lucide-react"
import { Button } from "@/components/ui/button"

const QUICK_LINKS = [
    { href: "/dashboard/opd", label: "OPD", icon: ClipboardList },
    { href: "/dashboard/manage-patient/patients", label: "Patients", icon: Users },
    { href: "/dashboard/appointments", label: "Appointments", icon: Calendar },
]

/**
 * Friendly "page not found" screen with ways out: go back, dashboard, home page,
 * and (inside the dashboard) quick links to the most used screens.
 */
export function NotFoundView({ inDashboard = false }: { inDashboard?: boolean }) {
    const router = useRouter()
    const pathname = usePathname()

    const goBack = () => {
        // Opened directly (new tab, bookmark): there is nothing to go back to.
        if (typeof window !== "undefined" && window.history.length > 1) router.back()
        else router.push("/dashboard")
    }

    return (
        <div className={`flex flex-col items-center justify-center gap-6 p-8 text-center ${inDashboard ? "min-h-[60vh]" : "min-h-screen bg-background"}`}>
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <SearchX className="h-8 w-8" />
            </span>

            <div className="space-y-2">
                <p className="text-sm font-semibold text-muted-foreground">Error 404</p>
                <h1 className="text-2xl font-bold">Page not found</h1>
                <p className="mx-auto max-w-md text-sm text-muted-foreground">
                    {inDashboard
                        ? "This page or record doesn't exist. It may have been deleted, or the link is out of date."
                        : "The page you're looking for doesn't exist or has been moved. Check the address, or use one of the options below."}
                </p>
                {pathname && (
                    <p className="mx-auto max-w-md break-all rounded-md bg-muted px-3 py-1.5 font-mono text-xs text-muted-foreground">
                        {pathname}
                    </p>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="outline" onClick={goBack} className="gap-2">
                    <ArrowLeft className="h-4 w-4" />
                    Go back
                </Button>
                <Button asChild className="gap-2">
                    <Link href="/dashboard">
                        <LayoutDashboard className="h-4 w-4" />
                        Go to Dashboard
                    </Link>
                </Button>
                <Button asChild variant="ghost" className="gap-2">
                    <Link href="/">
                        <Home className="h-4 w-4" />
                        Home page
                    </Link>
                </Button>
            </div>

            {inDashboard && (
                <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">Or go straight to</p>
                    <div className="flex flex-wrap justify-center gap-2">
                        {QUICK_LINKS.map(({ href, label, icon: Icon }) => (
                            <Button key={href} asChild variant="secondary" size="sm" className="gap-1.5">
                                <Link href={href}>
                                    <Icon className="h-3.5 w-3.5" />
                                    {label}
                                </Link>
                            </Button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}
