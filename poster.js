(function () {
  "use strict";

  const FONT_SERIF =
    '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, serif';
  const FONT_SANS =
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';

  // 3 Curated Magazine Print Skins (Paper · Gallery · Midnight Study)
  const SKINS = {
    paper: {
      nt: { bg1: "#f9f5ee", bg2: "#efe7dc", card: "#fffdf9", surface: "#f5efe6", border: "#dfd6c7", ink: "#26221e", muted: "#5c534a", faint: "#8f857a", accent: "#6b5082", accent2: "#8a6da3", soft: "rgba(107,80,130,0.11)" },
      nf: { bg1: "#f8f6ef", bg2: "#eceae0", card: "#fffdf9", surface: "#f2f3ec", border: "#d8ddd3", ink: "#26221e", muted: "#58524a", faint: "#8b8378", accent: "#3d6e5c", accent2: "#63927e", soft: "rgba(61,110,92,0.11)" },
      sj: { bg1: "#f7f5f0", bg2: "#ebe8e2", card: "#fffdf9", surface: "#f1f2f0", border: "#d6dce0", ink: "#26221e", muted: "#58524a", faint: "#8a8278", accent: "#3d5f7d", accent2: "#6083a3", soft: "rgba(61,95,125,0.11)" },
      sp: { bg1: "#faf6ee", bg2: "#f1e6d8", card: "#fffdf9", surface: "#f7efe4", border: "#e4d5c3", ink: "#26221e", muted: "#5e5347", faint: "#918374", accent: "#ad6832", accent2: "#cb874f", soft: "rgba(173,104,50,0.12)" }
    },
    gallery: {
      nt: { bg1: "#fdfdfc", bg2: "#f6f5f2", card: "#ffffff", surface: "#f7f5fa", border: "#e7e3ec", ink: "#1f1d1b", muted: "#5b5752", faint: "#948e86", accent: "#6b5082", accent2: "#8a6da3", soft: "rgba(107,80,130,0.09)" },
      nf: { bg1: "#fdfdfc", bg2: "#f5f7f5", card: "#ffffff", surface: "#f4f8f6", border: "#dfe8e3", ink: "#1f1d1b", muted: "#575550", faint: "#8f8b84", accent: "#3d6e5c", accent2: "#63927e", soft: "rgba(61,110,92,0.09)" },
      sj: { bg1: "#fdfdfc", bg2: "#f4f6f9", card: "#ffffff", surface: "#f3f6f9", border: "#dfe5ec", ink: "#1f1d1b", muted: "#575550", faint: "#8f8b84", accent: "#3d5f7d", accent2: "#6083a3", soft: "rgba(61,95,125,0.09)" },
      sp: { bg1: "#fdfdfc", bg2: "#faf6f0", card: "#ffffff", surface: "#fbf6ef", border: "#ece1d4", ink: "#1f1d1b", muted: "#5c544c", faint: "#948a7f", accent: "#ad6832", accent2: "#cb874f", soft: "rgba(173,104,50,0.10)" }
    },
    study: {
      nt: { bg1: "#181519", bg2: "#110f13", card: "#1e1a21", surface: "#27222b", border: "rgba(244,238,229,0.11)", ink: "#f5efe6", muted: "#c9bfb3", faint: "#8a7f73", accent: "#b89ad1", accent2: "#d2b9e8", soft: "rgba(184,154,209,0.16)" },
      nf: { bg1: "#131917", bg2: "#0d1210", card: "#18211e", surface: "#202c28", border: "rgba(244,238,229,0.11)", ink: "#f5efe6", muted: "#c8c2b8", faint: "#878177", accent: "#88bfa9", accent2: "#a8d6c3", soft: "rgba(136,191,169,0.16)" },
      sj: { bg1: "#13171d", bg2: "#0d1015", card: "#181e26", surface: "#212933", border: "rgba(244,238,229,0.11)", ink: "#f5efe6", muted: "#c8c2b8", faint: "#878177", accent: "#8cb4d6", accent2: "#accde8", soft: "rgba(140,180,214,0.16)" },
      sp: { bg1: "#1b1611", bg2: "#130f0b", card: "#231c15", surface: "#2d241b", border: "rgba(244,238,229,0.11)", ink: "#f5efe6", muted: "#d0c3b4", faint: "#948473", accent: "#dfa068", accent2: "#edc091", soft: "rgba(223,160,104,0.16)" }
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

    ctx.strokeStyle = isDark ? "rgba(245,239,230,0.11)" : "rgba(46,38,30,0.09)";
    ctx.lineWidth = 1.4;
    for (const ratio of [0.38, 0.7, 1.0]) {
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

    ctx.font = `700 18px ${FONT_SERIF}`;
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

      ctx.fillStyle = palette.muted;
      ctx.fillText(order[i], cx + Math.cos(ang) * (radius + 25), cy + Math.sin(ang) * (radius + 25));
    }

    ctx.beginPath();
    for (let i = 0; i < order.length; i++) {
      const code = order[i];
      const val = Math.max(0.2, (fnScores[code] || 40) / 100);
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
    ctx.lineWidth = 2.8;
    ctx.stroke();

    for (let i = 0; i < order.length; i++) {
      const code = order[i];
      const val = Math.max(0.2, (fnScores[code] || 40) / 100);
      const ang = -Math.PI / 2 + i * step;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * radius * val, cy + Math.sin(ang) * radius * val, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = palette.accent;
      ctx.fill();
    }
  }

  function renderPosterToCanvas(canvas, payload, skinName) {
    if (!canvas || !payload) return;
    const skinKey = SKINS[skinName] ? skinName : "paper";
    const isDark = skinKey === "study";
    const prof = payload.profile;
    const tempKey = (prof.temperament || "NT").toLowerCase();
    const palette = SKINS[skinKey][tempKey] || SKINS.paper.nt;

    const W = 1080;
    const H = 1440;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // 1. Editorial Paper Background + Soft Diffused Wash
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, palette.bg1);
    bg.addColorStop(1, palette.bg2);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const washA = ctx.createRadialGradient(170, 170, 0, 170, 170, 440);
    washA.addColorStop(0, palette.soft);
    washA.addColorStop(1, "transparent");
    ctx.fillStyle = washA;
    ctx.fillRect(0, 0, W, H);

    // 2. Magazine Monograph Frame (leaves safe bottom margin for Xiaohongshu UI)
    ctx.save();
    ctx.shadowColor = isDark ? "rgba(0,0,0,0.48)" : "rgba(42,34,26,0.08)";
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 14;
    roundRect(ctx, 56, 52, W - 112, H - 116, 30);
    ctx.fillStyle = palette.card;
    ctx.fill();
    ctx.restore();

    roundRect(ctx, 56, 52, W - 112, H - 116, 30);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner bookplate hairline border for Paper skin
    if (skinKey === "paper") {
      roundRect(ctx, 72, 68, W - 144, H - 148, 22);
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 3. Header Rail
    const tempMeta = (window.MBTI_TEMPERAMENTS || {})[prof.temperament] || { badge: "MBTI 深度画报" };
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `600 19px ${FONT_SANS}`;
    const pillW = ctx.measureText(tempMeta.badge).width + 34;
    roundRect(ctx, 108, 104, pillW, 38, 19);
    ctx.fillStyle = palette.soft;
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.fillText(tempMeta.badge, 125, 124);

    ctx.textAlign = "right";
    ctx.fillStyle = palette.faint;
    ctx.font = `500 18px ${FONT_SANS}`;
    ctx.fillText(`Form-M 九十三题 · 人群占比约 ${prof.rarity}`, W - 108, 124);

    // 4. Serif Type Code + Chinese Title + Soul Line
    ctx.textAlign = "left";
    ctx.fillStyle = palette.ink;
    ctx.font = `700 116px ${FONT_SERIF}`;
    ctx.fillText(prof.code, 106, 236);

    const codeW = ctx.measureText(prof.code).width;
    ctx.font = `700 42px ${FONT_SERIF}`;
    ctx.fillText(prof.cnTitle, 130 + codeW, 222);

    ctx.fillStyle = palette.accent;
    ctx.font = `italic 23px ${FONT_SERIF}`;
    ctx.fillText(prof.enTitle, 130 + codeW, 268);

    ctx.fillStyle = palette.muted;
    ctx.font = `500 26px ${FONT_SERIF}`;
    const soulLines = wrapLines(ctx, prof.soulLine, W - 216, 2);
    soulLines.forEach((line, i) => {
      ctx.fillText(line, 108, 330 + i * 38);
    });

    // Keyword tags
    let kx = 108;
    const ky = soulLines.length > 1 ? 412 : 386;
    ctx.font = `500 19px ${FONT_SANS}`;
    for (const kw of (prof.keywords || []).slice(0, 5)) {
      const label = `# ${kw}`;
      const kwW = ctx.measureText(label).width + 28;
      if (kx + kwW > W - 108) break;
      roundRect(ctx, kx, ky, kwW, 38, 19);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = palette.ink;
      ctx.fillText(label, kx + 14, ky + 20);
      kx += kwW + 10;
    }

    // 5. Sensory Aesthetic Strip (Color Swatch + Scent + Music + Drink)
    const sens = prof.sensory || {
      colorName: "林间月白",
      colorHex: palette.accent,
      scent: "松木与纸墨微香",
      music: "轻柔钢琴独奏",
      drink: "温热清茶"
    };
    const sensY = ky + 58;
    roundRect(ctx, 108, sensY, W - 216, 114, 20);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const colW = (W - 216) / 4;
    const sensCells = [
      { label: "灵魂底色", value: sens.colorName, swatch: sens.colorHex },
      { label: "专属气味", value: sens.scent },
      { label: "同频曲目", value: sens.music },
      { label: "灵魂饮品", value: sens.drink }
    ];
    sensCells.forEach((cell, idx) => {
      const cx = 108 + idx * colW;
      if (idx > 0) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, sensY + 22);
        ctx.lineTo(cx, sensY + 92);
        ctx.stroke();
      }
      ctx.textAlign = "left";
      ctx.fillStyle = palette.faint;
      ctx.font = `600 15px ${FONT_SANS}`;
      ctx.fillText(cell.label, cx + 20, sensY + 34);

      if (cell.swatch) {
        ctx.beginPath();
        ctx.arc(cx + 30, sensY + 72, 11, 0, Math.PI * 2);
        ctx.fillStyle = cell.swatch;
        ctx.fill();
        ctx.strokeStyle = palette.card;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = palette.ink;
        ctx.font = `700 20px ${FONT_SERIF}`;
        ctx.fillText(cell.value, cx + 50, sensY + 73);
      } else {
        ctx.fillStyle = palette.ink;
        ctx.font = `600 18px ${FONT_SERIF}`;
        const lines = wrapLines(ctx, cell.value, colW - 36, 2);
        lines.forEach((l, li) => {
          ctx.fillText(l, cx + 20, sensY + (lines.length > 1 ? 64 + li * 24 : 73));
        });
      }
    });

    // 6. Middle Dual Panel: Left = 4 Dichotomies, Right = Mini Jungian Radar
    const midY = sensY + 136;
    const leftW = 492;
    const rightX = 108 + leftW + 22;
    const rightW = W - 108 - rightX;
    const midH = 408;

    roundRect(ctx, 108, midY, leftW, midH, 22);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = palette.accent;
    ctx.font = `700 18px ${FONT_SERIF}`;
    ctx.fillText("四维倾向光谱", 134, midY + 34);

    let dy = midY + 78;
    for (const d of payload.result.dichotomies) {
      const leftPct = Math.round((d.leftVal / d.sum) * 100);
      const rightPct = 100 - leftPct;
      const leftWin = d.winner === d.leftCode;

      ctx.textAlign = "left";
      ctx.fillStyle = leftWin ? palette.accent : palette.faint;
      ctx.font = `${leftWin ? "700" : "500"} 20px ${FONT_SANS}`;
      ctx.fillText(`${d.leftName} ${leftPct}%`, 134, dy);

      ctx.textAlign = "right";
      ctx.fillStyle = !leftWin ? palette.accent : palette.faint;
      ctx.font = `${!leftWin ? "700" : "500"} 20px ${FONT_SANS}`;
      ctx.fillText(`${rightPct}% ${d.rightName}`, 108 + leftW - 26, dy);

      const barX = 134;
      const barW = leftW - 52;
      const barY = dy + 20;
      const splitW = Math.round((barW * leftPct) / 100);

      const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
      barGrad.addColorStop(0, palette.accent);
      barGrad.addColorStop(1, palette.accent2);

      roundRect(ctx, barX, barY, Math.max(10, splitW - 3), 11, 6);
      ctx.fillStyle = leftWin ? barGrad : (isDark ? "rgba(245,239,230,0.14)" : "rgba(132,122,111,0.25)");
      ctx.fill();

      roundRect(ctx, barX + splitW + 3, barY, Math.max(10, barW - splitW - 3), 11, 6);
      ctx.fillStyle = !leftWin ? barGrad : (isDark ? "rgba(245,239,230,0.14)" : "rgba(132,122,111,0.25)");
      ctx.fill();

      dy += 82;
    }

    roundRect(ctx, rightX, midY, rightW, midH, 22);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = palette.accent;
    ctx.font = `700 18px ${FONT_SERIF}`;
    ctx.fillText("荣格八维罗盘", rightX + 24, midY + 34);

    drawMiniRadar(ctx, rightX + rightW / 2, midY + 226, 110, payload.functionScores, palette, isDark);

    // 7. Curated Literary Quote Band
    const qY = midY + midH + 22;
    roundRect(ctx, 108, qY, W - 216, 126, 20);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = palette.accent;
    ctx.font = `700 44px ${FONT_SERIF}`;
    ctx.fillText("“", 136, qY + 46);

    ctx.fillStyle = palette.ink;
    ctx.font = `500 23px ${FONT_SERIF}`;
    const qLines = wrapLines(ctx, payload.activeQuote || prof.soulLine, W - 320, 2);
    qLines.forEach((line, i) => {
      ctx.fillText(line, 180, qY + 46 + i * 36);
    });

    // 8. Quiet Editorial Colophon (Safe zone above Xiaohongshu bottom chrome)
    const footY = H - 120;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(108, footY - 30);
    ctx.lineTo(W - 108, footY - 30);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = palette.faint;
    ctx.font = `500 18px ${FONT_SANS}`;
    ctx.fillText("探索你的 MBTI · Form-M 93 题标准量表", 108, footY + 4);

    ctx.textAlign = "right";
    ctx.fillStyle = palette.accent;
    ctx.font = `600 20px ${FONT_SERIF}`;
    ctx.fillText("c6si.com/mbti/", W - 108, footY + 4);
  }

  window.MBTI_POSTER = {
    renderPosterToCanvas
  };
})();
