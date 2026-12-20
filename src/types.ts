export interface LinePart {
  lyric: string;
  range: [number, number];
  ans?: number[];
}

export interface LineObject {
  lyric?: string;               // required when no parts; omitted when parts is present
  lyric_jp?: string;            // Japanese lyrics (display-only)
  lyric_hangul?: string;        // Hangul lyrics (display-only)
  lyric_translation?: string;   // English translation (display-only)
  range?: [number, number];     // required when no parts; omitted when parts is present
  ans?: number[];
  parts?: LinePart[];
  diff?: number;
  tail?: string;
}

export type LineEntry = string | LineObject;

/** Raw song config as loaded from config.json */
export interface SongConfig {
  name: string;
  /** Optional JP-original title; when present, the JP toggle swaps the
   *  rendered title between `name` (romanized) and `name_jp`. */
  name_jp?: string;
  ogg: string;
  id: string;
  group: GroupName;
  mapping?: MappingEntry[];
  lyrics?: string | string[];
  lines?: LineEntry[];
  slots?: SlotDetail[];
  singers?: number[];
  calls?: MappingEntry[];
  theme?: string;
  hidden?: boolean;
  added?: string;
  released?: string;
  subunit?: string;
  album?: string;
  /** MusicBrainz primary release-group type — 'Single' | 'Album' | 'EP' etc.
   *  Lets the menu distinguish "Album: ..." from "Single: ..." headers. */
  releaseType?: string;
  /** MusicBrainz release-group MBID. Stable handle for future cross-references. */
  albumMbid?: string;
  /** Track number on the source release. Useful for sorting within an album. */
  trackPosition?: number;
  menu?: GroupName;
  cover?: string;
  note?: 'unsynced';
}

export interface MappingEntry {
  range: [number, number];
  ans?: number[];
  diff?: number;
  kdur?: number;
  id: number; // assigned during preprocessing
  lyric?: string; // user-edited lyric text (edit mode only, not persisted in JSON)
}

export interface SlotDetail {
  command: 'group' | 'ignore';
  members?: number[];
  slots?: number[];
}

/**
 * A group's slug (e.g. "aqours", "seventeen"). Runtime-defined — groups are loaded
 * from songs/<slug>/group.json at startup. See groups.ts for the registry.
 */
export type GroupName = string;
export type SortMode = 'index' | 'date' | 'alpha';

export interface GroupMember {
  id: number;
  name: string;            // display name
  nameNative?: string;     // e.g. kanji / hangul
  color: string;           // primary palette hex
  colorOfficial?: string;  // optional secondary palette
}

export interface Subunit {
  /** Display name, e.g. "CYaRon!", "Hip-Hop Unit". */
  name: string;
  /** Optional slug used for grouping/sorting; derived from name if omitted. */
  slug?: string;
  /** Member IDs in this subunit. Order-insensitive for matching. */
  memberIds: number[];
}

export interface Group {
  slug: string;
  name: string;
  nameNative?: string;
  /** Script of the native-lyric lane: 'ja' (lyric_jp), 'ko' (lyric_hangul), or null. */
  nativeScript?: 'ja' | 'ko' | null;
  members: GroupMember[];
  /** Per-group "guest" artists who only appear on specific songs (e.g. featured rappers).
   *  Resolved by id-lookup (memberName/MEMBER_MAPPING/MEMBER_COLORS) but excluded from
   *  the group's main-roster iterations (group browse, full-group label, member count). */
  supplementaryMembers?: GroupMember[];
  subunits?: Subunit[];
  /** List of song JSON filenames to load (relative to songs/<slug>/). */
  songs?: string[];
  /** CSS text-color class for the group nav title (optional). */
  colorClass?: string;
  /** Base group whose roster this one extends (aqours-miku, saint-aqours-snow).
   *  Stats collapse shared member ids under the parent. */
  parent?: string;
  /** Menu section headers for songs whose index `subunit` key belongs to this
   *  menu group, in display order. Songs with no subunit key sort first under
   *  the group's own name. */
  menuSections?: { id: string; label: string }[];
  /** Features this group is left out of (it stays playable from the menu). */
  excludeFrom?: ('stats' | 'bubudle')[];
  /** Extra candidate-pool subunit keys (comma-joined member ids) that this
   *  group's songs also match, for rosters that span a subunit's key. */
  subunitFilterAliases?: string[];
}

