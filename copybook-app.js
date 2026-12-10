const appState = {
  zhuyinReadingsByChar: new Map(),
  selectedReadingIndexByContext: new Map(),
  dataReady: false,
  additionalDataReady: false,
  additionalDataLoading: false,
  dataError: "",
  additionalDataError: "",
  lastSelection: "",
};

const {
  LINE_BREAK,
  contextKeyFor,
  isHanChar,
  layoutPracticeCells,
  parsePhoneticData,
  parsePracticeChars,
  parsePracticeText,
  parseZhuyin,
  readingSelectionFor,
  verticalPunctuationFor,
} = window.CopybookCore;

const PAGE = {
  widthMm: 210,
  heightMm: 297,
  padHorizontalMm: 13,
  padVerticalMm: 12,
  zhuyinColumnPx: 34,
  cellBorderPx: 1.2,
};
const PX_TO_MM = 25.4 / 96;

const dom = {
  textInput: document.querySelector("#textInput"),
  columnCount: document.querySelector("#columnCount"),
  rowCount: document.querySelector("#rowCount"),
  ignoreLineBreaksToggle: document.querySelector("#ignoreLineBreaksToggle"),
  ignorePunctuationToggle: document.querySelector("#ignorePunctuationToggle"),
  printButton: document.querySelector("#printButton"),
  authorLink: document.querySelector("#authorLink"),
  readingChoices: document.querySelector("#readingChoices"),
  readingDialog: document.querySelector("#readingDialog"),
  readingDialogTitle: document.querySelector("#readingDialogTitle"),
  aboutDialog: document.querySelector("#aboutDialog"),
  status: document.querySelector("#status"),
  sheetFit: document.querySelector("#sheetFit"),
};

function maxRowsPerPage(columns, showZhuyin) {
  const gridWidthMm = PAGE.widthMm - PAGE.padHorizontalMm * 2;
  const squareSideMm =
    gridWidthMm / columns - (showZhuyin ? PAGE.zhuyinColumnPx * PX_TO_MM : 0);
  const rowPitchMm = squareSideMm + PAGE.cellBorderPx * PX_TO_MM;
  const usableHeightMm = PAGE.heightMm - PAGE.padVerticalMm * 2;

  return Math.max(1, Math.floor(usableHeightMm / rowPitchMm));
}

function selectedValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
}

function trackEvent(eventName, eventParams = {}) {
  if (typeof window.gtag !== "function") return;

  window.gtag("event", eventName, eventParams);
}

function contextPartsFor(contextKey) {
  const [previousChar = "", selectedChar = "", nextChar = ""] =
    contextKey.split("|");

  return {
    previousChar,
    selectedChar,
    nextChar,
  };
}

function currentMissingPracticeChars(practiceChars) {
  const missingChars = new Set();

  if (!appState.dataReady) {
    return [];
  }

  for (const practiceChar of practiceChars) {
    if ((appState.zhuyinReadingsByChar.get(practiceChar) || []).length === 0) {
      missingChars.add(practiceChar);
    }
  }

  return Array.from(missingChars);
}

async function loadPhoneticData() {
  try {
    if (typeof window.PHONIC_TABLE_Z_4808 === "string") {
      appState.zhuyinReadingsByChar = parsePhoneticData(
        window.PHONIC_TABLE_Z_4808,
      );
      appState.dataReady = true;
      appState.dataError = "";
      return;
    }

    const response = await fetch("datas/phonic_table_Z_4808.txt");

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const text = await response.text();
    appState.zhuyinReadingsByChar = parsePhoneticData(text);
    appState.dataReady = true;
    appState.dataError = "";
  } catch (error) {
    appState.dataReady = false;
    appState.dataError = error instanceof Error ? error.message : "未知錯誤";
  }
}

function mergeReadings(readingsByChar) {
  for (const [char, readings] of readingsByChar) {
    if (!appState.zhuyinReadingsByChar.has(char)) {
      appState.zhuyinReadingsByChar.set(char, readings);
    }
  }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`無法載入 ${src}`));
    document.head.append(script);
  });
}

