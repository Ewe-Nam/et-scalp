/**
 * Whether a desk id belongs to a real operator.
 *
 * This exists because `DurableObjectNamespace.idFromName` is total: it returns
 * an id for any string, and fetching that stub brings a real Durable Object
 * into existence with real storage behind it. Without a check first, an
 * authenticated agent could mint a desk per request simply by varying the id
 * it claims — storage the operator never asked for, keyed to nobody.
 *
 * The user table is the authority on which operators exist, so it is the thing
 * asked. The Durable Object cannot answer this question about itself: from the
 * inside, a desk that has never been used and a desk that is being created
 * this instant look exactly the same.
 */

interface UserLookup {
  prepare(query: string): {
    bind(...values: unknown[]): { first<T>(): Promise<T | null> };
  };
}

export async function deskExists(db: UserLookup, deskId: string): Promise<boolean> {
  if (deskId.length === 0 || deskId.length > 64) return false;
  const row = await db
    .prepare("SELECT 1 AS present FROM user WHERE id = ? LIMIT 1")
    .bind(deskId)
    .first<{ present: number }>();
  return row !== null;
}
