import { Lab } from "./Lab";

export const metadata = { title: "Laboratorio de animaciones", robots: { index: false } };

/** Página de prueba: cada animación de Reta con su botón para repetirla y un medidor de cuadros. */
export default function Laboratorio() {
  return (
    <div className="app">
      <Lab />
    </div>
  );
}
