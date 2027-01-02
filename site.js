"use strict";

const messages = {
  vi: {
    heroLead: "Nguồn tweak",
    heroAccent: "cho jinsb.",
    intro: "Tìm source, sao chép link và thêm vào jinsb.",
    browse: "Xem danh sách",
    donate: "Ủng hộ qua Ko-fi",
    directory: "Danh sách nguồn",
    languages: "Ngôn ngữ",
    search: "Tìm tweak, nguồn hoặc URL",
    tweakResults: "Tweak tìm thấy",
    fromSource: "Nguồn",
    openTweak: (tweak, source) => "Xem " + tweak + " trong " + source,
    open: "Mở",
    details: "Chi tiết",
    tweaks: (total) => total + " tweak",
    catalogNote: "Danh sách từ manifest của nguồn.",
    publisher: "Người duy trì",
    github: "Tài khoản GitHub",
    author: "Tác giả",
    noCatalog: "Chưa có danh mục tweak cho nguồn này.",
    manifest: "Mở manifest gốc ↗",
    openSource: "Mở nguồn gốc ↗",
    filterTweaks: "Lọc tweak trong nguồn này",
    noTweaks: "Không tìm thấy tweak phù hợp.",
    copy: "Sao chép",
    copied: "Đã sao chép link",
    copyError: "Không sao chép được. URL đã được chọn để bạn sao chép thủ công.",
    loading: "Đang tải danh sách…",
    loadError: "Không tải được danh sách.",
    readme: "Mở README trên GitHub",
    empty: "Không tìm thấy tweak hoặc nguồn phù hợp.",
    count: (visible, total) => visible === total ? `${total} nguồn` : `${visible}/${total} nguồn`,
  },
  en: {
    heroLead: "Tweak sources",
    heroAccent: "for jinsb.",
    intro: "Find a source, copy its URL, and add it to jinsb.",
    browse: "Browse sources",
    donate: "Support on Ko-fi",
    directory: "Source directory",
    languages: "Language",
    search: "Search tweaks, sources, or URLs",
    tweakResults: "Matching tweaks",
    fromSource: "Source",
    openTweak: (tweak, source) => "View " + tweak + " in " + source,
    open: "Open",
    details: "Details",
    tweaks: (total) => total + (total === 1 ? " tweak" : " tweaks"),
    catalogNote: "Package list from the source manifest.",
    publisher: "Maintained by",
    github: "GitHub account",
    author: "By",
    noCatalog: "This source does not have a package list here yet.",
    manifest: "View original manifest ↗",
    openSource: "Open source ↗",
    filterTweaks: "Filter tweaks in this source",
    noTweaks: "No matching tweaks.",
    copy: "Copy",
    copied: "Link copied",
    copyError: "Copy failed. The URL is selected for manual copying.",
    loading: "Loading sources…",
    loadError: "Could not load the source list.",
    readme: "Open the README on GitHub",
    empty: "No matching tweaks or sources.",
    count: (visible, total) => visible === total ? `${total} sources` : `${visible}/${total} sources`,
  },
};

const list = document.querySelector("#sources");
const search = document.querySelector("#search");
const count = document.querySelector("#count");
const empty = document.querySelector("#empty");
const template = document.querySelector("#source-template");
const tweakResults = document.querySelector("#tweak-results");
const tweakResultList = document.querySelector("#tweak-result-list");
const tweakResultTemplate = document.querySelector("#tweak-result-template");
const notification = document.querySelector("#notification");
const languageGroup = document.querySelector("#languages");
const languageButtons = languageGroup.querySelectorAll("button");
const languagePreferenceKey = "jinsb-sources.language";

let language = document.documentElement.lang;
let sources = [];
let catalog = {};
const openDetails = new Set();
let loadState = "loading";
let searchTimer;
let notificationTimer;
let lastNotification = "";
let lastCopyButton;

