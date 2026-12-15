type FormField = { name: string; kind?: string };

function localDateTimeToIso(value: string, timeZone: string) {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(value);
  if (!match) return new Date(value).toISOString();
  const [, dateStr, timeStr] = match;
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  try {
    const tzDate = new Date(utcGuess.toLocaleString("en-US", { timeZone }));
    const utcDate = new Date(utcGuess.toLocaleString("en-US", { timeZone: "UTC" }));
    const offsetMs = utcDate.getTime() - tzDate.getTime();
    return new Date(utcGuess.getTime() + offsetMs).toISOString();
  } catch {
    return new Date(`${dateStr}T${timeStr}:00+07:00`).toISOString();
  }
}

export function recordPayload(
  resource: string,
  form: Record<string, unknown>,
  fields: readonly FormField[],
  editing: boolean,
  timezone = "Asia/Ho_Chi_Minh",
) {
  const payload: Record<string, unknown> = {};
  for (const field of fields) {
    const value = form[field.name];
    if (value === undefined) continue;
    if (field.kind === "datetime-local") {
      payload[field.name] = value ? localDateTimeToIso(String(value), timezone) : null;
    } else if (field.kind === "date") {
      payload[field.name] = value ? new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`).toISOString() : null;
    } else if (field.kind === "number") {
      payload[field.name] = value === "" || value === null ? null : Number(value);
    } else if (field.kind === "select" && value === "" && ["status", "attendance"].includes(field.name)) {
      continue;
    } else {
      payload[field.name] = value;
    }
  }
  if (resource === "sessions" || resource === "assignments") {
    for (const key of ["learnerId", "groupId"]) {
      if (!payload[key]) {
        if (editing) payload[key] = null;
        else delete payload[key];
      }
    }
  }
  if (resource === "learners" && payload.assignedTeacherId === "") payload.assignedTeacherId = null;
  if (resource === "notes" && payload.sessionId === "") payload.sessionId = null;
  if (resource === "lessons") {
    if (payload.gradeId === "") payload.gradeId = null;
    if (payload.groupId === "") payload.groupId = null;
  }
  return payload;
}
