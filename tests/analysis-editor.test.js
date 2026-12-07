import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import * as model from "../js/analysis-model.js";

async function editor() {
  class Element {
    constructor() { this.value = ""; this.dataset = {}; this.children = []; this.listeners = {}; this.classList = { add() {} }; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    emit(name) { this.listeners[name]?.({ target: this, preventDefault() {} }); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute() {}
    removeAttribute() {}
    focus() { this.focused = true; }
    querySelectorAll() { return this.children.flatMap(child => [child, ...child.querySelectorAll()]); }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const fields = new Map();
  const field = id => {
    if (!fields.has(id)) fields.set(id, new Element());
    return fields.get(id);
  };
  const metrics = ["revenue", "operatingIncome", "freeCashFlow", "ebitdaMargin", "totalAssets", "priceToSales", "cash", "debt"]
    .map(key => { const input = new Element(); input.dataset.fundamentalKey = key; return input; });
  let saved;
  const context = vm.createContext({ ...model, console, URL, Intl, Date,
    localStorage: { getItem: () => null, setItem: (_, value) => { saved = JSON.parse(value); } },
    document: { querySelector: field, querySelectorAll: selector => selector === "[data-fundamental-key]" ? metrics : [],
      createElement: () => new Element() },
    window: { addEventListener() {} },
    fetch: () => { throw new Error("Manuelle Änderungen dürfen keinen Online-Abruf auslösen"); },
  });
  const source = await readFile(new URL("../js/analysis.js", import.meta.url), "utf8");
  vm.runInContext(source.replace(/^import[\s\S]*?from "[^"]+";\n/gm, ""), context);
  vm.runInContext(`render = () => {}; state.securities = [createAnalysisSecurity({
    id: 'test', wkn: 'A2QA4J', purchaseDate: '2025-03-14', purchasePrice: 75.26, quantity: 30,
    prices: [{date:'2025-03-14', close:75.5}], fundamentals:[{year:2025, revenue:100, debt:20}]
  })]; openEditDialog(state.securities[0]);`, context);
  return { field, metrics, run: source => vm.runInContext(source, context), saved: () => saved };
}

test("speichert geänderte Kurse und alle Kennzahlen ohne zusätzliches Übernehmen", async () => {
  const ui = await editor();
  ui.run("refreshPriceEditor('2025-03-14'); refreshFundamentalEditor(2025)");
  ui.field("#analysis-edit-price-close").value = "82.1234567";
  ui.field("#analysis-edit-price-close").emit("input");
  ui.metrics.forEach((input, index) => { input.value = String(index - 3); input.emit("input"); });
  ui.field("#analysis-edit-quantity").value = "4.5";
  ui.field("#analysis-edit-purchase-price").value = "70.12345";
  ui.run("saveEditedSecurity({preventDefault(){}})");
  const saved = ui.saved().securities[0];
  assert.equal(saved.prices[0].close, 82.1234567);
  assert.equal(saved.purchasePrice, 70.12345);
  assert.equal(saved.quantity, 4.5);
  ui.metrics.forEach((input, index) => assert.equal(saved.fundamentals[0][input.dataset.fundamentalKey], index - 3));
});

test("kann auch die letzte vorhandene Kennzahl leeren", async () => {
  const ui = await editor();
  ui.run("refreshFundamentalEditor(2025)");
  ui.metrics.forEach(input => { input.value = ""; input.emit("input"); });
  ui.run("saveEditedSecurity({preventDefault(){}})");
  assert.ok(Object.entries(ui.saved().securities[0].fundamentals[0]).every(([key, value]) => key === "year" || value === null));
});

test("verliert Eingaben beim Wechsel zu einem anderen Geschäftsjahr nicht", async () => {
  const ui = await editor();
  ui.run("refreshFundamentalEditor(2025)");
  ui.metrics[0].value = "999";
  ui.metrics[0].emit("input");
  ui.field("#analysis-edit-fundamental-select").value = "";
  ui.field("#analysis-edit-fundamental-select").emit("change");
  ui.run("saveEditedSecurity({preventDefault(){}})");
  assert.equal(ui.saved().securities[0].fundamentals[0].revenue, 999);
});

test("öffnet genau das ausgewählte Jahr und die gewünschte Kennzahl", async () => {
  const ui = await editor();
  ui.run("openEditDialog(state.securities[0], {metric:'debt', year:'2025'})");
  assert.equal(ui.field("#analysis-edit-fundamental-select").value, "2025");
  assert.equal(ui.metrics.at(-1).value, "20");
  assert.ok(ui.metrics.at(-1).focused);
});

test("macht Kaufwerte, letzten Kurs und sämtliche Kennzahlen erreichbar", async () => {
  const ui = await editor();
  ui.run("renderProducts(); renderFundamentals()");
  const targets = ui.field("#analysis-products").querySelectorAll().filter(element => element.dataset.field);
  assert.deepEqual(targets.map(element => element.dataset.field), ["editPurchaseDate", "editPurchasePrice", "editQuantity", "editPriceClose"]);
  const metricTargets = ui.field("#fundamentals-grid").querySelectorAll().filter(element => element.dataset.metric);
  assert.equal(metricTargets.length, 8);
  assert.deepEqual(metricTargets.map(element => element.dataset.metric), ui.metrics.map(input => input.dataset.fundamentalKey));
});

test("behält Kursänderungen beim Wechsel der Kursauswahl und verhindert ungültige Kurse", async () => {
  const ui = await editor();
  ui.field("#analysis-edit-price-close").value = "0";
  ui.field("#analysis-edit-price-close").emit("input");
  ui.run("saveEditedSecurity({preventDefault(){}})");
  assert.equal(ui.saved(), undefined);
  ui.field("#analysis-edit-price-close").value = "90";
  ui.field("#analysis-edit-price-select").value = "";
  ui.field("#analysis-edit-price-select").emit("change");
  ui.run("saveEditedSecurity({preventDefault(){}})");
  assert.equal(ui.saved().securities[0].prices[0].close, 90);
});

test("verwirft eine abgebrochene Bearbeitung ohne gespeicherte Werte zu verändern", async () => {
  const ui = await editor();
  ui.metrics[0].value = "12345";
  ui.metrics[0].emit("input");
  ui.field("#analysis-edit-cancel").emit("click");
  assert.equal(ui.saved(), undefined);
  ui.run("openEditDialog(state.securities[0])");
  assert.equal(ui.metrics[0].value, "100");
});

test("zeigt die einzelnen Kurswerte mit Datum in einer Liste", async () => {
  const ui = await editor();
  ui.run("editingSecurity = upsertAnalysisPrice(editingSecurity, {date:'2025-06-30', close:90}); refreshPriceEditor()");
  const rows = ui.field("#analysis-edit-price-list").children;
  assert.equal(rows.length, 2);
  assert.match(rows[0].children[0].textContent, /30\.6\.2025/);
  assert.match(rows[1].children[0].textContent, /14\.3\.2025/);
  assert.equal(rows[0].children[2].children.length, 2);
});

test("löscht nur den angeklickten Kurswert und speichert einen neu hinzugefügten Punkt", async () => {
  const ui = await editor();
  ui.run("refreshPriceEditor()");
  ui.field("#analysis-edit-price-date").value = "2025-06-30";
  ui.field("#analysis-edit-price-close").value = "90";
  ui.field("#analysis-edit-price-close").emit("input");
  ui.field("#analysis-edit-price-upsert").emit("click");
  const rows = ui.field("#analysis-edit-price-list").children;
  rows[1].children[2].children[1].emit("click");
  ui.run("saveEditedSecurity({preventDefault(){}})");
  assert.deepEqual(ui.saved().securities[0].prices, [{date:'2025-06-30', close:90}]);
});

test("lässt auch den letzten Kurs löschen und stellt ihn nach Abbrechen wieder her", async () => {
  const ui = await editor();
  ui.field("#analysis-edit-price-list").children[0].children[2].children[1].emit("click");
  assert.equal(ui.field("#analysis-edit-price-list").children.length, 0);
  assert.equal(ui.field("#analysis-edit-price-empty").hidden, false);
  assert.equal(ui.saved(), undefined);
  ui.field("#analysis-edit-cancel").emit("click");
  ui.run("openEditDialog(state.securities[0])");
  assert.equal(ui.field("#analysis-edit-price-list").children.length, 1);
});

test("behält mehrere nacheinander hinzugefügte Punkte statt den vorherigen zu ersetzen", async () => {
  const ui = await editor();
  ui.field("#analysis-edit-price-new").emit("click");
  for (const [date, close] of [['2025-03-17','80'],['2025-03-18','85'],['2025-03-19','90']]) {
    ui.field("#analysis-edit-price-date").value = date;
    ui.field("#analysis-edit-price-close").value = close;
    ui.field("#analysis-edit-price-close").emit("input");
    ui.field("#analysis-edit-price-upsert").emit("click");
  }
  ui.run("saveEditedSecurity({preventDefault(){}})");
  assert.deepEqual(ui.saved().securities[0].prices.map(point=>point.date), ['2025-03-14','2025-03-17','2025-03-18','2025-03-19']);
});
