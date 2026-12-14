import { NextResponse } from "next/server";
import { createResource, listResource } from "@/lib/api";
import { jsonError, methodNotAllowed, readJson } from "@/lib/http";
import {
  allowedResourceMethods,
  resolveResourceName,
  resourceMethodAllowed,
} from "@/lib/resource-routing";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ resource: string }> };

async function resourceFrom(params: RouteContext["params"]) {
  const { resource: raw } = await params;
  const resource = resolveResourceName(raw);
  if (!resource) throw new WorkspaceError("Unknown resource.", 404);
  return resource;
}

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const resource = await resourceFrom(params);
    if (!resourceMethodAllowed(resource, "collection", "GET")) {
      return methodNotAllowed(allowedResourceMethods(resource, "collection"));
    }
    const result = await listResource(await requireWorkspace(), resource, request);
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const resource = await resourceFrom(params);
    if (!resourceMethodAllowed(resource, "collection", "POST")) {
      return methodNotAllowed(allowedResourceMethods(resource, "collection"));
    }
    const record = await createResource(await requireWorkspace(), resource, await readJson(request));
    return NextResponse.json({ data: record }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}
