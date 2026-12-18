// PostgreSQL JSONB may reorder object properties. Array order is progress.
export async function progressDigest(data) {
  const json = JSON.stringify(data, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(json));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function sameProgress(left, right) {
  return left.size === right.size && [...left].every(([key, value]) => right.get(key) === value);
}

export function reconcileProgress({owner, base, local, cloud, hasLocal}) {
  if (!cloud) {
    if (!hasLocal) return "idle";
    return base ? "conflict" : "upload";
  }
  if (local === cloud.digest) return "adopt";
  if (!hasLocal) return "restore";
  if (base?.owner !== owner) return "conflict";
  if (base.revision === cloud.revision) return local === base.digest ? "adopt" : "upload";
  return local === base.digest ? "restore" : "conflict";
}
