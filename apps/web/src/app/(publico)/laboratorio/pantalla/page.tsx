import { TopBar } from "@/components/ui";

export const metadata = { title: "Laboratorio: otra pantalla", robots: { index: false } };

/** Pantalla de destino para probar la transición de ida y la de "Volver". */
export default function OtraPantalla() {
  return (
    <main className="screen">
      <TopBar title="Otra pantalla" back="/laboratorio" />
      <div className="chk n6" style={{ padding: 18 }}>
        <div className="panel n4 col" style={{ gap: 8 }}>
          <b className="t2">Llegaste con un fundido</b>
          <span className="sm">El encabezado se quedó en su lugar y esta tarjeta entró subiendo. Toca la flecha para regresar igual.</span>
        </div>
      </div>
    </main>
  );
}
