import { createFileRoute } from "@tanstack/react-router";
import { Guitar, MousePointerClick, Gauge, Repeat } from "lucide-react";
import { SoloTabPlayer } from "@/components/SoloTabPlayer";

export const Route = createFileRoute("/solos")({
  head: () => ({
    meta: [
      { title: "Solos nota a nota — Solando" },
      {
        name: "description",
        content:
          "Aprenda solos e riffs nota a nota: tablatura animada, braço do instrumento acendendo e som sincronizado, para guitarra, baixo e teclado.",
      },
      { property: "og:title", content: "Solos nota a nota — Solando" },
      {
        property: "og:description",
        content: "Tablatura animada com o braço acendendo, no seu ritmo.",
      },
    ],
  }),
  component: SolosPage,
});

function SolosPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-start gap-3">
        <span className="mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary">
          <Guitar className="h-6 w-6" />
        </span>
        <div>
          <h1 className="font-display text-3xl font-bold text-foreground sm:text-4xl">
            Solos nota a nota
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground sm:text-base">
            No estilo dos vídeos de tablatura animada: a tab rola, a nota atual
            acende e o braço do instrumento mostra onde pôr os dedos — com som,
            no seu ritmo. Escolha a aula, aperte o play e toque junto.
          </p>
        </div>
      </div>

      <SoloTabPlayer />

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-card p-4 ring-1 ring-border">
          <MousePointerClick className="mb-2 h-5 w-5 text-primary" />
          <h2 className="font-display text-base font-bold text-foreground">Siga a linha</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            A linha verde é o agora: o número que ela cruza é a casa que você
            toca, e o ponto aceso no braço confirma a corda.
          </p>
        </div>
        <div className="rounded-2xl bg-card p-4 ring-1 ring-border">
          <Gauge className="mb-2 h-5 w-5 text-primary" />
          <h2 className="font-display text-base font-bold text-foreground">Comece devagar</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Use 0,5× ou 0,75× até os dedos decorarem o caminho, depois suba
            para 1× e tente 1,25×.
          </p>
        </div>
        <div className="rounded-2xl bg-card p-4 ring-1 ring-border">
          <Repeat className="mb-2 h-5 w-5 text-primary" />
          <h2 className="font-display text-base font-bold text-foreground">Repita o trecho</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Com o repetir ligado, a aula volta ao início sozinha — perfeito
            para treinar o riff sem tirar a mão do instrumento.
          </p>
        </div>
      </div>

      <p className="mt-6 text-sm text-muted-foreground">
        Quer um solo ou riff específico aqui — de guitarra, baixo, teclado ou
        outro instrumento? Peça pelo nome da música que a gente monta a aula
        nota a nota.
      </p>
    </main>
  );
}
