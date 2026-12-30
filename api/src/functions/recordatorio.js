"use strict";

/**
 * EL RECORDATORIO DIARIO, personal (GET /api/recordatorio-diario).
 *
 * Corre UNA vez de madrugada y deja el día entero preparado para cada persona:
 * el aviso de las 3 a.m. más tres recordatorios repartidos al azar, TODOS de la
 * lección en la que va y con un enlace que la lleva justo a esa lección. Los días
 * normales traen la misma idea; los de repaso se turnan entre la idea principal
 * y las que se repasan (ver `avisosDelDia`).
 *
 * Que los tres del día se dejen programados de una vez, con el texto YA FIJADO,
 * no es un capricho: es lo que garantiza que si marcas la lección a las 10 a.m.,
 * los de la tarde te sigan recordando LA MISMA idea y no la de mañana. El Curso
 * pide repetir la idea del día durante todo el día.
 *
 * Quién lo dispara: una función con temporizador aparte (Azure Static Web Apps
 * solo admite funciones que respondan a peticiones web, no a relojes). Esa
 * función solo llama a esta ruta con el secreto; toda la lógica vive aquí.
 */

const { app } = require("@azure/functions");
const { P, leerUno, leerTodo, leerParticion, guardar } = require("../shared/tablas");
const { cicloActivo } = require("../shared/ciclo");
const { aspectoDelAviso } = require("../shared/aviso");

const ONESIGNAL_APP_ID = "7959aae1-aace-4889-b89f-d307ad2ad95c";
const SITIO =
  process.env.SITIO_URL || "https://cursodemilagros.gimnasioemocionalmb.com";

/** Los tres recordatorios caen al azar en esta franja (hora de Colombia). */
const FRANJA_INICIO = 8 * 60; // 8:00 a. m.
const FRANJA_FIN = 21 * 60; // 9:00 p. m.
const RECORDATORIOS = 3;
const SEPARACION_MINIMA = 150; // 2 h 30 min entre uno y otro

/**
 * LOS DÍAS DE REPASO (69 de los 365).
 *
 * Esos días el Curso no trae idea nueva: manda repasar ideas anteriores, y la
 * lección se titula "El repaso de hoy abarca las siguientes ideas:". Mandar eso
 * en un aviso no le dice nada a nadie.
 *
 * La estructura de repasos es fija, así que se calcula y el aviso trae el
 * NOMBRE de la idea que se repasa. Es la misma tabla que `src/lib/repasos.ts` en
 * la app: si se cambia una, cambiar la otra.
 *
 * `principal`: los tres últimos repasos traen además una idea propia que se repite
 * los diez (o veinte) días, y es el título de la lección. Los tres primeros no: su
 * título solo anuncia el repaso («Hoy repasaremos estas ideas:»).
 */
const BLOQUES_DE_REPASO = [
  { desde: 51, hasta: 60, repasaDesde: 1, porDia: 5 },
  { desde: 81, hasta: 90, repasaDesde: 61, porDia: 2 },
  { desde: 111, hasta: 120, repasaDesde: 91, porDia: 2 },
  { desde: 141, hasta: 150, repasaDesde: 121, porDia: 2, principal: true },
  { desde: 171, hasta: 180, repasaDesde: 151, porDia: 2, principal: true },
  { desde: 201, hasta: 220, repasaDesde: 181, porDia: 1, principal: true },
];

function repasoDe(n) {
  for (const b of BLOQUES_DE_REPASO) {
    if (n >= b.desde && n <= b.hasta) {
      const primera = b.repasaDesde + (n - b.desde) * b.porDia;
      return Array.from({ length: b.porDia }, (_, i) => primera + i);
    }
  }
  return null;
}

/** "11, 12, 13, 14 y 15" */
function enumerar(nums) {
  if (nums.length === 1) return String(nums[0]);
  return `${nums.slice(0, -1).join(", ")} y ${nums[nums.length - 1]}`;
}

/** Respaldo por si alguna lección se quedara sin título. */
const FRASE_DE_REPASO = /^(el\s+)?repaso\b|abarca las siguientes ideas/i;
const RESPALDO = "Tu lección de hoy te espera. Entra y hazla con calma. 🌿";