function parseSources(markdown) {
  // The README is the source of truth. Each entry is a named HTTPS link in a level-three heading.
  const headings = markdown.matchAll(/^### \[([^\]\r\n]+)\]\((https:\/\/[^\s)]+)\)\r?$/gm);
  const unique = new Map();
  for (const [, name, url] of headings) {
    const parsed = new URL(url);
    const key = parsed.origin + parsed.pathname.replace(/\/+$/, "") + parsed.search;
    if (!unique.has(key)) unique.set(key, { name, url });
  }
  return [...unique.values()];
}

function createCard({ name, url, number }, text) {
  const card = template.content.cloneNode(true);
  card.firstElementChild.id = "source-card-" + number;
  const nameLink = card.querySelector(".source-name");
  const openLink = card.querySelector(".source-open");
  const urlField = card.querySelector(".source-url");
  const copyButton = card.querySelector(".copy");

  nameLink.textContent = name;
  nameLink.href = url;
  openLink.href = url;
  openLink.setAttribute("aria-label", `${text.open} ${name}`);
  urlField.id = `source-url-${number}`;
  urlField.value = url;
  urlField.setAttribute("aria-label", `URL · ${name}`);
  copyButton.setAttribute("commandfor", urlField.id);
  copyButton.setAttribute("aria-label", `${text.copy} ${name}`);
  copyButton.querySelector(".copy-label").textContent = text.copy;

  const details = card.querySelector(".source-details");
  const entry = catalog[url];
  const credit = card.querySelector(".source-credit");
  if (entry?.credit?.publisher) {
    credit.textContent = text.publisher + " · " + entry.credit.publisher;
    credit.hidden = false;
  } else if (entry?.credit?.github) {
    const profile = document.createElement("a");
    profile.href = "https://github.com/" + encodeURIComponent(entry.credit.github);
    profile.textContent = entry.credit.github;
    credit.append(text.github + " · ", profile);
    credit.hidden = false;
  }
  const label = card.querySelector(".details-label");
  label.textContent = text.details;
  const sourceContext = document.createElement("span");
  sourceContext.className = "visually-hidden";
  sourceContext.textContent = " · " + name;
  label.append(sourceContext);
  card.querySelector(".details-count").textContent = entry ? text.tweaks(entry.packages.length) : "";
  const body = card.querySelector(".details-body");
  const displayLanguage = language;
  details.addEventListener("toggle", () => {
    if (!details.open) {
      openDetails.delete(url);
      return;
    }
    openDetails.add(url);
    if (!body.hasChildNodes()) renderDetails(body, entry, name, url, text, displayLanguage);
  });
  details.open = openDetails.has(url);
  return card;
}

function renderDetails(body, entry, name, url, text, displayLanguage) {
  const note = document.createElement("p");
  note.className = "details-note";
  note.textContent = entry ? text.catalogNote : text.noCatalog;
  const sourceLink = document.createElement("a");
  sourceLink.className = "manifest-link";
  sourceLink.href = entry ? entry.manifest : url;
  sourceLink.target = "_blank";
  sourceLink.rel = "noopener noreferrer";
  sourceLink.textContent = entry ? text.manifest : text.openSource;
  body.append(note);

  if (entry) {
    const packages = document.createElement("ul");
    packages.className = "tweak-list";
    const emptyMessage = document.createElement("p");
    emptyMessage.className = "tweak-empty";
    emptyMessage.textContent = text.noTweaks;
    emptyMessage.hidden = true;
    emptyMessage.setAttribute("role", "status");

    const rows = entry.packages.map((tweak) => {
      const row = document.createElement("li");
      row.className = "tweak-entry";
      const title = document.createElement("strong");
      title.className = "tweak-name";
      title.textContent = tweak.name;
      const metadata = document.createElement("span");
      metadata.className = "tweak-meta";
      metadata.textContent = [tweak.section, tweak.version].filter(Boolean).join(" · ");
      row.append(title, metadata);
      if (tweak.author) {
        const byline = document.createElement("p");
        byline.className = "tweak-byline";
        byline.textContent = text.author + " · " + tweak.author;
        row.append(byline);
      }
      const description = tweak.note?.[displayLanguage];
      if (description) {
        const paragraph = document.createElement("p");
        paragraph.className = "tweak-note";
        paragraph.textContent = description;
        row.append(paragraph);
      }
      packages.append(row);
      return { row, keywords: normalizeSearch(row.textContent) };
    });

    if (rows.length > 20) {
      const filter = document.createElement("input");
      filter.className = "tweak-filter";
      filter.type = "search";
      filter.placeholder = text.filterTweaks;
      filter.setAttribute("aria-label", text.filterTweaks + " · " + name);
      packages.setAttribute("data-scroll", "");
      packages.tabIndex = 0;
      packages.setAttribute("aria-label", name + " · " + text.tweaks(rows.length));
      filter.addEventListener("input", () => {
        const query = normalizeSearch(filter.value);
        let found = false;
        for (const { row, keywords } of rows) {
          row.hidden = !keywords.includes(query);
          if (!row.hidden) found = true;
        }
        packages.hidden = !found;
        emptyMessage.hidden = found;
        packages.scrollTop = 0;
      });
      body.append(filter);
    }
    body.append(packages, emptyMessage);
  }
  body.append(sourceLink);
}

function normalizeSearch(value) {
  return value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

function matchDirectory(query, allSources, directoryCatalog) {
  if (!query) return { matchingSources: allSources, matches: [] };

  const matchingSources = [];
  const matches = [];
  for (const source of allSources) {
    const packages = directoryCatalog[source.url]?.packages ?? [];
    const before = matches.length;
    packages.forEach((tweak, index) => {
      const title = normalizeSearch(tweak.name);
      if (!title.includes(query)) return;
      const rank = title === query ? 0 : title.startsWith(query) ? 1 : 2;
      matches.push({ source, tweak, index, rank });
    });
    if (matches.length > before || normalizeSearch(source.name).includes(query) || source.url.toLowerCase().includes(query)) {
      matchingSources.push(source);
    }
  }
  matches.sort((first, second) => first.rank - second.rank);
  return { matchingSources, matches };
}

function openTweakResult({ source, tweak, index }) {
  const card = document.getElementById("source-card-" + source.number);
  const details = card.querySelector(".source-details");
  function focusResult() {
    const filter = details.querySelector(".tweak-filter");
    if (filter) {
      filter.value = tweak.name;
      filter.dispatchEvent(new Event("input"));
    }
    const rows = details.querySelectorAll(".tweak-entry");
    details.querySelector(".tweak-entry[data-search-match]")?.removeAttribute("data-search-match");
    const row = rows[index];
    row.tabIndex = -1;
    row.setAttribute("data-search-match", "");
    row.focus({ preventScroll: true });
    card.scrollIntoView({ block: "start" });
    row.scrollIntoView({ block: "nearest" });
  }
  if (details.open && details.querySelector(".details-body").hasChildNodes()) {
    focusResult();
  } else {
    details.addEventListener("toggle", focusResult, { once: true });
    details.open = true;
  }
}

function renderTweakResults(matches, text) {
  const rows = document.createDocumentFragment();
  for (const match of matches) {
    const { source, tweak } = match;
    const row = tweakResultTemplate.content.cloneNode(true);
    row.querySelector(".tweak-result-name").textContent = tweak.name;
    row.querySelector(".tweak-result-version").textContent = tweak.version;
    const button = row.querySelector(".tweak-result-source");
    const label = text.fromSource + " · " + source.name;
    button.textContent = label;
    button.setAttribute("aria-label", label + ". " + text.openTweak(tweak.name, source.name));
    button.addEventListener("click", () => openTweakResult(match));
    rows.append(row);
  }
  tweakResultList.replaceChildren(rows);
  tweakResultList.scrollTop = 0;
  tweakResults.hidden = matches.length === 0;
}

function renderDirectory() {
  clearTimeout(searchTimer);
  const text = messages[language];
  list.replaceChildren();
  empty.hidden = true;

  if (loadState === "loading") {
    count.textContent = text.loading;
    return;
  }

  if (loadState === "error") {
    const readme = document.createElement("a");
    readme.href = language === "vi"
      ? "https://github.com/wuaan204/jinsb-sources#readme"
      : "https://github.com/wuaan204/jinsb-sources/blob/main/README.en.md";
    readme.textContent = text.readme;
    count.textContent = text.loadError;
    empty.replaceChildren(readme);
    empty.hidden = false;
    return;
  }

  const { matchingSources, matches } = matchDirectory(normalizeSearch(search.value), sources, catalog);
  renderTweakResults(matches, text);
  const cards = document.createDocumentFragment();
  matchingSources.forEach((source) => cards.append(createCard(source, text)));
  list.append(cards);
  const sourceCount = text.count(matchingSources.length, sources.length);
  count.textContent = matches.length ? text.tweaks(matches.length) + " · " + sourceCount : sourceCount;
  empty.textContent = text.empty;
  empty.hidden = matchingSources.length > 0;
}

function setLanguage(value) {
  language = value;
  document.documentElement.lang = language;
  const text = messages[language];
  for (const node of document.querySelectorAll("[data-text]")) {
    node.textContent = text[node.dataset.text];
  }
  search.placeholder = text.search;
  languageGroup.setAttribute("aria-label", text.languages);
  for (const button of languageButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.lang === language));
  }
  renderDirectory();
}

