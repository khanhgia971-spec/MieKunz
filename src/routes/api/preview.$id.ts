import { createFileRoute } from "@tanstack/react-router";
import { fileDownloadResponse } from "@/lib/miekunz/http";

export const Route = createFileRoute("/api/preview/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) => fileDownloadResponse(params.id, request, true),
    },
  },
});
