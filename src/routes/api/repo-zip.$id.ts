import { createFileRoute } from "@tanstack/react-router";
import { repoZipResponse } from "@/lib/miekunz/http";

export const Route = createFileRoute("/api/repo-zip/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) => repoZipResponse(params.id, request),
    },
  },
});