function restoreLanguage() {
  let savedLanguage;
  try {
    savedLanguage = localStorage.getItem(languagePreferenceKey);
  } catch {
    return;
  }
  if (Object.hasOwn(messages, savedLanguage) && savedLanguage !== language) {
    setLanguage(savedLanguage);
  }
}

async function copyUrl(button, field) {
  const text = messages[language];
  let message;
  let copied = false;
  try {
    await navigator.clipboard.writeText(field.value);
    message = text.copied;
    copied = true;
  } catch {
    field.focus({ preventScroll: true });
    field.select();
    message = text.copyError;
  }
  clearTimeout(notificationTimer);
  lastCopyButton?.removeAttribute("data-copied");
  button.toggleAttribute("data-copied", copied);
  lastCopyButton = button;
  notification.textContent = message === lastNotification ? message + "\u00a0" : message;
  lastNotification = notification.textContent;
  notification.setAttribute("data-visible", "");
  notificationTimer = setTimeout(() => {
    notification.removeAttribute("data-visible");
    notification.textContent = "";
    button.removeAttribute("data-copied");
  }, copied ? 1800 : 4500);
}

async function loadSources() {
  const revision = document.documentElement.dataset.catalogRevision;
  const query = revision && revision !== "local" ? "?v=" + encodeURIComponent(revision) : "";
  try {
    const [response, metadata] = await Promise.all([
      fetch("./README.md" + query, { cache: "no-cache" }),
      fetch("./catalog.json" + query, { cache: "no-cache" })
        .then((catalogResponse) => catalogResponse.ok ? catalogResponse.json() : {})
        .catch(() => ({})),
    ]);
    if (!response.ok) throw new Error("README request failed");
    sources = parseSources(await response.text()).map((source, number) => ({ ...source, number }));
    if (sources.length === 0) throw new Error("No source links found");
    catalog = metadata;
    loadState = "ready";
    search.disabled = false;
  } catch {
    loadState = "error";
  }
  renderDirectory();
}

if ("CommandEvent" in window) {
  document.addEventListener("command", (event) => {
    if (event.command === "--copy") copyUrl(event.source, event.target);
  }, true);
} else {
  list.addEventListener("click", (event) => {
    const button = event.target.closest('button[command="--copy"]');
    const field = button && document.getElementById(button.getAttribute("commandfor"));
    if (!event.defaultPrevented && field) copyUrl(button, field);
  });
}

search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(renderDirectory, 150);
});
for (const button of languageButtons) {
  button.addEventListener("click", () => {
    const selected = button.dataset.lang;
    setLanguage(selected);
    try {
      localStorage.setItem(languagePreferenceKey, selected);
    } catch {
      // The selection still applies to the current page when storage is blocked.
    }
  });
}
restoreLanguage();
loadSources();
