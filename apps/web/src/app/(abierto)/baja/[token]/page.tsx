import { Unsubscribe } from "./Unsubscribe";

export const metadata = { title: "Dejar de recibir correos", robots: { index: false } };

export default async function Baja({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="screen" style={{ justifyContent: "center" }}>
      <div className="panel n6 col" style={{ gap: 14 }}>
        <h1 className="t1">Correos de torneos</h1>
        <Unsubscribe token={token} />
      </div>
    </main>
  );
}
