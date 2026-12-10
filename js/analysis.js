import { ANALYSIS_API_BASE_URL } from "./analysis-config.js?v=api1";
import { renderAnalysisChart } from "./analysis-chart.js?v=all-points1";
import { downloadAnalysisSections, ANALYSIS_SECTION_LABELS } from "./analysis-download.js?v=sequential1";
import {
  ANALYSIS_STORAGE_KEY,
  createAnalysisSecurity,
  getAnalysisColor,
  getAnalysisColorIndex,
  getFiveYearFundamentals,
  getMissingAnalysisSections,
  hasAnalysisData,
  importAnalysisState,
  validateAnalysisService,
  normalizeWkn,
  removeAnalysisFundamental,
  removeAnalysisPrice,
  readAnalysisState,
  serializeAnalysisState,
  setSecurityActive,
  upsertAnalysisFundamental,
  upsertAnalysisPrice,
} from "./analysis-model.js?v=all-points1";

const PASSWORD_HASH = "d82494f05d6917ba02f7aaa29689ccb444bb73f20380876cb05d1f37537b7892";
const CACHE_AGE_MS = 24 * 60 * 60 * 1000;

const METRICS = [
  { key: "revenue", label: "Umsatz", format: "money" },
  { key: "operatingIncome", label: "Operatives Ergebnis", format: "money" },
  { key: "freeCashFlow", label: "Freier Cashflow", format: "money" },
  { key: "ebitdaMargin", label: "EBITDA-Marge", format: "percent" },
  { key: "totalAssets", label: "Bilanzsumme", format: "money" },
  { key: "priceToSales", label: "Kurs-Umsatz-Verhältnis", format: "ratio" },
  { key: "cash", label: "Liquide Mittel", format: "money" },
  { key: "debt", label: "Schulden", format: "money" },
];

const elements = {
  main: document.querySelector("#analysis-main"),
  login: document.querySelector("#analysis-login"),
  loginForm: document.querySelector("#analysis-login-form"),
  password: document.querySelector("#analysis-password"),
  loginError: document.querySelector("#analysis-login-error"),
  addButton: document.querySelector("#analysis-add"),
  addDialog: document.querySelector("#analysis-add-dialog"),
  addForm: document.querySelector("#analysis-add-form"),
  addClose: document.querySelector("#analysis-add-close"),
  addCancel: document.querySelector("#analysis-add-cancel"),
  addManual: document.querySelector("#analysis-add-manual"),
  addSubmit: document.querySelector("#analysis-add-submit"),
  addError: document.querySelector("#analysis-add-error"),
  wkn: document.querySelector("#analysis-wkn"),
  name: document.querySelector("#analysis-name"),
  symbol: document.querySelector("#analysis-symbol"),
  type: document.querySelector("#analysis-type"),
  currency: document.querySelector("#analysis-currency"),
  exchange: document.querySelector("#analysis-exchange"),
  purchaseDate: document.querySelector("#analysis-purchase-date"),
  purchasePrice: document.querySelector("#analysis-purchase-price"),
  quantity: document.querySelector("#analysis-quantity"),
  refreshDialog: document.querySelector("#analysis-refresh-dialog"),
  refreshForm: document.querySelector("#analysis-refresh-form"),
  refreshClose: document.querySelector("#analysis-refresh-close"),
  refreshCancel: document.querySelector("#analysis-refresh-cancel"),
  refreshSubmit: document.querySelector("#analysis-refresh-submit"),
  refreshProduct: document.querySelector("#analysis-refresh-product"),
  refreshCount: document.querySelector("#analysis-refresh-count"),
  refreshError: document.querySelector("#analysis-refresh-error"),
  refreshSections: [...document.querySelectorAll("[data-refresh-section]")],
  status: document.querySelector("#analysis-status"),
  downloadResults: document.querySelector("#analysis-download-results"),
  exportButton: document.querySelector("#analysis-export"),
  importButton: document.querySelector("#analysis-import"),
  importFile: document.querySelector("#analysis-import-file"),
  serviceCheck: document.querySelector("#analysis-service-check"),
  products: document.querySelector("#analysis-products"),
  empty: document.querySelector("#analysis-empty"),
  count: document.querySelector("#analysis-count"),
  chart: document.querySelector("#analysis-chart"),
  chartLegend: document.querySelector("#analysis-chart-legend"),
  chartDescription: document.querySelector("#analysis-chart-description"),
  fundamentals: document.querySelector("#fundamentals-grid"),
  editDialog: document.querySelector("#analysis-edit-dialog"),
  editForm: document.querySelector("#analysis-edit-form"),
  editClose: document.querySelector("#analysis-edit-close"),
  editCancel: document.querySelector("#analysis-edit-cancel"),
  editError: document.querySelector("#analysis-edit-error"),
  editWkn: document.querySelector("#analysis-edit-wkn"),
  editName: document.querySelector("#analysis-edit-name"),
  editSymbol: document.querySelector("#analysis-edit-symbol"),
  editType: document.querySelector("#analysis-edit-type"),
  editCurrency: document.querySelector("#analysis-edit-currency"),
  editExchange: document.querySelector("#analysis-edit-exchange"),
  editPurchaseDate: document.querySelector("#analysis-edit-purchase-date"),
  editPurchasePrice: document.querySelector("#analysis-edit-purchase-price"),
  editQuantity: document.querySelector("#analysis-edit-quantity"),
  editPriceSelect: document.querySelector("#analysis-edit-price-select"),
  editPriceDate: document.querySelector("#analysis-edit-price-date"),
  editPriceClose: document.querySelector("#analysis-edit-price-close"),
  editPriceUpsert: document.querySelector("#analysis-edit-price-upsert"),
  editPriceRemove: document.querySelector("#analysis-edit-price-remove"),
  editPriceCount: document.querySelector("#analysis-edit-price-count"),
  editPriceList: document.querySelector("#analysis-edit-price-list"),
  editPriceEmpty: document.querySelector("#analysis-edit-price-empty"),
  editPriceNew: document.querySelector("#analysis-edit-price-new"),
  editFundamentalSelect: document.querySelector("#analysis-edit-fundamental-select"),
  editFundamentalYear: document.querySelector("#analysis-edit-fundamental-year"),
  editFundamentalInputs: [...document.querySelectorAll("[data-fundamental-key]")],
  editFundamentalUpsert: document.querySelector("#analysis-edit-fundamental-upsert"),
  editFundamentalRemove: document.querySelector("#analysis-edit-fundamental-remove"),
  editFundamentalCount: document.querySelector("#analysis-edit-fundamental-count"),
};

