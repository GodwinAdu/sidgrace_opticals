/**
 * User-facing messages from server actions.
 *
 * In a production build Next.js replaces the message of any error THROWN by a
 * server action with a generic one, so staff only ever saw "Something went wrong".
 * For expected problems (duplicate check-in, email already used, ...) actions
 * therefore RETURN `{ error: "readable message" }` instead of throwing.
 *
 * Not a "use server" file on purpose: these are plain helpers.
 */

export interface ActionError {
    error: string;
}

/** Build a returned (not thrown) user-facing error. */
export function actionError(message: string): ActionError {
    return { error: message };
}

/** True when a server action returned a user-facing error. */
export function isActionError(value: unknown): value is ActionError {
    return !!value && typeof value === "object" && typeof (value as ActionError).error === "string" && !!(value as ActionError).error;
}

/**
 * Best message to show for something a server action threw (network drop,
 * permission denied, unexpected bug). Production hides the real text, so map the
 * generic cases to something a user can act on.
 */
export function friendlyError(error: unknown, fallback = "Please try again. If it keeps happening, contact your administrator."): string {
    const msg = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    if (!msg) return fallback;
    if (/permission|forbidden|not permitted/i.test(msg)) return "You don't have permission to do this. Ask an administrator to update your role.";
    if (/not authenticated|unauthori[sz]ed|sign in/i.test(msg)) return "Your session has expired. Please sign in again.";
    if (/failed to fetch|network|load failed|fetch failed/i.test(msg)) return "Can't reach the server. Check the network connection and try again.";
    // Generic production text ("An error occurred in the Server Components render...")
    if (/Server Components render|digest|omitted in production/i.test(msg)) return fallback;
    return msg;
}
