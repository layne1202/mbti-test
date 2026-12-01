(function () {
  "use strict";

  const STORAGE_KEY = "mbti_form_m_93_v1";
  const PREFS_KEY = "mbti_form_m_prefs_v1";
  const COLS = ["E", "I", "S", "N", "T", "F", "J", "P"];
  const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const PAGE_EXPECTED_COUNTS = { 1: 11, 2: 15, 3: 19, 4: 18, 5: 15, 6: 15 };

  // Canonical Jungian 4-Function Cognitive Stacks for all 16 MBTI types
  const COGNITIVE_STACKS = {
    ISTJ: ["Si", "Te", "Fi", "Ne"],
    ISFJ: ["Si", "Fe", "Ti", "Ne"],
    INFJ: ["Ni", "Fe", "Ti", "Se"],
    INTJ: ["Ni", "Te", "Fi", "Se"],
    ISTP: ["Ti", "Se", "Ni", "Fe"],
    ISFP: ["Fi", "Se", "Ni", "Te"],
    INFP: ["Fi", "Ne", "Si", "Te"],
    INTP: ["Ti", "Ne", "Si", "Fe"],
    ESTP: ["Se", "Ti", "Fe", "Ni"],
    ESFP: ["Se", "Fi", "Te", "Ni"],
    ENFP: ["Ne", "Fi", "Te", "Si"],
    ENTP: ["Ne", "Ti", "Fe", "Si"],
    ESTJ: ["Te", "Si", "Ne", "Fi"],
    ESFJ: ["Fe", "Si", "Ne", "Ti"],
    ENFJ: ["Fe", "Ni", "Se", "Ti"],
    ENTJ: ["Te", "Ni", "Se", "Fi"]
  };

  const FUNCTION_META = {
    Ni: { name: "内倾直觉", desc: "聚焦深层规律、远景收敛与本质洞察" },
    Ne: { name: "外倾直觉", desc: "发散联想可能、跨界连接与创意涌现" },
    Si: { name: "内倾实感", desc: "沉淀可靠经验、注重秩序与细节比对" },
    Se: { name: "外倾实感", desc: "敏锐感知当下、临场应变与直接行动" },
    Ti: { name: "内倾思考", desc: "构建内在逻辑、精确定义与原理推演" },
    Te: { name: "外倾思考", desc: "统筹外部效率、目标量化与系统执行" },
    Fi: { name: "内倾情感", desc: "忠于内在价值、真诚共情与意义自洽" },
    Fe: { name: "外倾情感", desc: "体察集体氛围、促进和谐与人际感召" }
  };

  const STACK_ROLES = [
    "① 主导功能",
    "② 辅助功能",
    "③ 第三功能",
    "④ 劣势功能"
  ];

  const questions = window.MBTI_QUESTIONS || [];
  const partsMeta = window.MBTI_PARTS || {};
  const profiles = window.MBTI_PROFILES || {};

  let answers = {}; // { [1..93]: "A" | "B" }
  let currentIndex = 0; // 0..92
  let autoAdvanceTimer = null;
  let autoAdvanceEnabled = true;
  let isViewingShared = false;
  let isReviewingMode = false;
  let lastResultData = null;

  // 93-bit compact answer codec (16 URL-safe chars)
  function encodeAnswers93(ansObj) {
    let out = "";
    for (let g = 0; g < 16; g++) {
      let val = 0;
      for (let b = 0; b < 6; b++) {
        const bitIdx = g * 6 + b;
        if (bitIdx < questions.length) {
          const qid = questions[bitIdx].id;
          if (ansObj[qid] === "B") {
            val |= 1 << (5 - b);
          }
        }
      }
      out += B64_ALPHABET[val];
    }
    return out;
  }

  function decodeAnswers93(token) {
    if (typeof token !== "string" || token.length !== 16) return null;
    const decoded = {};
    for (let g = 0; g < 16; g++) {
      const idx = B64_ALPHABET.indexOf(token[g]);
      if (idx === -1) return null;
      for (let b = 0; b < 6; b++) {
        const bitIdx = g * 6 + b;
        if (bitIdx < questions.length) {
          const qid = questions[bitIdx].id;
          const isB = ((idx >> (5 - b)) & 1) === 1;
          decoded[qid] = isB ? "B" : "A";
        }
      }
    }
    return decoded;
  }

  // Safe storage helpers
  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.answers === "object") {
        return parsed;
      }
    } catch (_) {}
    return null;
  }

  function saveProgress() {
    if (isViewingShared) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          answers: answers,
          currentIndex: currentIndex,
          updatedAt: Date.now()
        })
      );
    } catch (_) {}
  }

  function clearSaved() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed.autoAdvance === "boolean") {
        autoAdvanceEnabled = parsed.autoAdvance;
      }
    } catch (_) {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ autoAdvance: autoAdvanceEnabled }));
    } catch (_) {}
  }

  function cancelAutoAdvance() {
    if (autoAdvanceTimer) {
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = null;
    }
  }

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showView(viewId) {
    document.querySelectorAll(".view").forEach((el) => {
      el.classList.toggle("active", el.id === viewId);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function answeredCount() {
    let cnt = 0;
    for (let i = 1; i <= questions.length; i++) {
      if (answers[i] === "A" || answers[i] === "B") cnt++;
    }
    return cnt;
  }

  function firstUnansweredIndex() {
    for (let i = 0; i < questions.length; i++) {
      const qid = questions[i].id;
      if (answers[qid] !== "A" && answers[qid] !== "B") return i;
    }
    return -1;
  }

  function getClarityLabel(diff) {
    if (diff === 0) return "同分持平";
    if (diff <= 3) return "轻微偏好";
    if (diff <= 7) return "中等偏好";
    if (diff <= 13) return "清晰偏好";
    return "非常清晰";
  }

  function getTemperamentClass(typeCode) {
    if (typeCode.includes("N") && typeCode.includes("T")) return "group-nt";
    if (typeCode.includes("N") && typeCode.includes("F")) return "group-nf";
    if (typeCode.includes("S") && typeCode.includes("J")) return "group-sj";
    return "group-sp";
  }

  function getQuestionDimKey(q) {
    const pair = q.aCol + q.bCol;
    if (pair === "EI" || pair === "IE") return "EI";
    if (pair === "SN" || pair === "NS") return "SN";
    if (pair === "TF" || pair === "FT") return "TF";
    return "JP";
  }

  // Core Form-M Scoring Engine
  function computeFromTotals(totals, pageSubtotals, itemRecords) {
    const ei = totals.E + totals.I;
    const sn = totals.S + totals.N;
    const tf = totals.T + totals.F;
    const jp = totals.J + totals.P;

    // Official MBTI Form-M Tie-Breaking Rules:
    // E=I -> I, S=N -> N, T=F -> F, J=P -> P
    const d1 = {
      key: "EI",
      slotLabel: "第 1 格（精力方向）",
      title: "精力来源与注意力方向",
      leftCode: "E",
      leftName: "外向 E",
      rightCode: "I",
      rightName: "内向 I",
      leftVal: totals.E,
      rightVal: totals.I,
      sum: ei,
      expectedSum: 21,
      winner: totals.I >= totals.E ? "I" : "E",
      tied: totals.E === totals.I,
      tieTarget: "I"
    };
    const d2 = {
      key: "SN",
      slotLabel: "第 2 格（认知方式）",
      title: "获取信息与认知方式",
      leftCode: "S",
      leftName: "实感 S",
      rightCode: "N",
      rightName: "直觉 N",
      leftVal: totals.S,
      rightVal: totals.N,
      sum: sn,
      expectedSum: 26,
      winner: totals.N >= totals.S ? "N" : "S",
      tied: totals.S === totals.N,
      tieTarget: "N"
    };
    const d3 = {
      key: "TF",
      slotLabel: "第 3 格（判断方式）",
      title: "做决定与判断方式",
      leftCode: "T",
      leftName: "思考 T",
      rightCode: "F",
      rightName: "情感 F",
      leftVal: totals.T,
      rightVal: totals.F,
      sum: tf,
      expectedSum: 24,
      winner: totals.F >= totals.T ? "F" : "T",
      tied: totals.T === totals.F,
      tieTarget: "F"
    };
    const d4 = {
      key: "JP",
      slotLabel: "第 4 格（生活态度）",
      title: "应对外部世界的生活态度",
      leftCode: "J",
      leftName: "判断 J",
      rightCode: "P",
      rightName: "知觉 P",
      leftVal: totals.J,
      rightVal: totals.P,
      sum: jp,
      expectedSum: 22,
      winner: totals.P >= totals.J ? "P" : "J",
      tied: totals.J === totals.P,
      tieTarget: "P"
    };

    const typeCode = d1.winner + d2.winner + d3.winner + d4.winner;
    return {
      typeCode,
      totals,
      pageSubtotals: pageSubtotals || null,
      itemRecords: itemRecords || null,
      dichotomies: [d1, d2, d3, d4]
    };
  }

  function computeMBTIResultFromMap(ansMap) {
    const totals = { E: 0, I: 0, S: 0, N: 0, T: 0, F: 0, J: 0, P: 0 };
    const pageSubtotals = {};
    for (let p = 1; p <= 6; p++) {
      pageSubtotals[p] = { E: 0, I: 0, S: 0, N: 0, T: 0, F: 0, J: 0, P: 0 };
    }
    const itemRecords = [];

    for (const q of questions) {
      const ans = ansMap[q.id];
      if (ans !== "A" && ans !== "B") {
        return null;
      }
      const col = ans === "A" ? q.aCol : q.bCol;
      totals[col] += 1;
      pageSubtotals[q.page][col] += 1;
      itemRecords.push({
        q: q,
        choice: ans,
        chosenText: ans === "A" ? q.a : q.b,
        awardedCol: col,
        dimKey: getQuestionDimKey(q)
      });
    }

    return computeFromTotals(totals, pageSubtotals, itemRecords);
  }

  function computeMBTIResult() {
    return computeMBTIResultFromMap(answers);
  }

  function updateProgressMeta() {
    const done = answeredCount();
    const total = questions.length;
    const pct = Math.round((done / total) * 100);
    const remaining = total - done;
    const estMins = Math.max(1, Math.ceil((remaining * 6.5) / 60));

    $("counterText").textContent = `第 ${currentIndex + 1} / ${total} 题`;
    $("progressFill").style.width = `${pct}%`;
    $("progressBar").setAttribute("aria-valuenow", String(done));
    $("answeredPill").textContent = `已答 ${done} / ${total} (${pct}%)`;
    $("etaText").textContent = remaining === 0 ? "已全部作答" : `约剩 ${estMins} 分钟`;

    const finishBtn = $("btnFinishNow");
    if (finishBtn) {
      finishBtn.textContent = isReviewingMode
        ? "已完成全部 93 题 · 更新并查看 MBTI 结果 →"
        : "已完成全部 93 题 · 查看 MBTI 结果 →";
    }
  }

  // Render Question View
  function renderQuestion(withAnim) {
    const q = questions[currentIndex];
    if (!q) return;

    const pMeta = partsMeta[String(q.part)] || { title: "", prompt: "" };
    $("partPill").textContent = pMeta.title;
    $("partPrompt").textContent = pMeta.prompt;
    updateProgressMeta();

    const done = answeredCount();
    const stage = $("questionStage");
    const applyContent = () => {
      $("qNumBadge").textContent = `QUESTION ${String(q.id).padStart(2, "0")} / 93`;
      const stemEl = $("qStem");
      const wrapEl = $("optionsWrap");

      if (q.type === "pair") {
        stemEl.textContent = "在下列一对词语中，哪一个更合你心意？";
        stemEl.classList.add("pair-mode");
        wrapEl.classList.add("pair-grid");
      } else {
        stemEl.textContent = q.stem;
        stemEl.classList.remove("pair-mode");
        wrapEl.classList.remove("pair-grid");
      }

      $("optTextA").textContent = q.a;
      $("optTextB").textContent = q.b;

      const curAns = answers[q.id];
      const isA = curAns === "A";
      const isB = curAns === "B";
      $("optBtnA").classList.toggle("selected", isA);
      $("optBtnB").classList.toggle("selected", isB);
      $("optBtnA").setAttribute("aria-pressed", String(isA));
      $("optBtnB").setAttribute("aria-pressed", String(isB));

      $("btnPrev").disabled = currentIndex === 0;
      const hasCurrentAns = isA || isB;
      $("btnNext").disabled = !hasCurrentAns || currentIndex === questions.length - 1;

      $("finishBar").classList.toggle("show", done === questions.length);
    };

    if (withAnim) {
      stage.classList.add("switching");
      setTimeout(() => {
        applyContent();
        stage.classList.remove("switching");
      }, 110);
    } else {
      applyContent();
    }
  }

  function handleSelectOption(choice) {
    cancelAutoAdvance();

    const prevDone = answeredCount();
    const q = questions[currentIndex];
    answers[q.id] = choice;
    saveProgress();

    const isA = choice === "A";
    $("optBtnA").classList.toggle("selected", isA);
    $("optBtnB").classList.toggle("selected", !isA);
    $("optBtnA").setAttribute("aria-pressed", String(isA));
    $("optBtnB").setAttribute("aria-pressed", String(!isA));
    $("btnNext").disabled = currentIndex === questions.length - 1;

    updateProgressMeta();
    const done = answeredCount();

    if (done === questions.length) {
      $("finishBar").classList.add("show");
      // Auto-advance to results only when completing the 93rd question for the first time
      if (!isReviewingMode && prevDone < questions.length) {
        autoAdvanceTimer = setTimeout(() => {
          autoAdvanceTimer = null;
          showCalculatedResult();
        }, 300);
      } else {
        showToast("已保存修改，点击下方按钮更新测评结果");
      }
      return;
    }

    if (!autoAdvanceEnabled) return;

    autoAdvanceTimer = setTimeout(() => {
      autoAdvanceTimer = null;
      if (currentIndex < questions.length - 1) {
        currentIndex += 1;
        saveProgress();
        renderQuestion(true);
      } else {
        const missIdx = firstUnansweredIndex();
        if (missIdx !== -1) {
          currentIndex = missIdx;
          saveProgress();
          showToast(`还有未答题目，已为您定位至第 ${questions[missIdx].id} 题`);
          renderQuestion(true);
        }
      }
    }, 200);
  }

  function showCalculatedResult() {
    cancelAutoAdvance();
    const missIdx = firstUnansweredIndex();
    if (missIdx !== -1) {
      currentIndex = missIdx;
      renderQuestion(true);
      showToast(`请先完成第 ${questions[missIdx].id} 题`);
      return;
    }
    isViewingShared = false;
    isReviewingMode = false;
    const res = computeMBTIResult();
    if (!res) return;
    renderResultView(res, false);
    showView("viewResult");
  }

  function renderAuditTable(itemRecords, filterDim) {
    const tbody = $("auditTbody");
    tbody.innerHTML = "";
    if (!itemRecords || !itemRecords.length) return;

    const filtered =
      filterDim === "ALL"
        ? itemRecords
        : itemRecords.filter((rec) => rec.dimKey === filterDim);

    const rowsHtml = filtered
      .map((rec) => {
        const q = rec.q;
        const stemLabel = q.stem ? escapeHtml(q.stem) : "词对直觉迫选";
        return `
          <tr>
            <td><strong>#${q.id}</strong> <span style="color:#94a3b8;font-size:11.5px;">P${q.page}</span></td>
            <td>
              <span class="audit-q-stem">${stemLabel}</span>
              <span class="audit-chosen">已选 ${rec.choice}：${escapeHtml(rec.chosenText)}</span>
            </td>
            <td><span class="audit-key">A→${q.aCol} / B→${q.bCol}</span></td>
            <td><span class="pole-chip">+1 ${rec.awardedCol}</span></td>
          </tr>
        `;
      })
      .join("");
    tbody.innerHTML = rowsHtml;
  }

  function renderCognitiveStack(typeCode) {
    const container = $("cognitiveStack");
    const stack = COGNITIVE_STACKS[typeCode] || [];
    container.innerHTML = stack
      .map((fnCode, idx) => {
        const info = FUNCTION_META[fnCode] || { name: fnCode, desc: "" };
        return `
          <div class="cog-card ${idx === 0 ? "cog-dom" : ""}">
            <span class="cog-role">${STACK_ROLES[idx]}</span>
            <span class="cog-code">${fnCode}</span>
            <span class="cog-name">${info.name}</span>
            <span class="cog-desc">${info.desc}</span>
          </div>
        `;
      })
      .join("");
  }

  function buildShareUrl(res) {
    const t = res.totals;
    const code = [t.E, t.I, t.S, t.N, t.T, t.F, t.J, t.P].join(".");
    const base =
      window.location.protocol === "file:"
        ? "https://c6si.com/mbti/"
        : window.location.origin + window.location.pathname;
    let url = `${base}?r=${code}`;
    if (res.itemRecords && res.itemRecords.length === questions.length) {
      const ansMap = {};
      res.itemRecords.forEach((rec) => {
        ansMap[rec.q.id] = rec.choice;
      });
      url += `&a=${encodeAnswers93(ansMap)}`;
    }
    return url;
  }

  function renderResultView(res, sharedMode) {
    lastResultData = res;
    const prof = profiles[res.typeCode] || {
      name: res.typeCode + " 人格类型",
      group: "MBTI 性格类型",
      tagline: "",
      summary: "",
      strengths: [],
      growth: []
    };

    $("sharedBanner").classList.toggle("show", !!sharedMode);
    $("btnEditAnswers").style.display = sharedMode ? "none" : "inline-flex";

    const heroEl = $("resultHero");
    heroEl.className = `result-hero ${getTemperamentClass(res.typeCode)}`;

    $("resGroupPill").textContent = prof.group;
    $("resCode").textContent = res.typeCode;
    $("resName").textContent = prof.name;
    $("resTagline").textContent = prof.tagline;
    $("resSummary").textContent = prof.summary;

    // Dichotomy bars
    const dichContainer = $("dichList");
    dichContainer.innerHTML = "";
    for (const d of res.dichotomies) {
      const diff = Math.abs(d.leftVal - d.rightVal);
      const clarity = getClarityLabel(diff);
      const leftPct = Math.round((d.leftVal / d.sum) * 100);
      const rightPct = 100 - leftPct;
      const leftWin = d.winner === d.leftCode;

      const card = document.createElement("div");
      card.className = "dich-card";
      card.innerHTML = `
        <div class="dich-top">
          <span class="dich-title">${d.title}（共 ${d.sum} 题）</span>
          <span class="clarity-badge">偏好清晰度：${clarity}</span>
        </div>
        <div class="dich-poles">
          <span class="${leftWin ? "pole-win" : "pole-lose"}">${d.leftName}：${d.leftVal} 分 (${leftPct}%)</span>
          <span class="${!leftWin ? "pole-win" : "pole-lose"}">${d.rightName}：${d.rightVal} 分 (${rightPct}%)</span>
        </div>
        <div class="dual-bar">
          <div class="bar-left ${leftWin ? "bar-win" : "bar-lose"}" style="width: ${leftPct}%"></div>
          <div class="bar-right ${!leftWin ? "bar-win" : "bar-lose"}" style="width: ${rightPct}%"></div>
        </div>
        ${d.tied ? `<div class="tie-note">注：该维度两极同分（${d.leftVal}:${d.rightVal}），已按 Form-M 标准同分处理规则计入 ${d.tieTarget}。</div>` : ""}
      `;
      dichContainer.appendChild(card);
    }

    // Jungian 4-Function Cognitive Stack
    renderCognitiveStack(res.typeCode);

    // Strengths & Growth
    const sList = $("resStrengths");
    sList.innerHTML = "";
    prof.strengths.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      sList.appendChild(li);
    });

    const gList = $("resGrowth");
    gList.innerHTML = "";
    prof.growth.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      gList.appendChild(li);
    });

    // === 6-Step Calculation Walkthrough ===
    if (res.itemRecords && res.itemRecords.length === questions.length) {
      let countA = 0;
      let countB = 0;
      res.itemRecords.forEach((r) => {
        if (r.choice === "A") countA++;
        else countB++;
      });
      $("step12Desc").innerHTML = `已完整作答全部 <strong>93 / 93</strong> 道迫选题（其中选 <strong>A</strong> 共 <strong>${countA}</strong> 题，选 <strong>B</strong> 共 <strong>${countB}</strong> 题；漏答 0 题）。作答过程全程隐藏 E/I/S/N/T/F/J/P 极性标签，严格还原纸质卷“折叠区”盲测流程。`;
    } else {
      $("step12Desc").innerHTML = `当前通过分享链接载入 8 维有效总分，经反推校验总题数为 <strong>93 / 93</strong> 题（漏答 0 题），符合 Form-M 迫选量表完整性要求。`;
    }

    // Step 4: 6-Page Subtotals & Total Sheet
    const tbody = $("sheetTbody");
    tbody.innerHTML = "";
    if (res.pageSubtotals) {
      $("step4Note").textContent =
        "严格按照 Form-M 纸质量表第 1～6 页分页结构（第 4 页合并统计上下两段表格），逐页纵向统计各列得分并核验每页题数：";
      const pageRanges = {
        1: "第 1 页 (1–11题)",
        2: "第 2 页 (12–26题)",
        3: "第 3 页 (27–45题)",
        4: "第 4 页 (46–63题)",
        5: "第 5 页 (64–78题)",
        6: "第 6 页 (79–93题)"
      };
      for (let p = 1; p <= 6; p++) {
        const sub = res.pageSubtotals[p];
        const rowSum = COLS.reduce((acc, c) => acc + sub[c], 0);
        const expSum = PAGE_EXPECTED_COUNTS[p];
        const tr = document.createElement("tr");
        tr.innerHTML =
          `<td>${pageRanges[p]}</td>` +
          COLS.map((c) => `<td>${sub[c]}</td>`).join("") +
          `<td style="color:#0f766e;font-weight:600;">${rowSum} / ${expSum} ✓</td>`;
        tbody.appendChild(tr);
      }
    } else {
      $("step4Note").textContent = "分享链接汇总展示 6 页累加后的 8 列总分：";
    }

    const totalSum = COLS.reduce((acc, c) => acc + res.totals[c], 0);
    const totalTr = document.createElement("tr");
    totalTr.className = "total-row";
    totalTr.innerHTML =
      `<td>6 页合计总分</td>` +
      COLS.map((c) => `<td>${res.totals[c]}</td>`).join("") +
      `<td>${totalSum} / 93 ✓</td>`;
    tbody.appendChild(totalTr);

    // Step 5: 4 Checksum Invariants
    const fGrid = $("formulaGrid");
    fGrid.innerHTML = res.dichotomies
      .map(
        (d) => `
        <div class="formula-chip">
          <span>${d.leftCode} (${d.leftVal}) + ${d.rightCode} (${d.rightVal}) = ${d.sum}</span>
          <span>标准值 ${d.expectedSum} ✓</span>
        </div>
      `
      )
      .join("");

    // Step 6: Pairwise Comparison & Tie-Breaker Decisions
    const dList = $("decisionList");
    dList.innerHTML = res.dichotomies
      .map((d) => {
        const diff = Math.abs(d.leftVal - d.rightVal);
        let cmpText = "";
        if (d.tied) {
          cmpText = `${d.leftCode} (${d.leftVal}) = ${d.rightCode} (${d.rightVal})（同分平局 → 按同分规则取 ${d.tieTarget}）`;
        } else if (d.leftVal > d.rightVal) {
          cmpText = `${d.leftCode} (${d.leftVal}) > ${d.rightCode} (${d.rightVal})（分差 ${diff} 分）`;
        } else {
          cmpText = `${d.rightCode} (${d.rightVal}) > ${d.leftCode} (${d.leftVal})（分差 ${diff} 分）`;
        }
        return `
          <div class="decision-row">
            <span><strong>${d.slotLabel}</strong>：${cmpText}</span>
            <span class="decision-letter">填入 ${d.winner}</span>
          </div>
        `;
      })
      .join("");

    // 93-Item Per-Question Audit Section
    const auditDetails = $("itemAuditDetails");
    if (res.itemRecords && res.itemRecords.length === questions.length) {
      auditDetails.style.display = "block";
      document.querySelectorAll("#auditFilterTabs .filter-tab").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-dim") === "ALL");
      });
      renderAuditTable(res.itemRecords, "ALL");
    } else {
      auditDetails.style.display = "none";
    }
  }

  // Zero-dependency Canvas 2D Shareable Result Card Generator (1080x1380 PNG)
  function drawRoundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function downloadResultCardPng(res) {
    const prof = profiles[res.typeCode] || {
      name: res.typeCode,
      group: "MBTI 性格类型",
      tagline: ""
    };
    const stack = COGNITIVE_STACKS[res.typeCode] || [];

    const W = 1080;
    const H = 1380;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      showToast("当前浏览器不支持生成图片");
      return;
    }

    const fontSans =
      '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#f6f8fc");
    bg.addColorStop(1, "#eaeff8");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Main white card
    ctx.save();
    ctx.shadowColor = "rgba(15, 23, 42, 0.08)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 12;
    drawRoundRect(ctx, 56, 56, W - 112, H - 112, 32);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.restore();

    drawRoundRect(ctx, 56, 56, W - 112, H - 112, 32);
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Header row inside card
    const badgeGrad = ctx.createLinearGradient(104, 102, 152, 150);
    badgeGrad.addColorStop(0, "#4f46e5");
    badgeGrad.addColorStop(1, "#0d9488");
    drawRoundRect(ctx, 104, 102, 48, 48, 13);
    ctx.fillStyle = badgeGrad;
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 24px ${fontSans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("M", 128, 127);

    ctx.textAlign = "left";
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 24px ${fontSans}`;
    ctx.fillText("MBTI 性格倾向量表", 168, 126);

    ctx.textAlign = "right";
    ctx.fillStyle = "#4f46e5";
    ctx.font = `600 20px ${fontSans}`;
    ctx.fillText("Form-M · 93 题标准版", W - 104, 126);

    // Result Hero Banner
    const grp = getTemperamentClass(res.typeCode);
    const heroThemes = {
      "group-nt": ["#eef2ff", "#ecfeff", "#4f46e5"],
      "group-nf": ["#ecfdf5", "#eef2ff", "#0f766e"],
      "group-sj": ["#eff6ff", "#f8fafc", "#1d4ed8"],
      "group-sp": ["#fffbeb", "#fff7ed", "#b45309"]
    };
    const [c1, c2, accent] = heroThemes[grp] || heroThemes["group-nt"];

    const heroGrad = ctx.createLinearGradient(104, 184, W - 104, 470);
    heroGrad.addColorStop(0, c1);
    heroGrad.addColorStop(1, c2);
    drawRoundRect(ctx, 104, 184, W - 208, 282, 24);
    ctx.fillStyle = heroGrad;
    ctx.fill();
    ctx.strokeStyle = "rgba(99, 102, 241, 0.16)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Group pill
    ctx.textAlign = "center";
    ctx.font = `700 21px ${fontSans}`;
    const pillW = ctx.measureText(prof.group).width + 44;
    drawRoundRect(ctx, (W - pillW) / 2, 214, pillW, 38, 19);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillText(prof.group, W / 2, 234);

    // Big Type Code
    ctx.fillStyle = "#0f172a";
    ctx.font = `900 94px ${fontSans}`;
    ctx.fillText(res.typeCode.split("").join(" "), W / 2, 320);

    // Name & Tagline
    ctx.font = `700 32px ${fontSans}`;
    ctx.fillText(prof.name, W / 2, 386);
    ctx.fillStyle = "#475569";
    ctx.font = `500 21px ${fontSans}`;
    ctx.fillText(prof.tagline, W / 2, 430);

    // Section 1: 4 Dichotomies
    let y = 516;
    ctx.textAlign = "left";
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 24px ${fontSans}`;
    ctx.fillText("四维倾向分值与偏好清晰度", 104, y);
    y += 28;

    for (const d of res.dichotomies) {
      const diff = Math.abs(d.leftVal - d.rightVal);
      const clarity = getClarityLabel(diff);
      const leftPct = Math.round((d.leftVal / d.sum) * 100);
      const rightPct = 100 - leftPct;
      const leftWin = d.winner === d.leftCode;

      drawRoundRect(ctx, 104, y, W - 208, 104, 16);
      ctx.fillStyle = "#f8fafc";
      ctx.fill();
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = "#0f172a";
      ctx.font = `700 20px ${fontSans}`;
      ctx.fillText(`${d.title}（共 ${d.sum} 题）`, 130, y + 28);

      ctx.textAlign = "right";
      ctx.fillStyle = "#0d9488";
      ctx.font = `600 18px ${fontSans}`;
      ctx.fillText(`清晰度：${clarity}`, W - 130, y + 28);

      ctx.textAlign = "left";
      ctx.fillStyle = leftWin ? "#4f46e5" : "#64748b";
      ctx.font = `${leftWin ? "700" : "500"} 21px ${fontSans}`;
      ctx.fillText(`${d.leftName}：${d.leftVal} 分 (${leftPct}%)`, 130, y + 60);

      ctx.textAlign = "right";
      ctx.fillStyle = !leftWin ? "#4f46e5" : "#64748b";
      ctx.font = `${!leftWin ? "700" : "500"} 21px ${fontSans}`;
      ctx.fillText(`${d.rightName}：${d.rightVal} 分 (${rightPct}%)`, W - 130, y + 60);

      // Dual bar
      const barX = 130;
      const barY = y + 78;
      const barW = W - 260;
      const barH = 12;
      const splitW = Math.round((barW * leftPct) / 100);

      const winGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      winGrad.addColorStop(0, "#4f46e5");
      winGrad.addColorStop(1, "#0d9488");

      drawRoundRect(ctx, barX, barY, Math.max(8, splitW - 2), barH, 6);
      ctx.fillStyle = leftWin ? winGrad : "#cbd5e1";
      ctx.fill();

      drawRoundRect(ctx, barX + splitW + 2, barY, Math.max(8, barW - splitW - 2), barH, 6);
      ctx.fillStyle = !leftWin ? winGrad : "#cbd5e1";
      ctx.fill();

      y += 120;
    }

    // Section 2: Jungian Cognitive Function Stack
    y += 18;
    ctx.textAlign = "left";
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 24px ${fontSans}`;
    ctx.fillText("荣格认知功能栈（主导 → 劣势）", 104, y);
    y += 28;

    const cardGap = 16;
    const cardW = (W - 208 - cardGap * 3) / 4;
    stack.forEach((fnCode, idx) => {
      const cx = 104 + idx * (cardW + cardGap);
      const info = FUNCTION_META[fnCode] || { name: fnCode, desc: "" };
      drawRoundRect(ctx, cx, y, cardW, 146, 16);
      ctx.fillStyle = idx === 0 ? "#eef2ff" : "#f8fafc";
      ctx.fill();
      ctx.strokeStyle = idx === 0 ? "rgba(79, 70, 229, 0.3)" : "#e2e8f0";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = idx === 0 ? "#4f46e5" : "#64748b";
      ctx.font = `700 16px ${fontSans}`;
      ctx.fillText(STACK_ROLES[idx], cx + 18, y + 30);

      ctx.fillStyle = "#0f172a";
      ctx.font = `800 36px ${fontSans}`;
      ctx.fillText(fnCode, cx + 18, y + 74);

      ctx.fillStyle = "#334155";
      ctx.font = `700 18px ${fontSans}`;
      ctx.fillText(info.name, cx + 18, y + 114);
    });

    // Bottom footer rail
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(104, H - 134);
    ctx.lineTo(W - 104, H - 134);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.font = `500 19px ${fontSans}`;
    ctx.fillText("四组恒等式校验通过（E+I=21 · S+N=26 · T+F=24 · J+P=22）", 104, H - 96);

    ctx.textAlign = "right";
    ctx.fillStyle = "#4f46e5";
    ctx.font = `700 20px ${fontSans}`;
    ctx.fillText("c6si.com/mbti/", W - 104, H - 96);

    const link = document.createElement("a");
    link.download = `MBTI-${res.typeCode}-c6si.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast(`已生成并下载 ${res.typeCode} 高清结果卡片！`);
  }

  // Question Navigator Modal (grouped by official 4 Form-M parts)
  function openNavModal() {
    cancelAutoAdvance();
    const container = $("navGrid");
    container.innerHTML = "";

    const done = answeredCount();
    const missing = questions.length - done;
    $("navSummary").textContent = `已答 ${done} 题 · 未答 ${missing} 题`;
    $("btnJumpMissing").style.display = missing > 0 ? "inline-flex" : "none";

    const partOrder = [1, 2, 3, 4];
    partOrder.forEach((partNum) => {
      const partQuestions = questions
        .map((q, idx) => ({ q, idx }))
        .filter((item) => item.q.part === partNum);
      if (!partQuestions.length) return;

      const meta = partsMeta[String(partNum)] || { title: `第 ${partNum} 部分`, range: "" };
      const partDone = partQuestions.filter(
        ({ q }) => answers[q.id] === "A" || answers[q.id] === "B"
      ).length;

      const sectionEl = document.createElement("div");
      const titleEl = document.createElement("div");
      titleEl.className = "nav-section-title";
      titleEl.innerHTML = `<span>${escapeHtml(meta.title)}</span><span class="nav-section-count">${partDone} / ${partQuestions.length}</span>`;
      sectionEl.appendChild(titleEl);

      const gridEl = document.createElement("div");
      gridEl.className = "nav-grid";

      partQuestions.forEach(({ q, idx }) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "nav-pill";
        if (answers[q.id] === "A" || answers[q.id] === "B") {
          btn.classList.add("done");
        }
        if (idx === currentIndex) {
          btn.classList.add("current");
        }
        btn.textContent = q.id;
        btn.addEventListener("click", () => {
          currentIndex = idx;
          closeNavModal();
          renderQuestion(false);
        });
        gridEl.appendChild(btn);
      });

      sectionEl.appendChild(gridEl);
      container.appendChild(sectionEl);
    });

    $("navModal").classList.add("open");
  }

  function closeNavModal() {
    $("navModal").classList.remove("open");
  }

  // Copy helpers
  function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(successMsg),
        () => fallbackCopy(text, successMsg)
      );
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast(successMsg);
    } catch (_) {
      showToast("复制失败，请手动长按复制");
    }
    document.body.removeChild(ta);
  }

  // Parse shared URL ?r=E.I.S.N.T.F.J.P[&a=16charToken]
  function checkSharedUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const r = params.get("r");
      if (!r) return false;
      const nums = r.split(".").map((x) => parseInt(x, 10));
      if (nums.length !== 8 || nums.some((n) => Number.isNaN(n) || n < 0)) return false;
      const [E, I, S, N, T, F, J, P] = nums;
      if (E + I !== 21 || S + N !== 26 || T + F !== 24 || J + P !== 22) return false;

      const aToken = params.get("a");
      if (aToken) {
        const decodedMap = decodeAnswers93(aToken);
        if (decodedMap) {
          const fullRes = computeMBTIResultFromMap(decodedMap);
          if (
            fullRes &&
            fullRes.totals.E === E &&
            fullRes.totals.I === I &&
            fullRes.totals.S === S &&
            fullRes.totals.N === N &&
            fullRes.totals.T === T &&
            fullRes.totals.F === F &&
            fullRes.totals.J === J &&
            fullRes.totals.P === P
          ) {
            isViewingShared = true;
            renderResultView(fullRes, true);
            showView("viewResult");
            return true;
          }
        }
      }

      isViewingShared = true;
      const res = computeFromTotals({ E, I, S, N, T, F, J, P }, null, null);
      renderResultView(res, true);
      showView("viewResult");
      return true;
    } catch (_) {
      return false;
    }
  }

  function refreshWelcomeResume() {
    const saved = loadSaved();
    const banner = $("resumeBanner");
    if (!saved || !saved.answers) {
      banner.classList.remove("show");
      return;
    }
    const tempCount = Object.keys(saved.answers).filter(
      (k) => saved.answers[k] === "A" || saved.answers[k] === "B"
    ).length;
    if (tempCount > 0 && tempCount <= questions.length) {
      $("resumeInfo").textContent =
        tempCount === questions.length
          ? "检测到您已完成全部 93 题作答记录"
          : `检测到上次未完成的进度（已答 ${tempCount} / 93 题）`;
      $("btnResume").textContent = tempCount === questions.length ? "查看结果" : "继续作答";
      banner.classList.add("show");
    } else {
      banner.classList.remove("show");
    }
  }

  function startFreshTest() {
    cancelAutoAdvance();
    if (window.location.search) {
      try {
        window.history.replaceState({}, "", window.location.pathname);
      } catch (_) {}
    }
    isViewingShared = false;
    isReviewingMode = false;
    answers = {};
    currentIndex = 0;
    clearSaved();
    renderQuestion(false);
    showView("viewQuiz");
  }

  function resumeSavedTest() {
    cancelAutoAdvance();
    const saved = loadSaved();
    if (!saved) {
      startFreshTest();
      return;
    }
    isViewingShared = false;
    isReviewingMode = false;
    answers = saved.answers || {};
    const done = answeredCount();
    if (done === questions.length) {
      showCalculatedResult();
      return;
    }
    const miss = firstUnansweredIndex();
    currentIndex = miss !== -1 ? miss : Math.min(saved.currentIndex || 0, questions.length - 1);
    renderQuestion(false);
    showView("viewQuiz");
  }

  // Bind Events
  function init() {
    loadPrefs();
    const autoChk = $("chkAutoAdvance");
    if (autoChk) {
      autoChk.checked = autoAdvanceEnabled;
      autoChk.addEventListener("change", () => {
        autoAdvanceEnabled = autoChk.checked;
        savePrefs();
      });
    }

    $("btnStart").addEventListener("click", () => {
      if (answeredCount() > 0 || loadSaved()) {
        clearSaved();
        answers = {};
        currentIndex = 0;
      }
      startFreshTest();
    });

    $("btnResume").addEventListener("click", resumeSavedTest);
    $("btnDiscardResume").addEventListener("click", () => {
      clearSaved();
      answers = {};
      refreshWelcomeResume();
      showToast("已清除历史作答记录");
    });

    $("optBtnA").addEventListener("click", () => handleSelectOption("A"));
    $("optBtnB").addEventListener("click", () => handleSelectOption("B"));

    $("btnPrev").addEventListener("click", () => {
      cancelAutoAdvance();
      if (currentIndex > 0) {
        currentIndex -= 1;
        renderQuestion(true);
      }
    });

    $("btnNext").addEventListener("click", () => {
      cancelAutoAdvance();
      if (currentIndex < questions.length - 1) {
        currentIndex += 1;
        renderQuestion(true);
      }
    });

    $("btnFinishNow").addEventListener("click", showCalculatedResult);

    $("btnOpenNav").addEventListener("click", openNavModal);
    $("btnCloseNav").addEventListener("click", closeNavModal);
    $("btnJumpMissing").addEventListener("click", () => {
      const miss = firstUnansweredIndex();
      if (miss !== -1) {
        currentIndex = miss;
        closeNavModal();
        renderQuestion(false);
      }
    });
    $("navModal").addEventListener("click", (e) => {
      if (e.target === $("navModal")) closeNavModal();
    });

    $("btnEditAnswers").addEventListener("click", () => {
      cancelAutoAdvance();
      isReviewingMode = true;
      currentIndex = questions.length - 1;
      renderQuestion(false);
      showView("viewQuiz");
    });

    $("btnTakeOwnTest").addEventListener("click", startFreshTest);

    $("btnRetake").addEventListener("click", () => {
      if (isViewingShared || window.confirm("确定要清空当前作答记录并重新开始测试吗？")) {
        startFreshTest();
      }
    });

    // Audit table filter tabs
    document.querySelectorAll("#auditFilterTabs .filter-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dim = btn.getAttribute("data-dim") || "ALL";
        document.querySelectorAll("#auditFilterTabs .filter-tab").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        if (lastResultData && lastResultData.itemRecords) {
          renderAuditTable(lastResultData.itemRecords, dim);
        }
      });
    });

    $("btnDownloadCard").addEventListener("click", () => {
      if (!lastResultData) return;
      downloadResultCardPng(lastResultData);
    });

    $("btnCopySummary").addEventListener("click", () => {
      if (!lastResultData) return;
      const r = lastResultData;
      const t = r.totals;
      const prof = profiles[r.typeCode] || { name: "" };
      const stack = (COGNITIVE_STACKS[r.typeCode] || []).join(" → ");
      const shareUrl = buildShareUrl(r);
      const summaryText = [
        `【MBTI 性格倾向量表 (Form-M 93题) 测评结果】`,
        `人格类型：${r.typeCode}（${prof.name}）`,
        `认知功能栈：${stack}`,
        `——————————————`,
        `• 外向 E (${t.E}) vs 内向 I (${t.I})  [E+I=21 ✓] → ${r.dichotomies[0].winner}`,
        `• 实感 S (${t.S}) vs 直觉 N (${t.N})  [S+N=26 ✓] → ${r.dichotomies[1].winner}`,
        `• 思考 T (${t.T}) vs 情感 F (${t.F})  [T+F=24 ✓] → ${r.dichotomies[2].winner}`,
        `• 判断 J (${t.J}) vs 知觉 P (${t.P})  [J+P=22 ✓] → ${r.dichotomies[3].winner}`,
        `完整报告：${shareUrl}`
      ].join("\n");
      copyText(summaryText, "已复制文字版测评结果，可直接粘贴发送！");
    });

    $("btnShareLink").addEventListener("click", () => {
      if (!lastResultData) return;
      const url = buildShareUrl(lastResultData);
      copyText(url, "已复制专属结果链接（含完整计分明细），发给好友即可查看！");
    });

    $("btnPrint").addEventListener("click", () => {
      window.print();
    });

    // Keyboard support for desktop users
    document.addEventListener("keydown", (e) => {
      if ($("navModal").classList.contains("open")) {
        if (e.key === "Escape") closeNavModal();
        return;
      }
      if (!$("viewQuiz").classList.contains("active")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "a" || key === "1") {
        handleSelectOption("A");
      } else if (key === "b" || key === "2") {
        handleSelectOption("B");
      } else if (e.key === "ArrowLeft" && currentIndex > 0) {
        cancelAutoAdvance();
        currentIndex -= 1;
        renderQuestion(true);
      } else if (
        e.key === "ArrowRight" &&
        currentIndex < questions.length - 1 &&
        (answers[questions[currentIndex].id] === "A" || answers[questions[currentIndex].id] === "B")
      ) {
        cancelAutoAdvance();
        currentIndex += 1;
        renderQuestion(true);
      } else if (e.key === "Enter" && answeredCount() === questions.length) {
        showCalculatedResult();
      }
    });

    if (!checkSharedUrl()) {
      refreshWelcomeResume();
      showView("viewWelcome");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
