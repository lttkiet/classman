const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Strip CR/LF and control characters so user text cannot inject email headers. */
export function sanitizeEmailHeader(value: string) {
  return value
    .replace(/[\r\n]+/g, " ")
    .replace(CONTROL_CHARS, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Keep intentional line breaks while removing control characters and NULs. */
export function sanitizeEmailBody(value: string) {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARS, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}
