/** Shown instead of a public page (client status or upload link) when one visitor opened it too often. */
export function TooManyRequests({ lang }: { lang: "en" | "es" }) {
  const es = lang === "es";
  return (
    <div lang={lang} className="mx-auto w-full max-w-2xl px-4 py-16">
      <h1 className="text-xl font-semibold">{es ? "Demasiadas solicitudes" : "Too many requests"}</h1>
      <p className="mt-2 text-[var(--muted)]">
        {es
          ? "Esta página se abrió muchas veces en poco tiempo. Espere unos minutos y vuelva a intentarlo."
          : "This page was opened many times in a short time. Please wait a few minutes and try again."}
      </p>
    </div>
  );
}
