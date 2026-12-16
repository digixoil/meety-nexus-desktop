/** What the window for choosing a screen may ask of the main process, and nothing else. */

/** A screen or a window that can be shown to the others in a meeting. */
export interface ShareSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  /** A small picture of it, as a `data:` address; empty if there is none. */
  picture: string;
}

export interface PickerBridge {
  sources(): Promise<ShareSource[]>;
  /** The answer of the person; `null`: nothing is shared. Closes the window. */
  choose(id: string | null): void;
}

export const pickerChannels = {
  sources: 'picker:sources',
  choose: 'picker:choose',
} as const;
