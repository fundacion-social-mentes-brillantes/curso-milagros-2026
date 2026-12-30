export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Cargando"
      className={`inline-block h-5 w-5 animate-spin rounded-full border-2 border-gold/25 border-t-gold ${className}`}
    />
  );
}

const INFINITO = "M 50 25 C 61 11, 87 9, 88 25 C 87 41, 61 39, 50 25 C 39 11, 13 9, 12 25 C 13 41, 39 39, 50 25 Z";

/*
 * La luz del infinito, difuminada por las dos puntas: trazos del mismo dorado,
 * cada vez más largos y centrados en el mismo punto. En el centro se suman todos
 * (brilla) y hacia las puntas van quedando menos, hasta deshacerse.
 */
const CAPAS = Array.from({ length: 14 }, (_, i) => 4 + i * 3.4);
const CENTRO = 24;

/**
 * Una capa de la luz. Va en su propio <svg> porque Safari (iPhone) solo le hace
 * caso al desenfoque de CSS en el <svg> completo; puesto en un grupo de adentro
 * lo ignora, y la luz salía con líneas marcadas.
 */
function Luz({ clase, grosor, opacidad, cada = 1 }: { clase: string; grosor: number; opacidad: number; cada?: number }) {
  return (
    <svg viewBox="0 0 100 50" className={`${clase} absolute inset-0 h-full w-full overflow-visible`}>
      {CAPAS.filter((_, i) => i % cada === 0).map((largo) => (
        <path
          key={largo}
          d={INFINITO}
          pathLength={100}
          className={largo < 14 ? "capa nucleo" : "capa"}
          strokeWidth={grosor}
          strokeOpacity={opacidad}
          strokeDasharray={`${largo} ${100 - largo}`}
          style={{ "--d": `${-(CENTRO - largo / 2)}px` } as React.CSSProperties}
        />
      ))}
    </svg>
  );
}

/**
 * Mientras carga una pantalla: una luz dorada y difuminada recorre el infinito
 * (el camino de cada día).
 */
export function PageLoader({ label = "Cargando..." }: { label?: string }) {
  return (
    <div className="grid min-h-[50vh] place-items-center" role="status">
      <div className="flex flex-col items-center gap-5 text-muted">
        <div className="infinito-carga relative h-[4.5rem] w-36" aria-hidden>
          <svg viewBox="0 0 100 50" className="absolute inset-0 h-full w-full overflow-visible">
            <path d={INFINITO} className="pista" />
          </svg>
          <Luz clase="resplandor-inf" grosor={6} opacidad={0.13} cada={3} />
          <Luz clase="brillo" grosor={2.3} opacidad={0.19} />
        </div>
        <p className="text-sm">{label}</p>
      </div>
    </div>
  );
}
