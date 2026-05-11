const STORAGE_KEY = "mis_matriculas_v1";

function buildDefaultProcess() {
  const year = new Date().getFullYear();
  return {
    name: `Meta individual admisión ${year}-2`,
    monthlyGoals: [
      { id: uid(), label: "Meta corte mayo", month: `${year}-05`, goal: 41 },
      { id: uid(), label: "Meta junio", month: `${year}-06`, goal: 33 },
      { id: uid(), label: "Meta julio", month: `${year}-07`, goal: 26 },
      { id: uid(), label: "Meta agosto", month: `${year}-08`, goal: 14 }
    ]
  };
}

function buildDefaultCommissions() {
  return {
    selectedMonth: getMonthKey(new Date()),
    selectedTierId: "tramo-0",
    retentionPct: 15,
    weeklySelections: {},
    tiers: [
      { id: "tramo-0", name: "Tramo 0", amount: 6300 },
      { id: "tramo-1", name: "Tramo 1", amount: 8900 },
      { id: "tramo-2", name: "Tramo 2", amount: 16000 },
      { id: "tramo-3", name: "Tramo 3", amount: 20000 },
      { id: "tramo-4", name: "Tramo 4", amount: 23000 },
      { id: "tramo-5", name: "Tramo 5", amount: 30000 }
    ]
  };
}

const DEFAULT_STATE = {
  records: [],
  goals: { daily: 3, weekly: 15, monthly: 60 },
  process: null,
  commissions: null,
  darkMode: false,
  activeReport: "daily"
};

let state = loadState();
let lastDeleted = null;
let snackbarTimer = null;
let entryMode = "add";
let editingRecordId = null;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const formatNumber = new Intl.NumberFormat("es-CL");
const dayFormatter = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "2-digit", month: "short" });
const fullDateFormatter = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
const timeFormatter = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit" });
const monthNameFormatter = new Intl.DateTimeFormat("es-CL", { month: "long" });
const monthYearFormatter = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" });

function clone(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function uid() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const base = clone(DEFAULT_STATE);
    base.process = buildDefaultProcess();
    base.commissions = buildDefaultCommissions();

    if (!raw) return base;

    const parsed = JSON.parse(raw);
    const process = normalizeProcess(parsed.process || buildDefaultProcess());
    const commissions = normalizeCommissions(parsed.commissions || buildDefaultCommissions());

    return {
      ...base,
      ...parsed,
      goals: { ...base.goals, ...(parsed.goals || {}) },
      process,
      commissions,
      records: Array.isArray(parsed.records) ? parsed.records : []
    };
  } catch {
    const fallback = clone(DEFAULT_STATE);
    fallback.process = buildDefaultProcess();
    fallback.commissions = buildDefaultCommissions();
    return fallback;
  }
}

function normalizeCommissions(commissions) {
  const fallback = buildDefaultCommissions();
  const sourceTiers = Array.isArray(commissions.tiers) ? commissions.tiers : fallback.tiers;
  const tiers = fallback.tiers.map((fallbackTier, index) => {
    const found = sourceTiers.find((item) => item.id === fallbackTier.id) || sourceTiers[index] || fallbackTier;
    return {
      id: fallbackTier.id,
      name: found.name || fallbackTier.name,
      amount: Math.max(0, Math.round(Number(found.amount || fallbackTier.amount || 0)))
    };
  });

  const selectedTierId = tiers.some((tier) => tier.id === commissions.selectedTierId)
    ? commissions.selectedTierId
    : fallback.selectedTierId;

  const rawSelections = commissions.weeklySelections && typeof commissions.weeklySelections === "object"
    ? commissions.weeklySelections
    : {};
  const weeklySelections = Object.fromEntries(
    Object.entries(rawSelections).filter(([, tierId]) => tiers.some((tier) => tier.id === tierId))
  );

  const selectedMonth = normalizeMonthValue(commissions.selectedMonth) || fallback.selectedMonth;
  const retentionPct = Math.min(100, Math.max(0, Number(commissions.retentionPct ?? fallback.retentionPct)));

  return { selectedMonth, selectedTierId, retentionPct, weeklySelections, tiers };
}

function getCommissionTierById(tierId) {
  const commissions = normalizeCommissions(state.commissions || buildDefaultCommissions());
  return commissions.tiers.find((tier) => tier.id === tierId) || commissions.tiers[0] || buildDefaultCommissions().tiers[0];
}

function getWeekKey(date = new Date()) {
  return getDateInputValue(startOfWeek(date));
}

function getSelectedCommissionTier(date = new Date()) {
  const commissions = normalizeCommissions(state.commissions || buildDefaultCommissions());
  const weekKey = getWeekKey(date);
  const tierId = commissions.weeklySelections?.[weekKey] || commissions.selectedTierId;
  return commissions.tiers.find((tier) => tier.id === tierId) || commissions.tiers[0] || buildDefaultCommissions().tiers[0];
}

