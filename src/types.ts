export interface Node {
  /** Vault-relative path without `.md` extension, e.g. `notes/vet-appointment`. */
  id: string;
  title: string;
  created: Date;
  updated: Date;
  /** Freeform frontmatter fields beyond the required three. */
  attributes: Record<string, unknown>;
  /** Set only for sidecar nodes wrapping a media file. */
  asset?: string;
  body: string;
}

export interface Edge {
  from: string;
  to: string;
  /** Number of `[[links]]` from -> to. */
  weight: number;
}

export interface Graph {
  nodes: Map<string, Node>;
  /** Keyed `from\\u0000to`. */
  edges: Map<string, Edge>;
  /** Unresolvable `[[links]]`, for reporting. */
  dangling: string[];
}

export const REQUIRED_FIELDS = ["created", "updated", "title"] as const;
export const MEDIA_EXTENSIONS = [
  "jpg", "jpeg", "png", "gif", "webp", "avif", "svg",
  "mp3", "wav", "m4a", "ogg", "flac",
  "mp4", "webm", "mov",
  "pdf",
];
