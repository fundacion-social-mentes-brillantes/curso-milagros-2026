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
 *
 * OJO CON EL RELOJ: la página empieza debajo de la franja del reloj (59 puntos en
 * el iPhone de Valeria), así que SIEMPRE falta ese pedazo aunque todo esté bien.
 * Se mide cuando está sano, se recuerda y se descuenta; sin descontarlo, la barra
 * bajaría de más y quedaría cortada por el borde.
 */
const MUCHO = 90;
/** Mientras no se haya medido: la franja del reloj va de 44 a 62 según el iPhone. */
const RELOJ_NORMAL = 54;
const CLAVE_RELOJ = "gemb.franja-reloj";

/** Cuánto hay que bajar la barra para que quede en su sitio (0 si está bien). */
export function cuantoFalta(altoPantalla: number, bordeAbajo: number, escribiendo: boolean, reloj: number): number {
  if (escribiendo) return 0;
  const falta = Math.round(altoPantalla - bordeAbajo);
  return falta > MUCHO ? falta - reloj : 0;
}

/** La franja del reloj: si la pantalla está sana se mide y se guarda; si no, la última que se midió. */
function franjaDelReloj(diferencia: number): number {
  try {
    if (!escribiendo() && diferencia >= 0 && diferencia <= MUCHO) {
      localStorage.setItem(CLAVE_RELOJ, String(Math.round(diferencia)));
    }
    const guardada = localStorage.getItem(CLAVE_RELOJ);
    if (guardada !== null && Number.isFinite(Number(guardada))) return Number(guardada);
  } catch {
    /* sin localStorage: la normal */
  }
  return RELOJ_NORMAL;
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
      const alto = Math.max(screen.width, screen.height);
      return cuantoFalta(alto, r.bottom, escribiendo(), franjaDelReloj(alto - r.bottom));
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
