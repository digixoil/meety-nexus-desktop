/** Invitations from links of the program, for whichever screen is showing. One that arrives while
 * none listens waits for the next. */
export class Invitations {
  #pending: string | null = null;
  #listener: ((text: string) => void) | null = null;

  offer(text: string) {
    if (this.#listener) this.#listener(text);
    else this.#pending = text;
  }

  /** Returns what stops listening. */
  listen(listener: (text: string) => void) {
    this.#listener = listener;
    const pending = this.#pending;
    this.#pending = null;
    if (pending !== null) queueMicrotask(() => this.#listener === listener && listener(pending));
    return () => {
      if (this.#listener === listener) this.#listener = null;
    };
  }
}
