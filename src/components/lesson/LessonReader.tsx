"use client";

import { useEffect, useRef, useState } from "react";
import { audioLeccion, musicaDeFondo, tieneVozAlexandra } from "@/config/assets";
import type { Lesson } from "@/types";

const RATES = [
  { label: "Lenta", value: 0.85 },
  { label: "Normal", value: 1 },
  { label: "Rápida", value: 1.15 },
] as const;

/**
 * Lector en voz alta de la lección (accesibilidad). Si existe un audio narrado
 * de alta calidad para la lección lo reproduce (ver src/config/assets.ts);
 * si no, usa la voz del propio dispositivo como respaldo.
 */
export function LessonReader({ lesson }: { lesson: Lesson }) {
  const num = String(lesson.number).padStart(3, "0");
  const audioUrl = audioLeccion(num);
  const [falloElAudio, setFalloElAudio] = useState(false);

  /*
   * SE INTENTA EL MP3 PRIMERO, Y SOLO SE CAE A LA VOZ DEL APARATO SI FALLA DE
   * VERDAD AL REPRODUCIR.
   *
   * Antes esto preguntaba por el archivo con `fetch(..., {method:"HEAD"})` y, si
   * la petición no salía bien, enseñaba el lector sintético. El problema: los
   * audios viven en otro dominio (Azure Blob) y ese `fetch` es una petición
   * entre dominios, así que el navegador la bloqueaba por CORS. La consecuencia
   * es que TODAS las lecciones caían al respaldo: durante semanas nadie oyó las
   * narraciones, solo la voz robótica del navegador.
   *
   * La etiqueta <audio> no necesita CORS para reproducir. Por eso ya no se
   * pregunta: se pone el reproductor y solo se cambia al respaldo si el propio
   * <audio> avisa de que no pudo cargar. Así, si mañana falla la configuración,
   * el fallo se ve —no suena— en vez de disfrazarse de voz de robot.
   */
  useEffect(() => {
    setFalloElAudio(false);
  }, [audioUrl]);

  if (falloElAudio) return <SpeechPlayer lesson={lesson} />;
  return (
    <FilePlayer
      url={audioUrl}
      musicaIncluida={tieneVozAlexandra(num)}
      numero={lesson.number}
      idea={lesson.title}
      onFallo={() => setFalloElAudio(true)}
    />
  );
}

