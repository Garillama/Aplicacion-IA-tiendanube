import type { ReviewResult } from "./workspace-manager.js";

export const MAX_REVIEW_DIFF_CHARS = 200_000;
export const MAX_REVIEW_FILES = 500;

const REDACTED = "[REDACTED]";
const SENSITIVE_ASSIGNMENT =
  /((?:["']?[\w.-]{0,48}(?:secret|passw(?:or)?d|passwd|token|api[_-]?key|private[_-]?key|authorization|credential|cookie)[\w.-]{0,48}["']?)\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/giu;
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gu;
const KNOWN_TOKENS = /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/gu;
const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu;
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/giu;

/** Oculta secretos probables solo en lo que se muestra; el hash se calcula sobre el diff real. */
export function redactDiffForDisplay(diff: string): { text: string; redacted: boolean } {
  const text = diff
    .replace(PRIVATE_KEY_BLOCK, REDACTED)
    .replace(URL_CREDENTIALS, `$1${REDACTED}@`)
    .replace(BEARER, `$1${REDACTED}`)
    .replace(KNOWN_TOKENS, REDACTED)
    .replace(SENSITIVE_ASSIGNMENT, `$1${REDACTED}`);
  return { text, redacted: text !== diff };
}

export type WorkspaceReviewPayload = {
  workspaceId: string;
  status: string;
  reviewHash: string;
  storedReviewHash: string | null;
  /** true si el diff actual ya no coincide con el hash enviado a revision. */
  stale: boolean;
  files: string[];
  filesTruncated: boolean;
  visualDiff: string;
  diffTruncated: boolean;
  redacted: boolean;
};

export function buildWorkspaceReviewPayload(input: {
  workspaceId: string;
  status: string;
  storedReviewHash: string | null;
  review: ReviewResult;
}): WorkspaceReviewPayload {
  // Se acota antes de redactar para que el coste de las expresiones sea lineal y acotado.
  const rawTruncated = input.review.visualDiff.length > MAX_REVIEW_DIFF_CHARS;
  const { text, redacted } = redactDiffForDisplay(input.review.visualDiff.slice(0, MAX_REVIEW_DIFF_CHARS));
  const diffTruncated = rawTruncated || text.length > MAX_REVIEW_DIFF_CHARS;
  return {
    workspaceId: input.workspaceId,
    status: input.status,
    reviewHash: input.review.hash,
    storedReviewHash: input.storedReviewHash,
    stale: input.storedReviewHash !== input.review.hash,
    files: input.review.files.slice(0, MAX_REVIEW_FILES),
    filesTruncated: input.review.files.length > MAX_REVIEW_FILES,
    visualDiff: diffTruncated ? text.slice(0, MAX_REVIEW_DIFF_CHARS) : text,
    diffTruncated,
    redacted
  };
}