function weeksForMonth(monthKey) {
  const monthStart = monthDate(monthKey);
  const monthEnd = addMonths(monthStart, 1);
  let cursor = startOfWeek(monthStart);
  const weeks = [];
  let visibleIndex = 1;

  while (cursor < monthEnd) {
    const start = new Date(cursor);
    const end = addDays(start, 7);
    if (end > monthStart && start < monthEnd) {
      weeks.push({
        key: getDateInputValue(start),
        label: `Semana ${visibleIndex}`,
        start,
        end,
        range: `${start.toLocaleDateString("es-CL", { day: "2-digit", month: "short" })} - ${addDays(end, -1).toLocaleDateString("es-CL", { day: "2-digit", month: "short" })}`
      });
      visibleIndex += 1;
    }
    cursor = end;
  }

  return weeks;
}

function getCommissionSummary(monthKey = state.commissions?.selectedMonth || getMonthKey(new Date())) {
  const commissions = normalizeCommissions(state.commissions || buildDefaultCommissions());
  const selectedMonth = normalizeMonthValue(monthKey) || commissions.selectedMonth || getMonthKey(new Date());
  const rows = weeksForMonth(selectedMonth).map((week) => {
    const tierId = commissions.weeklySelections?.[week.key] || commissions.selectedTierId;
    const tier = commissions.tiers.find((item) => item.id === tierId) || commissions.tiers[0];
    const enrollments = sumRecords(recordsInRange(week.start, week.end));
    return {
      ...week,
      enrollments,
      tier,
      amount: Number(tier?.amount || 0)
    };
  });

  const gross = rows.reduce((sum, row) => sum + row.amount, 0);
  const retention = Math.round(gross * (Number(commissions.retentionPct || 0) / 100));
  const net = gross - retention;
  const currentWeekKey = getWeekKey(new Date());
  const currentWeek = rows.find((row) => row.key === currentWeekKey) || rows[0] || null;

  return {
    selectedMonth,
    rows,
    gross,
    retention,
    net,
    retentionPct: commissions.retentionPct,
    currentWeek
  };
}

function formatCurrency(value) {
  return new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(Number(value || 0));
}

function normalizeProcess(process) {
  const fallback = buildDefaultProcess();
  const monthlyGoals = Array.isArray(process.monthlyGoals) ? process.monthlyGoals : fallback.monthlyGoals;
  return {
    name: process.name || fallback.name,
    monthlyGoals: monthlyGoals.map((item) => ({
      id: item.id || uid(),
      label: item.label || labelForMonth(item.month),
      month: normalizeMonthValue(item.month) || getMonthKey(new Date()),
      goal: Math.max(0, Math.round(Number(item.goal || 0)))
    })).sort((a, b) => a.month.localeCompare(b.month))
  };
}

