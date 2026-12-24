"use client";

export default function CatalogError({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16" role="alert">
      <h1 className="text-xl font-semibold text-dark">No pudimos cargar el catálogo</h1>
      <p className="mt-2 text-sm text-dark-4">Tus filtros siguen en la dirección de esta página. Puedes volver a intentarlo.</p>
      <button type="button" className="mt-5 rounded-lg bg-blue px-5 py-3 text-white" onClick={() => { reset(); window.location.reload(); }}>
        Reintentar
      </button>
    </main>
  );
}