async function loadAdditionalPhoneticData() {
  if (appState.additionalDataReady || appState.additionalDataLoading) return;

  appState.additionalDataLoading = true;
  appState.additionalDataError = "";
  updateStatus(
    currentMissingPracticeChars(parsePracticeChars(dom.textInput.value)),
  );

  try {
    await loadScript("datas/phonic_table_Z_other.js");

    if (typeof window.PHONIC_TABLE_Z_OTHER !== "string") {
      throw new Error("缺少 PHONIC_TABLE_Z_OTHER");
    }

    mergeReadings(parsePhoneticData(window.PHONIC_TABLE_Z_OTHER));
    appState.additionalDataReady = true;
  } catch (error) {
    appState.additionalDataError =
      error instanceof Error ? error.message : "未知錯誤";
  } finally {
    appState.additionalDataLoading = false;
  }
}

function selectedReadingFor(char, contextKey) {
  const readings = appState.zhuyinReadingsByChar.get(char) || [];
  const selectedIndex =
    appState.selectedReadingIndexByContext.get(contextKey) || 0;

  return readingSelectionFor(readings, selectedIndex).reading;
}

function renderZhuyin(zhuyinContainer, reading) {
  zhuyinContainer.textContent = "";

  if (!reading) return;

  const { lead, body, tone } = parseZhuyin(reading);
  const zhuyinSyllable = document.createElement("ruby");
  zhuyinSyllable.className = "zhuyin-syllable";

  const zhuyinBody = document.createElement("span");
  zhuyinBody.className = "zhuyin-body";

  if (lead) {
    const lightToneMark = document.createElement("span");
    lightToneMark.className = "zhuyin-light-tone";
    lightToneMark.textContent = lead;
    zhuyinBody.append(lightToneMark);
  }

  zhuyinBody.append(document.createTextNode(body));
  zhuyinSyllable.append(zhuyinBody);

  if (tone) {
    const rpOpen = document.createElement("rp");
    rpOpen.textContent = "（";
    const rt = document.createElement("rt");
    rt.className = "zhuyin-tone";
    rt.textContent = tone;
    const rpClose = document.createElement("rp");
    rpClose.textContent = "）";
    zhuyinSyllable.append(rpOpen, rt, rpClose);
  }

  zhuyinContainer.append(zhuyinSyllable);
}

function updateReadingCells(contextKey, reading) {
  document.querySelectorAll(".cell").forEach((cell) => {
    if (cell.dataset.contextKey === contextKey) {
      renderZhuyin(cell.querySelector(".zhuyin"), reading);
    }
  });
}

function createZhuyinContainer(reading = "") {
  const zhuyin = document.createElement("span");
  zhuyin.className = "zhuyin";
  renderZhuyin(zhuyin, reading);

  return zhuyin;
}

function createPunctuationCell(char) {
  const cell = document.createElement("div");
  cell.className = "cell punctuation";

  const charNode = document.createElement("span");
  charNode.className = "char";
  charNode.textContent = verticalPunctuationFor(char);

  const square = createSquare();
  square.append(charNode);
  cell.append(square, createZhuyinContainer());
  return cell;
}

function createCell(char, contextKey, reading, isPolyphonic) {
  const cell = document.createElement("div");
  cell.className = "cell";
  cell.dataset.char = char;
  cell.dataset.contextKey = contextKey;

  if (isPolyphonic) {
    cell.classList.add("polyphonic");
    cell.tabIndex = 0;
    cell.title = "可選擇注音";
    cell.setAttribute("role", "button");
    cell.setAttribute("aria-label", `${char} 是多音字，可選擇注音`);
  }

  const charNode = document.createElement("span");
  charNode.className = "char";
  charNode.textContent = char;

  const square = createSquare();
  square.append(charNode);
  cell.append(square, createZhuyinContainer(reading));
  return cell;
}

function createPracticeCell() {
  const cell = document.createElement("div");
  cell.className = "cell";

  cell.append(createSquare(), createZhuyinContainer());
  return cell;
}