/** «1:23» a partir de segundos. */
function mmss(seg: number): string {
  if (!Number.isFinite(seg) || seg < 0) return "0:00";
  const m = Math.floor(seg / 60);
  const s = Math.floor(seg % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Botón de «10 s atrás» o «10 s adelante», con la flecha que gira y el texto a
 * la vista (Sebastián, 2-dic-2026: «un botoncito al lado de la barra que diga
 * 10 segundos más, 10 segundos atrás, como en YouTube, pero más bonito»).
 */
function BotonSalto({
  segundos,
  onSaltar,
  activo,
}: {
  segundos: number;
  onSaltar: (delta: number) => void;
  activo: boolean;
}) {
  const atras = segundos < 0;
  const flecha = useRef<SVGSVGElement>(null);
  function tocar() {
    onSaltar(segundos);
    // La flecha da un giro corto en su sentido: se nota que el toque «entró».
    const f = flecha.current;
    // Sin giro si la persona pidió poco movimiento (en el celular o en los Ajustes del curso).
    const quieto =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
        document.documentElement.dataset.movimiento === "poco");
    if (f && !quieto && typeof f.animate === "function") {
      // La de adelante es la misma flecha en espejo: el espejo va en cada paso
      // (si no, la animación lo quitaría) y con él el giro sale hacia la derecha.
      const espejo = atras ? "" : "scaleX(-1) ";
      f.animate([{ transform: `${espejo}rotate(0deg)` }, { transform: `${espejo}rotate(-50deg)` }, { transform: `${espejo}rotate(0deg)` }], {
        duration: 380,
        easing: "cubic-bezier(.3,.7,.4,1)",
      });
    }
  }
  return (
    <button
      type="button"
      onClick={tocar}
      disabled={!activo}
      aria-label={atras ? `Atrasar ${-segundos} segundos` : `Adelantar ${segundos} segundos`}
      title={atras ? `${-segundos} segundos atrás` : `${segundos} segundos adelante`}
      className={`flex h-11 flex-none items-center gap-1.5 rounded-full border border-fg/15 bg-fg/[0.06] text-[0.95rem] font-semibold tabular-nums text-fg transition hover:bg-fg/10 active:scale-95 disabled:opacity-40 ${
        atras ? "pl-2.5 pr-3.5" : "flex-row-reverse pl-3.5 pr-2.5"
      }`}
    >
      <svg
        ref={flecha}
        viewBox="0 0 24 24"
        className={`h-[1.35rem] w-[1.35rem] fill-none stroke-current ${atras ? "" : "-scale-x-100"}`}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
        <path d="M4 3.8v3.6h3.6" />
      </svg>
      <span aria-hidden>{Math.abs(segundos)} s</span>
    </button>
  );
}

/** Un arrastre del puntico en curso (ver `alTocarBarra`). */
type Gesto = {
  /** El dedo que lo empezó: los demás dedos no lo interrumpen. */
  dedo: number;
  /**
   * Qué es el gesto. «pendiente»: recién tocó, todavía no se sabe. «audio»: el
   * dedo fue de lado, mueve el puntico. «pagina»: el dedo fue hacia arriba o
   * abajo, quería desplazar la página (y la desplazamos nosotros, ver abajo).
   */
  modo: "pendiente" | "audio" | "pagina";
  /** Segundo, con decimales, al que apunta ahora. */
  valor: number;
  /** Dónde estaba el audio al tocar (si se agarró el puntico). */
  inicio: number;
  /** Lo que muestra la burbuja: adonde va el audio al soltar. */
  mostrado: number;
  inicioX: number;
  inicioY: number;
  ultimoX: number;
  ultimoY: number;
  /** Dónde estaba la página al tocar (para desplazarla en el modo «pagina»). */
  scrollInicio: number;
  /** Distancia del dedo al puntico: agarrarlo no lo hace saltar. */
  desfase: number;
  /** Se agarró el puntico mismo (y no otro punto de la barra). */
  enPuntico: boolean;
  /** El segundo que se muestra ya cambió: al soltar hay que saltar. */
  cambio: boolean;
  /** El dedo está lejos de la barra: el puntico va despacio. */
  fino: boolean;
};

/** Tocar a esta distancia (px) del centro del puntico lo agarra sin hacerlo saltar (el puntico mide 16). */
const AGARRE = 14;
/** Movido más que esto (px), ya se sabe si el dedo va de lado o hacia arriba/abajo. */
const DECIDIR = 10;
/** Si el dedo se aleja más que esto (px) de la barra, el puntico va despacio… */
const LEJOS = 48;
/** …a esta fracción del recorrido del dedo (5 veces más despacio). */
const DESPACIO = 0.2;

/**
 * Reproductor del audio narrado (MP3 de alta calidad), a la vista y de vidrio:
 * play, barra de avance que se puede tocar, tiempo, duración y velocidad.
 * La etiqueta <audio> sigue siendo la que suena (sin CORS), solo que sin sus
 * controles de fábrica.
 */
function FilePlayer({
  url,
  musicaIncluida,
  numero,
  idea,
  onFallo,
}: {
  url: string;
  /** La narración ya trae su música mezclada: no se ofrece la pista aparte. */
  musicaIncluida: boolean;
  numero: number;
  idea: string;
  onFallo: () => void;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const fondo = useRef<HTMLAudioElement>(null);
  const [rate, setRate] = useState(1);
  const [conMusica, setConMusica] = useState(false);
  const [sonando, setSonando] = useState(false);
  const [actual, setActual] = useState(0);
  const [duracion, setDuracion] = useState(0);
  // Segundo exacto que muestra la burbuja MIENTRAS se arrastra (null si no se arrastra).
  const [arrastre, setArrastre] = useState<number | null>(null);
  // ¿El dedo se alejó de la barra (el puntico va despacio)?
  const [fino, setFino] = useState(false);
  // ¿El dedo ya fue de lado (el gesto es para el audio)? Desde ahí se puede bajar para ir despacio.
  const [deLado, setDeLado] = useState(false);
  // Lo que saltaron los botones (o el teclado) en los toques seguidos: «+20 s».
  const [salto, setSalto] = useState<number | null>(null);
  const finSalto = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barra = useRef<HTMLDivElement>(null);
  // El arrastre en curso. En una ref, no en el estado: así al soltar se lee el
  // último valor que vio la persona, sin esperar a que React vuelva a pintar.
  const gesto = useRef<Gesto | null>(null);
  const urlMusica = musicaIncluida ? "" : musicaDeFondo();

  function setSpeed(v: number) {
    setRate(v);
    if (ref.current) ref.current.playbackRate = v;
  }

  /*
   * LA MÚSICA SIGUE A LA VOZ, no va por libre.
   *
   * Arranca cuando arranca la lección, se detiene cuando se pausa y se rebobina
   * al terminar. Si fuera un reproductor aparte, quedaría sonando sola cuando
   * la persona para la lección para pensar —justo el momento en que estorba—.
   *
   * El volumen va bajo (0,14) y no se toca: es un fondo, y si compite con la
   * voz hay que subir el volumen general y entonces la música molesta más.
   */
  useEffect(() => {
    const m = fondo.current;
    if (!m) return;
    m.volume = 0.14;
    m.loop = true;
  }, [conMusica]);

  /** ¿La voz está sonando de verdad (no en pausa ni esperando a cargar)? */
  function vozSonando() {
    const v = ref.current;
    return Boolean(v && !v.paused && v.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA);
  }

  function conLaVoz(accion: "sonar" | "parar" | "volver") {
    const m = fondo.current;
    if (!m || !conMusica) return;
    // Solo arranca si la voz ya suena; si todavía está cargando, arranca con
    // ella en `onPlaying`.
    if (accion === "sonar" && vozSonando()) void m.play().catch(() => {});
    if (accion === "parar") m.pause();
    if (accion === "volver") {
      m.pause();
      m.currentTime = 0;
    }
  }

  /*
   * LOS CONTROLES DE LA PANTALLA DE BLOQUEO. Con la pantalla apagada el audio
   * sigue sonando (también en la app de Android) y el celular muestra sus
   * controles en la cortina y en la pantalla de bloqueo. Sin esto decían
   * «Un Curso de Milagros · Gimnasio Emo…» y la dirección de la página; así
   * dicen qué lección es, con el ícono del curso.
   */
  function anunciarLeccion() {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: `Lección ${numero}`,
        artist: idea,
        album: "Un Curso de Milagros",
        artwork: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      });
      const a = ref.current;
      if (!a) return;
      navigator.mediaSession.setActionHandler("play", () => void a.play().catch(() => {}));
      navigator.mediaSession.setActionHandler("pause", () => a.pause());
      navigator.mediaSession.setActionHandler("seekbackward", () => {
        a.currentTime = Math.max(0, a.currentTime - 10);
      });
      navigator.mediaSession.setActionHandler("seekforward", () => {
        a.currentTime = Math.min(a.duration || a.currentTime, a.currentTime + 10);
      });
    } catch {
      /* navegador sin soporte completo: quedan los controles de siempre */
    }
  }

  /*
   * Al quitar este reproductor (otra lección, o el respaldo con la voz del
   * aparato si el MP3 falla), se borra lo que quedó en la pantalla de bloqueo:
   * si no, seguía el título de este audio y sus botones apuntaban a un
   * reproductor que ya no existe.
   */
  useEffect(() => {
    return () => {
      if (finSalto.current) clearTimeout(finSalto.current);
      if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
      try {
        navigator.mediaSession.metadata = null;
        for (const accion of ["play", "pause", "seekbackward", "seekforward"] as const) {
          navigator.mediaSession.setActionHandler(accion, null);
        }
      } catch {
        /* navegador sin soporte completo */
      }
    };
  }, []);

  function alternar() {
    const a = ref.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => {});
    else a.pause();
  }

  /*
   * ADELANTAR Y ATRASAR (Sebastián, 2-dic-2026: «no se puede adelantar ni
   * atrasar; en el celular arrastro el puntico y no deja»). Eran dos fallos:
   *  1. El almacén de Azure respondía con su versión de 2009, que no entiende
   *     «dame el audio desde el minuto tal»: mandaba el archivo entero desde el
   *     principio y el celular daba el audio por no adelantable. Se arregló en
   *     Azure (versión por defecto 2021-08-06 en stgembcurso).
   *  2. Esta barra solo atendía un toque: no había arrastre, y en el celular
   *     arrastrar movía la página. Ahora el puntico se arrastra (el dedo queda
   *     «enganchado» a la barra hasta soltar), la zona de toque es grande y hay
   *     botones de 10 segundos atrás y adelante.
   * Mientras se arrastra solo se mueve el puntico; el audio salta al soltar
   * (saltar a cada milímetro pediría el audio al servidor muchas veces).
   *
   * AL SEGUNDO EXACTO (Sebastián, 2-dic-2026: «si quiero un minuto exacto no
   * puedo arrastrarlo al segundo exacto, como que se adelanta o se atrasa»).
   * Pasaba por cuatro cosas, y cada una tiene su arreglo:
   *  1. El dedo tapaba el puntico y el tiempo (que está debajo de la barra): no
   *     se veía a dónde iba. Ahora, mientras se arrastra, sale ENCIMA una
   *     burbuja grande con el minuto y el segundo.
   *  2. Al poner el dedo sobre el puntico, este saltaba al centro del dedo: unos
   *     segundos de más o de menos sin haberlo movido. Ahora, si el dedo cae
   *     sobre el puntico, lo agarra donde está (tocar otro punto de la barra sí
   *     lleva el audio allá, como en YouTube).
   *  3. Al levantar el dedo, este se «rueda» un poco y el salto caía unos
   *     segundos al lado de lo que se veía. Ahora el audio va justo al segundo
   *     que mostraba la burbuja (sin decimales).
   *  4. En la barra de un celular cada milímetro son varios segundos. Si el dedo
   *     baja (o sube) mientras arrastra, alejándose de la barra, el puntico va 5
   *     veces más despacio: así se llega a cualquier segundo. La burbuja lo dice.
   *
   * LA BARRA NO LE DEJA EL GESTO AL NAVEGADOR (`touch-action: none`). Con
   * «pan-y» el celular desplazaba la página si el dedo iba hacia arriba o abajo;
   * pero Safari del iPhone (desde iOS 15) también la desplaza si el dedo, después
   * de ir de lado, se desvía hacia abajo, y eso cortaba el arrastre y el modo
   * despacio (fallo 232545 de WebKit; lo encontró Codex en la auditoría). Ahora
   * lo decidimos aquí: en los primeros 10 px, si el dedo va de lado, el gesto es
   * para el audio; si va hacia arriba o abajo, era para desplazar la página, y la
   * desplazamos a mano (sin tocar el audio).
   */
  function segundosEn(clientX: number): number | null {
    const el = barra.current;
    if (!el || !duracion) return null;
    const r = el.getBoundingClientRect();
    if (!r.width) return null;
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duracion;
  }

  /**
   * El segundo entero que se muestra y al que se salta. El último segundo es el
   * final de verdad (471,17 s en la lección 190, no 471).
   */
  function redondo(segundos: number): number {
    const s = Math.max(0, Math.round(segundos));
    return s >= Math.floor(duracion) ? duracion : s;
  }

  function ir(segundos: number) {
    const a = ref.current;
    if (!a || !duracion) return;
    const s = Math.min(Math.max(0, segundos), duracion);
    a.currentTime = s;
    setActual(s);
  }

  /** Botones de 10 s y teclado. Los toques seguidos se suman en el aviso: «+20 s». */
  function saltar(delta: number) {
    const a = ref.current;
    if (!a || !duracion) return;
    const antes = a.currentTime;
    const despues = Math.min(Math.max(0, antes + delta), duracion);
    ir(despues);
    const real = Math.round(despues - antes);
    // Ya en el final (o en el principio) no se movió: el aviso de antes se queda.
    setSalto((previo) =>
      real === 0 ? previo : previo !== null && Math.sign(previo) === Math.sign(real) ? previo + real : real,
    );
    if (finSalto.current) clearTimeout(finSalto.current);
    finSalto.current = setTimeout(() => setSalto(null), 1100);
  }

  function alTocarBarra(e: React.PointerEvent<HTMLDivElement>) {
    if (gesto.current) return; // ya hay un dedo arrastrando
    const el = barra.current;
    if (!el || !duracion) return;
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    const xPuntico = r.left + (mostrado / duracion) * r.width;
    const enPuntico = Math.abs(e.clientX - xPuntico) <= AGARRE;
    const valor = enPuntico ? mostrado : (segundosEn(e.clientX) ?? mostrado);
    // Agarrado el puntico, la burbuja muestra dónde va el audio, tal cual; tocado
    // otro punto, el segundo de ese punto.
    const mostrar = enPuntico ? mostrado : redondo(valor);
    try {
      e.currentTarget.setPointerCapture(e.pointerId); // el dedo queda «enganchado» a la barra
    } catch {
      // Sin enganche no se puede seguir el dedo con seguridad (si se suelta por
      // fuera, el arrastre quedaría activo): se toma como un toque y listo.
      if (!enPuntico) ir(mostrar);
      return;
    }
    gesto.current = {
      dedo: e.pointerId,
      // Con el mouse no hay página que desplazar con el gesto: es para el audio.
      modo: e.pointerType === "mouse" ? "audio" : "pendiente",
      valor,
      inicio: mostrado,
      mostrado: mostrar,
      inicioX: e.clientX,
      inicioY: e.clientY,
      ultimoX: e.clientX,
      ultimoY: e.clientY,
      scrollInicio: window.scrollY,
      desfase: enPuntico ? xPuntico - e.clientX : 0,
      enPuntico,
      cambio: false,
      fino: false,
    };
    setFino(false);
    setDeLado(false);
    setArrastre(mostrar);
  }

  function alMoverDedo(e: React.PointerEvent<HTMLDivElement>) {
    const g = gesto.current;
    if (!g || e.pointerId !== g.dedo) return;
    if (g.modo === "pendiente") {
      const dx = Math.abs(e.clientX - g.inicioX);
      const dy = Math.abs(e.clientY - g.inicioY);
      if (dy > DECIDIR && dy > dx) {
        // Quería desplazar la página: el puntico vuelve con el audio y la
        // página sigue al dedo hasta que lo levante.
        g.modo = "pagina";
        setArrastre(null);
        setFino(false);
      } else if (dx > DECIDIR) {
        g.modo = "audio";
        setDeLado(true); // ya se puede bajar el dedo para ir despacio
      }
    }
    if (g.modo === "pagina") {
      // La página recorre lo mismo que el dedo desde que tocó (también los primeros
      // px, mientras no se sabía hacia dónde iba). Con la distancia TOTAL, no
      // sumando pasitos: cada pasito se redondeaba y el error se acumulaba. Y
      // «instant»: la página tiene desplazamiento suave (globals.css) y cada
      // movimiento interrumpiría el anterior (los dos los encontró Codex).
      window.scrollTo({ top: g.scrollInicio + (g.inicioY - e.clientY), behavior: "instant" });
      g.ultimoX = e.clientX;
      g.ultimoY = e.clientY;
      return;
    }
    const el = barra.current;
    if (!el || !duracion) return;
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    // Despacio solo cuando ya se sabe que el gesto es para el audio.
    const lejos = g.modo === "audio" && Math.abs(e.clientY - (r.top + r.height / 2)) > LEJOS;
    if (lejos) {
      // Despacio: el puntico avanza una fracción de lo que se mueve el dedo.
      const paso = ((e.clientX - g.ultimoX) / r.width) * duracion * DESPACIO;
      g.valor = Math.min(duracion, Math.max(0, g.valor + paso));
    } else {
      // Normal: el puntico va bajo el dedo. Al volver de «despacio» se recalcula
      // la distancia dedo-puntico para que no pegue un salto.
      if (g.fino) g.desfase = r.left + (g.valor / duracion) * r.width - e.clientX;
      g.valor = segundosEn(e.clientX + g.desfase) ?? g.valor;
    }
    g.fino = lejos;
    g.ultimoX = e.clientX;
    g.ultimoY = e.clientY;
    const s = redondo(g.valor);
    // Agarrado el puntico, la burbuja no cambia hasta que cambie el segundo.
    if (g.enPuntico && !g.cambio && s !== redondo(g.inicio)) g.cambio = true;
    g.mostrado = g.enPuntico && !g.cambio ? g.inicio : s;
    setFino(lejos);
    setArrastre(g.mostrado);
  }

  function alSoltar(e: React.PointerEvent<HTMLDivElement>) {
    const g = gesto.current;
    if (!g || e.pointerId !== g.dedo) return;
    // Exactamente a lo que mostraba la burbuja (no a donde quedó el dedo al
    // levantarse), sin pasarse del final aunque la duración haya cambiado
    // mientras tanto. Agarrado el puntico sin cambiar de segundo, el audio sigue
    // donde iba. Si el gesto era para desplazar la página, el audio no se toca.
    if (g.modo !== "pagina" && (!g.enPuntico || g.cambio)) ir(Math.min(g.mostrado, duracion));
    soltarArrastre();
  }

  /**
   * El arrastre se acaba sin saltar: el celular tomó el gesto para desplazar la
   * página (pointercancel) o se perdió el «enganche» del dedo a la barra por
   * cualquier motivo (lostpointercapture). Sin esto el puntico podía quedar
   * pegado en un lugar distinto al del audio (lo encontró Codex en la auditoría).
   */
  function soltarArrastre() {
    gesto.current = null;
    setArrastre(null);
    setFino(false);
    setDeLado(false);
  }

  function seAcaboElGesto(e: React.PointerEvent<HTMLDivElement>) {
    if (gesto.current && e.pointerId === gesto.current.dedo) soltarArrastre();
  }

  /** Teclado, como un control deslizante normal: flechas, Inicio, Fin y página. */
  function teclas(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!duracion) return;
    const accion: Record<string, () => void> = {
      ArrowRight: () => saltar(5),
      ArrowUp: () => saltar(5),
      ArrowLeft: () => saltar(-5),
      ArrowDown: () => saltar(-5),
      PageUp: () => saltar(30),
      PageDown: () => saltar(-30),
      Home: () => ir(0),
      End: () => ir(duracion),
    };
    const hacer = accion[e.key];
    if (!hacer) return;
    e.preventDefault(); // que la página no se desplace con la misma tecla
    hacer();
  }

  /**
   * La duración real (algunos MP3 la corrigen al ir cargando). Si deja de ser
   * válida (NaN o infinita), se vuelve a 0: los controles se apagan en vez de
   * seguir con la de antes.
   */
  function leerDuracion() {
    const a = ref.current;
    if (!a) return;
    if (Number.isFinite(a.duration) && a.duration > 0) {
      setDuracion(a.duration);
    } else {
      setDuracion(0);
      soltarArrastre();
    }
  }

  // Siempre dentro de la duración (si la duración deja de ser válida, 0).
  const mostrado = Math.min(Math.max(0, arrastre ?? actual), duracion);
  const pct = duracion ? Math.min(100, (mostrado / duracion) * 100) : 0;
  const arrastrando = arrastre !== null;
  // La burbuja sale solo mientras se arrastra (encima del dedo). El aviso de los
  // botones de 10 s va debajo de la barra: encima taparía el botón que se toca.
  const burbuja = duracion > 0 && arrastrando;
  const pieBurbuja =
    arrastrando && mostrado >= duracion
      ? "Final del audio"
      : fino
        ? "Despacio, segundo a segundo"
        : deLado
          ? "Baja el dedo para ir despacio"
          : "";

  return (
    <div className="tarjeta !rounded-[1.6rem] p-4 sm:p-5">
      <audio
        ref={ref}
        src={url}
        preload="metadata"
        className="hidden"
        onLoadedMetadata={() => {
          if (ref.current) ref.current.playbackRate = rate;
          leerDuracion();
        }}
        onDurationChange={leerDuracion}
        onTimeUpdate={() => {
          if (ref.current) setActual(ref.current.currentTime);
        }}
        onError={onFallo}
        onPlay={() => {
          setSonando(true);
          anunciarLeccion();
          conLaVoz("sonar");
        }}
        onPause={() => {
          setSonando(false);
          conLaVoz("parar");
        }}
        // Mientras la voz se recarga (por ejemplo, tras un salto) la música de
        // fondo espera con ella, en vez de quedar sonando sola.
        onWaiting={() => conLaVoz("parar")}
        onPlaying={() => conLaVoz("sonar")}
        onEnded={() => {
          setSonando(false);
          conLaVoz("volver");
        }}
      >
        Tu navegador no puede reproducir este audio.
      </audio>

      {/* 10 s atrás · escuchar/pausar · 10 s adelante */}
      <div className="flex items-center justify-center gap-4 sm:gap-6">
        <BotonSalto segundos={-10} onSaltar={saltar} activo={duracion > 0} />
        <button
          onClick={alternar}
          aria-label={sonando ? "Pausar" : "Escuchar la lección"}
          className="audio-play grid h-14 w-14 flex-none place-items-center rounded-full bg-[#f3eee2] shadow-[0_12px_30px_-12px_rgb(243_238_226_/_0.5)] transition hover:bg-white active:scale-95"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5 fill-[#102a24]" aria-hidden>
            {sonando ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13l10.5-6.5L8 5.5Z" />}
          </svg>
        </button>
        <BotonSalto segundos={10} onSaltar={saltar} activo={duracion > 0} />
      </div>

      {/* La barra: se toca o se arrastra el puntico. La zona de toque es alta
          (44 px) aunque la línea se vea delgada, para el dedo. «none»: el gesto lo
          decide alMoverDedo (de lado mueve el audio; hacia arriba o abajo desplaza
          la página). Ver el comentario de `segundosEn`. */}
      <div className="mt-3">
        <div
          ref={barra}
          role="slider"
          aria-label="Avance del audio"
          aria-valuemin={0}
          aria-valuemax={Math.round(duracion)}
          aria-valuenow={Math.round(mostrado)}
          aria-valuetext={`${mmss(mostrado)} de ${mmss(duracion)}`}
          tabIndex={0}
          onPointerDown={alTocarBarra}
          onPointerMove={alMoverDedo}
          onPointerUp={alSoltar}
          onPointerCancel={seAcaboElGesto}
          onLostPointerCapture={seAcaboElGesto}
          onKeyDown={teclas}
          style={{ touchAction: "none" }}
          className="relative h-11 cursor-pointer select-none"
        >
          {/* La burbuja con el tiempo exacto, encima del dedo (que tapa el puntico).
              No se sale por los lados: el piquito sí sigue al puntico. */}
          {burbuja && (
            <>
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-full z-10 mb-1 flex flex-col items-center whitespace-nowrap rounded-2xl bg-[#f3eee2] px-3.5 py-1.5 text-[#102a24] shadow-[0_14px_30px_-12px_rgb(0_0_0_/_0.65)]"
                // El punto de la burbuja que queda sobre el puntico va en la misma
                // proporción: al principio, su borde izquierdo; al final, el derecho.
                // Así nunca se sale de la barra y el piquito siempre cae debajo de ella.
                style={{ left: `${pct}%`, transform: `translateX(-${pct}%)` }}
              >
                <span className="text-xl font-bold leading-tight tabular-nums">{mmss(mostrado)}</span>
                {pieBurbuja && (
                  <span className={`text-[0.7rem] font-semibold leading-tight ${fino ? "text-[#8a6326]" : "text-[#102a24]/60"}`}>
                    {pieBurbuja}
                  </span>
                )}
              </span>
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-full z-10 mb-[0.05rem] h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-[#f3eee2]"
                style={{ left: `clamp(1.1rem, ${pct}%, calc(100% - 1.1rem))` }}
              />
            </>
          )}
          <span
            className={`absolute inset-x-0 top-1/2 -translate-y-1/2 rounded-full bg-fg/10 transition-[height] ${
              arrastrando ? "h-2" : "h-1.5"
            }`}
          />
          {/* Mientras suena, el avance se desliza entre una actualización y la otra
              (llegan 4 por segundo); mientras se arrastra va pegado al dedo, sin demora. */}
          <span
            className={`absolute left-0 top-1/2 -translate-y-1/2 rounded-full bg-gradient-to-r from-[#8f6420] to-[#c0923d] dark:from-[#c49a52] dark:to-[#fbefcd] ${
              arrastrando ? "h-2" : "h-1.5 transition-[width] duration-200 ease-out"
            }`}
            style={{ width: `${pct}%` }}
          />
          <span
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 audio-punto rounded-full bg-white shadow-[0_0_10px_rgb(255_255_255_/_0.6)] ${
              arrastrando ? "h-6 w-6 transition-[width,height]" : "h-4 w-4 transition-[left,width,height] duration-200 ease-out"
            }`}
            style={{ left: `${pct}%` }}
          />
        </div>
        <div className="relative -mt-1 flex justify-between text-xs tabular-nums text-muted">
          <span className={salto !== null ? "font-semibold text-fg" : ""}>{mmss(mostrado)}</span>
          {/* Lo que saltaron los botones de 10 s, sumado si se tocan seguido: «+30 s». */}
          {salto !== null && salto !== 0 && (
            <span
              aria-hidden
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f3eee2] px-2.5 py-0.5 text-xs font-bold text-[#102a24]"
            >
              {salto > 0 ? "+" : "−"}
              {Math.abs(salto)} s
            </span>
          )}
          <span>{mmss(duracion)}</span>
        </div>
      </div>

      <div
        className="mt-4 grid grid-cols-3 gap-1 rounded-full border border-fg/10 bg-fg/[0.03] p-1"
        role="group"
        aria-label="Velocidad de lectura"
      >
        {RATES.map((r) => (
          <button
            key={r.value}
            onClick={() => setSpeed(r.value)}
            aria-pressed={rate === r.value}
            className={`rounded-full py-2 text-sm font-semibold transition ${
              rate === r.value
                ? "bg-fg/10 text-fg"
                : "text-muted hover:text-fg"
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* La música solo se ofrece si de verdad hay un archivo detrás. */}
      {urlMusica && (
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={() => {
              const nueva = !conMusica;
              setConMusica(nueva);
              const m = fondo.current;
              if (!m) return;
              if (nueva && vozSonando()) void m.play().catch(() => {});
              if (!nueva) m.pause();
            }}
            aria-pressed={conMusica}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              conMusica ? "bg-aqua/20 text-aqua" : "text-muted shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.1)] hover:text-fg"
            }`}
          >
            {conMusica ? "Con música de fondo" : "Sin música de fondo"}
          </button>
          <span className="text-xs text-muted">Suena muy bajito, por debajo de la voz.</span>
          <audio ref={fondo} src={urlMusica} preload="none" loop className="hidden" />
        </div>
      )}
    </div>
  );
}

/* ---------- Respaldo: voz del dispositivo (para lecciones sin audio aún) ---------- */

function speechText(lesson: Lesson): string {
  let t = lesson.originalText || "";
  t = t.replace(/^[ \t]*[¹²³⁴][ \t]*N\.[ \t]?T\..*$/gm, ""); // la nota del traductor no se lee
  t = t.replace(/[¹²³⁴]/g, "");
  t = t.replace(/^\s*\d+\.\s*/gm, "");
  t = t.replace(/([\s"“(¿¡])\d{1,2}\s+(?=[A-ZÁÉÍÓÚÜÑ¿¡"“])/g, "$1");
  t = t.replace(/[ᵃᵇ]\s*/g, ""); // marcas de media frase: no se leen
  t = t.replace(/\s+/g, " ").trim();
  return `Lección ${lesson.number}. ${lesson.title} ${t}`;
}

function toChunks(text: string): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + s.length > 200) {
      out.push(cur.trim());
      cur = s;
    } else {
      cur += s;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function bestSpanishVoice(): SpeechSynthesisVoice | null {
  const es = window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith("es"));
  if (es.length === 0) return null;
  const score = (v: SpeechSynthesisVoice) => {
    const n = v.name.toLowerCase();
    const lang = v.lang.toLowerCase().replace("_", "-");
    let s = 0;
    if (n.includes("natural")) s += 100;
    if (n.includes("neural")) s += 80;
    if (n.includes("google")) s += 60;
    if (n.includes("premium") || n.includes("enhanced") || n.includes("mejorada")) s += 50;
    if (lang === "es-us" || lang === "es-mx" || lang === "es-co" || lang === "es-419") s += 12;
    return s;
  };
  return [...es].sort((a, b) => score(b) - score(a))[0] ?? null;
}

type ReaderState = "idle" | "playing" | "paused";

function SpeechPlayer({ lesson }: { lesson: Lesson }) {
  const [state, setState] = useState<ReaderState>("idle");
  const [rate, setRate] = useState<number>(0.95);
  const [progress, setProgress] = useState(0);
  const [supported, setSupported] = useState(true);
  const chunksRef = useRef<string[]>([]);
  const stopRef = useRef(false);
  const rateRef = useRef(rate);
  rateRef.current = rate;

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setSupported(false);
      return;
    }
    window.speechSynthesis.getVoices();
    return () => {
      stopRef.current = true;
      window.speechSynthesis.cancel();
    };
  }, []);

  function speakFrom(i: number) {
    const chunks = chunksRef.current;
    const chunk = chunks[i];
    if (chunk === undefined) {
      setState("idle");
      setProgress(0);
      return;
    }
    setProgress(Math.round((i / chunks.length) * 100));
    const u = new SpeechSynthesisUtterance(chunk);
    const voice = bestSpanishVoice();
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? "es-US";
    u.rate = rateRef.current;
    u.onend = () => {
      if (!stopRef.current) speakFrom(i + 1);
    };
    u.onerror = () => {
      if (!stopRef.current) speakFrom(i + 1);
    };
    window.speechSynthesis.speak(u);
  }

  function play() {
    if (!supported) return;
    if (state === "paused") {
      window.speechSynthesis.resume();
      setState("playing");
      return;
    }
    window.speechSynthesis.cancel();
    stopRef.current = false;
    chunksRef.current = toChunks(speechText(lesson));
    setState("playing");
    speakFrom(0);
  }

  function pause() {
    window.speechSynthesis.pause();
    setState("paused");
  }

  function stop() {
    stopRef.current = true;
    window.speechSynthesis.cancel();
    setState("idle");
    setProgress(0);
  }

  if (!supported) {
    return (
      <div className="card p-4 text-sm text-muted">
        Este navegador no permite la lectura en voz alta. Prueba con Chrome o Safari
        actualizados.
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2.5">
          {state !== "playing" ? (
            <button onClick={play} className="btn-primary px-6 py-3 text-base">
              ▶ {state === "paused" ? "Continuar" : "Escuchar"}
            </button>
          ) : (
            <button onClick={pause} className="btn-primary px-6 py-3 text-base">
              ⏸ Pausa
            </button>
          )}
          {state !== "idle" && (
            <button onClick={stop} className="btn-ghost px-5 py-3 text-base">
              ⏹ Detener
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5" role="group" aria-label="Velocidad de lectura">
            {RATES.map((r) => (
              <button
                key={r.value}
                onClick={() => setRate(r.value)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  rate === r.value
                    ? "bg-primary text-primary-fg"
                    : "border border-border bg-surface text-muted hover:text-fg"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        {state !== "idle" && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-gold transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
