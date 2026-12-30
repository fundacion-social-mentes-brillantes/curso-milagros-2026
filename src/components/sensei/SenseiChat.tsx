"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { getClientAuth } from "@/lib/firebase";
import { cn } from "@/lib/utils";
import {
  SENSEI_EMOJI,
  SENSEI_NAME,
  SENSEI_SUGGESTIONS,
  SENSEI_TAGLINE,
  SENSEI_WELCOME,
} from "@/lib/sensei-prompt";
import { useSobreElTeclado } from "./useSobreElTeclado";

interface Msg {
  role: "user" | "assistant";
  content: string;
}

/**
 * Las dos maneras de responder, siempre a la vista para escoger (Valeria,
 * 30-dic-2026). Antes había un solo botón que cambiaba de nombre al tocarlo y
 * no se entendía que hubiera otra opción.
 */
const MODOS = [
  { pensar: false, icono: "⚡", nombre: "Respuesta rápida", ayuda: "Lumi te contesta enseguida." },
  { pensar: true, icono: "🧠", nombre: "Respuesta a fondo", ayuda: "Lumi se toma unos segundos más para pensarlo mejor." },
] as const;

/** Resalta **negritas** sin permitir HTML (seguro). */
function Formatted({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <span className="whitespace-pre-wrap break-words">
      {parts.map((p, i) =>
        p.length > 4 && p.startsWith("**") && p.endsWith("**") ? (
          <strong key={i}>{p.slice(2, -2)}</strong>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </span>
  );
}

export function SenseiChat() {
  const { firebaseUser, appUser } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Pensar a fondo": lo elige la persona y se recuerda para la próxima vez.
  const [pensar, setPensar] = useState(false);

  useEffect(() => {
    try {
      setPensar(localStorage.getItem("lumi:pensar") === "1");
    } catch {
      /* sin localStorage: se queda en rápido */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("lumi:pensar", pensar ? "1" : "0");
    } catch {
      /* no pasa nada si el navegador no deja guardar */
    }
  }, [pensar]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Si está en una lección, le pasamos el número como contexto.
  const lessonMatch = pathname?.match(/\/lecciones\/(\d+)/);
  const lessonNumber = lessonMatch ? Number(lessonMatch[1]) : undefined;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, busy, open]);

  /*
   * En el celular NO se abre el teclado solo: tapaba la mitad de la conversación
   * apenas se abría Lumi (Valeria, 30-dic-2026: «se ve así cortado»). Sale cuando
   * la persona toca la caja. En el computador sí se deja el cursor listo.
   */
  useEffect(() => {
    if (open && window.matchMedia("(hover: hover) and (pointer: fine)").matches) inputRef.current?.focus();
  }, [open]);

  // Y cuando el teclado sale, el chat se acomoda en lo que queda libre encima.
  const reglaRef = useRef<HTMLDivElement>(null);
  const libre = useSobreElTeclado(open, reglaRef, inputRef);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [libre]);

  /*
   * LA CAJA CRECE CON LO QUE SE ESCRIBE, para verlo completo y corregir antes de
   * enviar (Valeria, 30-dic-2026: «lo que se escribe se va perdiendo»). Antes se
   * quedaba de un renglón. El tope está en la clase `max-h-…`: si la pregunta es
   * larguísima, de ahí en adelante se desliza por dentro.
   */
  useLayoutEffect(() => {
    const caja = inputRef.current;
    if (!caja) return;
    caja.style.height = "auto";
    const borde = caja.offsetHeight - caja.clientHeight;
    caja.style.height = `${caja.scrollHeight + borde}px`;
    // Escribiendo al final, que se vea siempre el último renglón.
    if (caja.selectionEnd === caja.value.length) caja.scrollTop = caja.scrollHeight;
  }, [input, open]);

  /**
   * Primero se suelta el teclado y después se quita el chat. Si se quita la caja
   * con el teclado abierto, el iPhone a veces se queda creyendo que la pantalla
   * es más corta y la barra de abajo aparece en la mitad (ver BarraEnSuSitio).
   */
  function cerrar() {
    inputRef.current?.blur();
    setOpen(false);
  }

  // Memoria local: Lumi recuerda tu conversación en ESTE dispositivo (privada, sin servidor).
  useEffect(() => {
    const uid = firebaseUser?.uid;
    // Al cambiar de persona (o al cerrar sesión) se BORRA lo que hay en
    // pantalla. Sin esto, en un computador compartido la siguiente persona
    // veía la conversación privada de la anterior.
    setMessages([]);
    setOpen(false);
    if (!uid) return;
    try {
      const raw = localStorage.getItem(`lumi:chat:${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setMessages(parsed as Msg[]);
      }
    } catch {
      /* almacenamiento no disponible: seguimos sin memoria */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid]);

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    try {
      localStorage.setItem(`lumi:chat:${uid}`, JSON.stringify(messages.slice(-50)));
    } catch {
      /* sin persistencia */
    }
  }, [messages, firebaseUser?.uid]);

  // Solo para usuarios con sesión (protege el saldo y mantiene la portada limpia).
  if (!firebaseUser) return null;
  // Lumi es del plan Pro (además, cada respuesta cuesta saldo de la fundación).
  if (appUser && appUser.plan === "ordinario" && appUser.role !== "admin") return null;

  function clearChat() {
    setMessages([]);
    setError(null);
    const uid = firebaseUser?.uid;
    if (uid) {
      try {
        localStorage.removeItem(`lumi:chat:${uid}`);
      } catch {
        /* nada */
      }
    }
  }

  async function send(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;
    setError(null);

    const user = getClientAuth().currentUser;
    let idToken: string | null = null;
    try {
      idToken = user ? await user.getIdToken() : null;
    } catch {
      idToken = null;
    }
    if (!idToken) {
      setError("Tu sesión expiró. Vuelve a entrar para conversar con Lumi.");
      return;
    }

    const outgoing: Msg[] = [...messages, { role: "user", content: clean }];
    setMessages([...outgoing, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);

    try {
      const res = await fetch("/api/sensei", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: outgoing, idToken, lessonNumber, pensar }),
      });

      if (!res.ok || !res.body) {
        const code = res.status;
        const msg =
          code === 503
            ? "El guía aún no está activado. (Falta configurar la clave.)"
            : code === 401
              ? "Tu sesión expiró. Vuelve a entrar para conversar."
              : code === 429
                ? "Has enviado muchos mensajes seguidos. Espera un momentito e inténtalo de nuevo. 🌿"
                : "No pude conectar en este momento. Intenta de nuevo en un ratito. 🌿";
        setMessages((prev) => prev.slice(0, -1));
        setError(msg);
        setBusy(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (!chunk) continue;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant") {
            next[next.length - 1] = {
              role: "assistant",
              content: last.content + chunk,
            };
          }
          return next;
        });
      }
    } catch {
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === "assistant" && last.content === "") {
          return prev.slice(0, -1);
        }
        return prev;
      });
      setError("Se interrumpió la conexión. Intenta de nuevo. 🌿");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* Botón flotante */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label={`Hablar con ${SENSEI_NAME}, tu guía del Curso`}
          className="group fixed bottom-[calc(6.4rem-var(--corrido,0px))] right-4 z-50 flex items-center gap-2 rounded-full bg-gradient-to-br from-primary to-gold p-px shadow-glow transition active:scale-95 md:bottom-6 md:right-6"
        >
          <span className="flex items-center gap-2 rounded-full bg-surface/95 px-3 py-2 backdrop-blur">
            <span className="grid h-9 w-9 animate-breathe place-items-center rounded-full bg-gradient-to-br from-primary to-gold text-lg shadow-glow">
              {SENSEI_EMOJI}
            </span>
            <span className="hidden pr-1 text-sm font-semibold text-fg sm:block">
              Pregúntale a {SENSEI_NAME}
            </span>
          </span>
        </button>
      )}

      {/* Panel de chat */}
      {open && <div ref={reglaRef} aria-hidden className="pointer-events-none invisible fixed inset-0 -z-10" />}
      {open && (
        <div
          className="fixed inset-x-3 bottom-[calc(0.75rem-var(--corrido,0px))] z-50 animate-fade-up sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[384px]"
          style={libre ? { bottom: libre.abajo + 8 } : undefined}
        >
          {/* Fondo sólido: el vidrio de las tarjetas dejaba ver la página detrás de lo que se lee. */}
          <div
            className="card flex h-[72vh] max-h-[600px] flex-col overflow-hidden sm:h-[560px]"
            style={{ background: "rgb(var(--surface))", ...(libre ? { height: Math.min(600, libre.alto - 16) } : null) }}
          >
            {/* Cabecera */}
            <div className="lumi-cabeza bg-gradient-to-r from-primary to-primary-soft text-primary-fg">
              <div className="h-1 w-full bg-gradient-to-r from-gold via-gold-soft to-aqua" />
              <div className="flex items-center gap-3 px-4 py-3">
                <span className="grid h-10 w-10 animate-breathe place-items-center rounded-full bg-white/15 text-xl">
                  {SENSEI_EMOJI}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-base font-bold leading-tight">
                    {SENSEI_NAME}
                  </p>
                  <p className="text-xs text-primary-fg/80">{SENSEI_TAGLINE}</p>
                </div>
                {messages.length > 0 && (
                  <button
                    onClick={clearChat}
                    aria-label="Nueva conversación"
                    title="Nueva conversación"
                    className="grid h-8 w-8 place-items-center rounded-full text-primary-fg/90 transition hover:bg-white/15"
                  >
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3 2v6h6" />
                      <path d="M3 13a9 9 0 1 0 3-7.7L3 8" />
                    </svg>
                  </button>
                )}
                <button
                  onClick={cerrar}
                  aria-label="Cerrar"
                  className="grid h-8 w-8 place-items-center rounded-full text-primary-fg/90 transition hover:bg-white/15"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Mensajes */}
            <div
              ref={scrollRef}
              className="scrollbar-soft flex-1 space-y-3 overflow-y-auto bg-bg/40 px-3 py-4"
            >
              {/* Bienvenida */}
              <div className="flex gap-2">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-gold text-sm">
                  {SENSEI_EMOJI}
                </span>
                <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-surface px-3.5 py-2.5 text-sm text-fg shadow-soft">
                  {SENSEI_WELCOME}
                </div>
              </div>

              {/* Sugerencias (solo al inicio) */}
              {messages.length === 0 && !busy && (
                <div className="flex flex-wrap gap-2 pl-9 pt-1">
                  {SENSEI_SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => void send(s)}
                      className="rounded-full border border-border bg-surface px-3 py-1.5 text-left text-xs font-medium text-primary transition hover:bg-surface-2"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {messages.map((m, i) =>
                m.role === "user" ? (
                  <div key={i} className="flex justify-end">
                    <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2.5 text-sm text-primary-fg shadow-soft">
                      <Formatted text={m.content} />
                    </div>
                  </div>
                ) : (
                  <div key={i} className="flex gap-2">
                    <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-gold text-sm">
                      {SENSEI_EMOJI}
                    </span>
                    <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-surface px-3.5 py-2.5 text-sm text-fg shadow-soft">
                      {m.content ? (
                        <Formatted text={m.content} />
                      ) : (
                        <span className="inline-flex gap-1 py-1">
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:-0.2s]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:-0.1s]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" />
                        </span>
                      )}
                    </div>
                  </div>
                ),
              )}

              {error && (
                <p className="px-2 text-center text-xs text-warning">{error}</p>
              )}
            </div>

            {/* Caja de texto */}
            <div className="border-t border-border bg-surface px-3 py-3">
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send(input);
                    }
                  }}
                  placeholder={`Escríbele a ${SENSEI_NAME}…`}
                  className="scrollbar-soft max-h-[11.5rem] min-w-0 flex-1 resize-none overflow-y-auto rounded-xl border border-border bg-bg/50 px-3 py-2 text-sm text-fg placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <button
                  onClick={() => void send(input)}
                  disabled={busy || !input.trim()}
                  aria-label="Enviar"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-primary-fg shadow-glow transition active:scale-95 disabled:opacity-50"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
                  </svg>
                </button>
              </div>
              {/* Cada quien elige cómo quiere la respuesta: las dos, a la vista. */}
              <div role="radiogroup" aria-label="Cómo quieres que responda Lumi" className="mt-2.5 grid grid-cols-2 gap-1.5">
                {MODOS.map((m) => {
                  const activo = pensar === m.pensar;
                  return (
                    <button
                      key={m.nombre}
                      type="button"
                      role="radio"
                      aria-checked={activo}
                      onClick={() => setPensar(m.pensar)}
                      disabled={busy}
                      className={cn(
                        "inline-flex min-h-[2.5rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-2 text-[0.75rem] font-semibold transition active:scale-[0.98] disabled:opacity-60",
                        activo
                          ? "border-gold/60 bg-gold/15 text-gold"
                          : "border-border bg-bg/40 text-muted hover:text-fg",
                      )}
                    >
                      <span aria-hidden>{m.icono}</span>
                      {m.nombre}
                    </button>
                  );
                })}
              </div>
              <p className={cn("mt-2 text-center text-[0.68rem] leading-snug text-muted", libre && "hidden")}>
                {MODOS.find((m) => m.pensar === pensar)?.ayuda} Es una guía con IA y puede equivocarse: la fuente es
                siempre el texto original del Curso.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
