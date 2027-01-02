import { readFile, rename, writeFile } from "node:fs/promises";
import { collectUpdates } from "./catalog-updates.mjs";
import { packageNote } from "./package-notes.mjs";

const catalogPath = "catalog.json";
const updatesPath = "updates.json";
const maxManifestBytes = 8 * 1024 * 1024;
const readme = await readFile("README.md", "utf8");
const previousText = await readFile(catalogPath, "utf8");
const previous = JSON.parse(previousText);
const previousUpdatesText = await readFile(updatesPath, "utf8");
const previousUpdates = JSON.parse(previousUpdatesText);
const curatedNotes = JSON.parse(await readFile(new URL("./package-notes.json", import.meta.url), "utf8"));
const sources = [...new Set([...readme.matchAll(/^### \[[^\]\r\n]+\]\((https:\/\/[^\s)]+)\)\r?$/gm)]
  .map((match) => match[1]))];

// These custom-domain publishers identify themselves on their source site or in its manifest.
const publisherCredits = new Map([
  ["https://jinsb.mommy.wiki/", "Skylo"],
  ["https://repo.ya-ebal.mom/", "Lumid-Off"],
  ["https://jinsb.killed.wtf/", "killed.wtf"],
  ["https://dangdi.dev/jinsb/", "YangJiiii"],
  ["https://licht.dev/jinsb/", "Licht"],
]);

if (sources.length === 0) throw new Error("No source URLs found in README.md.");

function isSameOrigin(candidate, source) {
  return candidate.protocol === "https:" && candidate.origin === source.origin
    && !candidate.username && !candidate.password;
}

function clean(value, limit) {
  return typeof value === "string"
    ? value.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim().slice(0, limit)
    : "";
}

function authorName(value) {
  const raw = typeof value === "string" ? value : value?.name;
  if (typeof raw !== "string") return "";
  const name = clean(raw.replace(/<?[\w.+-]+@[\w.-]+\.[a-z]{2,}>?/gi, ""), 160);
  return /^(?:me|local|unknown|n\/a)$/i.test(name) ? "" : name;
}

function getCredit(source, manifest) {
  const publisher = authorName(manifest.maintainer) || authorName(manifest.author)
    || publisherCredits.get(source.href);
  if (publisher) return { publisher };

  const pagesOwner = source.hostname.match(/^([a-z\d-]+)\.github\.io$/i)?.[1];
  const rawOwner = source.hostname === "raw.githubusercontent.com"
    ? source.pathname.split("/")[1] : "";
  const github = pagesOwner || rawOwner;
  return github && /^[a-z\d][a-z\d-]{0,38}$/i.test(github) ? { github } : undefined;
}

async function readManifest(candidate, source) {
  const signal = AbortSignal.timeout(12_000);
  let endpoint = candidate;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    const response = await fetch(endpoint, { signal, redirect: "manual" });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location) throw new Error("Redirect without a location.");
      endpoint = new URL(location, endpoint);
      if (!isSameOrigin(endpoint, source)) throw new Error("Redirect leaves the source origin.");
      continue;
    }
    if (!response.ok || !response.body || response.headers.get("content-type")?.includes("text/html")) {
      await response.body?.cancel();
      throw new Error("No JSON manifest at this endpoint.");
    }

    let length = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > maxManifestBytes) throw new Error("Manifest exceeds the size limit.");
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, ""));
  }
  throw new Error("Too many manifest redirects.");
}

async function refreshSource(url) {
  const source = new URL(url);
  const saved = previous[url];
  const notes = new Map((saved?.packages ?? [])
    .filter(({ note }) => note)
    .map(({ id, name, note }) => [id || name, note]));
  const curated = new Map(Object.entries(curatedNotes[url] ?? {}));
  const guessed = new URL(source);
  guessed.pathname = guessed.pathname.replace(/\/+$/, "") + "/repo.json";
  const candidates = [...new Set([saved?.manifest, url, guessed.href].filter(Boolean))];
  for (const candidate of candidates) {
    const endpoint = new URL(candidate);
    if (!isSameOrigin(endpoint, source)) continue;
    try {
      const data = await readManifest(endpoint, source);
      if (!Array.isArray(data.packages)) throw new Error("Manifest has no package array.");
      const packages = data.packages.map((item) => {
        const name = clean(item?.name, 220);
        if (!name) throw new Error("Manifest has a package without a name.");
        const id = clean(item.id, 160);
        const version = clean(String(item.version ?? ""), 50);
        const section = clean(item.section, 100);
        const author = authorName(item.author);
        const note = packageNote(item.description, curated.get(id), notes.get(id || name));
        return { name, version, section, ...(id && { id }), ...(author && { author }), ...(note && { note }) };
      });
      return { manifest: candidate, credit: getCredit(source, data), packages };
    } catch {
      // Try the other same-origin manifest addresses before falling back to the saved catalog.
    }
  }
  console.warn("Could not refresh %s. %s", url, saved ? "Keeping its previous catalog." : "No saved catalog.");
  if (saved) {
    return { ...saved, packages: saved.packages.map((item) => {
      const note = packageNote(undefined, curated.get(item.id), item.note);
      return note ? { ...item, note } : item;
    }) };
  }
}

// Cap concurrency to avoid making every request at once.
const results = [];
for (let offset = 0; offset < sources.length; offset += 8) {
  results.push(...await Promise.all(sources.slice(offset, offset + 8).map(refreshSource)));
}

const entries = sources.map((url, index) => [url, results[index]]).filter(([, entry]) => entry);
if (entries.length === 0) throw new Error("No source catalogs could be refreshed or recovered.");

// Keep one package per line so additions and version changes are easy to review in Git.
const serialized = entries.map(([url, { manifest, credit, packages }]) => [
  "  " + JSON.stringify(url) + ": {",
  '    "manifest": ' + JSON.stringify(manifest) + ",\n",
  credit ? '    "credit": ' + JSON.stringify(credit) + ",\n" : "",
  '    "packages": [' + (packages.length ? "\n" : ""),
  packages.map((item) => "      " + JSON.stringify(item)).join(",\n"),
  (packages.length ? "\n    " : "") + "]\n  }",
].join("")).join(",\n");

async function writeIfChanged(path, before, after) {
  if (before === after) return;
  await writeFile(path + ".tmp", after);
  await rename(path + ".tmp", path);
}

const updates = collectUpdates(previous, Object.fromEntries(entries), previousUpdates, new Date());
await writeIfChanged(updatesPath, previousUpdatesText, JSON.stringify(updates, null, 2) + "\n");
await writeIfChanged(catalogPath, previousText, "{\n" + serialized + "\n}\n");
console.log("Catalog contains %d packages across %d sources.",
  entries.reduce((total, [, entry]) => total + entry.packages.length, 0), entries.length);
