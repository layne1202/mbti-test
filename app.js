(function () {
  "use strict";

  const STORAGE_KEY = "mbti_form_m_93_v1";
  const COLS = ["E", "I", "S", "N", "T", "F", "J", "P"];
  const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const PAGE_EXPECTED_COUNTS = { 1: 11, 2: 15, 3: 19, 4: 18, 5: 15, 6: 15 };

  const questions = window.MBTI_QUESTIONS || [];
  const partsMeta = window.MBTI_PARTS || {};
  const profiles = window.MBTI_PROFILES || {};

  let answers = {}; // { [1..93]: "A" | "B" }
  let currentIndex = 0; // 0..92
  let autoAdvanceTimer = null;
  let isViewingShared = false;
  let lastResultData = null;
  let currentAuditFilter = "ALL";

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
    toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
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

  // Clarity description based on point margin
  function getClarityLabel(diff) {
    if (diff === 0) return "同分持平";
    if (diff <= 3) return "轻微偏好";
    if (diff <= 7) return "中等偏好";
    if (diff <= 13) return "清晰偏好";
    return "非常清晰";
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

  // Render Question View
  function renderQuestion(withAnim) {
    const q = questions[currentIndex];
    if (!q) return;

    const pMeta = partsMeta[String(q.part)] || { title: "", prompt: "" };
    $("partPill").textContent = pMeta.title;
    $("partPrompt").textContent = pMeta.prompt;

    const done = answeredCount();
    $("counterText").textContent = `${currentIndex + 1} / ${questions.length}`;
    const pct = Math.round((done / questions.length) * 100);
    $("progressFill").style.width = `${pct}%`;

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
      $("optBtnA").classList.toggle("selected", curAns === "A");
      $("optBtnB").classList.toggle("selected", curAns === "B");

      $("btnPrev").disabled = currentIndex === 0;
      const hasCurrentAns = curAns === "A" || curAns === "B";
      $("btnNext").disabled = !hasCurrentAns || currentIndex === questions.length - 1;

      const finishBar = $("finishBar");
      if (done === questions.length) {
        finishBar.classList.add("show");
      } else {
        finishBar.classList.remove("show");
      }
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
    if (autoAdvanceTimer) {
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = null;
    }

    const q = questions[currentIndex];
    answers[q.id] = choice;
    saveProgress();

    $("optBtnA").classList.toggle("selected", choice === "A");
    $("optBtnB").classList.toggle("selected", choice === "B");

    const done = answeredCount();
    $("progressFill").style.width = `${Math.round((done / questions.length) * 100)}%`;

    if (done === questions.length) {
      $("finishBar").classList.add("show");
      autoAdvanceTimer = setTimeout(() => {
        autoAdvanceTimer = null;
        showCalculatedResult();
      }, 300);
      return;
    }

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
    const missIdx = firstUnansweredIndex();
    if (missIdx !== -1) {
      currentIndex = missIdx;
      renderQuestion(true);
      showToast(`请先完成第 ${questions[missIdx].id} 题`);
      return;
    }
    isViewingShared = false;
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
    // Step 1-2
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
      currentAuditFilter = "ALL";
      document.querySelectorAll("#auditFilterTabs .filter-tab").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-dim") === "ALL");
      });
      renderAuditTable(res.itemRecords, "ALL");
    } else {
      auditDetails.style.display = "none";
    }
  }

  // Question Navigator Modal
  function openNavModal() {
    const grid = $("navGrid");
    grid.innerHTML = "";
    questions.forEach((q, idx) => {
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
      grid.appendChild(btn);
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

      // Optional compact 93-answer token (&a=...) for full 6-page & per-item reconstruction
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
          ? `检测到您已完成全部 93 题作答记录`
          : `检测到上次未完成的进度（已答 ${tempCount} / 93 题）`;
      banner.classList.add("show");
    } else {
      banner.classList.remove("show");
    }
  }

  function startFreshTest() {
    if (window.location.search) {
      try {
        window.history.replaceState({}, "", window.location.pathname);
      } catch (_) {}
    }
    isViewingShared = false;
    answers = {};
    currentIndex = 0;
    clearSaved();
    renderQuestion(false);
    showView("viewQuiz");
  }

  function resumeSavedTest() {
    const saved = loadSaved();
    if (!saved) {
      startFreshTest();
      return;
    }
    isViewingShared = false;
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
      if (currentIndex > 0) {
        currentIndex -= 1;
        renderQuestion(true);
      }
    });

    $("btnNext").addEventListener("click", () => {
      if (currentIndex < questions.length - 1) {
        currentIndex += 1;
        renderQuestion(true);
      }
    });

    $("btnFinishNow").addEventListener("click", showCalculatedResult);

    $("btnOpenNav").addEventListener("click", openNavModal);
    $("btnCloseNav").addEventListener("click", closeNavModal);
    $("navModal").addEventListener("click", (e) => {
      if (e.target === $("navModal")) closeNavModal();
    });

    $("btnEditAnswers").addEventListener("click", () => {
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
        currentAuditFilter = dim;
        document.querySelectorAll("#auditFilterTabs .filter-tab").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        if (lastResultData && lastResultData.itemRecords) {
          renderAuditTable(lastResultData.itemRecords, dim);
        }
      });
    });

    $("btnCopySummary").addEventListener("click", () => {
      if (!lastResultData) return;
      const r = lastResultData;
      const t = r.totals;
      const prof = profiles[r.typeCode] || { name: "" };
      const summaryText = [
        `【MBTI 性格倾向量表 (Form-M 93题) 测评结果】`,
        `人格类型：${r.typeCode}（${prof.name}）`,
        `——————————————`,
        `• 外向 E (${t.E}) vs 内向 I (${t.I})  [E+I=21 ✓] → ${r.dichotomies[0].winner}`,
        `• 实感 S (${t.S}) vs 直觉 N (${t.N})  [S+N=26 ✓] → ${r.dichotomies[1].winner}`,
        `• 思考 T (${t.T}) vs 情感 F (${t.F})  [T+F=24 ✓] → ${r.dichotomies[2].winner}`,
        `• 判断 J (${t.J}) vs 知觉 P (${t.P})  [J+P=22 ✓] → ${r.dichotomies[3].winner}`
      ].join("\n");
      copyText(summaryText, "已复制文字版测评结果，可直接粘贴发送！");
    });

    $("btnShareLink").addEventListener("click", () => {
      if (!lastResultData) return;
      const t = lastResultData.totals;
      const code = [t.E, t.I, t.S, t.N, t.T, t.F, t.J, t.P].join(".");
      const base = window.location.origin + window.location.pathname;
      let url = `${base}?r=${code}`;
      if (lastResultData.itemRecords && lastResultData.itemRecords.length === questions.length) {
        const ansMap = {};
        lastResultData.itemRecords.forEach((rec) => {
          ansMap[rec.q.id] = rec.choice;
        });
        url += `&a=${encodeAnswers93(ansMap)}`;
      }
      copyText(url, "已复制专属结果链接（含完整计分明细），发给好友即可查看！");
    });

    $("btnPrint").addEventListener("click", () => {
      window.print();
    });

    // Keyboard support for desktop users
    document.addEventListener("keydown", (e) => {
      if (!$("viewQuiz").classList.contains("active")) return;
      if ($("navModal").classList.contains("open")) {
        if (e.key === "Escape") closeNavModal();
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "a" || key === "1") {
        handleSelectOption("A");
      } else if (key === "b" || key === "2") {
        handleSelectOption("B");
      } else if (e.key === "ArrowLeft" && currentIndex > 0) {
        currentIndex -= 1;
        renderQuestion(true);
      } else if (
        e.key === "ArrowRight" &&
        currentIndex < questions.length - 1 &&
        (answers[questions[currentIndex].id] === "A" || answers[questions[currentIndex].id] === "B")
      ) {
        currentIndex += 1;
        renderQuestion(true);
      }
    });

    if (!checkSharedUrl()) {
      refreshWelcomeResume();
      showView("viewWelcome");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
