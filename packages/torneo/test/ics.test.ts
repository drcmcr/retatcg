import { describe, expect, it } from "vitest";
import { buildCalendar, googleCalendarUrl, icsFold, matchEvent } from "../src";

const start = Date.UTC(2026, 11, 20, 2, 0); // sáb 19 dic 20:00 CDMX
const ev = matchEvent({ id: "abc", sequence: 2, start, bestOf: 1, tournament: "Copa Pioneros", table: 3, round: 1, stage: "swiss", rival: "skaire", siteUrl: "https://retatcg.vercel.app/" });

describe("calendario", () => {
  it("arma una invitación válida con UID estable, secuencia y alarmas", () => {
    const ics = buildCalendar(ev, { method: "REQUEST", organizer: { name: "Reta", email: "retatcg.app@gmail.com" }, attendee: "j@x.com", stamp: start - 86_400_000 });
    expect(ics).toContain("METHOD:REQUEST\r\n");
    expect(ics).toContain("UID:mesa-abc@retatcg\r\n");
    expect(ics).toContain("SEQUENCE:2\r\n");
    expect(ics).toContain("DTSTART:20261220T020000Z\r\n");
    expect(ics).toContain("DTEND:20261220T024500Z\r\n");
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(ics).toContain("TRIGGER:-PT30M");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
  it("al cancelar no lleva alarmas", () => {
    const ics = buildCalendar(ev, { method: "CANCEL", stamp: start });
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).not.toContain("VALARM");
  });
  it("dobla líneas largas sin partir acentos", () => {
    const folded = icsFold("DESCRIPTION:" + "á".repeat(60));
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe("DESCRIPTION:" + "á".repeat(60));
  });
  it("enlace de Google Calendar", () => {
    const url = googleCalendarUrl(ev);
    expect(url).toContain("dates=20261220T020000Z%2F20261220T024500Z");
    expect(url).toContain("ctz=America%2FMexico_City");
  });
});
