/**
 * Pure helper — no server-side imports, safe to use from both server actions
 * and regular (non-"use server") modules.
 *
 * Moved out of bridge.actions.ts because "use server" files may only export
 * async functions; exporting a sync helper caused a Turbopack build error.
 */

/**
 * Pick the chart-of-accounts code that best matches a transaction category.
 *
 * Priority order:
 *   1. `byCategory` map — explicit per-category override configured by the clinic.
 *   2. `fallbackCode` — the single global revenue/expense default.
 *   3. `null` — caller then skips the posting (never posts to a wrong account).
 *
 * The category lookup is case-insensitive and trims surrounding whitespace so a
 * posting labelled "Consultation" matches a mapping key " consultation ".
 */
export function pickCategoryCode(
    byCategory: Record<string, string> | undefined | null,
    category: string | undefined | null,
    fallbackCode: string | undefined | null,
): string | null {
    const map = byCategory || {};
    const key = String(category ?? "").trim().toLowerCase();
    if (key) {
        // Exact key first (fast path), then a case-insensitive scan.
        const direct = map[String(category ?? "").trim()];
        if (typeof direct === "string" && direct.trim()) return direct.trim();
        for (const [k, v] of Object.entries(map)) {
            if (k.trim().toLowerCase() === key && typeof v === "string" && v.trim()) {
                return v.trim();
            }
        }
    }
    if (typeof fallbackCode === "string" && fallbackCode.trim()) return fallbackCode.trim();
    return null;
}
