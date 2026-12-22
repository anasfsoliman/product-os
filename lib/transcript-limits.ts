// Pure constants, deliberately separate from server/transcripts.ts ("server-only")
// so they stay directly importable/testable (and displayable from a client
// component) without pulling in db()-coupled code.
export const MAX_TRANSCRIPT_CHARS = 200000; // ~200KB of text
export const SUPPORTED_TRANSCRIPT_EXTENSIONS = [".txt", ".md"] as const;
