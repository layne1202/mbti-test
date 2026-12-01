(function () {
  "use strict";

  const FONT_SANS =
    '-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';

  const THEMES = {
    light: {
      nt: { bg1: "#faf9ff", bg2: "#eef2ff", card: "#ffffff", surface: "#f6f7fb", border: "#e2e8f0", ink: "#0f172a", muted: "#475569", faint: "#94a3b8", accent: "#6d28d9", accent2: "#4f46e5", soft: "rgba(109,40,217,0.10)" },
      nf: { bg1: "#f6fefb", bg2: "#ecfdf5", card: "#ffffff", surface: "#f5faf8", border: "#d8ebe4", ink: "#0f172a", muted: "#475569", faint: "#94a3b8", accent: "#059669", accent2: "#0d9488", soft: "rgba(5,150,105,0.10)" },
      sj: { bg1: "#f6faff", bg2: "#eff6ff", card: "#ffffff", surface: "#f4f7fc", border: "#dbe7f5", ink: "#0f172a", muted: "#475569", faint: "#94a3b8", accent: "#2563eb", accent2: "#0284c7", soft: "rgba(37,99,235,0.10)" },
      sp: { bg1: "#fffdf6", bg2: "#fffbeb", card: "#ffffff", surface: "#fbf8f2", border: "#f1e5ce", ink: "#0f172a", muted: "#475569", faint: "#94a3b8", accent: "#d97706", accent2: "#ea580c", soft: "rgba(217,119,6,0.11)" }
    },
    dark: {
      nt: { bg1: "#0c0a18", bg2: "#151226", card: "#12101f", surface: "#1a172b", border: "rgba(255,255,255,0.10)", ink: "#f8fafc", muted: "#cbd5e1", faint: "#64748b", accent: "#a78bfa", accent2: "#818cf8", soft: "rgba(167,139,250,0.16)" },
      nf: { bg1: "#071412", bg2: "#0c1f1b", card: "#0d1b18", surface: "#132622", border: "rgba(255,255,255,0.10)", ink: "#f8fafc", muted: "#cbd5e1", faint: "#64748b", accent: "#34d399", accent2: "#2dd4bf", soft: "rgba(52,211,153,0.16)" },
      sj: { bg1: "#08101c", bg2: "#0f1c30", card: "#0f1726", surface: "#172236", border: "rgba(255,255,255,0.10)", ink: "#f8fafc", muted: "#cbd5e1", faint: "#64748b", accent: "#60a5fa", accent2: "#38bdf8", soft: "rgba(96,165,250,0.16)" },
      sp: { bg1: "#161007", bg2: "#221809", card: "#1a140c", surface: "#261d11", border: "rgba(255,255,255,0.10)", ink: "#f8fafc", muted: "#cbd5e1", faint: "#94a3b8", accent: "#fbbf24", accent2: "#fb923c", soft: "rgba(251,191,36,0.16)" }
    }
  };

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const chars = Array.from(String(text || ""));
    const lines = [];
    let line = "";
    for (let i = 0; i < chars.length; i++) {
      const test = line + chars[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = chars[i];
        if (lines.length >= maxLines - 1) {
          let rest = line + chars.slice(i + 1).join("");
          while (ctx.measureText(rest + "…").width > maxWidth && rest.length > 1) {
            rest = rest.slice(0, -1);
          }
          lines.push(rest + (i + 1 < chars.length ? "…" : ""));
          return lines;
        }
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawMiniRadar(ctx, cx, cy, radius, fnScores, palette, isDark) {
    const order = ["Ni", "Ne", "Ti", "Te", "Fi", "Fe", "Si", "Se"];
    const step = (Math.PI * 2) / order.length;

    // 3 concentric octagon rings
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.10)" : "rgba(15,23,42,0.09)";
    ctx.lineWidth = 1.5;
    for (const ratio of [0.38, 0.68, 1.0]) {
      ctx.beginPath();
      for (let i = 0; i < order.length; i++) {
        const ang = -Math.PI / 2 + i * step;
        const x = cx + Math.cos(ang) * radius * ratio;
        const y = cy + Math.sin(ang) * radius * ratio;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Spokes + Labels
    ctx.font = `700 18px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < order.length; i++) {
      const ang = -Math.PI / 2 + i * step;
      const x = cx + Math.cos(ang) * radius;
      const y = cy + Math.sin(ang) * radius;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.stroke();

      const lx = cx + Math.cos(ang) * (radius + 26);
      const ly = cy + Math.sin(ang) * (radius + 26);
      ctx.fillStyle = palette.muted;
      ctx.fillText(order[i], lx, ly);
    }

    // Data polygon
    ctx.beginPath();
    for (let i = 0; i < order.length; i++) {
      const code = order[i];
      const val = Math.max(0.18, (fnScores[code] || 40) / 100);
      const ang = -Math.PI / 2 + i * step;
      const x = cx + Math.cos(ang) * radius * val;
      const y = cy + Math.sin(ang) * radius * val;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = palette.soft;
    ctx.fill();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Vertices
    for (let i = 0; i < order.length; i++) {
      const code = order[i];
      const val = Math.max(0.18, (fnScores[code] || 40) / 100);
      const ang = -Math.PI / 2 + i * step;
      const x = cx + Math.cos(ang) * radius * val;
      const y = cy + Math.sin(ang) * radius * val;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = palette.accent;
      ctx.fill();
    }
  }

  function renderPosterToCanvas(canvas, payload, mode) {
    if (!canvas || !payload) return;
    const isDark = mode === "dark";
    const tempKey = (payload.profile.temperament || "NT").toLowerCase();
    const palette = (THEMES[isDark ? "dark" : "light"][tempKey]) || THEMES.light.nt;

    const W = 1080;
    const H = 1440;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // 1. Background + diffused ambient orbs
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, palette.bg1);
    bg.addColorStop(1, palette.bg2);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const glow1 = ctx.createRadialGradient(180, 180, 0, 180, 180, 420);
    glow1.addColorStop(0, palette.soft);
    glow1.addColorStop(1, "transparent");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(920, 1260, 0, 920, 1260, 440);
    glow2.addColorStop(0, palette.soft);
    glow2.addColorStop(1, "transparent");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    // 2. Main Editorial Frame
    ctx.save();
    ctx.shadowColor = isDark ? "rgba(0,0,0,0.55)" : "rgba(15,23,42,0.09)";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    roundRect(ctx, 56, 56, W - 112, H - 112, 36);
    ctx.fillStyle = palette.card;
    ctx.fill();
    ctx.restore();

    roundRect(ctx, 56, 56, W - 112, H - 112, 36);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 3. Top Meta Rail
    const prof = payload.profile;
    const tempMeta = (window.MBTI_TEMPERAMENTS || {})[prof.temperament] || { badge: "MBTI Form-M" };

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `700 20px ${FONT_SANS}`;
    const pillText = tempMeta.badge;
    const pillW = ctx.measureText(pillText).width + 36;
    roundRect(ctx, 108, 106, pillW, 40, 20);
    ctx.fillStyle = palette.soft;
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.fillText(pillText, 126, 127);

    ctx.textAlign = "right";
    ctx.fillStyle = palette.faint;
    ctx.font = `600 19px ${FONT_SANS}`;
    ctx.fillText(`FORM-M 93 题标准测评 · 人群占比 ${prof.rarity}`, W - 108, 127);

    // 4. Big Type Code + Title + Soul Line
    ctx.textAlign = "left";
    ctx.fillStyle = palette.ink;
    ctx.font = `900 124px ${FONT_SANS}`;
    ctx.fillText(prof.code, 104, 248);

    const codeW = ctx.measureText(prof.code).width;
    ctx.fillStyle = palette.ink;
    ctx.font = `800 42px ${FONT_SANS}`;
    ctx.fillText(prof.cnTitle, 126 + codeW, 232);

    ctx.fillStyle = palette.accent;
    ctx.font = `700 21px ${FONT_SANS}`;
    ctx.fillText(prof.enTitle.toUpperCase(), 126 + codeW, 276);

    ctx.fillStyle = palette.muted;
    ctx.font = `500 26px ${FONT_SANS}`;
    const soulLines = wrapLines(ctx, prof.soulLine, W - 216, 2);
    soulLines.forEach((line, i) => {
      ctx.fillText(line, 108, 344 + i * 38);
    });

    // Keyword chips
    let kx = 108;
    const ky = soulLines.length > 1 ? 426 : 398;
    ctx.font = `600 20px ${FONT_SANS}`;
    for (const kw of (prof.keywords || []).slice(0, 5)) {
      const label = `# ${kw}`;
      const kwW = ctx.measureText(label).width + 30;
      if (kx + kwW > W - 108) break;
      roundRect(ctx, kx, ky, kwW, 40, 20);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = palette.ink;
      ctx.fillText(label, kx + 15, ky + 21);
      kx += kwW + 12;
    }

    // 5. Middle Dual Bento: Left = 4 Dichotomies, Right = Mini 8-Function Radar
    const midY = ky + 72;
    const leftW = 500;
    const rightX = 108 + leftW + 24;
    const rightW = W - 108 - rightX;
    const midH = 420;

    // Left panel
    roundRect(ctx, 108, midY, leftW, midH, 24);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = palette.accent;
    ctx.font = `700 17px ${FONT_SANS}`;
    ctx.fillText("FOUR DICHOTOMIES · 四维倾向", 136, midY + 34);

    let dy = midY + 76;
    for (const d of payload.result.dichotomies) {
      const leftPct = Math.round((d.leftVal / d.sum) * 100);
      const rightPct = 100 - leftPct;
      const leftWin = d.winner === d.leftCode;

      ctx.textAlign = "left";
      ctx.fillStyle = leftWin ? palette.accent : palette.faint;
      ctx.font = `${leftWin ? "800" : "500"} 21px ${FONT_SANS}`;
      ctx.fillText(`${d.leftName} ${leftPct}%`, 136, dy);

      ctx.textAlign = "right";
      ctx.fillStyle = !leftWin ? palette.accent : palette.faint;
      ctx.font = `${!leftWin ? "800" : "500"} 21px ${FONT_SANS}`;
      ctx.fillText(`${rightPct}% ${d.rightName}`, 108 + leftW - 28, dy);

      const barX = 136;
      const barW = leftW - 56;
      const barY = dy + 20;
      const splitW = Math.round((barW * leftPct) / 100);

      const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      barGrad.addColorStop(0, palette.accent);
      barGrad.addColorStop(1, palette.accent2);

      roundRect(ctx, barX, barY, Math.max(10, splitW - 3), 12, 6);
      ctx.fillStyle = leftWin ? barGrad : (isDark ? "rgba(255,255,255,0.12)" : "#cbd5e1");
      ctx.fill();

      roundRect(ctx, barX + splitW + 3, barY, Math.max(10, barW - splitW - 3), 12, 6);
      ctx.fillStyle = !leftWin ? barGrad : (isDark ? "rgba(255,255,255,0.12)" : "#cbd5e1");
      ctx.fill();

      dy += 84;
    }

    // Right panel (Mini Radar)
    roundRect(ctx, rightX, midY, rightW, midH, 24);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = palette.accent;
    ctx.font = `700 17px ${FONT_SANS}`;
    ctx.fillText("JUNGIAN RADAR · 荣格八维", rightX + 26, midY + 34);

    drawMiniRadar(ctx, rightX + rightW / 2, midY + 232, 114, payload.functionScores, palette, isDark);

    // 6. Cognitive Stack Strip
    const stackY = midY + midH + 24;
    const stack = (window.MBTI_STACKS || {})[prof.code] || [];
    const fnMeta = window.MBTI_FUNCTIONS || {};
    const roles = ["① 主导", "② 辅助", "③ 第三", "④ 劣势"];
    const gap = 16;
    const boxW = (W - 216 - gap * 3) / 4;

    stack.forEach((fn, idx) => {
      const bx = 108 + idx * (boxW + gap);
      roundRect(ctx, bx, stackY, boxW, 132, 20);
      ctx.fillStyle = idx === 0 ? palette.soft : palette.surface;
      ctx.fill();
      ctx.strokeStyle = idx === 0 ? palette.accent : palette.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = idx === 0 ? palette.accent : palette.faint;
      ctx.font = `700 16px ${FONT_SANS}`;
      ctx.fillText(roles[idx], bx + 20, stackY + 30);

      ctx.fillStyle = palette.ink;
      ctx.font = `800 36px ${FONT_SANS}`;
      ctx.fillText(fn, bx + 20, stackY + 72);

      ctx.fillStyle = palette.muted;
      ctx.font = `600 18px ${FONT_SANS}`;
      ctx.fillText((fnMeta[fn] && fnMeta[fn].cn) || fn, bx + 20, stackY + 108);
    });

    // 7. Curated Quote Strip
    const qY = stackY + 156;
    roundRect(ctx, 108, qY, W - 216, 126, 22);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = palette.accent;
    ctx.font = `900 42px ${FONT_SANS}`;
    ctx.fillText("“", 136, qY + 42);

    ctx.fillStyle = palette.ink;
    ctx.font = `600 23px ${FONT_SANS}`;
    const qLines = wrapLines(ctx, payload.activeQuote || prof.soulLine, W - 320, 2);
    qLines.forEach((line, i) => {
      ctx.fillText(line, 180, qY + 46 + i * 36);
    });

    // 8. Footer Colophon
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(108, H - 132);
    ctx.lineTo(W - 108, H - 132);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = palette.faint;
    ctx.font = `500 19px ${FONT_SANS}`;
    ctx.fillText("MBTI Form-M 93 题标准盲测 · 四组恒等式校验通过", 108, H - 96);

    ctx.textAlign = "right";
    ctx.fillStyle = palette.accent;
    ctx.font = `700 21px ${FONT_SANS}`;
    ctx.fillText("c6si.com/mbti/", W - 108, H - 96);
  }

  window.MBTI_POSTER = {
    renderPosterToCanvas
  };
})();