/** Las ideas se leen del propio sitio, así nunca se desfasan del contenido. */
let ideas = null;
async function cargarIdeas() {
  if (ideas) return ideas;
  const res = await fetch(`${SITIO}/lessons/index.json`);
  if (!res.ok) throw new Error("no pude leer el índice de lecciones");
  const lista = await res.json();
  ideas = new Map(lista.map((l) => [Number(l.number), String(l.title ?? "").trim()]));
  return ideas;
}

/**
 * El nombre de una idea, para leerlo en un aviso: sin las aclaraciones entre
 * corchetes de las primeras lecciones («en esta habitación [en esta calle…]»),
 * que harían un aviso larguísimo en los repasos de cinco ideas (51 a 60).
 */
function nombreCorto(mapa, leccion) {
  const t = (mapa.get(leccion) ?? "").replace(/\s*\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
  return !t || FRASE_DE_REPASO.test(t) ? "" : t;
}

/**
 * Las ideas de un día de repaso, en orden: la principal (si ese repaso la tiene)
 * y las que se repasan. `null` si no es repaso o si faltara algún nombre.
 *
 * El repaso se decide por la ESTRUCTURA del Curso, no por cómo esté escrito el
 * título: así sigue funcionando aunque cambie la traducción.
 */
function ideasDeRepaso(mapa, leccion) {
  const repasa = repasoDe(leccion);
  if (!repasa) return null;
  const repasos = repasa.map((n) => ({ n, idea: nombreCorto(mapa, n) }));
  if (!repasos.every((r) => r.idea)) return null;
  const tienePrincipal = BLOQUES_DE_REPASO.some((b) => b.principal && leccion >= b.desde && leccion <= b.hasta);
  return { principal: tienePrincipal ? nombreCorto(mapa, leccion) : "", repasos };
}

/** Todo lo del día en una sola frase (la usa la app de Android). */
function ideaDe(mapa, leccion) {
  const repasa = repasoDe(leccion);
  if (repasa) {
    // Los nombres de las ideas, no «vuelves sobre la lección 198», que obligaba a
    // ir a buscar cuál era (Valeria, 30-dic-2026).
    const r = ideasDeRepaso(mapa, leccion);
    if (r) return { idea: [r.principal, ...r.repasos.map((x) => x.idea)].filter(Boolean).join(" · "), esRepaso: true };

    // Respaldo: si faltara algún nombre, al menos cuáles son.
    const cuales = enumerar(repasa);
    const idea =
      repasa.length === 1
        ? `Hoy vuelves sobre la idea de la lección ${cuales}.`
        : `Hoy vuelves sobre las ideas de las lecciones ${cuales}.`;
    return { idea, esRepaso: true };
  }

  const t = (mapa.get(leccion) ?? "").trim();
  if (!t || FRASE_DE_REPASO.test(t)) return { idea: RESPALDO, esRepaso: true };
  return { idea: t, esRepaso: false };
}

/**
 * LO QUE DICE CADA AVISO DEL DÍA, en orden (el de las 3 a. m. y los demás).
 *
 * Un día normal, todos traen la misma idea: la de la lección.
 *
 * Un día de repaso se van turnando (Valeria, 30-dic-2026: «que en una notificación
 * aparezca la lección principal y en la siguiente el nombre del repaso, y así
 * sucesivamente en el día»). Con dos ideas para repasar: principal, una,
 * principal, la otra. Los repasos sin idea principal se turnan entre las suyas, y
 * si hay más ideas que avisos (51 a 60: cinco para cuatro), el último trae las que
 * faltan, para que en el día salgan todas.
 */
function avisosDelDia(mapa, leccion, cuantos) {
  const normal = (i) => (i === 0 ? `Lección ${leccion}` : `Repite tu idea de hoy · Lección ${leccion}`);
  const r = ideasDeRepaso(mapa, leccion);
  if (!r) {
    const { idea, esRepaso } = ideaDe(mapa, leccion);
    return Array.from({ length: cuantos }, (_, i) => ({
      titulo: !esRepaso ? normal(i) : i === 0 ? `Lección ${leccion} · Repaso` : `Vuelve a tu repaso · Lección ${leccion}`,
      idea,
    }));
  }

  const delRepaso = (lista) => ({
    titulo: `Lección ${leccion} · Repaso de la ${lista.map((x) => x.n).join(" y la ")}`,
    idea: lista.map((x) => x.idea).join(" · "),
  });
  return Array.from({ length: cuantos }, (_, i) => {
    if (r.principal) {
      if (i % 2 === 0) return { titulo: normal(i), idea: r.principal };
      return delRepaso([r.repasos[((i - 1) / 2) % r.repasos.length]]);
    }
    if (i === cuantos - 1 && r.repasos.length > cuantos) return delRepaso(r.repasos.slice(i));
    return delRepaso([r.repasos[i % r.repasos.length]]);
  });
}

/** Fecha de hoy en Colombia (YYYY-MM-DD). Colombia es siempre UTC-5. */
function fechaBogota(ms) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

/**
 * LA LECCIÓN DEL DÍA de una persona: la que va a practicar hoy.
 *
 * Casi siempre es `currentLesson`. La excepción es quien practica de
 * madrugada: Valeria marcó la 132, la 133 y la 134 entre las 12:57 y la 1:17
 * del 7-oct-2026, y a las 3 a. m. `currentLesson` ya decía 135, así que todo el
 * día le llegaron avisos de la 135 cuando ella estaba practicando la 134.
 *
 * Regla, la misma que `leccionDelDia` en src/lib/progress.ts (si se cambia
 * una, cambiar la otra): si hoy (Colombia, desde la medianoche) marcó la
 * lección que va justo antes de la que le toca, la del día es esa. Volver a
 * marcar una lección vieja no cuenta.
 *
 * `filas` es su avance del ciclo; esta parte no lee nada, para poder probarla sola.
 */
function leccionPracticada(actual, filas, hoy) {
  let mayor = 0;
  for (const f of filas) {
    if (f.completed === true && f.completedAt && fechaBogota(Number(f.completedAt)) === hoy) {
      mayor = Math.max(mayor, Number(f.lessonNumber ?? f._fila ?? 0) || 0);
    }
  }
  // Al marcar, la lección actual pasa a la siguiente; con la 365 se queda en 365.
  const recienHecha = mayor > 0 && (mayor === actual - 1 || (mayor === 365 && actual === 365));
  return recienHecha ? mayor : actual;
}

async function leccionDelDia(usuario, ciclo, hoy) {
  const actual = Math.min(Math.max(Number(usuario.currentLesson ?? 1), 1), 365);
  // Solo se lee el avance de quien marcó algo hoy: a esta hora son poquísimos.
  const ultima = Number(usuario.lastCompletedAt ?? 0);
  if (!ultima || fechaBogota(ultima) !== hoy) return actual;
  try {
    const filas = await leerParticion("progress", P.progress(ciclo, usuario._fila));
    return leccionPracticada(actual, filas, hoy);
  } catch {
    return actual; // si no se puede leer su avance, como siempre
  }
}

function instanteBogota(fecha, minutoDelDia) {
  const h = String(Math.floor(minutoDelDia / 60)).padStart(2, "0");
  const m = String(minutoDelDia % 60).padStart(2, "0");
  return Date.parse(`${fecha}T${h}:${m}:00-05:00`);
}

function horaBogota(ms) {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}

/**
 * Tres momentos al azar, siempre separados y en orden: la franja se parte en
 * tres tramos y se sortea un minuto dentro de cada uno. Así cambian cada día
 * pero nunca se amontonan.
 */
function horariosDelDia() {
  const tramo = Math.floor((FRANJA_FIN - FRANJA_INICIO) / RECORDATORIOS);
  const minutos = [];
  for (let i = 0; i < RECORDATORIOS; i++) {
    const desde = FRANJA_INICIO + i * tramo;
    const margen = Math.max(1, Math.min(tramo, tramo - 20));
    let minuto = desde + Math.floor(Math.random() * margen);
    const anterior = minutos[minutos.length - 1];
    if (anterior !== undefined && minuto - anterior < SEPARACION_MINIMA) {
      minuto = anterior + SEPARACION_MINIMA;
    }
    minutos.push(Math.min(minuto, FRANJA_FIN));
  }
  return minutos;
}

async function enviar(envio, apiKey) {
  const cuerpo = {
    app_id: ONESIGNAL_APP_ID,
    // Cada persona quedó enlazada con su uid desde el navegador (OneSignal.login).
    include_aliases: { external_id: envio.uids },
    target_channel: "push",
    headings: { en: envio.titulo, es: envio.titulo },
    contents: { en: envio.idea, es: envio.idea },
    url: `${SITIO}/lecciones/${envio.leccion}`,
    // Logo nuevo, insignia e imagen de la lección (ver shared/aviso.js).
    ...aspectoDelAviso(envio.leccion),
    // Cada recordatorio REEMPLAZA al anterior en el celular, en vez de
    // amontonarse. Antes quedaban los de ayer en la cortina; tocar uno por la
    // mañana abría la lección de ayer (ya dorada) y parecía que la de hoy
    // estaba hecha (Sebastián, 8-nov-2026).
    web_push_topic: "ucdm-leccion-del-dia",
  };
  if (envio.cuando !== null) cuerpo.send_after = new Date(envio.cuando).toISOString();

  try {
    const res = await fetch("https://onesignal.com/api/v1/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Basic ${apiKey}` },
      body: JSON.stringify(cuerpo),
    });
    return res.ok;
  } catch {
    return false;
  }
}

