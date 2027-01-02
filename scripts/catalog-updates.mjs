const retentionMs = 30 * 24 * 60 * 60 * 1000;
const maxUpdates = 120;

export function collectUpdates(previous, current, history, observedAt) {
  const recent = history.filter((entry) => Date.parse(entry.observedAt) >= observedAt.getTime() - retentionMs);
  const changes = [];
  for (const [source, { packages }] of Object.entries(current)) {
    const oldPackages = previous[source]?.packages;
    // The first scan of a source establishes a baseline for future upstream changes.
    if (!oldPackages) continue;

    const byId = new Map(oldPackages.filter((tweak) => tweak.id).map((tweak) => [tweak.id, tweak]));
    const byName = new Map(oldPackages.map((tweak) => [tweak.name, tweak]));
    for (const tweak of packages) {
      const sameName = byName.get(tweak.name);
      const old = byId.get(tweak.id) ?? (!tweak.id || !sameName?.id ? sameName : undefined);
      if (old && (!old.version || !tweak.version || old.version === tweak.version)) continue;

      const previousVersion = old ? old.version : null;
      const last = recent.find((entry) => entry.source === source &&
        (entry.id && tweak.id ? entry.id === tweak.id : entry.name === tweak.name));
      if (last?.previousVersion === previousVersion && last.version === tweak.version) continue;

      changes.push({
        source,
        name: tweak.name,
        ...(tweak.id && { id: tweak.id }),
        previousVersion,
        version: tweak.version,
        observedAt: observedAt.toISOString(),
      });
    }
  }
  return [...changes, ...recent].slice(0, maxUpdates);
}
