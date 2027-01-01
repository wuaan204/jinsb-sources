"use strict";

const messages = {
  vi: {
    heroLead: "Nguồn tweak",
    heroAccent: "cho jinsb.",
    intro: "Tìm source, sao chép link và thêm vào jinsb.",
    browse: "Xem danh sách",
    directory: "Danh sách nguồn",
    languages: "Ngôn ngữ",
    search: "Tìm tên nguồn hoặc URL",
    open: "Mở",
    copy: "Sao chép",
    copied: "Đã sao chép link",
    copyError: "Không sao chép được. URL đã được chọn để bạn sao chép thủ công.",
    loading: "Đang tải danh sách…",
    loadError: "Không tải được danh sách.",
    readme: "Mở README trên GitHub",
    empty: "Không tìm thấy nguồn phù hợp.",
    count: (visible, total) => visible === total ? `${total} nguồn` : `${visible}/${total} nguồn`,
  },
  en: {
    heroLead: "Tweak sources",
    heroAccent: "for jinsb.",
    intro: "Find a source, copy its URL, and add it to jinsb.",
    browse: "Browse sources",
    directory: "Source directory",
    languages: "Language",
    search: "Search source names or URLs",
    open: "Open",
    copy: "Copy",
    copied: "Link copied",
    copyError: "Copy failed. The URL is selected for manual copying.",
    loading: "Loading sources…",
    loadError: "Could not load the source list.",
    readme: "Open the README on GitHub",
    empty: "No matching sources.",
    count: (visible, total) => visible === total ? `${total} sources` : `${visible}/${total} sources`,
  },
};

const list = document.querySelector("#sources");
const search = document.querySelector("#search");
const count = document.querySelector("#count");
const empty = document.querySelector("#empty");
const template = document.querySelector("#source-template");
const notification = document.querySelector("#notification");
const languageGroup = document.querySelector("#languages");
const languageButtons = languageGroup.querySelectorAll("button");

let language = document.documentElement.lang;
let sources = [];
let loadState = "loading";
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

function createCard({ name, url }, number, text) {
  const card = template.content.cloneNode(true);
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
  return card;
}

function renderDirectory() {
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

  const query = search.value.trim().toLowerCase();
  const filtered = sources.filter(({ name, url }) =>
    name.toLowerCase().includes(query) || url.toLowerCase().includes(query));
  const cards = document.createDocumentFragment();
  filtered.forEach((source, number) => cards.append(createCard(source, number, text)));
  list.append(cards);
  count.textContent = text.count(filtered.length, sources.length);
  empty.textContent = text.empty;
  empty.hidden = filtered.length > 0;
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
  try {
    const response = await fetch("./README.md");
    if (!response.ok) throw new Error("README request failed");
    sources = parseSources(await response.text());
    if (sources.length === 0) throw new Error("No source links found");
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

search.addEventListener("input", renderDirectory);
for (const button of languageButtons) {
  button.addEventListener("click", () => setLanguage(button.dataset.lang));
}
loadSources();