function createSquare() {
  const square = document.createElement("div");
  square.className = "square";
  addGuideLines(square);

  return square;
}

function addGuideLines(square) {
  const guideClassNames = [
    "guide center-v",
    "guide center-h",
    "guide diagonal-a",
    "guide diagonal-b",
  ];

  for (const className of guideClassNames) {
    const guide = document.createElement("span");
    guide.className = className;
    square.append(guide);
  }
}

// 載入失敗或查不到注音時以警示色顯示，讓精簡後的狀態列仍然醒目。
function setStatus(text, { warning = false } = {}) {
  dom.status.textContent = text;
  dom.status.classList.toggle("is-warning", warning);
}

function updateStatus(missingChars) {
  const polyphonicHint = "💡 點選多音字可依前後各 1 字上下文切換讀音。";

  if (appState.dataError) {
    setStatus(
      `注音資料載入失敗：${appState.dataError}。\n若直接用 file:// 開啟時失敗，請改用本機伺服器開啟。`,
      { warning: true },
    );
    return;
  }

  if (!appState.dataReady) {
    setStatus("正在載入注音資料...");
    return;
  }

  if (missingChars.length > 0) {
    if (appState.additionalDataLoading) {
      setStatus(`正在補載其餘注音資料：${missingChars.join("、")}。`);
      return;
    }

    if (appState.additionalDataError) {
      setStatus(
        `其餘注音資料載入失敗：${appState.additionalDataError}。\n查不到注音：${missingChars.join("、")}。\n${polyphonicHint}`,
        { warning: true },
      );
      return;
    }

    setStatus(`查不到注音：${missingChars.join("、")}。\n${polyphonicHint}`, {
      warning: true,
    });
    return;
  }

  setStatus(appState.lastSelection || polyphonicHint);
}

// 範圍與預設值以 HTML 欄位的 min、max、value 屬性為唯一來源。
function clampNumber(input, value = Number.parseInt(input.value, 10)) {
  const min = Number.parseInt(input.min, 10);
  const max = Number.parseInt(input.max, 10);
  const fallback = Number.parseInt(input.defaultValue, 10);

  return Math.max(min, Math.min(max, Number.isNaN(value) ? fallback : value));
}

function readRenderSettings() {
  const practiceTokens = parsePracticeText(dom.textInput.value, {
    ignoreLineBreaks: dom.ignoreLineBreaksToggle.checked,
    ignorePunctuation: dom.ignorePunctuationToggle.checked,
  });
  const fillMode = selectedValue("fill");

  return {
    practiceTokens,
    practiceChars: practiceTokens.filter((token) => token !== LINE_BREAK),
    columns: clampNumber(dom.columnCount),
    preferredRows: clampNumber(dom.rowCount),
    gridStyle: selectedValue("grid"),
    inkMode: selectedValue("ink"),
    zhuyinMode: selectedValue("zhuyin"),
    showZhuyin: selectedValue("zhuyin") !== "none",
    fillMode,
  };
}

function syncControlValues({ columns, preferredRows }) {
  if (document.activeElement !== dom.columnCount) {
    dom.columnCount.value = String(columns);
  }
  if (document.activeElement !== dom.rowCount) {
    dom.rowCount.value = String(preferredRows);
  }
}

function gridClassNameFor({ gridStyle, inkMode, zhuyinMode }) {
  return `grid ${gridStyle} ${inkMode} zhuyin-${zhuyinMode}`;
}

function buildCells(practiceChars, layoutCells, canPickReading) {
  return layoutCells.map((item) => {
    if (!item) return createPracticeCell();

    const { char, sourceIndex } = item;

    if (!isHanChar(char)) return createPunctuationCell(char);

    const contextKey = contextKeyFor(practiceChars, sourceIndex);
    const readings = appState.zhuyinReadingsByChar.get(char) || [];
    const reading = selectedReadingFor(char, contextKey);

    return createCell(
      char,
      contextKey,
      reading,
      canPickReading && readings.length > 1,
    );
  });
}

