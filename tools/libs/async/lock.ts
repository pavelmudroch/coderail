/**
 * A simple asynchronous lock implementation.
 * Allows acquiring a lock and ensures that only one holder can hold it at a time.
 */
export class Lock {
    #currentPromise: Promise<void> = Promise.resolve();

    /**
     * Acquires the lock asynchronously.
     * Returns a Disposable that releases the lock when disposed.
     */
    async acquire(): Promise<Disposable> {
        const { promise, resolve } = Promise.withResolvers<void>();
        const currentPromise = this.#currentPromise;
        this.#currentPromise = promise;
        await currentPromise;

        return { [Symbol.dispose]: resolve };
    }
}
