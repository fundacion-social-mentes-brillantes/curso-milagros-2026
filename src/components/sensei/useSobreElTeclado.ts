"use client";

import { useEffect, useState, type RefObject } from "react";

/** El teclado más bajito mide bastante más que esto; las barras del navegador, menos. */
const TECLADO_MINIMO = 120;

export interface EspacioLibre {
  /** Cuánto tapa el teclado, desde abajo. */
  abajo: number;
  /** Cuánto queda libre encima. */
  alto: number;
}

/** Lo que deja libre el teclado, o `null` si no hay teclado. */
export function espacioLibre(bordeAbajo: number, vistaArriba: number, vistaAlto: number): EspacioLibre | null {
  const tapa = Math.round(bordeAbajo - (vistaArriba + vistaAlto));
  return tapa >= TECLADO_MINIMO ? { abajo: tapa, alto: Math.round(vistaAlto) } : null;
}

/**
 * EL CHAT, SIEMPRE ENCIMA DEL TECLADO.
 *
 * En el celular el teclado no encoge la página: se pone encima. Un panel fijo
 * abajo queda medio tapado (foto de Valeria, 30-dic-2026: la caja donde se
 * escribe y el último mensaje quedaban debajo del teclado). Aquí se compara una
 * regla invisible que ocupa toda la pantalla con lo que de verdad se ve
 * (`visualViewport`), y el chat usa solo ese pedazo mientras se escribe.
 */
export function useSobreElTeclado(
  abierto: boolean,
  regla: RefObject<HTMLElement | null>,
  caja: RefObject<HTMLElement | null>,
): EspacioLibre | null {
  const [libre, setLibre] = useState<EspacioLibre | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!abierto || !vv) {
      setLibre(null);
      return;
    }
    function medir() {
      const r = regla.current?.getBoundingClientRect();
      // Con la página ampliada con los dedos no se puede comparar.
      const escribiendo = document.activeElement === caja.current && vv!.scale < 1.05;
      const nuevo = r && escribiendo ? espacioLibre(r.bottom, vv!.offsetTop, vv!.height) : null;
      setLibre((antes) => (antes?.abajo === nuevo?.abajo && antes?.alto === nuevo?.alto ? antes : nuevo));
    }
    medir();
    vv.addEventListener("resize", medir);
    vv.addEventListener("scroll", medir);
    document.addEventListener("focusin", medir);
    document.addEventListener("focusout", medir);
    return () => {
      vv.removeEventListener("resize", medir);
      vv.removeEventListener("scroll", medir);
      document.removeEventListener("focusin", medir);
      document.removeEventListener("focusout", medir);
    };
  }, [abierto, regla, caja]);

  return libre;
}
