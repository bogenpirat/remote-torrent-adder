const POLL_ATTEMPTS = 20;
const POLL_INTERVAL_MS = 500;

export async function pollFor<T>(description: string, attempt: () => Promise<T | null>): Promise<T> {
    let lastError: unknown;
    for (let attemptCount = 0; attemptCount < POLL_ATTEMPTS; attemptCount++) {
        if (attemptCount > 0) {
            await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
        }
        try {
            const result = await attempt();
            if (result !== null) {
                return result;
            }
        } catch (error) {
            lastError = error;
        }
    }
    throw new Error(`Timed out waiting for ${description}`, { cause: lastError });
}