/** Processed slot ready for gameplay */
export interface Slot {
  id: number;
  mapping: MappingEntry & { members?: number[] };
  range: [number, number];
  ans: number[];
  diff: number;
  active: boolean;
  revealed: boolean;
  choices: number[];
  state: SlotState;
  element: HTMLElement | null;
}

export enum SlotState {
  Idle = 0,
  Correct = 1,
  Wrong = 2,
}

/** Processed lyric token */
export interface LyricToken {
  id: number;
  type: 'text' | 'newline' | 'lyric' | 'next-col';
  text?: string;
  textJp?: string;
  /** When set, the effective highlight range in JP mode — spans all sibling parts. */
  rangeJp?: [number, number];
  /** Sibling part mappings (including self) for multi-part JP lines; present on first part only. */
  jpParts?: MappingEntry[];
  /** Last sub-part id the JP element was colored for (change-detection during playback). */
  activeJpPartId?: number;
  textHangul?: string;
  rangeHangul?: [number, number];
  hangulParts?: MappingEntry[];
  activeHangulPartId?: number;
  mapping?: MappingEntry;
  src?: 'mapping' | 'calls';
  push?: string;
  together?: boolean;
  active?: boolean;
  element?: HTMLElement;
}

/** Preprocessed song with derived game data */
export interface Song extends SongConfig {
  singers: number[];
  slotsBase: SlotBase[];
  lyricsBase: LyricToken[];
  calls: MappingEntry[];
  hasLyrics?: boolean;
}

/** Slim song shape served by loadIndex() — enough to render the sidebar
 *  without pulling every song's mapping/lyrics. Song satisfies this. */
export interface MenuSong {
  id: string;
  name: string;
  name_jp?: string;
  group: GroupName;
  menu?: GroupName;
  hidden?: boolean;
  /** On a hidden second copy: the id of the listed song its saved plays count for. */
  sameAs?: string;
  /** An id this song once shared with another; see playResolver. */
  formerId?: string;
  note?: 'unsynced';
  subunit?: string;
  album?: string;
  releaseType?: string;
  albumMbid?: string;
  trackPosition?: number;
  released?: string;
  cover?: string;
  hasLyrics?: boolean;
}

export interface SlotBase {
  id: number;
  mapping: MappingEntry & { members?: number[] };
}

/** Global game state */
export interface GameState {
  group: GroupName;
  song: Song | null;
  mapping: MappingEntry[];
  singers: number[];
  slots: Slot[];
  lyrics: LyricToken[];
  diff: number;
  autoscroll: boolean;
  themed: boolean;
  lyricsMode: number; // 0=off, 1=side, 2=full
  calls: boolean;
  callSFX: boolean;
  globalReveal: boolean;
  hints: boolean;
  inline: boolean;
  loaded: Date | null;
  assObjectURL: string;
  lastProgressUpdate: number | null;
  lastThemeUpdate: number | null;
  scrollSlotLock: number | null;
  scrollLyricLock: number | null;
  callSFXch: number;
  sortMode: SortMode;
  /** Sidebar grouping flags. Both can be on simultaneously — when both
   *  are active, songs bucket by subunit first, then by album within
   *  each subunit. KPop never sets `subunit` (no subunit data). */
  groupBy: { subunit: boolean; album: boolean };
  editMode: boolean;
  /** When false, plays don't write to history or per-song selections — used
   *  by the bubudle "count toward song progress" toggle. Defaults to true so
   *  the play page always records. */
  recordProgress: boolean;
  /** `slots` holds one line of the song (Bubudle), not the whole song. */
  oneLineBoard: boolean;
  jpLyrics: boolean;
  controls: {
    lastSlotScroll: number;
    lastLyricScroll: number;
  };
}

export interface ChangelogEntry {
  date: string;
  change: string;
}

export interface HistoryEntry {
  date: string;
  songName: string;
  record: [number[], number[]][];
}

// Back-compat re-exports — prefer importing directly from './groups'.
export {
  MEMBER_MAPPING, MEMBER_COLORS, MEMBER_COLORS_OFFICIAL,
} from './groups';
