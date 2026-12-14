import { WorkspaceError } from "@/lib/workspace";

export type UploadCandidate = {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
};

export const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export const ALLOWED_LIBRARY_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const typeByExtension: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

function startsWith(data: Uint8Array, signature: number[], offset = 0) {
  if (data.length < offset + signature.length) return false;
  return signature.every((byte, index) => data[offset + index] === byte);
}

function ascii(data: Uint8Array, start: number, length: number) {
  return Buffer.from(data.subarray(start, start + length)).toString("latin1");
}

export function extensionOf(fileName: string) {
  return fileName.split(".").pop()?.toLowerCase() ?? "";
}

export function detectUploadType(data: Uint8Array, fileName = ""): string | null {
  const extension = extensionOf(fileName);

  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(data, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(data, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 4) === "WEBP") return "image/webp";
  if (ascii(data, 0, 5) === "%PDF-") return "application/pdf";
  if (startsWith(data, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return typeByExtension[extension] === "application/msword" || typeByExtension[extension] === "application/vnd.ms-powerpoint"
      ? typeByExtension[extension]
      : null;
  }
  if (startsWith(data, [0x50, 0x4b, 0x03, 0x04]) || startsWith(data, [0x50, 0x4b, 0x05, 0x06])) {
    const head = ascii(data, 0, Math.min(data.length, 8192));
    if (extension === "docx" || head.includes("word/")) {
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    }
    if (extension === "pptx" || head.includes("ppt/")) {
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    }
    return null;
  }
  if (extension === "txt" || data.length === 0) {
    return "text/plain";
  }
  return null;
}

function looksLikeText(data: Uint8Array) {
  if (data.length === 0) return false;
  for (const byte of data) {
    if (byte === 0) return false;
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20)) return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(data);
    return true;
  } catch {
    return false;
  }
}

export async function validateUpload(
  file: UploadCandidate,
  options: { allowed: Set<string>; maxBytes: number; label: string },
): Promise<{ data: Uint8Array<ArrayBuffer>; contentType: string; fileName: string }> {
  if (file.size <= 0) throw new WorkspaceError(`Choose a ${options.label} to upload.`, 422);
  if (file.size > options.maxBytes) {
    throw new WorkspaceError(`${options.label} must be ${Math.floor(options.maxBytes / (1024 * 1024))} MB or smaller.`, 413);
  }
  const data = new Uint8Array(await file.arrayBuffer());
  if (data.byteLength !== file.size) throw new WorkspaceError(`The ${options.label} upload was incomplete.`, 422);

  let contentType = detectUploadType(data, file.name);
  if (contentType === "text/plain" && !looksLikeText(data)) contentType = null;
  if (!contentType) throw new WorkspaceError(`Use a supported ${options.label} file.`, 415);
  if (!options.allowed.has(contentType)) {
    throw new WorkspaceError(`This ${options.label} file type is not allowed.`, 415);
  }

  // Do not trust a browser-provided MIME type that contradicts the bytes.
  if (file.type && file.type !== "application/octet-stream" && file.type.startsWith("image/") && contentType.startsWith("image/") && file.type !== contentType) {
    throw new WorkspaceError(`The ${options.label} file content does not match its declared type.`, 422);
  }

  return { data, contentType, fileName: file.name };
}