function renderPages({ cells, columns, totalRows, rowsPerPage, gridClassName }) {
  dom.sheetFit.textContent = "";

  for (let rowOffset = 0; rowOffset < totalRows; rowOffset += rowsPerPage) {
    const pageRows = Math.min(rowsPerPage, totalRows - rowOffset);
    const grid = document.createElement("div");
    grid.className = gridClassName;
    grid.style.setProperty("--grid-column-count", String(columns));
    grid.style.setProperty("--grid-row-count", String(pageRows));

    const start = rowOffset * columns;
    grid.append(...cells.slice(start, start + pageRows * columns));

    const sheet = document.createElement("article");
    sheet.className = "sheet";
    sheet.append(grid);
    dom.sheetFit.append(sheet);
  }
}

function render() {
  const settings = readRenderSettings();
  const {
    practiceTokens,
    practiceChars,
    columns,
    preferredRows,
    fillMode,
    showZhuyin,
    zhuyinMode,
  } = settings;
  const rowsPerPage = maxRowsPerPage(columns, showZhuyin);
  const { cells: layoutCells, totalRows } = layoutPracticeCells(
    practiceTokens,
    {
      columns,
      preferredRows,
      rowsPerPage,
      fillMode,
    },
  );
  // 只有顯示注音時才能選音；留白與不顯示模式看不到讀音，選了也沒有效果。
  const cells = buildCells(practiceChars, layoutCells, zhuyinMode === "show");

  syncControlValues(settings);
  renderPages({
    cells,
    columns,
    totalRows,
    rowsPerPage,
    gridClassName: gridClassNameFor(settings),
  });
  const missingChars = currentMissingPracticeChars(
    practiceChars.filter(isHanChar),
  );
  updateStatus(missingChars);

  if (
    missingChars.length > 0 &&
    !appState.additionalDataReady &&
    !appState.additionalDataLoading &&
    !appState.additionalDataError
  ) {
    loadAdditionalPhoneticData().then(render);
  }
}

let scheduledRenderFrame = 0;

// 以 requestAnimationFrame 合併同一幀內的多次 render 請求，只實際渲染一次。
function scheduleRender() {
  if (scheduledRenderFrame) return;

  scheduledRenderFrame = requestAnimationFrame(() => {
    scheduledRenderFrame = 0;
    render();
  });
}

function bindEvents() {
  const numberInputs = [dom.columnCount, dom.rowCount];
  const choiceControls = [
    dom.ignoreLineBreaksToggle,
    dom.ignorePunctuationToggle,
    ...document.querySelectorAll(
      'input[name="grid"], input[name="ink"], input[name="fill"], input[name="zhuyin"]',
    ),
  ];

  dom.textInput.addEventListener("input", () => {
    appState.lastSelection = "";
    // 輸入變更代表可能需要新的罕用字，清掉先前失敗旗標以允許下次重試補載。
    appState.additionalDataError = "";
    scheduleRender();
  });

  for (const numberInput of numberInputs) {
    numberInput.addEventListener("input", scheduleRender);
    numberInput.addEventListener("change", scheduleRender);
  }

  for (const control of choiceControls) {
    control.addEventListener("change", scheduleRender);
  }

  dom.printButton.addEventListener("click", () => {
    const settings = readRenderSettings();

    trackEvent("print_button_click", {
      grid_style: settings.gridStyle,
      font_style: settings.inkMode,
      zhuyin_mode: settings.zhuyinMode,
      fill_page: settings.fillMode,
      ignore_line_breaks: dom.ignoreLineBreaksToggle.checked,
      ignore_punctuation: dom.ignorePunctuationToggle.checked,
    });

    window.print();
  });
  dom.authorLink.addEventListener("click", () => {
    trackEvent("author_link_click", {
      link_url: dom.authorLink.href,
    });
  });
  bindStepperButtons();
  bindDialogs();
  dom.sheetFit.addEventListener("click", handleGridClick);
  dom.sheetFit.addEventListener("keydown", handleGridKeydown);
  dom.readingChoices.addEventListener("click", handleReadingChoiceClick);
}