app.http("recordatorioDiario", {
  route: "recordatorio-diario",
  methods: ["GET", "POST"],
  authLevel: "anonymous",
  handler: async (request, context) => {
    // Solo quien tenga el secreto puede dispararlo: si no, cualquiera podría
    // mandarle notificaciones a toda la comunidad.
    const secreto = process.env.CRON_SECRET;
    // Los dos rechazos se distinguen a proposito: "sin-secreto" avisa de que
    // falta configurar la variable en Azure, y "clave-incorrecta" de que quien
    // llama no tiene la buena. Ninguno revela el secreto.
    if (!secreto) return { status: 401, body: "sin-secreto-configurado" };
    /*
     * La clave puede venir por cabecera o por parámetro, y se aceptan LAS DOS.
     *
     * Ojo con la cabecera: Azure Static Web Apps mete su propio testigo interno
     * en `Authorization` antes de entregarnos la petición (llega con ~365
     * caracteres que no son nuestros). Por eso no vale con "si hay cabecera,
     * usa la cabecera": hay que mirar las dos y quedarse con la que coincida.
     * Esto costó una tarde de depuración; no volver a la versión de antes.
     */
    const deCabecera = (request.headers.get("authorization") || "")
      .replace(/^Bearer\s+/i, "")
      .trim();
    const deParametro = (request.query.get("clave") || "").trim();
    const deCabeceraPropia = (request.headers.get("x-clave-cron") || "").trim();
    const dado = [deCabecera, deParametro, deCabeceraPropia].find((v) => v === secreto) || "";
    if (dado !== secreto) return { status: 401, body: "clave-incorrecta" };

    // Diagnostico: dice si Azure entrego las variables, con LONGITUDES y nunca
    // valores. Va DESPUES de comprobar la clave: si estuviera antes, cualquiera
    // podria sondear la configuracion del servidor sin permiso.
    if (request.query.get("diag") === "1") {
      return {
        jsonBody: {
          secretoConfigurado: Boolean(secreto),
          longitudSecreto: secreto ? secreto.length : 0,
          longitudCabecera: deCabecera.length,
          longitudParametro: deParametro.length,
          coinciden: dado === secreto,
          tablas: Boolean(process.env.TABLES_CONNECTION_STRING),
          onesignal: Boolean(process.env.ONESIGNAL_REST_API_KEY),
          longitudOnesignal: (process.env.ONESIGNAL_REST_API_KEY || "").length,
          deepseek: Boolean(process.env.DEEPSEEK_API_KEY),
          sitio: process.env.SITIO_URL || "(sin definir)",
        },
      };
    }


    const apiKey = process.env.ONESIGNAL_REST_API_KEY;
    if (!apiKey) return { status: 503, jsonBody: { error: "falta-onesignal" } };

    const hoy = fechaBogota(Date.now());
    const forzar = request.query.get("forzar") === "1";
    const simular = request.query.get("simular") === "1";

    try {
      // Candado: si hoy ya se programó, no se repite. Evita que un disparo
      // doble le mande a la gente el día por partida doble.
      if (!forzar && !simular) {
        const marca = await leerUno("recordatorios", P.recordatorios(), hoy);
        if (marca) {
          return { jsonBody: { ok: true, omitido: "ya-programado-hoy", fecha: hoy } };
        }
      }

      const ciclo = await cicloActivo();
      const mapa = await cargarIdeas();

      const inscritos = (await leerTodo("users")).filter((u) => u.enrolled !== false);
      const personas = await Promise.all(
        inscritos.map(async (u) => ({
          uid: u._fila,
          leccion: await leccionDelDia(u, ciclo, hoy),
        })),
      );

      if (personas.length === 0) {
        return { jsonBody: { ok: true, personas: 0, envios: 0, fecha: hoy } };
      }

      // Quienes van en la misma lección reciben el mismo mensaje: se agrupan
      // para mandar un envío por lección en vez de uno por persona.
      const porLeccion = new Map();
      for (const p of personas) {
        const g = porLeccion.get(p.leccion);
        if (g) g.push(p.uid);
        else porLeccion.set(p.leccion, [p.uid]);
      }

      const momentos = horariosDelDia();
      const ahora = Date.now();
      const lista = [];

      for (const [leccion, uids] of porLeccion) {
        const [primero, ...siguientes] = avisosDelDia(mapa, leccion, 1 + momentos.length);

        // 1) El de la madrugada: sale ya y queda esperando en el teléfono.
        lista.push({ uids, leccion, ...primero, cuando: null });

        // 2) Los tres del día: mismo enlace, a horas al azar.
        momentos.forEach((minuto, i) => {
          const cuando = instanteBogota(hoy, minuto);
          if (!Number.isFinite(cuando) || cuando <= ahora) return;
          lista.push({ uids, leccion, ...siguientes[i], cuando });
        });
      }

      if (simular) {
        return {
          jsonBody: {
            ok: true,
            simulacion: true,
            fecha: hoy,
            ciclo,
            personas: personas.length,
            lecciones: porLeccion.size,
            envios: lista.length,
            plan: lista.map((e) => ({
              leccion: e.leccion,
              personas: e.uids.length,
              cuando: e.cuando === null ? "ahora (3 a.m.)" : horaBogota(e.cuando),
              titulo: e.titulo,
              idea: e.idea,
              enlace: `${SITIO}/lecciones/${e.leccion}`,
            })),
          },
        };
      }

      // De a pocos, para no saturar ni pasarse del tiempo límite.
      let logrados = 0;
      for (let i = 0; i < lista.length; i += 6) {
        const tanda = lista.slice(i, i + 6);
        const r = await Promise.all(tanda.map((e) => enviar(e, apiKey)));
        logrados += r.filter(Boolean).length;
      }

      await guardar("recordatorios", P.recordatorios(), hoy, {
        fecha: hoy,
        personas: personas.length,
        lecciones: porLeccion.size,
        envios: lista.length,
        logrados,
        creadoEn: ahora,
      });

      return {
        jsonBody: {
          ok: true,
          fecha: hoy,
          personas: personas.length,
          lecciones: porLeccion.size,
          envios: lista.length,
          logrados,
        },
      };
    } catch (err) {
      context.error("fallo en el recordatorio:", err);
      return {
        status: 500,
        jsonBody: { error: "fallo", detalle: err instanceof Error ? err.message : String(err) },
      };
    }
  },
});

// La app de Android (widget «Lección de hoy» y alarma diaria) usa la MISMA regla
// y las mismas ideas que este recordatorio: así nunca se contradicen.
module.exports = { leccionDelDia, fechaBogota, cargarIdeas, ideaDe, avisosDelDia };
