import { NotFoundView } from "@/components/not-found-view"

// Shown inside the dashboard layout (sidebar stays) when a page calls notFound(),
// e.g. a patient, visit or staff record that no longer exists.
export default function DashboardNotFound() {
    return <NotFoundView inDashboard />
}
