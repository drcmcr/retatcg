// Imagen para compartir la tarjeta de cazador (historia 9:16 o publicación 4:5). Se arma con next/og (Satori):
// solo flexbox y estilos en línea. Satori no recorta esquinas con calc(), así que las esquinas pixel son cuadritos
// del color de lo que hay detrás. Nunca lleva nombre en Pocket ni ID de amigo.
import { ISO_D, WM_D } from "@/lib/brand-paths";

export type OgMedal = { name: string; tier: string; svg: string; h: number };
export type OgCard = {
  username: string; season: number; pr: number; isPrivate: boolean;
  rankLabel: string; finish: string; filled: number; next: string;
  identicon: { path: string; color: string };
  title: { text: string; svg: string | null; h: number } | null;
  showcase: OgMedal[];
  qr: { svg: string; url: string } | null;
};

const svg = (s: string) => `data:image/svg+xml;base64,${Buffer.from(s).toString("base64")}`;
const BG = "#0E0E12", CARD = "#121218", SURF = "#1A1A22";

/** Cuatro cuadritos en las esquinas: el corte pixel de la marca. El padre necesita position: relative. */
function Corners({ n, c }: { n: number; c: string }) {
  // Satori no respeta bien right/bottom en absolutos: una capa del tamaño del padre con dos filas de cuadritos.
  const row = { display: "flex", justifyContent: "space-between", width: "100%" } as const;
  const sq = { width: n, height: n, background: c };
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
      <div style={row}><div style={sq} /><div style={sq} /></div>
      <div style={row}><div style={sq} /><div style={sq} /></div>
    </div>
  );
}

/** Fondo de cuadros de la marca (16 px en la app; aquí a escala de la imagen). */
function checker(W: number, H: number, s: number) {
  return svg(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><pattern id="p" width="${s * 2}" height="${s * 2}" patternUnits="userSpaceOnUse"><rect width="${s * 2}" height="${s * 2}" fill="${BG}"/><rect width="${s}" height="${s}" fill="${SURF}"/><rect x="${s}" y="${s}" width="${s}" height="${s}" fill="${SURF}"/></pattern></defs><rect width="100%" height="100%" fill="url(#p)"/></svg>`);
}

export function ogCardTree(d: OgCard, format: "story" | "post") {
  const W = 1080, H = format === "story" ? 1920 : 1350;
  const logoH = format === "story" ? 180 : 120;
  const isoW = Math.round((logoH * 720) / 1575.29);
  const slotH = 300;
  const showQr = format === "story" && !!d.qr;
  return (
    <div style={{ width: W, height: H, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: format === "story" ? 56 : 36, backgroundColor: BG, fontFamily: "Bricolage", position: "relative" }}>
      <img src={checker(W, H, 48)} width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }} />
      <div style={{ display: "flex", alignItems: "center", gap: Math.round(logoH * 0.155) }}>
        <img src={svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 1575.29"><defs><linearGradient id="a" x1="0.15" y1="0.05" x2="0.85" y2="0.95"><stop offset="0" stop-color="#AAFF01"/><stop offset=".55" stop-color="#01EEFE"/><stop offset="1" stop-color="#5820FF"/></linearGradient></defs><path fill="url(#a)" d="${ISO_D}"/></svg>`)} width={isoW} height={logoH} />
        <img src={svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2226.06 382.997"><path fill="#F4F4F5" d="${WM_D}"/></svg>`)} width={Math.round(logoH * 2.89)} height={Math.round(logoH * 0.494)} />
      </div>

      <div style={{ display: "flex", padding: 18, background: d.finish, width: 900, position: "relative" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 26, background: CARD, padding: "40px 44px", width: "100%", position: "relative" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "Jersey", fontSize: 40, color: "#B4B4BE" }}>
            <span>TARJETA DE CAZADOR</span><span>T{d.season}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <img src={svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 7" shape-rendering="crispEdges"><rect width="7" height="7" fill="${CARD}"/><path fill="${d.identicon.color}" d="${d.identicon.path}"/></svg>`)} width={96} height={96} />
            <span style={{ fontSize: 72, fontWeight: 800, color: "#F4F4F5" }}>{d.username}</span>
          </div>
          {d.title && (
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              {d.title.svg && <img src={svg(d.title.svg)} width={40} height={Math.round((40 * d.title.h) / 32)} />}
              <span style={{ fontFamily: "Jersey", fontSize: 52, color: "#AAFF01" }}>{d.title.text.toUpperCase()}</span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontFamily: "Jersey", fontSize: 84, color: "#F4F4F5" }}>{d.rankLabel.toUpperCase()}</span>
            <span style={{ fontFamily: "Mono", fontSize: 44, color: "#AAFF01" }}>{d.isPrivate ? "" : `${d.pr.toLocaleString("es-MX")} PR`}</span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {Array.from({ length: 20 }, (_, i) => <div key={i} style={{ flex: 1, height: 22, background: i < d.filled ? "#AAFF01" : "#2A2A33" }} />)}
          </div>
          <span style={{ fontSize: 32, fontWeight: 700, color: "#D6D6DD", marginTop: -8 }}>{d.next}</span>
          {d.showcase.length > 0 && (
            <div style={{ display: "flex", gap: 18, padding: "18px 18px 18px 12px", background: "#5820FF", position: "relative" }}>
              {/* "VITRINA" en vertical: se gira un bloque del alto de los espacios (Satori no tiene writing-mode). */}
              <div style={{ width: 104, height: slotH, position: "relative", display: "flex" }}>
                <div style={{ position: "absolute", left: 52 - slotH / 2, top: slotH / 2 - 52, width: slotH, height: 104, transform: "rotate(-90deg)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Jersey", fontSize: 104, color: "#FFFFFF", lineHeight: 1 }}>VITRINA</div>
              </div>
              <div style={{ flex: 1, display: "flex", gap: 16 }}>
                {d.showcase.map((m, i) => (
                  <div key={i} style={{ flex: 1, height: slotH, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", gap: 10, background: CARD, padding: "20px 10px 18px", position: "relative" }}>
                    <img src={svg(m.svg)} width={120} height={Math.round((120 * m.h) / 32)} />
                    <span style={{ fontSize: 26, fontWeight: 700, color: "#F4F4F5", textAlign: "center" }}>{m.name}</span>
                    <span style={{ fontFamily: "Jersey", fontSize: 30, color: "#D6D6DD" }}>{m.tier.toUpperCase()}</span>
                    <Corners n={10} c="#5820FF" />
                  </div>
                ))}
              </div>
              <Corners n={10} c={CARD} />
            </div>
          )}
          <Corners n={14} c={d.finish.match(/#[0-9A-Fa-f]{6}/)?.[0] ?? "#4A4A56"} />
        </div>
        <Corners n={14} c={BG} />
      </div>

      {showQr && (
        <div style={{ display: "flex", alignItems: "center", gap: 32, background: CARD, padding: "22px 36px 22px 22px", position: "relative" }}>
          <img src={svg(d.qr!.svg)} width={200} height={200} />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 48, fontWeight: 800, color: "#F4F4F5" }}>Escanea y rétame en Reta</span>
            <span style={{ fontFamily: "Mono", fontSize: 30, color: "#D6D6DD" }}>{d.qr!.url}</span>
          </div>
          <Corners n={10} c={BG} />
        </div>
      )}
      <span style={{ fontSize: format === "story" ? 40 : 36, fontWeight: 700, color: "#D6D6DD", background: BG, padding: "6px 16px" }}>Torneos de TCG Pocket · retatcg</span>
    </div>
  );
}