let state = readAnalysisState(localStorage.getItem(ANALYSIS_STORAGE_KEY));
let editingSecurity = null;
let priceDirty = false;
let fundamentalDirty = false;
let editingPriceSelection = "";
let editingYearSelection = "";
let refreshingSecurity = null;
let downloading = false;

function openDialog(dialog) {
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

function closeDialog(dialog) {
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

async function hashText(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function saveState() {
  try {
    localStorage.setItem(ANALYSIS_STORAGE_KEY, serializeAnalysisState(state));
  } catch {
    throw new Error("Die Daten werden angezeigt, konnten aber nicht im Browser gespeichert werden. Bitte über „Daten herunterladen“ sichern.");
  }
}

function downloadAnalysisData() {
  const file = new Blob([serializeAnalysisState(state)], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `renditeatlas-daten-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus("Die Datensicherung wurde zum Herunterladen bereitgestellt. Mit „Daten laden“ kannst du sie auch auf der GitHub-Seite öffnen.", "success");
}

async function importAnalysisFile() {
  const file = elements.importFile.files?.[0];
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error("Die Datensicherung darf höchstens 10 MB groß sein.");
    state = importAnalysisState(state, await file.text());
    render();
    saveState();
    setStatus("Die Daten wurden ergänzt, angezeigt und im Browser gespeichert. Vorhandene Teilwerte bleiben erhalten.", "success");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Die Datei konnte nicht geladen werden.", "error");
  } finally {
    elements.importFile.value = "";
  }
}

function setStatus(message, kind = "") {
  elements.status.textContent = message;
  elements.status.dataset.kind = kind;
}

function formatMoney(value, compact = false, currency = "EUR") {
  if (!Number.isFinite(value)) return "–";
  try {
    return new Intl.NumberFormat("de-DE", {
      style: "currency",
      currency: /^[A-Z]{3}$/.test(currency) ? currency : "EUR",
      notation: compact ? "compact" : "standard",
      maximumFractionDigits: compact ? 1 : 2,
    }).format(value);
  } catch {
    return new Intl.NumberFormat("de-DE", { maximumFractionDigits: compact ? 1 : 2 }).format(value);
  }
}

function formatMetric(value, format, currency) {
  if (!Number.isFinite(value)) return "–";
  if (format === "percent") return `${new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(value)} %`;
  if (format === "ratio") return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 }).format(value);
  return formatMoney(value, true, currency);
}

function formatDate(value) {
  if (!value) return "–";
  return new Intl.DateTimeFormat("de-DE").format(new Date(`${value}T00:00:00Z`));
}

function formatQuantity(value) {
  return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 6 }).format(value);
}

function isFresh(security) {
  const fetchedAt = Date.parse(security.fetchedAt);
  return Number.isFinite(fetchedAt) && Date.now() - fetchedAt < CACHE_AGE_MS;
}

function findCachedSecurity(wkn) {
  const matches = state.securities.filter(security => security.wkn === wkn && hasAnalysisData(security));
  return matches.find(isFresh) || matches[0];
}

async function fetchAsset(security, sections) {
  const url = new URL("asset", `${ANALYSIS_API_BASE_URL.replace(/\/$/, "")}/`);
  url.searchParams.set("wkn", security.wkn);
  if (sections.length) url.searchParams.set("sections", sections.join(","));
  Object.entries(security.instrument).forEach(([key, value]) => {
    if (value) url.searchParams.set(key, value);
  });
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Die Marktdaten konnten nicht geladen werden.");
  return payload;
}

async function checkAnalysisService() {
  if (!ANALYSIS_API_BASE_URL) {
    throw new Error("Der Online-Datendienst ist noch nicht verbunden.");
  }
  const url = new URL("status", `${ANALYSIS_API_BASE_URL.replace(/\/$/, "")}/`);
  const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (response.status === 404) validateAnalysisService({});
  if (!response.ok) throw new Error("Der Datendienst ist nicht erreichbar oder erlaubt dieser Webseite keinen Zugriff. Es wurde keine Anbieterabfrage ausgeführt.");
  const payload = await response.json().catch(() => ({}));
  validateAnalysisService(payload);
}

function createButton(label, className, action, id) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.dataset.action = action;
  button.dataset.id = id;
  button.textContent = label;
  return button;
}

function renderProducts() {
  elements.products.replaceChildren();
  elements.empty.hidden = state.securities.length > 0;
  elements.count.textContent = `${state.securities.length} ${state.securities.length === 1 ? "Produkt" : "Produkte"}`;

  state.securities.forEach((security) => {
    const card = document.createElement("article");
    card.className = `analysis-product-card analysis-color-${getAnalysisColorIndex(security.color)}`;

    const top = document.createElement("div");
    top.className = "analysis-product-top";
    const identity = document.createElement("div");
    const name = document.createElement("h3");
    name.textContent = security.instrument.name || security.wkn;
    const details = document.createElement("p");
    details.textContent = [security.wkn, security.instrument.symbol, security.instrument.type].filter(Boolean).join(" · ");
    identity.append(name, details);

    const activeLabel = document.createElement("label");
    activeLabel.className = "analysis-active-toggle";
    const activeText = document.createElement("span");
    activeText.textContent = "Aktiv";
    const activeInput = document.createElement("input");
    activeInput.type = "checkbox";
    activeInput.checked = security.active;
    activeInput.disabled = downloading;
    activeInput.dataset.action = "toggle";
    activeInput.dataset.id = security.id;
    const switchElement = document.createElement("i");
    activeLabel.append(activeText, activeInput, switchElement);
    top.append(identity, activeLabel);

    const meta = document.createElement("dl");
    [
      ["Kaufdatum", formatDate(security.purchaseDate), "editPurchaseDate"],
      ["Kaufpreis", formatMoney(security.purchasePrice), "editPurchasePrice"],
      ["Anteile / Aktien", formatQuantity(security.quantity), "editQuantity"],
      ["Letzter Kurs", security.prices.length ? formatMoney(security.prices.at(-1).close, false, security.instrument.currency) : "–", "editPriceClose"],
    ].forEach(([term, value, field]) => {
      const wrapper = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = term;
      const edit = createButton(value, "analysis-edit-value", "edit", security.id);
      edit.dataset.field = field;
      edit.setAttribute("aria-label", `${term} bearbeiten: ${value}`);
      edit.title = `${term} bearbeiten`;
      edit.disabled = downloading;
      dd.append(edit);
      wrapper.append(dt, dd);
      meta.append(wrapper);
    });

    const actions = document.createElement("div");
    actions.className = "analysis-product-actions";
    actions.append(
      createButton("Bearbeiten", "analysis-card-button", "edit", security.id),
      createButton("Kursdaten", "analysis-card-button", "prices", security.id),
      createButton("Aktualisieren", "analysis-card-button", "refresh", security.id),
      createButton("Entfernen", "analysis-card-button danger", "remove", security.id),
    );
    actions.querySelectorAll("button").forEach(button => { button.disabled = downloading; });

    const dataSummary = document.createElement("p");
    dataSummary.className = "analysis-data-summary";
    dataSummary.textContent = `${security.prices.length} ${security.prices.length === 1 ? "Kurswert" : "Kurswerte"} · ${security.fundamentals.length} ${security.fundamentals.length === 1 ? "Geschäftsjahr" : "Geschäftsjahre"}`;

    const warning = document.createElement("p");
    warning.className = "analysis-data-warning";
    warning.hidden = security.warnings.length === 0;
    warning.textContent = security.warnings.length
      ? `Abrufhinweise: ${security.warnings.join(" ")}`
      : "";

    const updated = document.createElement("p");
    updated.className = "analysis-updated";
    updated.textContent = hasAnalysisData(security) && security.fetchedAt
      ? `Datenstand ${new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(security.fetchedAt))}`
      : hasAnalysisData(security) ? "Vorhandene Daten lokal gespeichert" : "Noch keine Kurs- oder Kennzahlen gespeichert";

    card.append(top, meta, dataSummary, warning, actions, updated);
    elements.products.append(card);
  });
}

function renderMetricChart(metric, reports, security) {
  const panel = document.createElement("section");
  panel.className = "fundamental-metric";
  const heading = document.createElement("h4");
  heading.textContent = metric.label;
  panel.append(heading);

  const validValues = reports.map((report) => report[metric.key]).filter(Number.isFinite);
  if (!validValues.length) {
    const unavailable = document.createElement("p");
    unavailable.className = "fundamental-unavailable";
    const edit = createButton("Werte eintragen", "analysis-edit-value", "edit", security.id);
    edit.dataset.metric = metric.key;
    edit.setAttribute("aria-label", `${metric.label} manuell eintragen`);
    edit.disabled = downloading;
    unavailable.append(edit);
    panel.append(unavailable);
    return panel;
  }

  const maxValue = Math.max(...validValues.map(Math.abs), 1);
  const bars = document.createElement("div");
  bars.className = "fundamental-bars";
  reports.forEach((report) => {
    const column = document.createElement("div");
    column.className = "fundamental-column";
    const value = report[metric.key];
    const label = createButton(formatMetric(value, metric.format, security.instrument.currency),
      "fundamental-value analysis-edit-value", "edit", security.id);
    label.dataset.metric = metric.key;
    label.dataset.year = String(report.year);
    label.setAttribute("aria-label", `${metric.label} ${report.year} bearbeiten`);
    label.title = `${metric.label} ${report.year} bearbeiten`;
    label.disabled = downloading;
    const track = document.createElement("div");
    track.className = "fundamental-track";
    const bar = document.createElement("i");
    const height = Number.isFinite(value) ? Math.max(5, Math.abs(value) / maxValue * 100) : 0;
    bar.classList.add(`analysis-bar-level-${Math.round(height / 5)}`);
    bar.classList.add(`analysis-color-${getAnalysisColorIndex(security.color)}`);
    if (value < 0) bar.classList.add("negative");
    track.append(bar);
    const year = document.createElement("span");
    year.className = "fundamental-year";
    year.textContent = String(report.year);
    column.append(label, track, year);
    bars.append(column);
  });
  panel.append(bars);
  return panel;
}

function renderFundamentals() {
  elements.fundamentals.replaceChildren();
  state.securities.forEach((security) => {
    const reports = getFiveYearFundamentals(security.fundamentals);
    const product = document.createElement("article");
    product.className = `fundamental-product analysis-color-${getAnalysisColorIndex(security.color)}`;
    const heading = document.createElement("div");
    heading.className = "fundamental-product-heading";
    const name = document.createElement("h3");
    name.textContent = security.instrument.name || security.wkn;
    const subline = document.createElement("p");
    subline.textContent = reports.length
      ? `${reports[0].year} bis ${reports.at(-1).year}`
      : "Für dieses Wertpapier sind keine Fundamentaldaten verfügbar.";
    heading.append(name, subline);
    product.append(heading);

    const metrics = document.createElement("div");
    metrics.className = "fundamental-metrics";
    METRICS.forEach((metric) => metrics.append(renderMetricChart(metric, reports, security)));
    product.append(metrics);
    elements.fundamentals.append(product);
  });
}

function render() {
  elements.exportButton.disabled = state.securities.length === 0;
  elements.addButton.disabled = downloading;
  elements.importButton.disabled = downloading;
  elements.serviceCheck.disabled = downloading;
  state.securities.forEach((security, index) => {
    if (!security.color) security.color = getAnalysisColor(index);
  });
  renderProducts();
  renderAnalysisChart(elements.chart, elements.chartLegend, elements.chartDescription, state.securities);
  renderFundamentals();
}

function option(value, label) {
  const entry = document.createElement("option");
  entry.value = value;
  entry.textContent = label;
  return entry;
}

function showEditError(message = "") {
  elements.editError.textContent = message;
}

function refreshPriceEditor(selectedDate = "") {
  priceDirty = false;
  elements.editPriceSelect.replaceChildren(option("", "Neuer Kurswert"));
  [...editingSecurity.prices].reverse().forEach((price) => {
    elements.editPriceSelect.append(option(price.date, `${formatDate(price.date)} · ${formatMoney(price.close, false, editingSecurity.instrument.currency)}`));
  });
  elements.editPriceCount.textContent = `${editingSecurity.prices.length} ${editingSecurity.prices.length === 1 ? "Wert" : "Werte"}`;
  elements.editPriceSelect.value = editingSecurity.prices.some((price) => price.date === selectedDate) ? selectedDate : "";
  const selected = editingSecurity.prices.find((price) => price.date === elements.editPriceSelect.value);
  elements.editPriceDate.value = selected?.date || "";
  elements.editPriceClose.value = Number.isFinite(selected?.close) ? String(selected.close) : "";
  editingPriceSelection = elements.editPriceSelect.value;
  renderPriceList();
}

function renderPriceList() {
  elements.editPriceList.replaceChildren();
  elements.editPriceEmpty.hidden = editingSecurity.prices.length > 0;
  [...editingSecurity.prices].reverse().forEach(price => {
    const row = document.createElement("tr");
    const date = document.createElement("td");
    date.textContent = formatDate(price.date);
    const value = document.createElement("td");
    value.textContent = `${new Intl.NumberFormat("de-DE", { maximumFractionDigits: 10 }).format(price.close)} ${editingSecurity.instrument.currency || "EUR"}`;
    const actions = document.createElement("td");
    const edit = createButton("Bearbeiten", "analysis-card-button", "price-edit", "");
    edit.setAttribute("aria-label", `Kurs vom ${formatDate(price.date)} bearbeiten`);
    edit.addEventListener("click", () => selectEditedPrice(price.date));
    const remove = createButton("Löschen", "analysis-card-button danger", "price-remove", "");
    remove.setAttribute("aria-label", `Kurs vom ${formatDate(price.date)} löschen`);
    remove.addEventListener("click", () => removeEditedPrice(price.date));
    actions.append(edit, remove);
    row.append(date, value, actions);
    elements.editPriceList.append(row);
  });
}

function selectEditedPrice(date = "") {
  if (priceDirty && !upsertEditedPrice()) {
    elements.editPriceSelect.value = editingPriceSelection;
    return;
  }
  refreshPriceEditor(date);
  elements.editPriceDate.focus();
}

function fillFundamentalEditor(report) {
  elements.editFundamentalYear.value = report?.year ? String(report.year) : "";
  elements.editFundamentalInputs.forEach((input) => {
    const value = report?.[input.dataset.fundamentalKey];
    input.value = Number.isFinite(value) ? String(value) : "";
  });
}

function refreshFundamentalEditor(selectedYear = "") {
  fundamentalDirty = false;
  elements.editFundamentalSelect.replaceChildren(option("", "Neues Geschäftsjahr"));
  [...editingSecurity.fundamentals].reverse().forEach((report) => {
    elements.editFundamentalSelect.append(option(String(report.year), String(report.year)));
  });
  elements.editFundamentalCount.textContent = `${editingSecurity.fundamentals.length} ${editingSecurity.fundamentals.length === 1 ? "Jahr" : "Jahre"}`;
  const normalizedYear = String(selectedYear || "");
  elements.editFundamentalSelect.value = editingSecurity.fundamentals.some((report) => String(report.year) === normalizedYear)
    ? normalizedYear
    : "";
  fillFundamentalEditor(editingSecurity.fundamentals.find((report) => String(report.year) === elements.editFundamentalSelect.value));
  editingYearSelection = elements.editFundamentalSelect.value;
}

function openEditDialog(security, target = {}) {
  editingSecurity = createAnalysisSecurity(security);
  showEditError();
  elements.editWkn.value = editingSecurity.wkn;
  elements.editName.value = editingSecurity.instrument.name;
  elements.editSymbol.value = editingSecurity.instrument.symbol;
  elements.editType.value = editingSecurity.instrument.type;
  elements.editCurrency.value = editingSecurity.instrument.currency;
  elements.editExchange.value = editingSecurity.instrument.exchange;
  elements.editPurchaseDate.value = editingSecurity.purchaseDate;
  elements.editPurchasePrice.value = String(editingSecurity.purchasePrice || "");
  elements.editQuantity.value = String(editingSecurity.quantity);
  refreshPriceEditor(security.prices.at(-1)?.date);
  refreshFundamentalEditor(target.year || security.fundamentals.at(-1)?.year);
  if (target.metric && !elements.editFundamentalYear.value) {
    elements.editFundamentalYear.value = String(new Date().getFullYear() - 1);
  }
  openDialog(elements.editDialog);
  const focus = target.metric
    ? elements.editFundamentalInputs.find(input => input.dataset.fundamentalKey === target.metric)
    : elements[target.field];
  (focus || elements.editName).focus();
}

function readNewSecurityInput() {
  const input = {
    wkn: normalizeWkn(elements.wkn.value),
    purchasePrice: Number(elements.purchasePrice.value),
    quantity: Number(elements.quantity.value),
    purchaseDate: elements.purchaseDate.value,
    instrument: {
      name: elements.name.value.trim(),
      symbol: elements.symbol.value.trim().toUpperCase(),
      type: elements.type.value.trim(),
      currency: elements.currency.value.trim().toUpperCase(),
      exchange: elements.exchange.value.trim(),
    },
  };
  if (!input.wkn) return { error: "Bitte eine gültige sechsstellige WKN eingeben." };
  if (!input.purchaseDate || !Number.isFinite(input.purchasePrice) || input.purchasePrice <= 0 || !Number.isFinite(input.quantity) || input.quantity <= 0) {
    return { error: "Bitte Kaufdatum, einen positiven Kaufpreis und eine positive Stückzahl angeben." };
  }
  return { input };
}

function addManualSecurity() {
  elements.addError.textContent = "";
  const { input, error } = readNewSecurityInput();
  if (error) {
    elements.addError.textContent = error;
    return;
  }
  const security = createAnalysisSecurity({
    ...input,
    id: crypto.randomUUID(),
    active: true,
    color: getAnalysisColor(state.securities.length),
    instrument: {
      ...input.instrument,
      name: input.instrument.name || input.wkn,
      currency: input.instrument.currency || "EUR",
    },
  });
  state.securities.push(security);
  render();
  saveState();
  elements.addForm.reset();
  closeDialog(elements.addDialog);
  setStatus("Der leere Datensatz wurde lokal angelegt und kann jetzt ergänzt werden.", "success");
  openEditDialog(security);
}

async function addSecurity(event) {
  event.preventDefault();
  if (downloading) return;
  elements.addError.textContent = "";
  const { input, error: inputError } = readNewSecurityInput();
  if (inputError) {
    elements.addError.textContent = inputError;
    return;
  }

  elements.addSubmit.disabled = true;
  elements.addSubmit.textContent = "Daten werden geladen …";
  try {
    const cached = findCachedSecurity(input.wkn);
    const security = createAnalysisSecurity({
      ...input,
      id: crypto.randomUUID(),
      active: true,
      color: getAnalysisColor(state.securities.length),
      fetchedAt: cached?.fetchedAt,
      instrument: cached?.instrument || input.instrument,
      prices: cached?.prices,
      fundamentals: cached?.fundamentals,
      warnings: cached?.warnings,
    });
    state.securities.push(security);
    render();
    saveState();
    elements.addForm.reset();
    closeDialog(elements.addDialog);
    if (cached) setStatus("Gespeicherte Daten wurden wiederverwendet.", "success");
    else await refreshSecurity(security, getMissingAnalysisSections(security));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Die Daten konnten nicht geladen werden.";
    elements.addError.textContent = message;
    setStatus(message, "error");
  } finally {
    elements.addSubmit.disabled = false;
    elements.addSubmit.textContent = "Abrufen & hinzufügen";
  }
}

function selectedRefreshSections() {
  return elements.refreshSections
    .filter((input) => input.checked && !input.disabled)
    .map((input) => input.value);
}

function updateRefreshSelection() {
  const selected = selectedRefreshSections();
  elements.refreshCount.textContent = `${selected.length} von 4 ausgewählt · ${selected.length} ${selected.length === 1 ? "Abfrage" : "Abfragen"}`;
  elements.refreshSubmit.disabled = selected.length === 0;
  elements.refreshError.textContent = "";
}

function closeRefreshDialog() {
  closeDialog(elements.refreshDialog);
  refreshingSecurity = null;
}

function openRefreshDialog(security) {
  refreshingSecurity = security;
  const missing = new Set(getMissingAnalysisSections(security));
  const isFund = /ETF|ETP|FUND|FONDS/i.test(security.instrument.type);
  elements.refreshProduct.textContent = security.instrument.name || security.wkn;
  elements.refreshSections.forEach((input) => {
    const isFundamental = input.value !== "prices";
    input.disabled = isFund && isFundamental;
    input.checked = !input.disabled && missing.has(input.value);
  });
  updateRefreshSelection();
  openDialog(elements.refreshDialog);
  const firstAvailable = elements.refreshSections.find((input) => !input.disabled);
  firstAvailable?.focus();
}

async function refreshSecurity(security, sections) {
  if (downloading) return;
  downloading = true;
  elements.downloadResults.replaceChildren();
  elements.downloadResults.hidden = false;
  render();
  try {
    setStatus("Datendienst wird geprüft …");
    await checkAnalysisService();
    const result = await downloadAnalysisSections(security, sections, {
      fetchSection: fetchAsset,
      onStart(section, index, total) {
        setStatus(`${index} von ${total}: ${ANALYSIS_SECTION_LABELS[section]} werden geladen …`);
      },
      async onResponse(current, outcome) {
        state.securities = state.securities.map(entry => entry.id === security.id ? current : entry);
        render();
        saveState();
        const entry = document.createElement("li");
        entry.dataset.kind = outcome.received ? "success" : "error";
        entry.textContent = outcome.received
          ? `${ANALYSIS_SECTION_LABELS[outcome.section]}: ${outcome.section === "prices" ? `${outcome.prices} Kurswerte` : `${outcome.years} Geschäftsjahre`} erhalten, gespeichert und angezeigt.${outcome.warnings.length ? ` ${outcome.warnings.join(" ")}` : ""}`
          : `${ANALYSIS_SECTION_LABELS[outcome.section]}: Keine neuen Zahlen. ${outcome.warnings.join(" ")}`;
        elements.downloadResults.append(entry);
        await new Promise(resolve => setTimeout(resolve, 0));
      },
    });
    const received = result.outcomes.filter(outcome => outcome.received).length;
    setStatus(`${received} von ${result.outcomes.length} Teilantworten mit Zahlen gespeichert. Vorhandene Werte bleiben erhalten.`, received ? "success" : "error");
  } finally {
    downloading = false;
    render();
  }
}

async function submitRefreshSelection(event) {
  event.preventDefault();
  const sections = selectedRefreshSections();
  if (!refreshingSecurity || sections.length === 0 || downloading) return;
  const security = refreshingSecurity;
  elements.refreshSubmit.disabled = true;
  elements.refreshSubmit.textContent = "Abruf läuft …";
  elements.refreshError.textContent = "";
  closeRefreshDialog();
  try {
    await refreshSecurity(security, sections);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Die Aktualisierung ist fehlgeschlagen.";
    elements.refreshError.textContent = message;
    setStatus(message, "error");
  } finally {
    elements.refreshSubmit.textContent = "OK";
    if (refreshingSecurity) updateRefreshSelection();
  }
}

function upsertEditedPrice() {
  showEditError();
  const selectedDate = editingPriceSelection;
  const date = elements.editPriceDate.value;
  const close = Number(elements.editPriceClose.value);
  if (!date || !Number.isFinite(close) || close <= 0) {
    showEditError("Bitte für den Kurswert ein gültiges Datum und einen positiven Schlusskurs angeben.");
    return false;
  }
  if (selectedDate && selectedDate !== date) {
    editingSecurity = removeAnalysisPrice(editingSecurity, selectedDate);
  }
  editingSecurity = upsertAnalysisPrice(editingSecurity, { date, close });
  refreshPriceEditor(selectedDate ? date : "");
  return true;
}

function removeEditedPrice(selectedDate = "") {
  showEditError();
  const date = selectedDate || elements.editPriceSelect.value || elements.editPriceDate.value;
  if (!editingSecurity.prices.some((price) => price.date === date)) {
    showEditError("Bitte zuerst einen vorhandenen Kurswert auswählen.");
    return;
  }
  if (priceDirty && date !== editingPriceSelection && !upsertEditedPrice()) return;
  const keepSelection = date !== editingPriceSelection ? editingPriceSelection : "";
  editingSecurity = removeAnalysisPrice(editingSecurity, date);
  refreshPriceEditor(keepSelection);
}

function readFundamentalValue(input) {
  if (!input.value.trim()) return null;
  const value = Number(input.value);
  return Number.isFinite(value) ? value : null;
}

function upsertEditedFundamental() {
  showEditError();
  const selectedYear = Number(editingYearSelection);
  const year = Number(elements.editFundamentalYear.value);
  const values = Object.fromEntries(elements.editFundamentalInputs.map((input) => [
    input.dataset.fundamentalKey,
    readFundamentalValue(input),
  ]));
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    showEditError("Bitte ein gültiges Geschäftsjahr angeben.");
    return false;
  }
  if (selectedYear && selectedYear !== year) {
    editingSecurity = removeAnalysisFundamental(editingSecurity, selectedYear);
  }
  editingSecurity = upsertAnalysisFundamental(editingSecurity, { year, ...values });
  refreshFundamentalEditor(year);
  return true;
}

function removeEditedFundamental() {
  showEditError();
  const year = Number(elements.editFundamentalSelect.value || elements.editFundamentalYear.value);
  if (!editingSecurity.fundamentals.some((report) => report.year === year)) {
    showEditError("Bitte zuerst ein vorhandenes Geschäftsjahr auswählen.");
    return;
  }
  editingSecurity = removeAnalysisFundamental(editingSecurity, year);
  refreshFundamentalEditor();
}

function saveEditedSecurity(event) {
  event.preventDefault();
  showEditError();
  const wkn = normalizeWkn(elements.editWkn.value);
  const purchasePrice = Number(elements.editPurchasePrice.value);
  const quantity = Number(elements.editQuantity.value);
  const purchaseDate = elements.editPurchaseDate.value;
  if (!wkn) {
    showEditError("Bitte eine gültige sechsstellige WKN eingeben.");
    return;
  }
  if (!purchaseDate || !Number.isFinite(purchasePrice) || purchasePrice <= 0 || !Number.isFinite(quantity) || quantity <= 0) {
    showEditError("Bitte Kaufdatum, einen positiven Kaufpreis und eine positive Stückzahl angeben.");
    return;
  }
  if (priceDirty && !upsertEditedPrice()) return;
  if (fundamentalDirty && !upsertEditedFundamental()) return;

  const updated = createAnalysisSecurity({
    ...editingSecurity,
    wkn,
    purchaseDate,
    purchasePrice,
    quantity,
    instrument: {
      name: elements.editName.value,
      symbol: elements.editSymbol.value,
      type: elements.editType.value,
      currency: elements.editCurrency.value.toUpperCase(),
      exchange: elements.editExchange.value,
    },
  });
  state.securities = state.securities.map((security) => security.id === updated.id ? updated : security);
  saveState();
  render();
  editingSecurity = null;
  closeDialog(elements.editDialog);
  setStatus("Die manuellen Änderungen wurden lokal gespeichert.", "success");
}

elements.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const valid = await hashText(elements.password.value) === PASSWORD_HASH;
  elements.password.value = "";
  if (!valid) {
    elements.loginError.textContent = "Das Passwort ist nicht korrekt.";
    elements.password.focus();
    return;
  }
  elements.loginError.textContent = "";
  closeDialog(elements.login);
  elements.main.hidden = false;
  render();
  elements.main.focus();
});

elements.addButton.addEventListener("click", () => {
  elements.addError.textContent = "";
  elements.purchaseDate.max = new Date().toISOString().slice(0, 10);
  openDialog(elements.addDialog);
  elements.wkn.focus();
});
elements.exportButton.addEventListener("click", downloadAnalysisData);
elements.importButton.addEventListener("click", () => elements.importFile.click());
elements.importFile.addEventListener("change", importAnalysisFile);
elements.serviceCheck.addEventListener("click", async () => {
  elements.serviceCheck.disabled = true;
  setStatus("Datendienst wird ohne Marktdatenabruf geprüft …");
  try {
    await checkAnalysisService();
    setStatus("Der Datendienst ist erreichbar und ein Zugangsschlüssel ist hinterlegt. Es wurden keine Marktdaten abgefragt.", "success");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Die Dienstprüfung ist fehlgeschlagen.", "error");
  } finally { elements.serviceCheck.disabled = false; }
});
window.addEventListener("storage", event => {
  if (event.key !== ANALYSIS_STORAGE_KEY && event.key !== null) return;
  state = readAnalysisState(event.newValue);
  render();
});
elements.addClose.addEventListener("click", () => closeDialog(elements.addDialog));
elements.addCancel.addEventListener("click", () => closeDialog(elements.addDialog));
elements.addManual.addEventListener("click", addManualSecurity);
elements.addForm.addEventListener("submit", addSecurity);

elements.refreshClose.addEventListener("click", closeRefreshDialog);
elements.refreshCancel.addEventListener("click", closeRefreshDialog);
elements.refreshForm.addEventListener("submit", submitRefreshSelection);
elements.refreshSections.forEach((input) => input.addEventListener("change", updateRefreshSelection));

elements.editClose.addEventListener("click", () => closeDialog(elements.editDialog));
elements.editCancel.addEventListener("click", () => closeDialog(elements.editDialog));
elements.editForm.addEventListener("submit", saveEditedSecurity);
elements.editPriceSelect.addEventListener("change", () => selectEditedPrice(elements.editPriceSelect.value));
elements.editPriceNew.addEventListener("click", () => selectEditedPrice());
[elements.editPriceDate, elements.editPriceClose].forEach(input => input.addEventListener("input", () => { priceDirty = true; }));
elements.editPriceUpsert.addEventListener("click", upsertEditedPrice);
elements.editPriceRemove.addEventListener("click", () => removeEditedPrice());
elements.editFundamentalSelect.addEventListener("change", () => {
  const selectedYear = elements.editFundamentalSelect.value;
  if (fundamentalDirty && !upsertEditedFundamental()) {
    elements.editFundamentalSelect.value = editingYearSelection;
    return;
  }
  refreshFundamentalEditor(selectedYear);
});
[elements.editFundamentalYear, ...elements.editFundamentalInputs].forEach(input =>
  input.addEventListener("input", () => { fundamentalDirty = true; }));
elements.editFundamentalUpsert.addEventListener("click", upsertEditedFundamental);
elements.editFundamentalRemove.addEventListener("click", removeEditedFundamental);

elements.products.addEventListener("change", (event) => {
  const input = event.target.closest('[data-action="toggle"]');
  if (!input) return;
  state.securities = setSecurityActive(state.securities, input.dataset.id, input.checked);
  saveState();
  render();
});

elements.products.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const security = state.securities.find((entry) => entry.id === button.dataset.id);
  if (!security) return;
  if (button.dataset.action === "edit") openEditDialog(security, button.dataset);
  if (button.dataset.action === "prices") {
    openEditDialog(security);
    elements.editPriceNew.focus();
  }
  if (button.dataset.action === "refresh") openRefreshDialog(security);
  if (button.dataset.action === "remove" && window.confirm("Dieses Wertpapier und seine gespeicherten Daten entfernen?")) {
    state.securities = state.securities.filter((entry) => entry.id !== security.id);
    saveState();
    render();
    setStatus("Das Wertpapier wurde entfernt.", "success");
  }
});

elements.fundamentals.addEventListener("click", (event) => {
  const button = event.target.closest('button[data-action="edit"]');
  if (!button || downloading) return;
  const security = state.securities.find(entry => entry.id === button.dataset.id);
  if (security) openEditDialog(security, button.dataset);
});

elements.password.value = "";
window.addEventListener("pageshow", () => {
  elements.password.value = "";
});
openDialog(elements.login);
elements.password.focus();
