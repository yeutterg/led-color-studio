import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
export const dynamic = "force-dynamic";
export async function GET(request) {
  const host = request.headers.get("host")?.split(":")[0];
  if (
    !["localhost", "127.0.0.1"].includes(host) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(null, { status: 403 });
  const dir =
    process.env.LED_STUDIO_GROUPS ||
    path.join(
      os.homedir(),
      "Library",
      "Application Support",
      "LED Color Studio",
      "groups",
    );
  let entries;
  try {
    entries = await readdir(/* turbopackIgnore: true */ dir, {
      withFileTypes: true,
    });
  } catch (e) {
    if (e.code === "ENOENT") return Response.json({ groups: [], errors: [] });
    throw e;
  }
  const groups = [],
    errors = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    try {
      groups.push(
        JSON.parse(
          await readFile(
            /* turbopackIgnore: true */ path.join(dir, entry.name),
            "utf8",
          ),
        ),
      );
    } catch {
      errors.push(entry.name + " could not be read");
    }
  }
  return Response.json(
    { groups, errors },
    {
      headers: {
        "Cache-Control": "no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    },
  );
}
