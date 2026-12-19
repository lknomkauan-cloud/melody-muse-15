import { createFileRoute, redirect } from "@tanstack/react-router";

// A tela de Solos foi removida a pedido do dono do app (2026-12-19).
export const Route = createFileRoute("/solos")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
