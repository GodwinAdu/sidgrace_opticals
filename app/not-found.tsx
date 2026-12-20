import type { Metadata } from "next"
import { NotFoundView } from "@/components/not-found-view"

export const metadata: Metadata = {
    title: "Page not found",
}

// Shown for any URL that doesn't match a page (typos, old bookmarks).
export default function NotFound() {
    return <NotFoundView />
}
