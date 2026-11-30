import { Lab } from "./Lab";

export const metadata = { title: "Laboratorio de animaciones", robots: { index: false } };

/** Página de prueba: cada animación de Reta con su botón para repetirla y un medidor de cuadros. */
export default async function Laboratorio({ searchParams }: { searchParams: Promise<{ pestana?: string }> }) {
  const { pestana } = await searchParams;
  return (
    <div className="app">
      <Lab tab={pestana === "pasados" ? "pasados" : "abiertos"} />
    </div>
  );
}
