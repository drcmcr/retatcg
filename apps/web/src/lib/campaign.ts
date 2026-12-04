// Campaña de diciembre de 2026 para invitar amigos. El premio lo entrega el organizador, no Reta.
export const CAMPAIGN = {
  title: "Campaña de diciembre",
  from: "2026-12-01T06:00:00Z", // 1 de diciembre, 00:00 en Ciudad de México
  to: "2027-01-01T06:00:00Z", // termina el 31 de diciembre a medianoche
  prize: "Los 3 que sumen más amigos activos del 1 al 31 de diciembre ganan una carta ★★ a elegir, por intercambio en Pocket.",
  by: "Elesh",
} as const;

export const campaignOn = (now = Date.now()) => now >= Date.parse(CAMPAIGN.from) && now < Date.parse(CAMPAIGN.to);
