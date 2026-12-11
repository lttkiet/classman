import { NextRequest } from "next/server";
import { DELETE as deleteRoster, GET as getRoster, POST as postRoster } from "@/app/api/v1/groups/[groupId]/learners/route";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  return getRoster(request, { params: Promise.resolve({ groupId: id }) });
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  return postRoster(request, { params: Promise.resolve({ groupId: id }) });
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  return deleteRoster(request, { params: Promise.resolve({ groupId: id }) });
}
