import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.NODE_ENV !== "development") {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const file = path.join(process.cwd(), "openapi.yaml");
    const content = await readFile(file, "utf8");
    return new NextResponse(content, {
      headers: {
        "Content-Type": "application/yaml; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Could not read openapi.yaml", error);
    return new NextResponse(null, { status: 404 });
  }
}
