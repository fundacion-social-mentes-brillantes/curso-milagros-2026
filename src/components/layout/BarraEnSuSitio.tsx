"use client";

import { useEffect, useRef } from "react";

/**
 * QUE LA BARRA DE ABAJO NO SE QUEDE PEGADA EN LA MITAD (iPhone, app instalada).
 *
 * Valeria, 30-dic-2026: abrió la app y la barra de abajo estaba flotando en la
 * mitad de la pantalla, encima del texto. Es una falla conocida del iPhone con
 * iOS 26: después de usar el teclado (por ejemplo, escribiendo en Lumi) el
 * teléfono a veces sigue creyendo que la pantalla mide lo que quedaba libre
 * ENCIMA del teclado, y todo lo que va fijo abajo queda a esa altura. Se queda
 * así aunque la página se recargue. (WebKit 297779 y 300523; foros de Apple
 * 800125.)
 *
 * El arreglo mide: un recuadro invisible que debería ocupar toda la pantalla
 * dice cuánto cree el iPhone que mide. Si no hay teclado y le falta un buen
 * pedazo, primero se le da un empujoncito a la página (a veces con eso se
 * corrige solo) y, si sigue mal, lo que falta se guarda en `--corrido` y la
 * barra, el botón de Lumi y las luces del fondo bajan justo eso (globals.css).
 * Cuando el iPhone se corrige, `--corrido` vuelve a 0.
 *
 * Solo en el iPhone y con la app instalada: ahí la pantalla completa es
 * `screen.height`. En el navegador normal, Safari tiene sus propias barras y no
 * se puede saber; en Android no pasa.
 */
const MUCHO = 90;

/** Lo que le falta al recuadro para llegar al borde de abajo (0 si está bien). */
export function cuantoFalta(altoPantalla: number, bordeAbajo: number, escribiendo: boolean): number {
  if (escribiendo) return 0;
  const falta = Math.round(altoPantalla - bordeAbajo);
  return falta > MUCHO ? falta : 0;
}

function escribiendo(): boolean {
  const e = document.activeElement as HTMLElement | null;
  return Boolean(e && (e.tagName === "TEXTAREA" || e.tagName === "INPUT" || e.tagName === "SELECT" || e.isContentEditable));
}

export function BarraEnSuSitio() {
  const regla = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const instalada = (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!instalada || !/iPhone/.test(navigator.userAgent)) return;

    let espera: ReturnType<typeof setTimeout> | undefined;
    let empujado = false;

    function falta(): number {
      const r = regla.current?.getBoundingClientRect();
      const vv = window.visualViewport;
      // Acostado o con la página ampliada con los dedos no se puede comparar.
      if (!r || window.matchMedia("(orientation: landscape)").matches || (vv && vv.scale > 1.05)) return 0;
      return cuantoFalta(Math.max(screen.width, screen.height), r.bottom, escribiendo());
    }

    function revisar() {
      const f = falta();
      if (f > 0 && !empujado) {
        empujado = true;
        window.scrollBy({ top: 1, behavior: "instant" });
        window.scrollBy({ top: -1, behavior: "instant" });
        mirar(250);
        return;
      }
      if (f === 0) empujado = false;
      document.documentElement.style.setProperty("--corrido", `${f}px`);
    }

    // El teclado tarda en irse: se mira cuando ya todo está quieto.
    function mirar(ms = 450) {
      clearTimeout(espera);
      espera = setTimeout(revisar, ms);
    }
    const alCambiar = () => mirar();

    const vv = window.visualViewport;
    vv?.addEventListener("resize", alCambiar);
    window.addEventListener("resize", alCambiar);
    window.addEventListener("pageshow", alCambiar);
    window.addEventListener("focusin", alCambiar);
    window.addEventListener("focusout", alCambiar);
    document.addEventListener("visibilitychange", alCambiar);
    mirar(300);
    return () => {
      clearTimeout(espera);
      vv?.removeEventListener("resize", alCambiar);
      window.removeEventListener("resize", alCambiar);
      window.removeEventListener("pageshow", alCambiar);
      window.removeEventListener("focusin", alCambiar);
      window.removeEventListener("focusout", alCambiar);
      document.removeEventListener("visibilitychange", alCambiar);
      document.documentElement.style.removeProperty("--corrido");
    };
  }, []);

  return <div ref={regla} aria-hidden className="pointer-events-none invisible fixed inset-0 -z-10" />;
}
