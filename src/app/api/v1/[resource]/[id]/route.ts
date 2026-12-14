import { NextResponse } from "next/server";
import { deleteResource, getResource, updateResource } from "@/lib/api";
import { jsonError, methodNotAllowed, readJson } from "@/lib/http";
import {
  allowedResourceMethods,
  resolveResourceName,
  resourceMethodAllowed,
} from "@/lib/resource-routing";
import { deleteSession, updateSession } from "@/lib/sessions";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ resource: string; id: string }> };

async function resourceFrom(params: RouteContext["params"]) {
  const { resource: raw, id } = await params;
  const resource = resolveResourceName(raw);
  if (!resource) throw new WorkspaceError("Unknown resource.", 404);
  return { resource, id };
}

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { resource, id } = await resourceFrom(params);
    if (!resourceMethodAllowed(resource, "item", "GET")) {
      return methodNotAllowed(allowedResourceMethods(resource, "item"));
    }
    return NextResponse.json({ data: await getResource(await requireWorkspace(), resource, id) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { resource, id } = await resourceFrom(params);
    if (!resourceMethodAllowed(resource, "item", "PATCH")) {
      return methodNotAllowed(allowedResourceMethods(resource, "item"));
    }
    const ctx = await requireWorkspace();
    const body = await readJson(request);
    const data = resource === "sessions"
      ? await updateSession(ctx, id, body)
      : await updateResource(ctx, resource, id, body);
    return NextResponse.json({ data });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const { resource, id } = await resourceFrom(params);
    if (!resourceMethodAllowed(resource, "item", "DELETE")) {
      return methodNotAllowed(allowedResourceMethods(resource, "item"));
    }
    const ctx = await requireWorkspace();
    if (resource === "sessions") await deleteSession(ctx, id);
    else await deleteResource(ctx, resource, id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
