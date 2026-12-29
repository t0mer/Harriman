import { z } from 'zod';
import { stripNulls } from './rows.ts';

const scalar = z.union([z.string(), z.number()]);

/** A library or details item, from CLAUDE.md §5, plus the poster matched from arr-mcp's cards. */
export const libraryItem = z.preprocess(stripNulls, z.object({
  kind: z.string(),
  title: z.string(),
  year: z.number().optional(),
  genres: z.array(z.string()).optional(),
  ids: z.record(z.string(), scalar).default({}),
  presence: z.string().default('unknown'),
  acquisition: z.object({
    service: z.string(), id: scalar.optional(), status: z.string().optional(), monitored: z.boolean().optional(),
    hasFile: z.boolean().optional(), qualityProfile: z.string().optional(), quality: z.string().optional(),
    sizeBytes: z.number().optional(), addedAt: z.string().optional(),
  }).optional(),
  playback: z.object({
    user: z.string(), watched: z.boolean().optional(), playCount: z.number().optional(), lastPlayed: z.string().optional(),
  }).optional(),
  ratings: z.record(z.string(), z.number()).optional(),
})) as unknown as z.ZodType<Omit<LibraryItem, 'poster'>>;

export type LibraryItem = {
  kind: string;
  title: string;
  year?: number;
  genres?: string[];
  ids: Record<string, string | number>;
  presence: string;
  acquisition?: {
    service: string; id?: string | number; status?: string; monitored?: boolean; hasFile?: boolean;
    qualityProfile?: string; quality?: string; sizeBytes?: number; addedAt?: string;
  };
  playback?: { user: string; watched?: boolean; playCount?: number; lastPlayed?: string };
  ratings?: Record<string, number>;
  /** Only ever an https URL on image.tmdb.org or artworks.thetvdb.com. */
  poster?: string;
};

export type LibraryData = { items: LibraryItem[]; total: number; offset: number; hasMore: boolean };
export const LIBRARY_PAGE_SIZE = 20;

export type LibraryArgs = {
  limit: number; offset: number; kind?: string; monitored?: boolean; has_file?: boolean; watched?: boolean;
  genre?: string; year?: number; min_rating?: number; sort?: string;
};

/** One title in full, from get_media_details. Verified for a film; series and artist extras are not yet. */
export const detailsItem = z.preprocess(stripNulls, z.object({
  service: z.string().optional(), kind: z.string(), id: scalar.optional(), title: z.string(),
  year: z.number().optional(), overview: z.string().optional(), genres: z.array(z.string()).optional(),
  monitored: z.boolean().optional(), status: z.string().optional(), hasFile: z.boolean().optional(),
  sizeBytes: z.number().optional(), quality: z.string().optional(),
  ids: z.record(z.string(), scalar).default({}), ratings: z.record(z.string(), z.number()).optional(),
  // Only on a merged record (a title found by name, e.g. one only the media server holds).
  presence: z.string().optional(),
  playback: z.object({ user: z.string(), watched: z.boolean().optional(), playCount: z.number().optional(), lastPlayed: z.string().optional() }).optional(),
})) as unknown as z.ZodType<Omit<DetailsData, 'poster'>>;

export type DetailsData = {
  /** Absent on a merged record, which has no single managing service. */
  service?: string; kind: string; id?: string | number; title: string; year?: number; overview?: string;
  genres?: string[]; monitored?: boolean; status?: string; hasFile?: boolean; sizeBytes?: number; quality?: string;
  ids: Record<string, string | number>; ratings?: Record<string, number>;
  presence?: string;
  playback?: { user: string; watched?: boolean; playCount?: number; lastPlayed?: string };
  /** Only ever an https URL on image.tmdb.org or artworks.thetvdb.com. */
  poster?: string;
};
