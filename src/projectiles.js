const RAINBOW_COLORS = ["#ef4444", "#f97316", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#f8fafc"];
const MONOCHROME_COLORS = ["#020617", "#4b5563", "#9ca3af", "#f8fafc"];
export function rgbGradient(ctx,tick,x,y,w,h) {
  const gradient=ctx.createLinearGradient(x,y,x+w,y+h)
  for(let i=0;i<=12;i++){
    const phase=tick/360+i/16
    const channels=[0,1,2].map(k=>Math.round(35+220*Math.pow(.5+.5*Math.cos(2*Math.PI*(phase-k/3)),2)))
    gradient.addColorStop(i/12,'rgb('+channels.join(',')+')')
  }
  return gradient
}

export function drawProjectile(ctx,proj,clock) {
  ctx.save();
  const r=proj.radius || 10
  const rgb=proj.rgb && rgbGradient(ctx,clock,proj.x-r,proj.y-r,r*2,r*2)

  if (proj.type === "greenresidue") {
    ctx.fillStyle = rgb || "rgba(22,163,74,0.62)";
    ctx.beginPath();
    ctx.ellipse(proj.x, proj.y - 3, proj.radius || 60, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#14532d";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (proj.type === "graypeak") {
    ctx.fillStyle = rgb || "#6b7280";
    ctx.strokeStyle = "#1f2937";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(proj.x, proj.y + proj.height);
    ctx.lineTo(proj.x + proj.width * 0.18, proj.y + proj.height * 0.35);
    ctx.lineTo(proj.x + proj.width * 0.42, proj.y + proj.height * 0.58);
    ctx.lineTo(proj.x + proj.width * 0.62, proj.y);
    ctx.lineTo(proj.x + proj.width, proj.y + proj.height);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (proj.type === "snowflake") {
    ctx.fillStyle = rgb || "rgba(96,165,250,0.22)";
    ctx.beginPath();
    ctx.arc(proj.x, proj.y, proj.radius + 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 7;
    for (let angle = 0; angle < Math.PI; angle += Math.PI / 3) {
      ctx.beginPath();
      ctx.moveTo(proj.x - Math.cos(angle) * proj.radius, proj.y - Math.sin(angle) * proj.radius);
      ctx.lineTo(proj.x + Math.cos(angle) * proj.radius, proj.y + Math.sin(angle) * proj.radius);
      ctx.stroke();
    }
    ctx.strokeStyle = rgb || "#dbeafe";
    ctx.lineWidth = 4;
    for (let angle = 0; angle < Math.PI; angle += Math.PI / 3) {
      ctx.beginPath();
      ctx.moveTo(proj.x - Math.cos(angle) * proj.radius, proj.y - Math.sin(angle) * proj.radius);
      ctx.lineTo(proj.x + Math.cos(angle) * proj.radius, proj.y + Math.sin(angle) * proj.radius);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (proj.type === "yellowwave") {
    const waveWidth = proj.width || 44;
    const waveHeight = proj.height || 92;
    const gradient = ctx.createLinearGradient(proj.x, proj.y - waveHeight, proj.x, proj.y);
    gradient.addColorStop(0, "rgba(254,240,138,0.12)");
    gradient.addColorStop(0.45, "rgba(250,204,21,0.76)");
    gradient.addColorStop(1, "rgba(202,138,4,0.95)");
    ctx.fillStyle = rgb || gradient;
    ctx.fillRect(proj.x - waveWidth / 2, proj.y - waveHeight, waveWidth, waveHeight);
    ctx.strokeStyle = "#a16207";
    ctx.lineWidth = 3;
    ctx.strokeRect(proj.x - waveWidth / 2, proj.y - waveHeight, waveWidth, waveHeight);
    ctx.restore();
    return;
  }

  if (proj.type === "rainbowgrenade" || proj.type === "rainbowblast") {
    const colors = RAINBOW_COLORS;
    colors.forEach((color, index) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, proj.radius / colors.length);
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, Math.max(2, proj.radius - index * (proj.radius / colors.length)), 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();
    return;
  }

  if (proj.type === "orangeharpoon") {
    const direction = Math.sign(proj.vx || 1);
    ctx.strokeStyle = "#7c2d12";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(proj.x - direction * 18, proj.y);
    ctx.lineTo(proj.x + direction * 14, proj.y);
    ctx.stroke();
    ctx.fillStyle = rgb || "#fb923c";
    ctx.beginPath();
    ctx.moveTo(proj.x + direction * 18, proj.y);
    ctx.lineTo(proj.x + direction * 8, proj.y - 7);
    ctx.lineTo(proj.x + direction * 8, proj.y + 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  if (proj.type === "yellowspear") {
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(proj.x - Math.sign(proj.vx || 1) * 18, proj.y);
    ctx.lineTo(proj.x + Math.sign(proj.vx || 1) * 18, proj.y);
    ctx.stroke();

    ctx.strokeStyle = rgb || "#facc15";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(proj.x - Math.sign(proj.vx || 1) * 18, proj.y);
    ctx.lineTo(proj.x + Math.sign(proj.vx || 1) * 18, proj.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (proj.type === "rainbowball") {
    const colors = RAINBOW_COLORS;
    for (let i = colors.length - 1; i >= 0; i--) {
      ctx.fillStyle = rgb || colors[(i + Math.floor((clock * 1000/60) / 90)) % colors.length];
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, Math.max(2, proj.radius - i * 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(proj.x, proj.y, proj.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (proj.type === "monochromeball") {
    const colors = MONOCHROME_COLORS;
    for (let i = colors.length - 1; i >= 0; i--) {
      ctx.fillStyle = rgb || colors[(i + Math.floor((clock * 1000/60) / 110)) % colors.length];
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, Math.max(2, proj.radius - i * 1.1), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "#020617";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(proj.x, proj.y, proj.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (proj.type === "monochromewave") {
    const gradient = ctx.createLinearGradient(proj.x - proj.radius * 1.7, proj.y, proj.x + proj.radius * 1.7, proj.y);
    gradient.addColorStop(0, "rgba(2,6,23,0.95)");
    gradient.addColorStop(0.45, "rgba(156,163,175,0.78)");
    gradient.addColorStop(1, "rgba(248,250,252,0.9)");
    ctx.fillStyle = rgb || gradient;
    ctx.beginPath();
    ctx.ellipse(proj.x, proj.y, proj.radius * 1.8, proj.radius * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#020617";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(proj.x, proj.y, proj.radius * 1.8, proj.radius * 0.8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (proj.type === "pinkplus") {
    ctx.fillStyle = rgb || "#ec4899";
    ctx.strokeStyle = "#831843";
    ctx.lineWidth = 2;
    ctx.fillRect(proj.x - 3, proj.y - proj.radius, 6, proj.radius * 2);
    ctx.fillRect(proj.x - proj.radius, proj.y - 3, proj.radius * 2, 6);
    ctx.strokeRect(proj.x - 3, proj.y - proj.radius, 6, proj.radius * 2);
    ctx.strokeRect(proj.x - proj.radius, proj.y - 3, proj.radius * 2, 6);
    ctx.restore();
    return;
  }

  if (proj.type === "graywind") {
    const swirl = Math.floor((clock * 1000/60) / 70) % 3;
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(proj.x, proj.y, proj.radius + i * 5, Math.max(4, proj.radius - i * 2), (swirl + i) * 0.8, 0, Math.PI * 1.7);
      ctx.stroke();
    }
    ctx.fillStyle = rgb || "rgba(156,163,175,0.45)";
    ctx.beginPath();
    ctx.ellipse(proj.x, proj.y, proj.radius * 1.5, proj.radius * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (proj.type === "brownshift") {
    ctx.fillStyle = rgb || "#92400e";
    ctx.fillRect(proj.x - 10, proj.y - 15, 20, 30);
    ctx.strokeStyle = "#1c0a00";
    ctx.lineWidth = 3;
    ctx.strokeRect(proj.x - 10, proj.y - 15, 20, 30);
    ctx.restore();
    return;
  }

  ctx.fillStyle = rgb || proj.color;
  ctx.beginPath();
  ctx.arc(proj.x, proj.y, proj.radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle =
    proj.type === "whiteball" ||
    proj.type === "whitedrop" ||
    proj.type === "tripleball" ||
    proj.type === "purpleball" ||
    proj.type === "orangeball" ||
    proj.type === "orangeorb"
      ? "#000000"
      : "rgba(255, 255, 255, 0.6)";
  ctx.lineWidth =
    proj.type === "whiteball" ||
    proj.type === "whitedrop" ||
    proj.type === "tripleball" ||
    proj.type === "purpleball" ||
    proj.type === "orangeball" ||
    proj.type === "orangeorb"
      ? 3
      : 2;
  ctx.stroke();

  ctx.restore();
};
