export type Area =
  "hook" | "script" | "delivery" | "energy" | "pacing" | "framing" | "lighting" | "background";

export type Note = {
  area: Area;
  /** `redo` is worth another take, `improve` is a tip, and `unclear` means it couldn't be judged. */
  verdict: "good" | "improve" | "redo" | "unclear";
  /** Where in the take it shows best, in seconds. Null when it is true throughout. */
  at: number | null;
  seen: string;
  /** Empty when there is nothing to change. */
  fix: string;
};

export type Critique = {
  summary: string;
  /** The words as the critic heard them, so the user can tell when it misheard. */
  heard: string;
  notes: Note[];
};

export type TakeToWatch = {
  /** A finished, upright copy of the take. */
  file: string;
  seconds: number;
  words: string;
  shot: string;
  framing: string;
  targetSeconds: number;
  /** Whether the reel starts with this part, which makes its first seconds the hook. */
  opensReel: boolean;
};

export interface Critic {
  watch(take: TakeToWatch): Promise<Critique>;
}

/** Nobody speaks in a part without words, so there is no delivery to judge. */
export const areasFor = (take: Pick<TakeToWatch, "words" | "opensReel">): Area[] => [
  ...(take.opensReel ? (["hook"] as const) : []),
  ...(take.words ? (["script", "delivery", "energy", "pacing"] as const) : []),
  ...(["framing", "lighting", "background"] as const),
];
