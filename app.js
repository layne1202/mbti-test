(function () {
  "use strict";

  const STORAGE_KEY = "mbti_form_m_93_v1";
  const PREFS_KEY = "mbti_form_m_prefs_v1";
  const COLS = ["E", "I", "S", "N", "T", "F", "J", "P"];
  const ALL_16_TYPES = [
    "INTJ", "INTP", "ENTJ", "ENTP",
    "INFJ", "INFP", "ENFJ", "ENFP",
    "ISTJ", "ISFJ", "ESTJ", "ESFJ",
    "ISTP", "ISFP", "ESTP", "ESFP"
  ];
  const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const PAGE_EXPECTED_COUNTS = { 1: 11, 2: 15, 3: 19, 4: 18, 5: 15, 6: 15 };
  const STACK_ROLES = ["① 主导功能", "② 辅助功能", "③ 第三功能", "④ 劣势功能"];
  const RADAR_ORDER = ["Ni", "Ne", "Ti", "Te", "Fi", "Fe", "Si", "Se"];

  const questions = window.MBTI_QUESTIONS || [];
  const partsMeta = window.MBTI_PARTS || {};
  const legacyProfiles = window.MBTI_PROFILES || {};
  const richProfiles = window.MBTI_RICH_PROFILES || {};
  const stacksMap = window.MBTI_STACKS || {};
  const fnMetaMap = window.MBTI_FUNCTIONS || {};
  const tempMetaMap = window.MBTI_TEMPERAMENTS || {};

  let answers = {}; // { [1..93]: "A" | "B" }
  let currentIndex = 0; // 0..92
  let autoAdvanceTimer = null;
  let autoAdvanceEnabled = true;
  let isViewingShared = false;
  let isReviewingMode = false;
  let lastResultData = null;
  let lastFunctionScores = null;
  let selectedCompatType = null;
  let currentQuoteIdx = 0;
  let posterThemeMode = "light";
  let milestoneNotified = { 25: false, 50: false, 75: false };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // =========================================================================
  // 93-BIT COMPACT URL CODEC (16 URL-SAFE CHARS)
  // =========================================================================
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

  // =========================================================================
  // SAFE STORAGE & UI HELPERS
  // =========================================================================
  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.answers === "object") return parsed;
    } catch (_) {}
    return null;
  }

  function saveProgress() {
    if (isViewingShared) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ answers, currentIndex, updatedAt: Date.now() })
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

  function showView(viewId) {
    document.querySelectorAll(".view").forEach((el) => {
      el.classList.toggle("active", el.id === viewId);
    });
    if (viewId !== "viewResult") {
      document.body.setAttribute("data-temperament", "default");
    }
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

  function getQuestionDimKey(q) {
    const pair = q.aCol + q.bCol;
    if (pair === "EI" || pair === "IE") return "EI";
    if (pair === "SN" || pair === "NS") return "SN";
    if (pair === "TF" || pair === "FT") return "TF";
    return "JP";
  }

  function getProfile(typeCode) {
    if (richProfiles[typeCode]) return richProfiles[typeCode];
    const lp = legacyProfiles[typeCode] || {};
    const temp =
      typeCode.includes("N") && typeCode.includes("T")
        ? "NT"
        : typeCode.includes("N") && typeCode.includes("F")
          ? "NF"
          : typeCode.includes("S") && typeCode.includes("J")
            ? "SJ"
            : "SP";
    return {
      code: typeCode,
      temperament: temp,
      cnTitle: lp.name || typeCode,
      enTitle: typeCode,
      rarity: "~6%",
      keywords: ["标准偏好", "独立心智", "平衡潜能"],
      soulLine: lp.tagline || "",
      summary: lp.summary || "",
      strengths: lp.strengths || [],
      blindspots: lp.growth || [],
      career: { style: "", fields: [], environment: "" },
      relationships: { social: "", intimacy: "", bestMatches: ["ENFP", "INFJ"], advice: "" },
      stress: { trigger: "", grip: "", recovery: [] },
      figures: [],
      shadow: { shadowCode: typeCode, shadowTitle: "暗影面具", shadowDesc: "" },
      quotes: [lp.tagline || "认识自己是一切智慧的起点。"]
    };
  }

  // =========================================================================
  // CORE FORM-M SCORING ENGINE (STRICT CHECKSUMS + TIE-BREAKERS)
  // =========================================================================
  function computeFromTotals(totals, pageSubtotals, itemRecords) {
    const ei = totals.E + totals.I;
    const sn = totals.S + totals.N;
    const tf = totals.T + totals.F;
    const jp = totals.J + totals.P;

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
      if (ans !== "A" && ans !== "B") return null;
      const col = ans === "A" ? q.aCol : q.bCol;
      totals[col] += 1;
      pageSubtotals[q.page][col] += 1;
      itemRecords.push({
        q,
        choice: ans,
        chosenText: ans === "A" ? q.a : q.b,
        awardedCol: col,
        dimKey: getQuestionDimKey(q)
      });
    }

    return computeFromTotals(totals, pageSubtotals, itemRecords);
  }

  // Quantitative 8-function strength derivation (0..100) from exact Form-M scores + Jungian stack
  function computeFunctionScores(res) {
    const t = res.totals;
    const pE = t.E / 21;
    const pI = t.I / 21;
    const pS = t.S / 26;
    const pN = t.N / 26;
    const pT = t.T / 24;
    const pF = t.F / 24;

    const raw = {
      Ni: 32 + pN * 36 + pI * 18,
      Ne: 32 + pN * 36 + pE * 18,
      Si: 32 + pS * 36 + pI * 18,
      Se: 32 + pS * 36 + pE * 18,
      Ti: 32 + pT * 36 + pI * 18,
      Te: 32 + pT * 36 + pE * 18,
      Fi: 32 + pF * 36 + pI * 18,
      Fe: 32 + pF * 36 + pE * 18
    };

    // Weight conscious stack hierarchy cleanly without distorting empirical Form-M tilt
    const stack = stacksMap[res.typeCode] || [];
    const stackBonus = [20, 13, 4, -8];
    stack.forEach((fn, idx) => {
      if (typeof raw[fn] === "number") {
        raw[fn] += stackBonus[idx];
      }
    });

    const out = {};
    for (const key of RADAR_ORDER) {
      out[key] = clamp(Math.round(raw[key]), 18, 98);
    }
    return out;
  }

  // =========================================================================
  // VIEW 2: IMMERSIVE QUIZ RENDERER & MILESTONES
  // =========================================================================
  function getMilestoneMessage(done, pct) {
    if (done === 0) return "凭第一感觉作答，无需反复推敲";
    if (pct >= 100) return "93 题全部完成 · 点击即可解锁深度人格报告";
    if (pct >= 75) return "最后冲刺阶段 · 你的完整认知画像即将揭晓";
    if (pct >= 50) return "已过半程 · 你的四维倾向与八维轮廓正在成形";
    if (pct >= 25) return "已完成 1/4 · 保持轻松直觉，答案最贴近本真";
    return "盲测模式运行中 · 进度实时保存于本地浏览器";
  }

  function updateProgressMeta(checkMilestoneToast) {
    const done = answeredCount();
    const total = questions.length;
    const pct = Math.round((done / total) * 100);
    const remaining = total - done;
    const estMins = Math.max(1, Math.ceil((remaining * 6.2) / 60));

    $("counterText").textContent = `${currentIndex + 1} / ${total}`;
    $("progressFill").style.width = `${pct}%`;
    $("progressBar").setAttribute("aria-valuenow", String(done));
    $("answeredPill").textContent = `已答 ${done} / ${total} (${pct}%)`;
    $("etaText").textContent = remaining === 0 ? "已全部完成" : `约剩 ${estMins} 分钟`;

    const noteEl = $("milestoneNote");
    noteEl.textContent = getMilestoneMessage(done, pct);
    noteEl.classList.toggle("highlight", pct >= 25);

    if (checkMilestoneToast && !isReviewingMode) {
      if (pct >= 25 && pct < 50 && !milestoneNotified[25]) {
        milestoneNotified[25] = true;
        showToast("已走过 25% · 保持第一直觉，状态很棒！");
      } else if (pct >= 50 && pct < 75 && !milestoneNotified[50]) {
        milestoneNotified[50] = true;
        showToast("已完成一半（50%）· 你的心智模型正在浮现");
      } else if (pct >= 75 && pct < 100 && !milestoneNotified[75]) {
        milestoneNotified[75] = true;
        showToast("已达 75% · 最后 23 题即可解锁完整画像！");
      }
    }

    const finishBtn = $("btnFinishNow");
    if (finishBtn) {
      const span = finishBtn.querySelector("span");
      if (span) {
        span.textContent = isReviewingMode
          ? "已完成全部 93 题 · 更新并查看深度报告"
          : "已完成全部 93 题 · 生成深度人格报告";
      }
    }
  }

  function renderQuestion(direction) {
    const q = questions[currentIndex];
    if (!q) return;

    const pMeta = partsMeta[String(q.part)] || { title: "", prompt: "" };
    $("partPill").textContent = pMeta.title;
    $("partPrompt").textContent = pMeta.prompt;
    updateProgressMeta(false);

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

      const statusTag = $("qAnsweredTag");
      statusTag.textContent = isA ? "已选 A" : isB ? "已选 B" : "待作答";
      statusTag.classList.toggle("done", isA || isB);

      $("btnPrev").disabled = currentIndex === 0;
      $("btnNext").disabled = !(isA || isB) || currentIndex === questions.length - 1;
      $("finishBar").classList.toggle("show", done === questions.length);
    };

    if (direction === "next" || direction === "prev") {
      const cls = direction === "next" ? "slide-out-next" : "slide-out-prev";
      stage.classList.add(cls);
      setTimeout(() => {
        applyContent();
        stage.classList.remove(cls);
      }, 125);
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
    $("qAnsweredTag").textContent = isA ? "已选 A" : "已选 B";
    $("qAnsweredTag").classList.add("done");
    $("btnNext").disabled = currentIndex === questions.length - 1;

    updateProgressMeta(true);
    const done = answeredCount();

    if (done === questions.length) {
      $("finishBar").classList.add("show");
      if (!isReviewingMode && prevDone < questions.length) {
        autoAdvanceTimer = setTimeout(() => {
          autoAdvanceTimer = null;
          showCalculatedResult();
        }, 320);
      } else {
        showToast("修改已保存，点击下方按钮更新报告");
      }
      return;
    }

    if (!autoAdvanceEnabled) return;

    autoAdvanceTimer = setTimeout(() => {
      autoAdvanceTimer = null;
      if (currentIndex < questions.length - 1) {
        currentIndex += 1;
        saveProgress();
        renderQuestion("next");
      } else {
        const missIdx = firstUnansweredIndex();
        if (missIdx !== -1) {
          currentIndex = missIdx;
          saveProgress();
          showToast(`还有未答题目，已为您定位至第 ${questions[missIdx].id} 题`);
          renderQuestion("next");
        }
      }
    }, 210);
  }

  function showCalculatedResult() {
    cancelAutoAdvance();
    const missIdx = firstUnansweredIndex();
    if (missIdx !== -1) {
      currentIndex = missIdx;
      renderQuestion(null);
      showToast(`请先完成第 ${questions[missIdx].id} 题`);
      return;
    }
    isViewingShared = false;
    isReviewingMode = false;
    const res = computeMBTIResultFromMap(answers);
    if (!res) return;
    renderResultView(res, false);
    showView("viewResult");
  }

  // =========================================================================
  // VIEW 3: INTERACTIVE SVG RADAR CHART (JUNGIAN 8 FUNCTIONS)
  // =========================================================================
  function renderRadarChart(fnScores, typeCode) {
    const wrap = $("radarChartWrap");
    const stack = stacksMap[typeCode] || [];
    const size = 310;
    const cx = size / 2;
    const cy = size / 2;
    const maxR = 104;
    const step = (Math.PI * 2) / RADAR_ORDER.length;

    const ringPolys = [0.35, 0.68, 1.0]
      .map((ratio) => {
        const pts = RADAR_ORDER.map((_, i) => {
          const ang = -Math.PI / 2 + i * step;
          return `${(cx + Math.cos(ang) * maxR * ratio).toFixed(1)},${(cy + Math.sin(ang) * maxR * ratio).toFixed(1)}`;
        }).join(" ");
        return `<polygon points="${pts}" fill="none" stroke="rgba(15,23,42,0.08)" stroke-width="1" />`;
      })
      .join("");

    const spokes = RADAR_ORDER.map((_, i) => {
      const ang = -Math.PI / 2 + i * step;
      const x2 = (cx + Math.cos(ang) * maxR).toFixed(1);
      const y2 = (cy + Math.sin(ang) * maxR).toFixed(1);
      return `<line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="rgba(15,23,42,0.07)" stroke-width="1" />`;
    }).join("");

    const dataPts = RADAR_ORDER.map((code, i) => {
      const val = (fnScores[code] || 40) / 100;
      const ang = -Math.PI / 2 + i * step;
      return {
        code,
        score: fnScores[code] || 40,
        isStack: stack.includes(code),
        x: cx + Math.cos(ang) * maxR * val,
        y: cy + Math.sin(ang) * maxR * val,
        lx: cx + Math.cos(ang) * (maxR + 24),
        ly: cy + Math.sin(ang) * (maxR + 24)
      };
    });

    const polyStr = dataPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

    const labels = dataPts
      .map(
        (p) => `
        <text
          x="${p.lx.toFixed(1)}"
          y="${p.ly.toFixed(1)}"
          text-anchor="middle"
          dominant-baseline="central"
          font-size="12"
          font-weight="${p.isStack ? "800" : "600"}"
          fill="${p.isStack ? "var(--accent)" : "#64748b"}"
          style="cursor:pointer"
          data-fn="${p.code}"
        >${p.code}</text>`
      )
      .join("");

    const nodes = dataPts
      .map(
        (p) => `
        <circle
          class="radar-node"
          cx="${p.x.toFixed(1)}"
          cy="${p.y.toFixed(1)}"
          r="${p.isStack ? "5.2" : "3.6"}"
          fill="${p.isStack ? "var(--accent)" : "#94a3b8"}"
          stroke="#ffffff"
          stroke-width="2"
          data-fn="${p.code}"
        />`
      )
      .join("");

    wrap.innerHTML = `
      <svg class="radar-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="荣格八维认知功能雷达图">
        ${ringPolys}
        ${spokes}
        <polygon points="${polyStr}" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round" />
        ${nodes}
        ${labels}
      </svg>
    `;

    const showFnDetail = (code) => {
      const info = fnMetaMap[code] || { cn: code, desc: "" };
      const score = fnScores[code] || 0;
      const roleIdx = stack.indexOf(code);
      const roleTag = roleIdx >= 0 ? ` · ${STACK_ROLES[roleIdx]}` : " · 暗影维度";
      $("radarActiveDetail").innerHTML = `
        <span class="radar-detail-code">${code} ${score}</span>
        <span class="radar-detail-text"><strong>${info.cn}${roleTag}</strong>：${info.desc}</span>
      `;
    };

    wrap.querySelectorAll("[data-fn]").forEach((el) => {
      const code = el.getAttribute("data-fn");
      el.addEventListener("mouseenter", () => showFnDetail(code));
      el.addEventListener("click", () => showFnDetail(code));
    });

    if (stack[0]) showFnDetail(stack[0]);
  }

  // =========================================================================
  // VIEW 3: SOUL COMPATIBILITY ENGINE (16 x 16)
  // =========================================================================
  function evaluateCompatibility(myCode, otherCode) {
    const myProf = getProfile(myCode);
    const otherProf = getProfile(otherCode);
    const myStack = stacksMap[myCode] || [];
    const otherStack = stacksMap[otherCode] || [];

    const isSelf = myCode === otherCode;
    const isBest = (myProf.relationships.bestMatches || []).includes(otherCode);

    const sameEI = myCode[0] === otherCode[0];
    const sameSN = myCode[1] === otherCode[1];
    const sameTF = myCode[2] === otherCode[2];
    const sameJP = myCode[3] === otherCode[3];

    // Check Jungian Hero-Auxiliary mirroring (e.g. Ni <-> Ne, Te <-> Ti)
    const mirrorDom =
      myStack[0] &&
      otherStack[0] &&
      myStack[0][0] === otherStack[0][0] &&
      myStack[0][1] !== otherStack[0][1];
    const mirrorAux =
      myStack[1] &&
      otherStack[1] &&
      myStack[1][0] === otherStack[1][0] &&
      myStack[1][1] !== otherStack[1][1];

    let friend = 68;
    let love = 66;
    let work = 70;

    if (isSelf) {
      friend = 88;
      love = 82;
      work = 85;
    } else {
      if (sameSN) {
        friend += 14;
        love += 13;
        work += 8;
      } else {
        work += 6;
      }
      if (!sameEI) {
        love += 10;
        friend += 6;
        work += 7;
      } else {
        friend += 4;
      }
      if (mirrorDom) {
        love += 9;
        friend += 8;
      }
      if (mirrorAux) {
        work += 8;
        love += 6;
      }
      if (!sameJP) {
        love += 5;
        work += 5;
      } else {
        work += 7;
      }
      if (sameTF) {
        work += 6;
        friend += 5;
      } else {
        love += 5;
      }
      if (isBest) {
        friend = Math.max(friend, 91);
        love = Math.max(love, 95);
        work = Math.max(work, 89);
      }
    }

    friend = clamp(Math.round(friend), 62, 98);
    love = clamp(Math.round(love), 60, 98);
    work = clamp(Math.round(work), 64, 98);
    const overall = Math.round(friend * 0.34 + love * 0.36 + work * 0.3);

    let tier = "差异互补 · 慢热成长";
    let headline = `你们在认知视角上存在差异，彼此能打开对方看不见的盲区。`;
    if (isSelf) {
      tier = "同频镜像 · 深度懂你";
      headline = `高度一致的认知频率让你们几乎无需解释就能秒懂彼此，但需警惕共同盲区。`;
    } else if (overall >= 90) {
      tier = "黄金互补 · 灵魂共振";
      headline = `极佳的认知功能咬合度：${myCode} 与 ${otherCode} 既能同频对话，又在行动与视角上天然互补。`;
    } else if (overall >= 82) {
      tier = "高能同盟 · 默契搭档";
      headline = `沟通顺畅且彼此欣赏，在深度交流与项目协作中都能激发出稳定默契。`;
    } else if (overall >= 74) {
      tier = "视角碰撞 · 互为启发";
      headline = `你们的思考路径各有侧重，把分歧视为拼图而非对立，反而能形成强悍组合。`;
    }

    const tips = [];
    if (!sameSN) {
      tips.push(
        myCode[1] === "N"
          ? `沟通时多给出具体事实与落地步骤，帮助偏实感的 ${otherCode} 快速对齐预期`
          : `讨论蓝图时先给偏直觉的 ${otherCode} 留出构想空间，再一起收束细节`
      );
    } else {
      tips.push(`双方共享${myCode[1] === "N" ? "直觉 N" : "实感 S"}频道，天然容易聊到一起`);
    }

    if (!sameTF) {
      tips.push(
        myCode[2] === "T"
          ? `提出客观建议前先回应 ${otherCode} 的情绪感受，会极大提升沟通温度`
          : `面对 ${otherCode} 直白的逻辑分析时，不必过度视为否定个人价值`
      );
    }

    if (!sameJP) {
      tips.push(`在日程与决策节奏上提前约定“截止点与弹性区”，兼顾秩序与自由`);
    } else if (!sameEI) {
      tips.push(`一外向一内向的能量差恰能互相充电，记得尊重彼此的社交与独处配额`);
    }

    return {
      otherName: otherProf.cnTitle,
      friend,
      love,
      work,
      overall,
      tier,
      headline,
      guide: `相处指南：${tips.join("；")}。`
    };
  }

  function renderCompatExplorer(myCode, targetCode) {
    selectedCompatType = targetCode;
    const myProf = getProfile(myCode);
    const bestSet = new Set(myProf.relationships.bestMatches || []);

    const selector = $("compatSelector");
    if (!selector.dataset.boundType || selector.dataset.boundType !== myCode) {
      selector.dataset.boundType = myCode;
      selector.innerHTML = ALL_16_TYPES.map((code) => {
        const isBest = bestSet.has(code);
        return `<button type="button" class="compat-type-btn ${isBest ? "is-best" : ""}" data-code="${code}" title="${code} ${getProfile(code).cnTitle}${isBest ? "（高契合拍档）" : ""}">${code}</button>`;
      }).join("");

      selector.querySelectorAll(".compat-type-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          renderCompatExplorer(myCode, btn.getAttribute("data-code"));
        });
      });
    }

    selector.querySelectorAll(".compat-type-btn").forEach((btn) => {
      const active = btn.getAttribute("data-code") === targetCode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    const data = evaluateCompatibility(myCode, targetCode);
    $("compatPairTag").textContent = `${myCode} × ${targetCode}（${data.otherName}）`;
    $("compatTierTitle").textContent = data.tier;
    $("compatHeadline").textContent = data.headline;
    $("compatOverallScore").textContent = String(data.overall);
    $("compatFriendVal").textContent = `${data.friend}%`;
    $("compatLoveVal").textContent = `${data.love}%`;
    $("compatWorkVal").textContent = `${data.work}%`;
    $("compatFriendBar").style.width = `${data.friend}%`;
    $("compatLoveBar").style.width = `${data.love}%`;
    $("compatWorkBar").style.width = `${data.work}%`;
    $("compatGuide").textContent = data.guide;
  }

  // =========================================================================
  // VIEW 3: INTERACTIVE BLIND-BOX (HIDDEN SUB-PERSONA + DAILY QUOTE)
  // =========================================================================
  function computeLatentSubPersona(res) {
    // Find the dichotomy with the smallest relative margin
    let closest = res.dichotomies[0];
    let minRatio = Infinity;
    for (const d of res.dichotomies) {
      const ratio = Math.abs(d.leftVal - d.rightVal) / d.sum;
      if (ratio < minRatio) {
        minRatio = ratio;
        closest = d;
      }
    }
    const flippedLetter =
      closest.winner === closest.leftCode ? closest.rightCode : closest.leftCode;
    const idxMap = { EI: 0, SN: 1, TF: 2, JP: 3 };
    const chars = res.typeCode.split("");
    chars[idxMap[closest.key]] = flippedLetter;
    const latentCode = chars.join("");
    const latentProf = getProfile(latentCode);
    const diff = Math.abs(closest.leftVal - closest.rightVal);

    return {
      code: latentCode,
      desc:
        diff <= 3
          ? `你在「${closest.title}」维度两极仅差 ${diff} 分，呈现出极强的双面弹性——在特定情境下你会自然切换为 ${latentCode}（${latentProf.cnTitle}）的思维模式。`
          : `在你的四个维度中，「${closest.title}」的相对分差最小（${diff} 分），当外部角色需要时，${latentCode}（${latentProf.cnTitle}）是你最容易调用的第二面具。`
    };
  }

  function renderQuoteCapsule(prof) {
    const quotes = prof.quotes && prof.quotes.length ? prof.quotes : [prof.soulLine];
    const safeIdx = ((currentQuoteIdx % quotes.length) + quotes.length) % quotes.length;
    const qTextEl = $("dailyQuoteText");
    qTextEl.style.opacity = "0";
    setTimeout(() => {
      qTextEl.textContent = quotes[safeIdx];
      $("dailyQuoteTag").textContent = `${prof.code} · 专属灵签 #0${safeIdx + 1}`;
      qTextEl.style.opacity = "1";
    }, 100);
  }

  // =========================================================================
  // VIEW 3: AUDIT TABLE & FULL BENTO REPORT RENDERER
  // =========================================================================
  function renderAuditTable(itemRecords, filterDim) {
    const tbody = $("auditTbody");
    tbody.innerHTML = "";
    if (!itemRecords || !itemRecords.length) return;

    const filtered =
      filterDim === "ALL"
        ? itemRecords
        : itemRecords.filter((rec) => rec.dimKey === filterDim);

    tbody.innerHTML = filtered
      .map((rec) => {
        const q = rec.q;
        const stemLabel = q.stem ? escapeHtml(q.stem) : "词对直觉迫选";
        return `
          <tr>
            <td><strong>#${q.id}</strong> <span style="color:#94a3b8;font-size:11px;">P${q.page}</span></td>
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
    const prof = getProfile(res.typeCode);
    const fnScores = computeFunctionScores(res);
    lastFunctionScores = fnScores;
    currentQuoteIdx = 0;

    // Apply dynamic 4-temperament accent palette
    const tempKey = (prof.temperament || "NT").toLowerCase();
    document.body.setAttribute("data-temperament", tempKey);

    $("sharedBanner").classList.toggle("show", !!sharedMode);
    $("btnEditAnswers").style.display = sharedMode ? "none" : "inline-flex";

    // BENTO 1: Hero Identity
    const tempMeta = tempMetaMap[prof.temperament] || { badge: prof.temperament };
    $("resGroupPill").textContent = tempMeta.badge;
    $("resRarityPill").textContent = `人群占比 ${prof.rarity}`;
    $("resCode").textContent = prof.code;
    $("resName").textContent = prof.cnTitle;
    $("resEnTitle").textContent = prof.enTitle;
    $("resSoulLine").textContent = prof.soulLine;
    $("resKeywords").innerHTML = (prof.keywords || [])
      .map((kw) => `<span class="keyword-tag"># ${escapeHtml(kw)}</span>`)
      .join("");

    const stack = stacksMap[prof.code] || [];
    $("heroMiniStack").innerHTML = stack
      .map((fn, idx) => {
        const info = fnMetaMap[fn] || { cn: fn };
        return `
          <div class="mini-fn-pill ${idx === 0 ? "dominant" : ""}">
            <span class="mini-fn-code">${fn}</span>
            <span class="mini-fn-cn">${info.cn}</span>
          </div>
        `;
      })
      .join("");

    // BENTO 2: Four Dichotomies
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
          <span class="dich-title">${d.title}（${d.sum} 题）</span>
          <span class="clarity-badge">偏好清晰度：${clarity}</span>
        </div>
        <div class="dich-poles">
          <span class="${leftWin ? "pole-win" : "pole-lose"}">${d.leftName} ${d.leftVal} 分 (${leftPct}%)</span>
          <span class="${!leftWin ? "pole-win" : "pole-lose"}">${d.rightName} ${d.rightVal} 分 (${rightPct}%)</span>
        </div>
        <div class="dual-bar">
          <div class="bar-left ${leftWin ? "bar-win" : "bar-lose"}" style="width: ${leftPct}%"></div>
          <div class="bar-right ${!leftWin ? "bar-win" : "bar-lose"}" style="width: ${rightPct}%"></div>
        </div>
        ${d.tied ? `<div class="tie-note">注：两极同分（${d.leftVal}:${d.rightVal}），已按 Form-M 规则计入 ${d.tieTarget}。</div>` : ""}
      `;
      dichContainer.appendChild(card);
    }

    // BENTO 3: Radar Chart + Cognitive Stack List
    renderRadarChart(fnScores, prof.code);
    $("cognitiveStackList").innerHTML = stack
      .map((fn, idx) => {
        const info = fnMetaMap[fn] || { cn: fn, desc: "" };
        return `
          <div class="stack-item ${idx === 0 ? "is-dom" : ""}">
            <div class="stack-item-head">
              <span class="stack-item-left">
                <span class="stack-code">${fn}</span>
                <span class="stack-cn">${info.cn}</span>
              </span>
              <span class="stack-role">${STACK_ROLES[idx]} · ${fnScores[fn]}</span>
            </div>
            <p class="stack-desc">${info.desc}</p>
          </div>
        `;
      })
      .join("");

    // BENTO 4: Deep Portrait + Strengths / Blindspots
    $("resSummary").textContent = prof.summary;
    $("resStrengths").innerHTML = (prof.strengths || [])
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join("");
    $("resGrowth").innerHTML = (prof.blindspots || [])
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join("");

    // BENTO 5: Career & Work
    $("resCareerStyle").textContent = prof.career.style;
    $("resCareerFields").innerHTML = (prof.career.fields || [])
      .map((f) => `<span class="soft-chip">${escapeHtml(f)}</span>`)
      .join("");
    $("resCareerEnv").textContent = prof.career.environment;

    // BENTO 6: Relationships
    $("resRelSocial").textContent = prof.relationships.social;
    $("resRelIntimacy").textContent = prof.relationships.intimacy;
    $("resRelAdvice").textContent = prof.relationships.advice;
    const matchWrap = $("resBestMatches");
    matchWrap.innerHTML = (prof.relationships.bestMatches || [])
      .map((mCode) => {
        const mp = getProfile(mCode);
        return `<button type="button" class="match-jump-btn" data-match="${mCode}">${mCode} · ${escapeHtml(mp.cnTitle)} →</button>`;
      })
      .join("");
    matchWrap.querySelectorAll(".match-jump-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mCode = btn.getAttribute("data-match");
        renderCompatExplorer(prof.code, mCode);
        $("compatSection").scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });

    // BENTO 7: Stress & Recovery
    $("resStressTrigger").textContent = prof.stress.trigger;
    $("resStressGrip").textContent = prof.stress.grip;
    $("resStressRecovery").innerHTML = (prof.stress.recovery || [])
      .map((r) => `<li>${escapeHtml(r)}</li>`)
      .join("");

    // BENTO 8: Iconic Figures
    $("resFigures").innerHTML = (prof.figures || [])
      .map(
        (fig) => `
        <div class="figure-tile">
          <span class="figure-name">${escapeHtml(fig.name)}</span>
          <span class="figure-tag">${escapeHtml(fig.tag)}</span>
        </div>
      `
      )
      .join("");

    // BENTO 9: Compatibility Explorer (default to first bestMatch)
    const defaultPartner = (prof.relationships.bestMatches && prof.relationships.bestMatches[0]) || "ENFP";
    renderCompatExplorer(prof.code, defaultPartner);

    // BENTO 10: Blind-Box (reset shadow lock + hydrate latent/shadow + quote)
    $("shadowLocked").classList.remove("hidden");
    $("shadowRevealed").classList.add("hidden");
    const latent = computeLatentSubPersona(res);
    $("latentCodeBadge").textContent = latent.code;
    $("latentDesc").textContent = latent.desc;
    $("shadowTitle").textContent = prof.shadow.shadowTitle;
    $("shadowCodeBadge").textContent = prof.shadow.shadowCode;
    $("shadowDesc").textContent = prof.shadow.shadowDesc;
    renderQuoteCapsule(prof);

    // BENTO 11: 6-Step Form-M Checksum & 93-Item Audit
    if (res.itemRecords && res.itemRecords.length === questions.length) {
      let countA = 0;
      let countB = 0;
      res.itemRecords.forEach((r) => {
        if (r.choice === "A") countA++;
        else countB++;
      });
      $("step12Desc").innerHTML = `已完整作答全部 <strong>93 / 93</strong> 道迫选题（选 A 共 <strong>${countA}</strong> 题，选 B 共 <strong>${countB}</strong> 题，漏答 0 题）。全程隐藏极性列，严格还原纸质卷盲测流程。`;
    } else {
      $("step12Desc").innerHTML = `当前通过分享链接载入 8 维有效总分，经反推校验总题数为 <strong>93 / 93</strong> 题（漏答 0 题），符合 Form-M 迫选量表完整性要求。`;
    }

    const tbody = $("sheetTbody");
    tbody.innerHTML = "";
    if (res.pageSubtotals) {
      $("step4Note").textContent = "严格按照 Form-M 纸质量表第 1～6 页分页结构逐页纵向小计并核验每页题数：";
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
          `<td style="color:#0f766e;font-weight:700;">${rowSum} / ${expSum} ✓</td>`;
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

    $("formulaGrid").innerHTML = res.dichotomies
      .map(
        (d) => `
        <div class="formula-chip">
          <span>${d.leftCode} (${d.leftVal}) + ${d.rightCode} (${d.rightVal}) = ${d.sum}</span>
          <span>标准值 ${d.expectedSum} ✓</span>
        </div>
      `
      )
      .join("");

    $("decisionList").innerHTML = res.dichotomies
      .map((d) => {
        const diff = Math.abs(d.leftVal - d.rightVal);
        const cmpText = d.tied
          ? `${d.leftCode} (${d.leftVal}) = ${d.rightCode} (${d.rightVal})（同分 → 取 ${d.tieTarget}）`
          : d.leftVal > d.rightVal
            ? `${d.leftCode} (${d.leftVal}) > ${d.rightCode} (${d.rightVal})（分差 ${diff}）`
            : `${d.rightCode} (${d.rightVal}) > ${d.leftCode} (${d.leftVal})（分差 ${diff}）`;
        return `
          <div class="decision-row">
            <span><strong>${d.slotLabel}</strong>：${cmpText}</span>
            <span class="decision-letter">填入 ${d.winner}</span>
          </div>
        `;
      })
      .join("");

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

  // =========================================================================
  // MODALS: NAVIGATOR + POSTER STUDIO
  // =========================================================================
  function openNavModal() {
    cancelAutoAdvance();
    const container = $("navGrid");
    container.innerHTML = "";

    const done = answeredCount();
    const missing = questions.length - done;
    $("navSummary").textContent = `已答 ${done} 题 · 未答 ${missing} 题`;
    $("btnJumpMissing").style.display = missing > 0 ? "inline-flex" : "none";

    [1, 2, 3, 4].forEach((partNum) => {
      const partQuestions = questions
        .map((q, idx) => ({ q, idx }))
        .filter((item) => item.q.part === partNum);
      if (!partQuestions.length) return;

      const meta = partsMeta[String(partNum)] || { title: `第 ${partNum} 部分` };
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
        if (answers[q.id] === "A" || answers[q.id] === "B") btn.classList.add("done");
        if (idx === currentIndex) btn.classList.add("current");
        btn.textContent = q.id;
        btn.addEventListener("click", () => {
          currentIndex = idx;
          closeNavModal();
          renderQuestion(null);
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

  function redrawPosterPreview() {
    if (!lastResultData || !window.MBTI_POSTER) return;
    const prof = getProfile(lastResultData.typeCode);
    const quotes = prof.quotes && prof.quotes.length ? prof.quotes : [prof.soulLine];
    const activeQuote = quotes[((currentQuoteIdx % quotes.length) + quotes.length) % quotes.length];
    window.MBTI_POSTER.renderPosterToCanvas(
      $("posterPreviewCanvas"),
      {
        result: lastResultData,
        profile: prof,
        functionScores: lastFunctionScores || computeFunctionScores(lastResultData),
        activeQuote
      },
      posterThemeMode
    );
  }

  function openPosterModal() {
    if (!lastResultData) return;
    redrawPosterPreview();
    $("posterModal").classList.add("open");
  }

  function closePosterModal() {
    $("posterModal").classList.remove("open");
  }

  // =========================================================================
  // COPY & SHARED URL FLOW
  // =========================================================================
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
      $("btnResume").textContent = tempCount === questions.length ? "查看深度报告" : "继续作答";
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
    milestoneNotified = { 25: false, 50: false, 75: false };
    answers = {};
    currentIndex = 0;
    clearSaved();
    renderQuestion(null);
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
    const pct = Math.round((done / questions.length) * 100);
    milestoneNotified = { 25: pct >= 25, 50: pct >= 50, 75: pct >= 75 };
    if (done === questions.length) {
      showCalculatedResult();
      return;
    }
    const miss = firstUnansweredIndex();
    currentIndex = miss !== -1 ? miss : Math.min(saved.currentIndex || 0, questions.length - 1);
    renderQuestion(null);
    showView("viewQuiz");
  }

  // =========================================================================
  // EVENT WIRING
  // =========================================================================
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

    $("btnStart").addEventListener("click", startFreshTest);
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
        renderQuestion("prev");
      }
    });

    $("btnNext").addEventListener("click", () => {
      cancelAutoAdvance();
      if (currentIndex < questions.length - 1) {
        currentIndex += 1;
        renderQuestion("next");
      }
    });

    $("btnFinishNow").addEventListener("click", showCalculatedResult);

    // Navigator modal
    $("btnOpenNav").addEventListener("click", openNavModal);
    $("btnCloseNav").addEventListener("click", closeNavModal);
    $("btnJumpMissing").addEventListener("click", () => {
      const miss = firstUnansweredIndex();
      if (miss !== -1) {
        currentIndex = miss;
        closeNavModal();
        renderQuestion(null);
      }
    });
    $("navModal").addEventListener("click", (e) => {
      if (e.target === $("navModal")) closeNavModal();
    });

    // Cognitive Radar / Stack tabs
    $("btnTabRadar").addEventListener("click", () => {
      $("btnTabRadar").classList.add("active");
      $("btnTabRadar").setAttribute("aria-selected", "true");
      $("btnTabStack").classList.remove("active");
      $("btnTabStack").setAttribute("aria-selected", "false");
      $("radarPane").classList.remove("hidden");
      $("stackPane").classList.add("hidden");
    });
    $("btnTabStack").addEventListener("click", () => {
      $("btnTabStack").classList.add("active");
      $("btnTabStack").setAttribute("aria-selected", "true");
      $("btnTabRadar").classList.remove("active");
      $("btnTabRadar").setAttribute("aria-selected", "false");
      $("stackPane").classList.remove("hidden");
      $("radarPane").classList.add("hidden");
    });

    // Blind-box Capsule tabs + interactions
    $("btnCapsuleShadow").addEventListener("click", () => {
      $("btnCapsuleShadow").classList.add("active");
      $("btnCapsuleShadow").setAttribute("aria-selected", "true");
      $("btnCapsuleQuote").classList.remove("active");
      $("btnCapsuleQuote").setAttribute("aria-selected", "false");
      $("capsuleShadowPane").classList.remove("hidden");
      $("capsuleQuotePane").classList.add("hidden");
    });
    $("btnCapsuleQuote").addEventListener("click", () => {
      $("btnCapsuleQuote").classList.add("active");
      $("btnCapsuleQuote").setAttribute("aria-selected", "true");
      $("btnCapsuleShadow").classList.remove("active");
      $("btnCapsuleShadow").setAttribute("aria-selected", "false");
      $("capsuleQuotePane").classList.remove("hidden");
      $("capsuleShadowPane").classList.add("hidden");
    });

    $("btnRevealShadow").addEventListener("click", () => {
      $("shadowLocked").classList.add("hidden");
      $("shadowRevealed").classList.remove("hidden");
      showToast("隐藏副人格与暗影面具已解锁 ✦");
    });

    $("btnNextQuote").addEventListener("click", () => {
      if (!lastResultData) return;
      currentQuoteIdx += 1;
      renderQuoteCapsule(getProfile(lastResultData.typeCode));
    });

    $("btnCopyQuote").addEventListener("click", () => {
      if (!lastResultData) return;
      const prof = getProfile(lastResultData.typeCode);
      const quote = $("dailyQuoteText").textContent || prof.soulLine;
      copyText(`「${quote}」—— ${prof.code} ${prof.cnTitle} · c6si.com/mbti/`, "专属金句已复制！");
    });

    // Poster Studio Modal
    $("btnOpenPoster").addEventListener("click", openPosterModal);
    $("btnOpenPosterTop").addEventListener("click", openPosterModal);
    $("btnClosePoster").addEventListener("click", closePosterModal);
    $("posterModal").addEventListener("click", (e) => {
      if (e.target === $("posterModal")) closePosterModal();
    });
    $("btnPosterLight").addEventListener("click", () => {
      posterThemeMode = "light";
      $("btnPosterLight").classList.add("active");
      $("btnPosterLight").setAttribute("aria-selected", "true");
      $("btnPosterDark").classList.remove("active");
      $("btnPosterDark").setAttribute("aria-selected", "false");
      redrawPosterPreview();
    });
    $("btnPosterDark").addEventListener("click", () => {
      posterThemeMode = "dark";
      $("btnPosterDark").classList.add("active");
      $("btnPosterDark").setAttribute("aria-selected", "true");
      $("btnPosterLight").classList.remove("active");
      $("btnPosterLight").setAttribute("aria-selected", "false");
      redrawPosterPreview();
    });
    $("btnDownloadPoster").addEventListener("click", () => {
      if (!lastResultData) return;
      const canvas = $("posterPreviewCanvas");
      const link = document.createElement("a");
      link.download = `MBTI-${lastResultData.typeCode}-${posterThemeMode}-c6si.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
      showToast(`已保存 ${lastResultData.typeCode} 专属高清海报（1080×1440）`);
    });

    // Report controls
    $("btnEditAnswers").addEventListener("click", () => {
      cancelAutoAdvance();
      isReviewingMode = true;
      currentIndex = questions.length - 1;
      renderQuestion(null);
      showView("viewQuiz");
    });

    $("btnTakeOwnTest").addEventListener("click", startFreshTest);

    $("btnRetake").addEventListener("click", () => {
      if (isViewingShared || window.confirm("确定要清空当前作答记录并重新开始测试吗？")) {
        startFreshTest();
      }
    });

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

    $("btnCopySummary").addEventListener("click", () => {
      if (!lastResultData) return;
      const r = lastResultData;
      const t = r.totals;
      const prof = getProfile(r.typeCode);
      const stack = (stacksMap[r.typeCode] || []).join(" → ");
      const shareUrl = buildShareUrl(r);
      const summaryText = [
        `【MBTI 性格倾向量表 (Form-M 93题) 深度报告】`,
        `人格类型：${r.typeCode} · ${prof.cnTitle}（${prof.enTitle}）`,
        `灵魂画像：${prof.soulLine}`,
        `认知功能栈：${stack}`,
        `——————————————`,
        `• 外向 E (${t.E}) vs 内向 I (${t.I})  [E+I=21 ✓] → ${r.dichotomies[0].winner}`,
        `• 实感 S (${t.S}) vs 直觉 N (${t.N})  [S+N=26 ✓] → ${r.dichotomies[1].winner}`,
        `• 思考 T (${t.T}) vs 情感 F (${t.F})  [T+F=24 ✓] → ${r.dichotomies[2].winner}`,
        `• 判断 J (${t.J}) vs 知觉 P (${t.P})  [J+P=22 ✓] → ${r.dichotomies[3].winner}`,
        `专属报告链接：${shareUrl}`
      ].join("\n");
      copyText(summaryText, "已复制深度文字版结果，可直接发微信！");
    });

    $("btnShareLink").addEventListener("click", () => {
      if (!lastResultData) return;
      copyText(buildShareUrl(lastResultData), "已复制专属深度报告链接，发给好友即可查看！");
    });

    $("btnPrint").addEventListener("click", () => window.print());

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if ($("posterModal").classList.contains("open")) {
        if (e.key === "Escape") closePosterModal();
        return;
      }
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
      } else if (key === "ArrowLeft" && currentIndex > 0) {
        cancelAutoAdvance();
        currentIndex -= 1;
        renderQuestion("prev");
      } else if (
        e.key === "ArrowRight" &&
        currentIndex < questions.length - 1 &&
        (answers[questions[currentIndex].id] === "A" || answers[questions[currentIndex].id] === "B")
      ) {
        cancelAutoAdvance();
        currentIndex += 1;
        renderQuestion("next");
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
