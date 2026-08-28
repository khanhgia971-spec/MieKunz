import { createFileRoute } from "@tanstack/react-router";
import { artifactDownloadResponse } from "@/lib/miekunz/http";

export const Route = createFileRoute("/api/artifact/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) => artifactDownloadResponse(params.id, request),
    },
  },
});