// − ＋ 按鈕在欄位範圍內加減，再觸發 input 事件，沿用欄位既有的重新渲染流程。
function bindStepperButtons() {
  document.querySelectorAll("[data-step-target]").forEach((button) => {
    const input = document.getElementById(button.dataset.stepTarget);
    const step = Number.parseInt(button.dataset.step, 10);

    button.addEventListener("click", () => {
      input.value = String(clampNumber(input, clampNumber(input) + step));
      input.dispatchEvent(new Event("input"));
    });
  });
}

function bindDialogs() {
  document.querySelectorAll("[data-open-about]").forEach((button) => {
    button.addEventListener("click", () => dom.aboutDialog.showModal());
  });

  // 所有視窗點擊背景時都關閉；視窗本身沒有 padding，點到 dialog 元素就是點到背景。
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });
}

function handleGridClick(event) {
  const cell = event.target.closest(".cell.polyphonic");

  if (!cell) return;

  openReadingDialog(cell);
}

function handleGridKeydown(event) {
  if (event.key !== "Enter" && event.key !== " ") return;

  const cell = event.target.closest(".cell.polyphonic");

  if (!cell) return;

  event.preventDefault();
  openReadingDialog(cell);
}

function openReadingDialog(cell) {
  const char = cell.dataset.char;
  const contextKey = cell.dataset.contextKey;
  const readings = appState.zhuyinReadingsByChar.get(char) || [];

  if (!char || !contextKey || readings.length < 2) return;

  const selectedIndex =
    appState.selectedReadingIndexByContext.get(contextKey) || 0;

  dom.readingDialog.dataset.char = char;
  dom.readingDialog.dataset.contextKey = contextKey;
  dom.readingDialogTitle.textContent = `選擇「${char}」的注音`;
  renderReadingChoices(readings, selectedIndex);

  if (typeof dom.readingDialog.showModal === "function") {
    dom.readingDialog.showModal();
  }
}

function renderReadingChoices(readings, selectedIndex) {
  dom.readingChoices.textContent = "";

  readings.forEach((reading, index) => {
    const button = document.createElement("button");
    button.className = "reading-choice";
    button.type = "button";
    button.dataset.readingIndex = String(index);
    button.setAttribute("aria-pressed", String(index === selectedIndex));

    const readingLabel = document.createElement("span");
    readingLabel.textContent = reading;

    const indexLabel = document.createElement("span");
    indexLabel.className = "reading-choice__index";
    indexLabel.textContent = index === selectedIndex ? "目前" : `選項 ${index + 1}`;

    button.append(readingLabel, indexLabel);
    dom.readingChoices.append(button);
  });
}

function handleReadingChoiceClick(event) {
  const button = event.target.closest(".reading-choice");

  if (!button) return;

  const char = dom.readingDialog.dataset.char;
  const contextKey = dom.readingDialog.dataset.contextKey;
  const readings = appState.zhuyinReadingsByChar.get(char) || [];
  const requestedIndex = Number.parseInt(button.dataset.readingIndex, 10);
  const { index, reading } = readingSelectionFor(readings, requestedIndex);

  if (!char || !contextKey || readings.length < 2) return;

  const { previousChar, selectedChar, nextChar } = contextPartsFor(contextKey);

  trackEvent("reading_choice_click", {
    char: selectedChar || char,
    previous_char: previousChar,
    next_char: nextChar,
    reading,
    reading_index: index,
  });

  appState.selectedReadingIndexByContext.set(contextKey, index);
  appState.lastSelection =
    `「${char}」已切換為 ${reading}。\n相同前後各 1 字上下文的格子會同步更新。`;
  updateReadingCells(contextKey, reading);
  updateStatus(
    currentMissingPracticeChars(parsePracticeChars(dom.textInput.value)),
  );
  dom.readingDialog.close();
}

bindEvents();
render();
loadPhoneticData().then(render);
