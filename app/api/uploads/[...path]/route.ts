import { readFile, stat } from "fs/promises";
import path from "path";

/**
 * Serves uploaded files (public/uploads/<yyyy>/<mm>/<file>) from disk.
 *
 * `next start` only serves files that were already in public/ when the server
 * started, so images uploaded afterwards returned 404 and previews stayed blank
 * until a restart. next.config.ts rewrites /uploads/* here (after the normal
 * public-file check), so existing URLs keep working unchanged.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads");

const CONTENT_TYPES: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    pdf: "application/pdf",
};

export async function GET(_req: Request, { params }: { params: Promise<{ path?: string[] }> }) {
    const segments = (await params).path ?? [];

    // Only plain file/folder names: blocks "..", absolute paths and odd characters.
    if (segments.length === 0 || segments.some((s) => !/^[A-Za-z0-9._-]+$/.test(s) || s.startsWith("."))) {
        return new Response("Not found", { status: 404 });
    }

    const filePath = path.resolve(UPLOAD_ROOT, ...segments);
    if (!filePath.startsWith(UPLOAD_ROOT + path.sep)) {
        return new Response("Not found", { status: 404 });
    }

    const ext = path.extname(filePath).slice(1).toLowerCase();
    const contentType = CONTENT_TYPES[ext];
    if (!contentType) return new Response("Not found", { status: 404 });

    try {
        const info = await stat(filePath);
        if (!info.isFile()) return new Response("Not found", { status: 404 });
        const body = await readFile(filePath);
        return new Response(body, {
            headers: {
                "Content-Type": contentType,
                "Content-Length": String(info.size),
                // File names contain a random UUID and are never overwritten.
                "Cache-Control": "public, max-age=31536000, immutable",
                "X-Content-Type-Options": "nosniff",
                ...(ext === "pdf" ? { "Content-Disposition": "inline" } : {}),
            },
        });
    } catch {
        return new Response("Not found", { status: 404 });
    }
}
