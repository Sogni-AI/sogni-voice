const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Adds up what each client uses per UTC day. The returned function records
 * `amount` and answers true, or records nothing and answers false when that would
 * pass `limit`. Totals are kept in memory, so a restart clears them.
 */
export const createDailyLimit = (limit) => {
  const used = new Map();
  let day = null;

  return (client, amount) => {
    const today = Math.floor(Date.now() / DAY_MS);
    if (today !== day) {
      used.clear();
      day = today;
    }

    const total = (used.get(client) ?? 0) + amount;
    if (total > limit) return false;
    used.set(client, total);
    return true;
  };
};

export const secondsUntilDailyReset = () => Math.ceil((DAY_MS - (Date.now() % DAY_MS)) / 1000);
