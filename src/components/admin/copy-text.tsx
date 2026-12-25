"use client";

import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/** Bouton « Copier » d'un texte prêt à réutiliser. */
export function CopyText({ text }: { text: string }) {
  const toast = useToast();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => navigator.clipboard.writeText(text).then(() => toast("Phrase copiée."), () => toast("Copie impossible : sélectionnez le texte et copiez-le.", "error"))}
    >
      <Copy className="size-4" aria-hidden /> Copier
    </Button>
  );
}
