/** A fake getClaims that answers from a test's getUser mock, so route tests keep one place to say who is signed in. */
export function claimsFrom(getUser: () => unknown) {
  return async () => {
    const r = (await getUser()) as { data?: { user?: { id?: string } | null } } | undefined;
    const id = r?.data?.user?.id;
    return id ? { data: { claims: { sub: id } }, error: null } : { data: null, error: null };
  };
}
