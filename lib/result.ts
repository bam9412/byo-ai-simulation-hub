export function isFailure<T extends { ok: true }, E extends { ok: false }>(result: T | E): result is E {
  return result.ok === false;
}