function normalizeMonthValue(value) {
  if (typeof value !== "string") return "";
  const match = value.match(/^(\d{4})-(\d{2})$/);
  if (!match) return "";
  const month = Number(match[2]);
  if (month < 1 || month > 12) return "";
  return value;
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfWeek(date = new Date()) {
  const d = startOfDay(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function startOfMonth(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addDays(date, amount) {
  const d = new Date(date);
  d.setDate(d.getDate() + amount);
  return d;
}

function addMonths(date, amount) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + amount);
  return d;
}

function monthDate(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1);
}

function getMonthKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function getDateInputValue(date = new Date()) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateInputToIso(dateValue, timeSource = new Date()) {
  const match = String(dateValue || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date().toISOString();

  const [, year, month, day] = match;
  const source = new Date(timeSource);
  const hours = Number.isFinite(source.getTime()) ? source.getHours() : new Date().getHours();
  const minutes = Number.isFinite(source.getTime()) ? source.getMinutes() : new Date().getMinutes();
  const seconds = Number.isFinite(source.getTime()) ? source.getSeconds() : 0;

  return new Date(Number(year), Number(month) - 1, Number(day), hours, minutes, seconds, 0).toISOString();
}

function isTodayDateValue(dateValue) {
  return dateValue === getDateInputValue(new Date());
}

function labelForMonth(monthKey) {
  const date = normalizeMonthValue(monthKey) ? monthDate(monthKey) : new Date();
  return `Meta ${monthNameFormatter.format(date)}`;
}

function recordsInRange(start, end) {
  return state.records.filter((record) => {
    const created = new Date(record.createdAt);
    return created >= start && created < end;
  });
}

function recordsInMonth(monthKey) {
  return state.records.filter((record) => getMonthKey(new Date(record.createdAt)) === monthKey);
}

function sumRecords(records) {
  return records.reduce((sum, record) => sum + Number(record.qty || 1), 0);
}

function getTotals() {
  const now = new Date();
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const week = startOfWeek(now);
  const nextWeek = addDays(week, 7);
  const month = startOfMonth(now);
  const nextMonth = addMonths(month, 1);
  const process = getProcessSummary();

  return {
    today: sumRecords(recordsInRange(today, tomorrow)),
    week: sumRecords(recordsInRange(week, nextWeek)),
    month: sumRecords(recordsInRange(month, nextMonth)),
    processTotal: process.totalCompletion,
    processGoal: process.totalGoal
  };
}

function getCurrentMonthGoal() {
  const currentMonth = getMonthKey(new Date());
  const row = state.process?.monthlyGoals?.find((item) => item.month === currentMonth);
  return Number(row?.goal || state.goals.monthly || 0);
}

function getProcessRows() {
  const monthlyGoals = state.process?.monthlyGoals || [];
  return monthlyGoals.map((item) => {
    const goal = Math.max(0, Number(item.goal || 0));
    const completion = sumRecords(recordsInMonth(item.month));
    const missing = completion - goal;
    return {
      ...item,
      goal,
      completion,
      missing
    };
  });
}

function getProcessSummary() {
  const rows = getProcessRows();
  return rows.reduce((summary, row) => {
    summary.totalGoal += row.goal;
    summary.totalCompletion += row.completion;
    summary.totalMissing += row.missing;
    return summary;
  }, { rows, totalGoal: 0, totalCompletion: 0, totalMissing: 0 });
}

function pct(value, goal) {
  if (!goal || goal <= 0) return 0;
  return Math.min(100, Math.round((value / goal) * 100));
}

function setWidth(selector, percentage) {
  const el = $(selector);
  if (el) el.style.width = `${Math.min(100, Math.max(0, percentage))}%`;
}

function updateRing(percentage) {
  const circumference = 320.44;
  const offset = circumference - (circumference * Math.min(100, Math.max(0, percentage))) / 100;
  const ring = $("#dailyRing");
  if (ring) ring.style.strokeDashoffset = offset;
}

function render() {
  document.body.classList.toggle("dark", state.darkMode);
  $("#themeToggle").textContent = state.darkMode ? "☀" : "☾";

  const totals = getTotals();
  const process = getProcessSummary();
  const dailyGoal = Number(state.goals.daily || 0);
  const weeklyGoal = Number(state.goals.weekly || 0);
  const monthlyGoal = getCurrentMonthGoal();

  $("#todayLabel").textContent = capitalize(fullDateFormatter.format(new Date()));
  $("#todayTotal").textContent = formatNumber.format(totals.today);
  $("#weekTotal").textContent = formatNumber.format(totals.week);
  $("#monthTotal").textContent = formatNumber.format(totals.month);
  $("#processTotal").textContent = formatNumber.format(process.totalCompletion);
  $("#weekGoalText").textContent = `Meta: ${formatNumber.format(weeklyGoal)}`;
  $("#monthGoalText").textContent = `Meta mes: ${formatNumber.format(monthlyGoal)}`;
  $("#processGoalText").textContent = `Meta: ${formatNumber.format(process.totalGoal)}`;

  const daysElapsed = Math.max(1, new Date().getDate());
  $("#dailyAverage").textContent = (totals.month / daysElapsed).toLocaleString("es-CL", { maximumFractionDigits: 1 });

  const dailyPct = pct(totals.today, dailyGoal);
  const weeklyPct = pct(totals.week, weeklyGoal);
  const monthlyPct = pct(totals.month, monthlyGoal);
  const processPct = pct(process.totalCompletion, process.totalGoal);

  $("#dailyGoalPct").textContent = `${dailyPct}%`;
  updateRing(dailyPct);

  $("#dailyProgressLabel").textContent = `${formatNumber.format(totals.today)} de ${formatNumber.format(dailyGoal)}`;
  $("#weeklyProgressLabel").textContent = `${formatNumber.format(totals.week)} de ${formatNumber.format(weeklyGoal)}`;
  $("#monthlyProgressLabel").textContent = `${formatNumber.format(totals.month)} de ${formatNumber.format(monthlyGoal)}`;
  $("#processProgressLabel").textContent = `${formatNumber.format(process.totalCompletion)} de ${formatNumber.format(process.totalGoal)}`;
  setWidth("#dailyProgressBar", dailyPct);
  setWidth("#weeklyProgressBar", weeklyPct);
  setWidth("#monthlyProgressBar", monthlyPct);
  setWidth("#processProgressBar", processPct);

  $("#dailyGoalInput").value = dailyGoal;
  $("#weeklyGoalInput").value = weeklyGoal;
  $("#processNameInput").value = state.process?.name || "";
  $$(".report-tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.report === state.activeReport));

  renderProcessTables();
  renderProcessEditor();
  renderCommissions();
  renderRecent();
  renderHistory();
  renderReports();
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function sortedRecords() {
  return [...state.records].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function renderRecent() {
  const list = $("#recentList");
  const recent = sortedRecords().slice(0, 5);
  if (!recent.length) {
    list.innerHTML = `<div class="empty-state">Todavía no hay registros. Presiona “+ Matrícula cursada” para comenzar.</div>`;
    return;
  }
  list.innerHTML = recent.map(recordTemplate).join("");
}

function renderHistory() {
  const list = $("#historyList");
  const records = sortedRecords();
  if (!records.length) {
    list.innerHTML = `<div class="empty-state">No tienes matrículas registradas.</div>`;
    return;
  }
  list.innerHTML = records.map(recordTemplate).join("");
}

function recordTemplate(record) {
  const created = new Date(record.createdAt);
  const qty = Number(record.qty || 1);
  const label = qty === 1 ? "1 matrícula" : `${qty} matrículas`;
  return `
    <article class="list-item">
      <div>
        <strong>${label}</strong>
        <span>${capitalize(dayFormatter.format(created))} · ${timeFormatter.format(created)}</span>
      </div>
      <div class="item-actions">
        <button type="button" data-edit="${record.id}">Editar</button>
        <button type="button" class="delete" data-delete="${record.id}">Eliminar</button>
      </div>
    </article>
  `;
}

function renderProcessTables() {
  const rows = getProcessRows();
  const summary = getProcessSummary();
  const tableName = state.process?.name || "Meta individual";

  ["#processTableTitle", "#processViewTableTitle"].forEach((selector) => {
    const el = $(selector);
    if (el) el.textContent = tableName;
  });
  const dashboardTitle = $("#processDashboardTitle");
  if (dashboardTitle) dashboardTitle.textContent = tableName;

  const body = buildProcessTableBody(rows, summary);
  $("#processTableBody").innerHTML = body;
  $("#processViewTableBody").innerHTML = body;
}

function buildProcessTableBody(rows, summary) {
  if (!rows.length) {
    return `<tr><td colspan="4" class="neutral">Agrega meses para construir la meta del proceso.</td></tr>`;
  }

  const bodyRows = rows.map((row) => `
    <tr>
      <td>${escapeHtml(row.label)}</td>
      <td>${formatNumber.format(row.goal)}</td>
      <td>${formatNumber.format(row.completion)}</td>
      <td class="${balanceClass(row.missing)}">${formatSigned(row.missing)}</td>
    </tr>
  `).join("");

  return `${bodyRows}
    <tr class="total-row">
      <td>TOTAL</td>
      <td>${formatNumber.format(summary.totalGoal)}</td>
      <td>${formatNumber.format(summary.totalCompletion)}</td>
      <td class="${balanceClass(summary.totalMissing)}">${formatSigned(summary.totalMissing)}</td>
    </tr>`;
}

function balanceClass(value) {
  if (value < 0) return "negative";
  if (value > 0) return "positive";
  return "neutral";
}

function formatSigned(value) {
  const number = Number(value || 0);
  return number > 0 ? `+${formatNumber.format(number)}` : formatNumber.format(number);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderProcessEditor() {
  const editor = $("#processGoalEditor");
  const rows = state.process?.monthlyGoals || [];
  if (!rows.length) {
    editor.innerHTML = `<div class="empty-state">Aún no hay meses configurados.</div>`;
    return;
  }

  editor.innerHTML = rows.map((row) => `
    <div class="goal-row" data-goal-id="${row.id}">
      <label>
        Nombre
        <input type="text" data-field="label" value="${escapeHtml(row.label)}" placeholder="Ej: Meta junio" />
      </label>
      <label>
        Mes
        <input type="month" data-field="month" value="${escapeHtml(row.month)}" />
      </label>
      <label>
        Meta
        <input type="number" data-field="goal" value="${Number(row.goal || 0)}" min="0" step="1" inputmode="numeric" />
      </label>
      <button class="remove-goal-btn" type="button" data-remove-goal="${row.id}">Eliminar</button>
    </div>
  `).join("");
}

function renderCommissions() {
  state.commissions = normalizeCommissions(state.commissions || buildDefaultCommissions());
  const summary = getCommissionSummary(state.commissions.selectedMonth);
  const current = summary.currentWeek;
  const currentTier = current?.tier || getSelectedCommissionTier(new Date());
  const monthInput = $("#commissionMonthInput");
  const retentionInput = $("#retentionPctInput");
  const tierBody = $("#commissionTierAmountBody");
  const weekBody = $("#commissionWeekTableBody");
  const weekFoot = $("#commissionWeekTableFoot");

  if ($("#currentWeekTierName")) $("#currentWeekTierName").textContent = currentTier.name;
  if ($("#currentWeekTierAmount")) $("#currentWeekTierAmount").textContent = formatCurrency(currentTier.amount);
  if ($("#monthlyGrossAmount")) $("#monthlyGrossAmount").textContent = formatCurrency(summary.gross);
  if ($("#monthlyNetAmount")) $("#monthlyNetAmount").textContent = formatCurrency(summary.net);
  if (monthInput) monthInput.value = summary.selectedMonth;
  if (retentionInput) retentionInput.value = Number(summary.retentionPct || 0);

  if (tierBody) {
    tierBody.innerHTML = state.commissions.tiers.map((tier) => `
      <tr>
        <td><span class="tier-pill">${escapeHtml(tier.name)}</span></td>
        <td>
          <input class="money-input" type="number" min="0" step="100" inputmode="numeric"
            data-commission-amount="${tier.id}" value="${Number(tier.amount || 0)}" aria-label="Monto ${escapeHtml(tier.name)}" />
        </td>
      </tr>
    `).join("");
  }

  if (weekBody) {
    weekBody.innerHTML = summary.rows.map((row) => `
      <tr class="${row.key === getWeekKey(new Date()) ? "selected-tier-row" : ""}">
        <td>
          <strong>${escapeHtml(row.label)}</strong>
          <small>${escapeHtml(row.range)}</small>
        </td>
        <td>${formatNumber.format(row.enrollments)}</td>
        <td>
          <select class="tier-select" data-week-tier="${row.key}" aria-label="Tramo para ${escapeHtml(row.label)}">
            ${state.commissions.tiers.map((tier) => `
              <option value="${tier.id}" ${tier.id === row.tier.id ? "selected" : ""}>${escapeHtml(tier.name)} · ${formatCurrency(tier.amount)}</option>
            `).join("")}
          </select>
        </td>
        <td>${formatCurrency(row.amount)}</td>
      </tr>
    `).join("");
  }

  if (weekFoot) {
    weekFoot.innerHTML = `
      <tr>
        <td colspan="3">Total bruto mensual</td>
        <td>${formatCurrency(summary.gross)}</td>
      </tr>
      <tr>
        <td colspan="3">Retención ${Number(summary.retentionPct || 0).toLocaleString("es-CL")}%</td>
        <td class="negative">-${formatCurrency(summary.retention)}</td>
      </tr>
      <tr class="total-row">
        <td colspan="3">Líquido estimado</td>
        <td>${formatCurrency(summary.net)}</td>
      </tr>
    `;
  }
}

function readCommissionsForm() {
  const current = normalizeCommissions(state.commissions || buildDefaultCommissions());
  const selectedMonth = normalizeMonthValue($("#commissionMonthInput")?.value) || current.selectedMonth;
  const retentionPct = Math.min(100, Math.max(0, Number($("#retentionPctInput")?.value ?? current.retentionPct)));

  const tiers = current.tiers.map((tier) => {
    const input = document.querySelector(`[data-commission-amount="${tier.id}"]`);
    return {
      ...tier,
      amount: Math.max(0, Math.round(Number(input?.value || 0)))
    };
  });

  const weeklySelections = { ...current.weeklySelections };
  $$('[data-week-tier]').forEach((select) => {
    weeklySelections[select.dataset.weekTier] = select.value;
  });

  const currentWeekKey = getWeekKey(new Date());
  const selectedTierId = weeklySelections[currentWeekKey] || current.selectedTierId || tiers[0]?.id || "tramo-0";
  return normalizeCommissions({ selectedMonth, selectedTierId, retentionPct, weeklySelections, tiers });
}

function buildCommissionTableText() {
  const commissions = normalizeCommissions(state.commissions || buildDefaultCommissions());
  const summary = getCommissionSummary(commissions.selectedMonth);
  return [
    "Comisiones semanales",
    `Mes: ${capitalize(monthYearFormatter.format(monthDate(summary.selectedMonth)))}`,
    `Retención mensual: ${Number(summary.retentionPct || 0).toLocaleString("es-CL")}%`,
    "",
    "Semana | Matrículas | Tramo | Bruto",
    ...summary.rows.map((row) => `${row.label} (${row.range}): ${formatNumber.format(row.enrollments)} | ${row.tier.name} | ${formatCurrency(row.amount)}`),
    "",
    `Total bruto: ${formatCurrency(summary.gross)}`,
    `Retención: -${formatCurrency(summary.retention)}`,
    `Líquido estimado: ${formatCurrency(summary.net)}`
  ].join("\n");
}

function copyCommissionTable() {
  copyText(buildCommissionTableText(), "Tabla de comisiones copiada.");
}

function readProcessFormRows() {
  return $$("#processGoalEditor .goal-row").map((row) => {
    const label = row.querySelector('[data-field="label"]')?.value.trim();
    const month = row.querySelector('[data-field="month"]')?.value;
    const goal = row.querySelector('[data-field="goal"]')?.value;
    return {
      id: row.dataset.goalId || uid(),
      label: label || labelForMonth(month),
      month: normalizeMonthValue(month) || getMonthKey(new Date()),
      goal: Math.max(0, Math.round(Number(goal || 0)))
    };
  }).sort((a, b) => a.month.localeCompare(b.month));
}

function nextMonthForProcess(rows) {
  if (!rows.length) return getMonthKey(new Date());
  const last = rows.reduce((latest, row) => row.month > latest ? row.month : latest, rows[0].month);
  return getMonthKey(addMonths(monthDate(last), 1));
}

function renderReports() {
  const data = getReportData(state.activeReport);
  const max = Math.max(1, ...data.map((item) => item.total));
  const total = data.reduce((sum, item) => sum + item.total, 0);
  const best = data.reduce((acc, item) => item.total > acc.total ? item : acc, { label: "-", total: 0 });
  const average = data.length ? total / data.length : 0;

  $("#reportSummary").innerHTML = `
    <div><span>Total</span><strong>${formatNumber.format(total)}</strong></div>
    <div><span>Mejor período</span><strong>${formatNumber.format(best.total)}</strong></div>
    <div><span>Promedio</span><strong>${average.toLocaleString("es-CL", { maximumFractionDigits: 1 })}</strong></div>
  `;

  const bars = $("#reportBars");
  if (!data.length) {
    bars.innerHTML = `<div class="empty-state">Sin información para mostrar.</div>`;
    return;
  }
  bars.innerHTML = data.map((item) => {
    const width = Math.round((item.total / max) * 100);
    return `
      <article class="bar-item">
        <header>
          <span>${item.label}</span>
          <small>${formatNumber.format(item.total)}</small>
        </header>
        <div class="bar-track"><span style="width:${width}%"></span></div>
      </article>
    `;
  }).join("");
}

function getReportData(type) {
  if (type === "weekly") return weeklyReport();
  if (type === "monthly") return monthlyReport();
  return dailyReport();
}

function dailyReport() {
  const today = startOfDay(new Date());
  const rows = [];
  for (let i = 13; i >= 0; i--) {
    const start = addDays(today, -i);
    const end = addDays(start, 1);
    rows.push({
      label: capitalize(dayFormatter.format(start)),
      total: sumRecords(recordsInRange(start, end))
    });
  }
  return rows;
}

function weeklyReport() {
  const current = startOfWeek(new Date());
  const rows = [];
  for (let i = 7; i >= 0; i--) {
    const start = addDays(current, -7 * i);
    const end = addDays(start, 7);
    rows.push({
      label: `${start.toLocaleDateString("es-CL", { day: "2-digit", month: "short" })} - ${addDays(end, -1).toLocaleDateString("es-CL", { day: "2-digit", month: "short" })}`,
      total: sumRecords(recordsInRange(start, end))
    });
  }
  return rows;
}

function monthlyReport() {
  const current = startOfMonth(new Date());
  const rows = [];
  for (let i = 11; i >= 0; i--) {
    const start = addMonths(current, -i);
    const end = addMonths(start, 1);
    rows.push({
      label: capitalize(monthYearFormatter.format(start)),
      total: sumRecords(recordsInRange(start, end))
    });
  }
  return rows;
}

function addRecord(quantity = 1, dateValue = getDateInputValue(new Date())) {
  const qty = Math.max(1, Number(quantity || 1));
  const record = { id: uid(), qty, createdAt: dateInputToIso(dateValue, new Date()) };
  state.records.push(record);
  saveState();
  render();

  const dateText = isTodayDateValue(dateValue) ? "" : ` para ${new Date(record.createdAt).toLocaleDateString("es-CL")}`;
  showSnackbar(`${qty === 1 ? "Matrícula agregada" : `${qty} matrículas agregadas`}${dateText}.`, "Deshacer", () => {
    state.records = state.records.filter((item) => item.id !== record.id);
    saveState();
    render();
  });
}

function editRecord(id) {
  const record = state.records.find((item) => item.id === id);
  if (!record) return;
  openEntryModal({ mode: "edit", record });
}

function openEntryModal({ mode = "add", record = null, quantity = 1 } = {}) {
  entryMode = mode;
  editingRecordId = record?.id || null;

  const modal = $("#entryModal");
  const title = $("#entryModalTitle");
  const qtyInput = $("#entryQtyInput");
  const dateInput = $("#entryDateInput");
  const saveButton = $("#saveEntryBtn");

  title.textContent = mode === "edit" ? "Editar registro" : "Agregar matrícula";
  qtyInput.value = Number(record?.qty || quantity || 1);
  dateInput.value = getDateInputValue(record?.createdAt ? new Date(record.createdAt) : new Date());
  saveButton.textContent = mode === "edit" ? "Guardar cambios" : "Guardar matrícula";

  modal.hidden = false;
  setTimeout(() => dateInput.focus(), 0);
}

function closeEntryModal() {
  const modal = $("#entryModal");
  if (modal) modal.hidden = true;
  entryMode = "add";
  editingRecordId = null;
}

function submitEntryForm(event) {
  event.preventDefault();
  const qty = Number($("#entryQtyInput").value);
  const dateValue = $("#entryDateInput").value;

  if (!Number.isFinite(qty) || qty < 1) {
    showSnackbar("Ingresa una cantidad válida mayor a 0.");
    return;
  }

  if (!dateValue) {
    showSnackbar("Selecciona una fecha válida.");
    return;
  }

  if (entryMode === "edit" && editingRecordId) {
    const record = state.records.find((item) => item.id === editingRecordId);
    if (!record) return closeEntryModal();
    record.qty = Math.round(qty);
    record.createdAt = dateInputToIso(dateValue, new Date(record.createdAt));
    saveState();
    render();
    closeEntryModal();
    showSnackbar("Registro actualizado.");
    return;
  }

  addRecord(Math.round(qty), dateValue);
  closeEntryModal();
}

function deleteRecord(id) {
  const record = state.records.find((item) => item.id === id);
  if (!record) return;
  lastDeleted = record;
  state.records = state.records.filter((item) => item.id !== id);
  saveState();
  render();
  showSnackbar("Registro eliminado.", "Restaurar", () => {
    if (!lastDeleted) return;
    state.records.push(lastDeleted);
    lastDeleted = null;
    saveState();
    render();
  });
}

function showSnackbar(message, actionLabel, action) {
  const snackbar = $("#snackbar");
  clearTimeout(snackbarTimer);
  snackbar.innerHTML = actionLabel ? `<span>${message}</span><button type="button">${actionLabel}</button>` : `<span>${message}</span>`;
  snackbar.classList.add("show");
  const button = snackbar.querySelector("button");
  if (button) {
    button.addEventListener("click", () => {
      action?.();
      snackbar.classList.remove("show");
    }, { once: true });
  }
  snackbarTimer = setTimeout(() => snackbar.classList.remove("show"), 3800);
}

function buildReportText() {
  const totals = getTotals();
  const now = new Date();
  const summary = getProcessSummary();
  const commissionSummary = getCommissionSummary(state.commissions?.selectedMonth || getMonthKey(new Date()));
  const currentCommission = commissionSummary.currentWeek?.tier || getSelectedCommissionTier();
  return [
    "Reporte Mis Matrículas",
    `Proceso: ${state.process?.name || "Sin proceso"}`,
    `Actualización: ${now.toLocaleDateString("es-CL")} ${timeFormatter.format(now)}`,
    "",
    `Hoy: ${formatNumber.format(totals.today)}`,
    `Semana: ${formatNumber.format(totals.week)}`,
    `Mes actual: ${formatNumber.format(totals.month)} de ${formatNumber.format(getCurrentMonthGoal())}`,
    `Proceso: ${formatNumber.format(summary.totalCompletion)} de ${formatNumber.format(summary.totalGoal)} (${formatSigned(summary.totalMissing)})`,
    `Comisión semana actual: ${currentCommission.name} | ${formatCurrency(currentCommission.amount)}`,
    `Comisión mensual estimada: bruto ${formatCurrency(commissionSummary.gross)} | retención -${formatCurrency(commissionSummary.retention)} | líquido ${formatCurrency(commissionSummary.net)}`,
    "",
    "Detalle mensual:",
    ...summary.rows.map((row) => `${row.label}: ${formatNumber.format(row.completion)} de ${formatNumber.format(row.goal)} | Falta: ${formatSigned(row.missing)}`),
    `TOTAL: ${formatNumber.format(summary.totalCompletion)} de ${formatNumber.format(summary.totalGoal)} | Falta: ${formatSigned(summary.totalMissing)}`
  ].join("\n");
}

function buildProcessTableText() {
  const summary = getProcessSummary();
  return [
    state.process?.name || "Meta individual",
    "Meta | Cumplimiento | ¿Cuánto falta?",
    ...summary.rows.map((row) => `${row.label}: ${formatNumber.format(row.goal)} | ${formatNumber.format(row.completion)} | ${formatSigned(row.missing)}`),
    `TOTAL: ${formatNumber.format(summary.totalGoal)} | ${formatNumber.format(summary.totalCompletion)} | ${formatSigned(summary.totalMissing)}`
  ].join("\n");
}

async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
    showSnackbar(successMessage);
  } catch {
    prompt("Copia el texto:", text);
  }
}

function copyReport() {
  copyText(buildReportText(), "Reporte copiado al portapapeles.");
}

function copyProcessTable() {
  copyText(buildProcessTableText(), "Tabla del proceso copiada.");
}

function exportCsv() {
  const rows = [["fecha", "hora", "cantidad"]];
  sortedRecords().reverse().forEach((record) => {
    const d = new Date(record.createdAt);
    rows.push([
      d.toLocaleDateString("es-CL"),
      timeFormatter.format(d),
      record.qty || 1
    ]);
  });
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
  downloadFile(csv, `mis-matriculas-${new Date().toISOString().slice(0, 10)}.csv`, "text/csv;charset=utf-8");
}

function exportJson() {
  downloadFile(JSON.stringify(state, null, 2), `respaldo-mis-matriculas-${new Date().toISOString().slice(0, 10)}.json`, "application/json");
}

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function importJson(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);
      if (!Array.isArray(imported.records)) throw new Error("Formato inválido");
      state = {
        ...clone(DEFAULT_STATE),
        ...imported,
        goals: { ...DEFAULT_STATE.goals, ...(imported.goals || {}) },
        process: normalizeProcess(imported.process || buildDefaultProcess()),
        commissions: normalizeCommissions(imported.commissions || buildDefaultCommissions())
      };
      saveState();
      render();
      showSnackbar("Respaldo importado correctamente.");
    } catch {
      showSnackbar("No se pudo importar el respaldo.");
    }
  };
  reader.readAsText(file);
}

function clearAll() {
  if (!confirm("¿Seguro que quieres reiniciar todos los registros? Esta acción no se puede deshacer.")) return;
  state.records = [];
  saveState();
  render();
  showSnackbar("Registros reiniciados.");
}

function activateView(viewName) {
  $$(".tab").forEach((item) => item.classList.toggle("active", item.dataset.view === viewName));
  $$(".view").forEach((view) => view.classList.remove("active"));
  const target = $(`#${viewName}View`);
  if (target) target.classList.add("active");
}

function bindEvents() {
  $("#addOneBtn").addEventListener("click", () => addRecord(1));
  $("#addManyBtn").addEventListener("click", () => openEntryModal({ mode: "add", quantity: 1 }));
  $("#entryForm").addEventListener("submit", submitEntryForm);
  $("#closeEntryModalBtn").addEventListener("click", closeEntryModal);
  $("#cancelEntryBtn").addEventListener("click", closeEntryModal);
  $("#entryModal").addEventListener("click", (event) => {
    if (event.target.id === "entryModal") closeEntryModal();
  });

  $("#themeToggle").addEventListener("click", () => {
    state.darkMode = !state.darkMode;
    saveState();
    render();
  });

  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", () => activateView(tab.dataset.view));
  });

  document.body.addEventListener("click", (event) => {
    const editId = event.target.closest("[data-edit]")?.dataset.edit;
    const deleteId = event.target.closest("[data-delete]")?.dataset.delete;
    const goView = event.target.closest("[data-go-view]")?.dataset.goView;
    const removeGoalId = event.target.closest("[data-remove-goal]")?.dataset.removeGoal;

    if (editId) editRecord(editId);
    if (deleteId) deleteRecord(deleteId);
    if (goView) activateView(goView);
    if (removeGoalId) {
      const rows = readProcessFormRows().filter((row) => row.id !== removeGoalId);
      state.process = {
        name: $("#processNameInput").value.trim() || state.process.name,
        monthlyGoals: rows
      };
      saveState();
      render();
      showSnackbar("Mes eliminado del proceso.");
    }
  });

  $$(".report-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.activeReport = tab.dataset.report;
      saveState();
      $$(".report-tab").forEach((item) => item.classList.remove("active"));
      tab.classList.add("active");
      renderReports();
    });
  });

  $("#goalsForm").addEventListener("submit", (event) => {
    event.preventDefault();
    state.goals = {
      ...state.goals,
      daily: Math.max(0, Number($("#dailyGoalInput").value || 0)),
      weekly: Math.max(0, Number($("#weeklyGoalInput").value || 0))
    };
    saveState();
    render();
    showSnackbar("Metas guardadas.");
  });

  $("#processForm").addEventListener("submit", (event) => {
    event.preventDefault();
    state.process = normalizeProcess({
      name: $("#processNameInput").value.trim() || "Meta individual",
      monthlyGoals: readProcessFormRows()
    });
    saveState();
    render();
    showSnackbar("Proceso guardado.");
  });

  $("#addProcessMonthBtn").addEventListener("click", () => {
    const rows = readProcessFormRows();
    const month = nextMonthForProcess(rows);
    rows.push({ id: uid(), label: labelForMonth(month), month, goal: 0 });
    state.process = normalizeProcess({
      name: $("#processNameInput").value.trim() || state.process.name,
      monthlyGoals: rows
    });
    saveState();
    render();
    showSnackbar("Mes agregado al proceso.");
  });

  $("#commissionsForm").addEventListener("submit", (event) => {
    event.preventDefault();
    state.commissions = readCommissionsForm();
    saveState();
    render();
    showSnackbar("Tramo de comisión guardado.");
  });

  document.body.addEventListener("change", (event) => {
    if (!event.target.matches('[data-week-tier], #commissionMonthInput, #retentionPctInput')) return;
    state.commissions = readCommissionsForm();
    saveState();
    render();
    showSnackbar(event.target.id === "commissionMonthInput" ? "Mes de comisión actualizado." : "Comisión actualizada.");
  });

  $("#copyReportBtn").addEventListener("click", copyReport);
  $("#copyProcessBtn").addEventListener("click", copyProcessTable);
  $("#copyCommissionBtn").addEventListener("click", copyCommissionTable);
  $("#exportCsvBtn").addEventListener("click", exportCsv);
  $("#exportJsonBtn").addEventListener("click", exportJson);
  $("#clearAllBtn").addEventListener("click", clearAll);
  $("#importJsonInput").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) importJson(file);
    event.target.value = "";
  });
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("service-worker.js").catch(() => {});
    });
  }
}

bindEvents();
render();
registerServiceWorker();
