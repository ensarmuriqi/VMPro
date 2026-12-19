import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { adminApi } from "../../../lib/admin";
import { requireOrigin, RequestError } from "../../../lib/security";
import { storefront } from "../../../lib/store";

export const runtime = "nodejs";

async function handle(request: NextRequest, context: RouteContext<"/api/[...parts]">) {
  try {
    if (request.method !== "GET") requireOrigin(request);
    const { parts } = await context.params;
    return parts[0] === "admin" ? await adminApi(request, parts.slice(1)) : await storefront(request, parts);
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      // The record was removed or changed elsewhere, e.g. a second admin tab.
      return NextResponse.json({ error: "That item no longer exists. Refresh and try again." }, { status: 404 });
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return NextResponse.json({ error: `${issue.path.join(".") || "Input"}: ${issue.message}` }, { status: 400 });
    }
    console.error("VMPRO request failed", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
export { handle as GET, handle as POST };
