"use client";
import { useState } from "react";
import { choosePrize, setPrizeOptions } from "@/actions/prizes";
import { useAction } from "@/components/client";
import { Icon } from "@/components/Icon";
import { PrizePhotos } from "@/components/Prizes";
import { ImageUpload } from "@/components/Upload";

/** Poner o cambiar las opciones de un premio que todavía no se elige (el ganador recibe aviso para elegir).
 *  Se pueden subir hasta 3 fotos (p. ej. la captura de las cartas a elegir); solo las ven usuarios con sesión. */
export function OptionsForm({ award, current, images: savedImages, imageUrls, userId }: { award: number; current: string[]; images: string[]; imageUrls: Record<string, string>; userId: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(current.join("\n"));
  const [images, setImages] = useState(savedImages);
  const [urls, setUrls] = useState(imageUrls);
  const { run, pending } = useAction();
  if (!open) return <button type="button" className="btn g sm" onClick={() => setOpen(true)}>{current.length ? "Cambiar opciones" : "Dar opciones a elegir"}</button>;
  const list = text.split("\n").map((x) => x.trim()).filter(Boolean);
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="fld"><label htmlFor={`op${award}`}>Opciones (de 2 a 12, una por línea)</label>
        <textarea id={`op${award}`} className="inp" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Ej.\nCarta ★★ 1\nCarta ★★ 2"} /></div>
      <span className="flabel">Fotos (opcional, hasta 3)</span>
      {!!images.length && (
        <div className="row wrap" style={{ gap: 8 }}>
          {images.map((path, k) => (
            <span key={path} className="col" style={{ gap: 4, alignItems: "center" }}>
              <PrizePhotos paths={[path]} urls={urls} label="este premio" />
              {!urls[path] && <span className="prize-ph empty" aria-hidden="true"><Icon name="img" size={20} /></span>}
              <button type="button" className="ib" aria-label={`Quitar foto ${k + 1}`} onClick={() => setImages(images.filter((x) => x !== path))}><Icon name="trash" size={18} /></button>
            </span>
          ))}
        </div>
      )}
      {images.length < 3 && (
        <ImageUpload bucket="premios" folder={userId} pickId={`entrega-${award}`} label={images.length ? "Agregar otra foto" : "Subir captura de las opciones"} small
          onUploaded={(path, preview) => { setUrls((m) => ({ ...m, [path]: preview })); setImages((l) => [...l, path]); }} />
      )}
      <span className="xs">El ganador ve las fotos al elegir. Solo las ven usuarios con sesión iniciada.</span>
      {list.length < 2 && <span className="hint"><Icon name="warn" size={15} />Escribe al menos 2 opciones para poder guardar.</span>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn p sm" disabled={list.length < 2 || pending} onClick={() => run(() => setPrizeOptions(award, list, images), { ok: "Le avisamos al ganador para que elija.", then: () => setOpen(false) })}>Guardar y avisar</button>
        <button type="button" className="btn g sm" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </div>
  );
}

/** Pasadas 24 h sin elección (o invitado sin cuenta), el staff elige por el ganador. */
export function ChooseFor({ award, mode, options }: { award: number; mode: string; options: string[] }) {
  const [c, setC] = useState("");
  const { run, pending } = useAction();
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="fld"><label htmlFor={`cf${award}`}>Elegir por el ganador</label>
        {mode === "lista"
          ? <select id={`cf${award}`} className="inp" value={c} onChange={(e) => setC(e.target.value)}><option value="" disabled>Elige una opción</option>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
          : <input id={`cf${award}`} className="inp" maxLength={60} value={c} onChange={(e) => setC(e.target.value)} placeholder="Nombre de la carta" />}
      </div>
      <button className="btn w sm" disabled={c.trim().length < 2 || pending} onClick={() => run(() => choosePrize(award, c.trim()), { ok: "Elegido. Le avisamos al ganador." })}>Elegir</button>
    </div>
  );
}
