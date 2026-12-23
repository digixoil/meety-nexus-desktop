/** The only pictures that Nexus takes and gives. */
export const pictureTypes = ['image/jpeg', 'image/png'];

export interface Picture {
  type: string;
  content: Uint8Array<ArrayBuffer>;
}

export const pictureAnswer = ({ type, content }: Picture) =>
  new Response(content, {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });

/** Pictures of one sign-in, the last ones that were asked for. */
export class Pictures {
  readonly #most: number;
  readonly #atOnce: number;
  #lifetime: AbortSignal | null = null;
  #kept = new Map<string, Promise<Picture | null>>();
  #running = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(most: number, atOnce: number) {
    this.#most = most;
    this.#atOnce = atOnce;
  }

  get(path: string, lifetime: AbortSignal, fetch: () => Promise<Picture | null>) {
    if (this.#lifetime !== lifetime) {
      this.#lifetime = lifetime;
      this.#kept = new Map();
    }
    const kept = this.#kept;
    const picture = kept.get(path) ?? this.#inTurn(lifetime, fetch).catch(() => null);
    kept.delete(path); // The latest at the end.
    kept.set(path, picture);
    const [oldest] = kept.keys();
    if (kept.size > this.#most && oldest !== undefined) {
      kept.delete(oldest);
    }
    void picture.then((known) => {
      if (!known && kept.get(path) === picture) kept.delete(path); // Another attempt may succeed.
    });
    return picture;
  }

  async #inTurn(lifetime: AbortSignal, fetch: () => Promise<Picture | null>) {
    if (this.#running >= this.#atOnce) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    } else {
      this.#running++;
    }
    try {
      return lifetime.aborted ? null : await fetch();
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#running--;
    }
  }
}
