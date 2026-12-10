import { TopBar } from "@/components/ui";

export const metadata = { title: "Laboratorio: otra pantalla", robots: { index: false } };

/** Pantalla de destino para probar la transición de ida y la de "Volver". */
export default function OtraPantalla() {
  return (
    <main className="screen">
      <TopBar title="Otra pantalla" back="/laboratorio" />
      <h2 className="t1" style={{ margin: 0 }}><span className="vt-titulo" style={{ display: "inline-block" }}>Copa de prueba</span></h2>
      <div className="chk n6" style={{ padding: 18 }}>
        <div className="panel n4 col" style={{ gap: 8 }}>
          <b className="t2">Llegaste desde la derecha</b>
          <span className="sm">Si tocaste la tarjeta de la Copa, su nombre viajó hasta aquí. Toca la flecha para regresar: la pantalla sale hacia la derecha.</span>
        </div>
      </div>
    </main>
  );
}
